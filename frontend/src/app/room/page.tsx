"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import authService from "../../services/auth.service";
import { useStudentSession } from "../../page/sinhvien/useStudentSession";
import { aiWsUrl, currentSession } from "../../lib/ai";
import type { TranScript } from "../../types";
import LiveClassroomView from "./LiveClassroomView";
import LecturerClassroomView from "./LecturerClassroomView";

type SpeechLang = "auto" | "vi" | "en";
type RoomRole = "lecturer" | "student";

const isStudentRole = (role?: string) => role === "sinh_vien" || role === "student";

interface FinalMsg {
  type: "final";
  segment_id: number;
  original_text: string;
  source_lang: "en" | "vi";
  timestamp: string;
}
interface TranslationMsg {
  type: "translation";
  segment_id: number;
  translated_text: string;
  target_lang: "en" | "vi";
}
interface ResultMsg {
  type: "result";
  segment_id: number;
  original_text: string;
  translated_text: string;
  source_lang: "en" | "vi";
  timestamp: string;
}
interface HistoryMsg {
  type: "history";
  items: ResultMsg[];
}

const PENDING = "…";
const MAX_LIVE_LINES = 300; // Giữ giao diện mượt suốt >2h giảng liên tục (toàn bộ lịch sử vẫn lưu đủ vào DB)

export default function AIClassroomPage() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<SpeechLang>("auto");
  const router = useRouter();
  const [role, setRole] = useState<RoomRole | null>(null);
  const [userName, setUserName] = useState("");
  const student = useStudentSession(sessionId, role === "student");

  useEffect(() => {
    const user = authService.getCurrentUser();
    setSessionId(currentSession());
    setRole(isStudentRole(user?.role) ? "student" : "lecturer");
    setUserName(user?.full_name ?? "");
  }, []);

  const [enTrans, setEnTrans] = useState<TranScript[]>([]);
  const [vnTrans, setVnTrans] = useState<TranScript[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pendingPcmRef = useRef<ArrayBuffer[]>([]);
  const lastServerActivityRef = useRef<number>(Date.now());
  const isRecordingRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const speechLangRef = useRef<SpeechLang>("auto");

  const trimLines = (list: TranScript[]) =>
    list.length > MAX_LIVE_LINES ? list.slice(list.length - MAX_LIVE_LINES) : list;

  const addLine = (
    setter: React.Dispatch<React.SetStateAction<TranScript[]>>,
    id: string,
    text: string,
    timestamp: string,
  ) =>
    setter((prev) =>
      prev.some((l) => l.id === id)
        ? prev.map((l) => (l.id === id ? { ...l, text, timestamp } : l))
        : trimLines([...prev, { id, speaker: "Giảng viên", text, timestamp }]),
    );

  const setLineText = (
    setter: React.Dispatch<React.SetStateAction<TranScript[]>>,
    id: string,
    text: string,
    timestamp = "",
  ) =>
    setter((prev) =>
      prev.some((l) => l.id === id)
        ? prev.map((l) => (l.id === id ? { ...l, text } : l))
        : trimLines([...prev, { id, speaker: "Giảng viên", text, timestamp }]),
    );

  const handleServerMessage = (data: FinalMsg | TranslationMsg | ResultMsg | HistoryMsg) => {
    if (data.type === "history") {
      data.items.forEach(handleServerMessage);
      return;
    }
    if (data.type === "final") {
      const id = `seg-${data.segment_id}`;
      const [src, dst] =
        data.source_lang === "en" ? [setEnTrans, setVnTrans] : [setVnTrans, setEnTrans];
      addLine(src, id, data.original_text, data.timestamp);
      addLine(dst, id, PENDING, data.timestamp);
    } else if (data.type === "translation") {
      const id = `seg-${data.segment_id}`;
      setLineText(
        data.target_lang === "vi" ? setVnTrans : setEnTrans,
        id,
        data.translated_text || PENDING,
      );
    } else if (data.type === "result") {
      const id = `seg-${data.segment_id}`;
      const [src, dst] =
        data.source_lang === "en" ? [setEnTrans, setVnTrans] : [setVnTrans, setEnTrans];
      addLine(src, id, data.original_text, data.timestamp);
      addLine(dst, id, data.translated_text, data.timestamp);
    }
  };

  const stopRecording = () => {
    isRecordingRef.current = false;
    workletRef.current?.port.postMessage({ type: "flush" });
    workletRef.current?.disconnect();
    workletRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    pendingPcmRef.current = [];
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: "end" }));
    }
  };

  useEffect(() => {
    let isSubscribed = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    const base = process.env.NEXT_PUBLIC_WS_URL;
    const asStudent = isStudentRole(authService.getCurrentUser()?.role);

    const connect = () => {
      if (!isSubscribed) return;
      const params = asStudent
        ? { role: "viewer", progressive: 1 }
        : { role: "lecturer", fmt: "pcm32", progressive: 1, lang: speechLangRef.current };
      const url = base
        ? `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams({
            ...(currentSession() ? { session: currentSession()! } : {}),
            ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
          })}`
        : aiWsUrl("/api/v1/ws/live-translate", params);
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!isSubscribed || ws?.readyState !== WebSocket.OPEN) return;
        lastServerActivityRef.current = Date.now();
        if (!asStudent) {
          ws.send(JSON.stringify({ action: "set_language", language: speechLangRef.current }));
          while (pendingPcmRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
            const buf = pendingPcmRef.current.shift();
            if (buf) ws.send(buf);
          }
        }
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            if (Date.now() - lastServerActivityRef.current > 55000) {
              // Kết nối treo ngầm qua NAT/Tunnel -> đóng chủ động để tự nối lại trong 600ms
              ws.close();
              return;
            }
            ws.send(JSON.stringify({ action: "ping" }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (!isSubscribed) return;
        lastServerActivityRef.current = Date.now();
        try {
          const parsed = JSON.parse(event.data);
          if (parsed?.type === "pong" || parsed?.type === "language_changed") return;
          handleServerMessage(parsed);
        } catch (err) {
          console.warn("Lỗi phân tích WebSocket:", err);
        }
      };

      ws.onclose = (event) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!isSubscribed || event.code === 1008) return;
        reconnectTimer = setTimeout(connect, 600);
      };

      wsRef.current = ws;
    };

    const connectTimer = setTimeout(connect, 0);

    return () => {
      isSubscribed = false;
      clearTimeout(connectTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      stopRecording();
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startRecording = async (): Promise<boolean> => {
    if (isRecordingRef.current) return true;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: { ideal: 16000 },
        },
      });
      let source: MediaStreamAudioSourceNode;
      try {
        ctx = new AudioContext({ sampleRate: 16000 });
        source = ctx.createMediaStreamSource(stream);
      } catch {
        ctx?.close().catch(() => {});
        ctx = new AudioContext();
        source = ctx.createMediaStreamSource(stream);
      }
      await ctx.audioWorklet.addModule("/pcm-processor.js");
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const node = new AudioWorkletNode(ctx, "pcm-processor");
      node.port.onmessage = (event) => {
        if (event.data?.type !== "pcm_data") return;
        const socket = wsRef.current;
        if (socket?.readyState === WebSocket.OPEN) {
          socket.send(event.data.buffer);
        } else if (isRecordingRef.current) {
          if (pendingPcmRef.current.length >= 100) {
            pendingPcmRef.current.shift();
          }
          pendingPcmRef.current.push(event.data.buffer);
        }
      };
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      workletRef.current = node;
      isRecordingRef.current = true;
      return true;
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());
      ctx?.close().catch(() => {});
      console.error("Lỗi Mic:", err);
      alert(
        "Không bật được micro. Hãy cho phép trình duyệt dùng micro (biểu tượng ổ khóa cạnh địa chỉ) rồi thử lại.",
      );
      return false;
    }
  };

  const handleMicToggle = async (isMuted: boolean): Promise<boolean> => {
    if (isMuted) {
      stopRecording();
      return true;
    }
    return startRecording();
  };

  const changeSpeechLang = (value: SpeechLang) => {
    setSpeechLang(value);
    speechLangRef.current = value;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: "set_language", language: value }));
    }
  };

  if (role === null) return null;

  const centered = (text: string, color = "#94a3b8", withButton = false) => (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        alignItems: "center",
        justifyContent: "center",
        background: "#0b1120",
        color,
        padding: 24,
        textAlign: "center",
      }}
    >
      <p>{text}</p>
      {withButton && (
        <button
          onClick={() => router.push("/sinhvien")}
          style={{
            background: "#2563eb",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            padding: "10px 18px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Về trang chủ sinh viên
        </button>
      )}
    </div>
  );

  if (role === "student") {
    if (!sessionId) {
      return centered(
        "Hãy vào phòng học từ trang chủ sinh viên (nhập mã lớp hoặc quét QR).",
        "#94a3b8",
        true,
      );
    }
    if (student.loading) return centered("Đang vào lớp học...");
    if (student.error || !student.info) {
      return centered(student.error || "Không tìm thấy phiên học.", "#fca5a5", true);
    }

    return (
      <LiveClassroomView
        key={sessionId}
        info={student.info}
        userName={userName}
        enTrans={enTrans}
        vnTrans={vnTrans}
        onExit={() => router.push("/sinhvien")}
      />
    );
  }

  const exitLecturerRoom = () =>
    router.push(
      sessionId
        ? `/giangvien/classroom/${encodeURIComponent(sessionId)}`
        : "/giangvien/classroom",
    );

  if (!sessionId) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0b1120] p-8 text-center text-white">
        <div>
          <p>Hãy chọn buổi học để mở phòng giảng viên.</p>
          <button
            className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold cursor-pointer"
            type="button"
            onClick={exitLecturerRoom}
          >
            Về danh sách buổi học
          </button>
        </div>
      </main>
    );
  }

  return (
    <LecturerClassroomView
      key={sessionId}
      sessionId={sessionId}
      enTrans={enTrans}
      vnTrans={vnTrans}
      speechLang={speechLang}
      onSpeechLang={changeSpeechLang}
      onMic={handleMicToggle}
      onExit={exitLecturerRoom}
    />
  );
}
