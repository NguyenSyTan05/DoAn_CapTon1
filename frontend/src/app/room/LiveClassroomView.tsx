"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  BarChart2,
  BookOpen,
  Eraser,
  HelpCircle,
  MessageSquare,
  PhoneOff,
  Send,
} from "lucide-react";
import Header from "@/components/layout/Header/Header";
import QAToast from "@/components/room/QAToast/QAToast";
import Transcript from "@/components/room/Transcript/Transcript";
import NotificationBell from "@/components/shell/NotificationBell";
import { aiFetch, aiWsProtocols, aiWsUrl } from "@/lib/ai";
import { useAppLanguage } from "@/lib/language";
import type { SessionInfo } from "@/page/sinhvien/useStudentSession";
import api from "@/services/api";
import studentService from "@/services/student.service";
import type { TranScript } from "@/types";
import { filterInRoomClusters, type QuestionCluster } from "./classroomLogic";
import { useRoomMedia } from "./useRoomMedia";

const SlideFollower = dynamic(() => import("@/components/room/SlideFollower/SlideFollower"), {
  ssr: false,
});

export const control =
  "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 border border-slate-700 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 transition-colors";
export const primary =
  "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 transition-colors";

const maxQuestion = 2000;
type Text = (vi: string, en: string) => string;

interface Poll {
  id: string;
  text: string;
  options: { id: string; label: string; image: boolean }[];
  answered: boolean;
}

interface AnswerOutput {
  representative_id: string;
  representative_text: string;
  total_count: number;
  answer_text: string;
  answered_at: string;
}

type Stroke = { color: string; points: string };

export function SlideAnnotation({ t }: { t: Text }) {
  const [color, setColor] = useState("#2563eb");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const pointer = useRef<number | null>(null);

  function point(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return (
      ((event.clientX - box.left) / box.width) * 1000 +
      "," +
      ((event.clientY - box.top) / box.height) * 1000
    );
  }

  return (
    <>
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        aria-label={t("Lớp vẽ cục bộ", "Local drawing layer")}
        className="absolute inset-0 z-10 h-full w-full cursor-crosshair touch-none"
        onPointerDown={(event) => {
          const start = point(event);
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          setStrokes((previous) => [...previous, { color, points: start }]);
        }}
        onPointerMove={(event) => {
          if (pointer.current !== event.pointerId) return;
          const next = point(event);
          setStrokes((previous) =>
            previous.map((stroke, i) =>
              i + 1 === previous.length ? { ...stroke, points: stroke.points + " " + next } : stroke,
            ),
          );
        }}
        onLostPointerCapture={() => {
          pointer.current = null;
        }}
      >
        <rect width="1000" height="1000" fill="transparent" />
        {strokes.map((stroke, i) => (
          <polyline
            key={i}
            points={stroke.points}
            stroke={stroke.color}
            opacity={stroke.color === "#facc15" ? 0.5 : 1}
            vectorEffect="non-scaling-stroke"
            strokeWidth={stroke.color === "#facc15" ? 10 : 3}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </svg>
      <div className="absolute top-3 right-3 z-20 flex items-center gap-2 rounded-xl bg-slate-900/90 border border-slate-700 p-2 text-white">
        <button
          type="button"
          className="size-5 cursor-pointer rounded-full bg-blue-600 aria-pressed:ring-2"
          aria-label={t("Bút xanh", "Blue pen")}
          aria-pressed={color === "#2563eb"}
          onClick={() => setColor("#2563eb")}
        />
        <button
          type="button"
          className="size-5 cursor-pointer rounded-full bg-yellow-400 aria-pressed:ring-2"
          aria-label={t("Bút vàng", "Yellow pen")}
          aria-pressed={color === "#facc15"}
          onClick={() => setColor("#facc15")}
        />
        <button
          type="button"
          className="cursor-pointer"
          aria-label={t("Xóa nét vẽ", "Clear drawing")}
          onClick={() => setStrokes([])}
        >
          <Eraser size={16} />
        </button>
      </div>
    </>
  );
}

export function StageVideo({ stream }: { stream: MediaStream }) {
  const element = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = element.current;
    if (!video) return;
    video.srcObject = stream;
    return () => {
      video.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      ref={element}
      autoPlay
      playsInline
      muted
      className="h-full w-full bg-black object-contain rounded-lg"
    />
  );
}

function QuickPollCard({ poll, t, path }: { poll: Poll; t: Text; path: string }) {
  const [images, setImages] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const endpoint = path + "/" + encodeURIComponent(poll.id);
  const options = poll.options;
  const imageKey = options
    .filter((option) => option.image)
    .map((option) => option.id)
    .join(",");

  useEffect(() => {
    const request = new AbortController();
    const urls: Record<string, string> = {};
    for (const id of imageKey.split(",").filter(Boolean)) {
      void api
        .get<Blob>(endpoint + "/images/" + encodeURIComponent(id), {
          responseType: "blob",
          signal: request.signal,
        })
        .then(({ data }) => {
          if (request.signal.aborted) return;
          urls[id] = URL.createObjectURL(data);
          setImages({ ...urls });
        })
        .catch(() => {});
    }
    return () => {
      request.abort();
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [imageKey, endpoint]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!answer || status === "sending" || status === "sent" || poll.answered) return;
    setStatus("sending");
    try {
      await api.post(
        endpoint + "/answer",
        { answer },
        { validateStatus: (code) => code === 201 || code === 409 },
      );
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border border-blue-500/40 bg-slate-800/80 p-3.5 text-slate-100 shadow-md"
    >
      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-blue-400">
        {imageKey ? t("Câu hỏi hình ảnh trực tiếp", "Live image question") : t("Câu hỏi nhanh", "Quick poll")}
      </div>
      <p className="mb-3 text-sm font-semibold leading-snug text-white">{poll.text}</p>
      {status === "sent" || poll.answered ? (
        <p role="status" className="text-xs font-medium text-emerald-400">
          ✓ {t("Đã gửi đáp án thành công.", "Answer submitted.")}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2">
            {options.map((option, index) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={answer === option.id}
                onClick={() => setAnswer(option.id)}
                className="min-w-0 cursor-pointer rounded-lg border border-slate-700 bg-slate-900/90 p-2.5 text-left text-xs hover:border-slate-500 aria-pressed:border-blue-500 aria-pressed:bg-blue-950/50 transition-colors"
              >
                {images[option.id] && (
                  <div
                    role="img"
                    aria-label={t("Hình ", "Image ") + (index + 1)}
                    className="mb-1.5 aspect-[2.2] w-full rounded bg-slate-950 bg-contain bg-center bg-no-repeat"
                    style={{ backgroundImage: "url(" + images[option.id] + ")" }}
                  />
                )}
                <span className="font-bold text-blue-300 mr-1.5">
                  {String.fromCharCode(65 + index)}.
                </span>
                <span className="break-words text-slate-200">{option.label}</span>
              </button>
            ))}
          </div>
          {answer && (
            <button type="submit" className={primary + " mt-3 w-full"} disabled={status === "sending"}>
              {status === "sending" ? t("Đang gửi...", "Sending...") : t("Nộp đáp án", "Submit answer")}
            </button>
          )}
          {status === "error" && (
            <p role="alert" className="mt-2 text-xs text-red-400">
              {t("Không gửi được đáp án. Vui lòng thử lại.", "Could not submit answer.")}
            </p>
          )}
        </>
      )}
    </form>
  );
}

export default function LiveClassroomView({
  info,
  userName,
  enTrans,
  vnTrans,
  onExit,
}: {
  info: SessionInfo;
  userName: string;
  enTrans: TranScript[];
  vnTrans: TranScript[];
  onExit: () => void;
}) {
  const language = useAppLanguage();
  const t: Text = (vi, en) => (language === "vi" ? vi : en);

  const [activeTab, setActiveTab] = useState<"Chat" | "Q&A" | "Poll">("Chat");
  const [localMessages, setLocalMessages] = useState<
    Array<{ id: string; text: string; timestamp: string }>
  >([]);
  const [groups, setGroups] = useState<QuestionCluster[]>([]);
  const [wsAnswers, setWsAnswers] = useState<AnswerOutput[]>([]);
  const [inRoomPoll, setInRoomPoll] = useState<Poll | null>(null);
  const [question, setQuestion] = useState("");
  const [sendState, setSendState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [refresh, setRefresh] = useState(0);

  const pending = useRef<{ id: string; text: string; timestamp: string } | null>(null);
  const lastAutoPollId = useRef<string | null>(null);

  const isLive = info.status === "LIVE";
  const media = useRoomMedia(isLive);
  const quickPath = "/auth/student/sessions/" + encodeURIComponent(info.id) + "/quick-questions";
  const materialsHref =
    "/sinhvien/materials?" + new URLSearchParams({ classId: info.class.id, sessionId: info.id });

  // Nạp danh sách câu hỏi đã gửi trong buổi học
  useEffect(() => {
    const request = new AbortController();
    function sync() {
      void studentService
        .getQuestionFeed(request.signal)
        .then((feed: { groups: QuestionCluster[] }) => {
          if (request.signal.aborted) return;
          setGroups(filterInRoomClusters(feed.groups, info.class.code, info.id));
        })
        .catch(() => {});
    }
    sync();
    const timer = window.setInterval(sync, 8000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [info.class.code, info.id, refresh]);

  // Lắng nghe câu trả lời trực tiếp của giảng viên qua WebSocket /api/v1/ws/qa
  useEffect(() => {
    const ws = new WebSocket(aiWsUrl("/api/v1/ws/qa", { session: info.id }), aiWsProtocols());
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "snapshot") {
          setWsAnswers(msg.answers ?? []);
        } else if (msg.type === "upsert" && msg.answer) {
          setWsAnswers((prev) => {
            const next = prev.filter((a) => a.representative_id !== msg.answer.representative_id);
            next.push(msg.answer);
            next.sort(
              (a, b) => b.total_count - a.total_count || a.answered_at.localeCompare(b.answered_at),
            );
            return next;
          });
        } else if (msg.type === "remove") {
          setWsAnswers((prev) => prev.filter((a) => a.representative_id !== msg.representative_id));
        }
      } catch {
        /* ignore malformed ws frame */
      }
    };
    return () => ws.close();
  }, [info.id]);

  // Kiểm tra câu hỏi nhanh trực tiếp từ giảng viên
  useEffect(() => {
    if (!isLive) return;
    const request = new AbortController();
    let loading = false;
    async function loadPoll() {
      if (loading) return;
      loading = true;
      try {
        const { data } = await api.get<{
          questions: {
            id: string;
            question: string;
            questionType: string;
            options: { id: string; text: string; hasImage: boolean }[];
            myResponse: unknown;
          }[];
        }>(quickPath, { signal: request.signal });
        if (request.signal.aborted) return;
        const active = data.questions.find(
          (item) =>
            ["POLL", "MULTIPLE_CHOICE", "TRUE_FALSE"].includes(item.questionType) &&
            item.options.length > 0,
        );
        const mapped = active
          ? {
              id: active.id,
              text: active.question,
              answered: Boolean(active.myResponse),
              options: active.options.map((option) => ({
                id: option.id,
                label: option.text,
                image: option.hasImage,
              })),
            }
          : null;
        setInRoomPoll(mapped);
        if (mapped && !mapped.answered && lastAutoPollId.current !== mapped.id) {
          lastAutoPollId.current = mapped.id;
          setActiveTab("Poll");
        }
      } catch {
        /* retry next tick */
      } finally {
        loading = false;
      }
    }
    void loadPoll();
    const timer = window.setInterval(loadPoll, 4000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [isLive, quickPath]);

  const submitQuestion = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = question.trim();
      if (!isLive || !text || sendState === "sending") return;
      const draft =
        pending.current?.text === text
          ? pending.current
          : {
              id:
                globalThis.crypto?.randomUUID?.() ??
                `q-${Date.now()}-${Math.random().toString(36).slice(2)}`,
              text,
              timestamp: new Date().toISOString(),
            };
      pending.current = draft;
      setSendState("sending");
      try {
        const response = await aiFetch(
          "/api/v1/questions?confirm=true",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
            signal: AbortSignal.timeout(15_000),
          },
          info.id,
        );
        if (!response.ok) throw new Error("Question not confirmed");
        pending.current = null;
        setLocalMessages((prev) => [
          ...prev,
          {
            id: draft.id,
            text: draft.text,
            timestamp: new Date().toLocaleTimeString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
        ]);
        setQuestion("");
        setSendState("sent");
        setRefresh((v) => v + 1);
      } catch {
        setSendState("error");
      }
    },
    [info.id, isLive, question, sendState],
  );

  const badge =
    info.status === "LIVE"
      ? { text: t("Trực tiếp", "Live"), color: "#047857" }
      : info.status === "SCHEDULED"
        ? { text: t("Phòng chờ", "Waiting room"), color: "#b45309" }
        : {
            text: info.status === "ENDED" ? t("Đã kết thúc", "Ended") : t("Đã hủy", "Cancelled"),
            color: "#475569",
          };

  const createdAtIso = info.startedAt ?? new Date().toISOString();

  return (
    <div className="h-dvh w-full bg-[#0b1120] text-slate-200 font-sans overflow-hidden flex flex-col select-none">
      {isLive && <QAToast />}

      {/* Thanh Header tối đồng bộ mẫu cũ */}
      <div className="flex flex-wrap justify-between items-center bg-[#0f172a] border-b border-slate-800 pr-4 gap-3 shrink-0">
        <Header roomtitle={`${info.class.name} · ${info.title}`} thoigiantao={createdAtIso} />
        <div className="flex items-center gap-2.5 py-2 pl-4 sm:pl-0 ml-auto">
          <span
            title="Tài khoản đang đăng nhập"
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap bg-blue-600 text-white"
          >
            {t("Sinh viên", "Student")}: {userName || "—"}
          </span>
          <span className="hidden sm:inline text-xs text-slate-400 whitespace-nowrap">
            GV {info.lecturerName}
          </span>
          <span
            style={{ background: badge.color }}
            className="text-[11px] text-white px-2.5 py-0.5 rounded-full font-bold whitespace-nowrap"
          >
            {badge.text}
          </span>
          <div className="[&_.nb-button]:size-8! [&_.nb-button]:text-slate-300! [&_.nb-button:hover]:bg-slate-800!">
            <NotificationBell />
          </div>
        </div>
      </div>

      {/* Băng thông báo khi ở phòng chờ */}
      {!isLive && (
        <div className="bg-[#422006] text-[#fcd34d] text-xs sm:text-sm py-2 px-4 text-center shrink-0">
          {info.status === "SCHEDULED"
            ? t(
                "Phòng chờ: giảng viên chưa bắt đầu buổi học. Trang sẽ tự cập nhật khi buổi học bắt đầu.",
                "Waiting room: the lecturer has not started the lesson yet. This page updates automatically.",
              )
            : t("Buổi học này không còn diễn ra.", "This lesson is no longer active.")}
        </div>
      )}

      {/* Bố cục 3 cột chuẩn mẫu cũ: Slide bài giảng | Phụ đề song ngữ EN-VN | Hỏi đáp & Q&A */}
      <main className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden p-3 md:p-4 gap-3 md:gap-4 min-h-0">
        {/* Cột 1: Slide bài giảng */}
        <SlideFollower
          emptyTitle={t("Giảng viên chưa chia sẻ slide", "No slides shared yet")}
          emptyDescription={t(
            "Slide sẽ tự hiện ở đây khi giảng viên tải lên và tự chuyển trang theo giảng viên.",
            "Slides will appear here and follow the lecturer automatically.",
          )}
        >
          {media.stream && (
            <div className="absolute inset-0 z-10 p-2 bg-slate-950">
              <StageVideo stream={media.stream} />
            </div>
          )}
        </SlideFollower>

        {/* Cột 2: Phụ đề trực tiếp 2 khung EN / VN */}
        <Transcript enTrans={enTrans} vnTrans={vnTrans} />

        {/* Cột 3: Khung tương tác 3 Tab (Chat | Q&A | Poll) */}
        <aside className="w-full lg:w-80 flex flex-col bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shrink-0 min-h-[300px] lg:h-full">
          <div className="flex border-b border-slate-800 bg-slate-950/50 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("Chat")}
              className={`flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === "Chat"
                  ? "text-blue-400 border-blue-500 bg-slate-800/60"
                  : "text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/40"
              }`}
            >
              <MessageSquare size={15} />
              <span>Chat</span>
              {groups.length > 0 && (
                <span className="rounded-full bg-slate-800 px-1.5 py-0.2 text-[10px] text-blue-300">
                  {groups.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("Q&A")}
              className={`flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === "Q&A"
                  ? "text-blue-400 border-blue-500 bg-slate-800/60"
                  : "text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/40"
              }`}
            >
              <HelpCircle size={15} />
              <span>Q&amp;A</span>
              {wsAnswers.length > 0 && (
                <span className="rounded-full bg-emerald-900/70 px-1.5 py-0.2 text-[10px] text-emerald-300">
                  {wsAnswers.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("Poll")}
              className={`relative flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === "Poll"
                  ? "text-blue-400 border-blue-500 bg-slate-800/60"
                  : "text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/40"
              }`}
            >
              <BarChart2 size={15} />
              <span>Poll</span>
              {inRoomPoll && !inRoomPoll.answered && (
                <span className="size-2 rounded-full bg-rose-500 animate-pulse" />
              )}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2.5 min-h-0">
            {activeTab === "Chat" && (
              <>
                {localMessages.length === 0 && groups.length === 0 ? (
                  <p className="m-auto text-center text-xs text-slate-500 px-3">
                    {t(
                      "Chưa có câu hỏi nào. Hãy gửi câu hỏi ẩn danh bên dưới để giảng viên giải đáp.",
                      "No questions yet. Ask anonymously below.",
                    )}
                  </p>
                ) : (
                  <>
                    {groups.map((group) => (
                      <article
                        key={group.id}
                        className="bg-slate-800/70 border border-slate-700/70 rounded-lg px-3 py-2.5 text-xs text-slate-200"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-slate-400">
                          <span className="font-semibold text-blue-300">
                            {t("Ẩn danh", "Anonymous")}
                          </span>
                          <span>
                            {group.questionCount} {t("câu hỏi", "questions")}
                          </span>
                        </div>
                        <p className="break-words text-sm text-slate-100">{group.title}</p>
                        {group.answer && (
                          <p className="mt-2 rounded bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1.5 text-xs text-emerald-300">
                            <strong>GV: </strong>
                            {language === "vi"
                              ? group.answer.vi || group.answer.en
                              : group.answer.en || group.answer.vi}
                          </p>
                        )}
                      </article>
                    ))}
                    {localMessages
                      .filter(
                        (m) =>
                          !groups.some((g) => g.questions.some((q) => q.text.trim() === m.text.trim())),
                      )
                      .map((item) => (
                        <article
                          key={item.id}
                          className="bg-slate-800/70 border border-slate-700/70 rounded-lg px-3 py-2.5 text-xs text-slate-200"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-slate-400">
                            <span className="font-semibold text-blue-300">{t("Tôi (Ẩn danh)", "Me")}</span>
                            <time>{item.timestamp}</time>
                          </div>
                          <p className="break-words text-sm">{item.text}</p>
                        </article>
                      ))}
                  </>
                )}
              </>
            )}

            {activeTab === "Q&A" &&
              (wsAnswers.length > 0 ? (
                wsAnswers.map((a) => (
                  <article
                    key={a.representative_id}
                    className="bg-slate-800/70 border border-slate-700/70 rounded-lg px-3 py-2.5 text-sm text-slate-200"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-blue-300 font-semibold">
                      <span>
                        {a.total_count} {t("sinh viên quan tâm", "students asked")}
                      </span>
                    </div>
                    <p className="text-slate-200 break-words">{a.representative_text}</p>
                    <p className="mt-2 rounded bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1.5 text-xs text-emerald-300 break-words">
                      <strong>{t("Giảng viên:", "Lecturer:")} </strong>
                      {a.answer_text}
                    </p>
                  </article>
                ))
              ) : (
                <p className="m-auto text-center text-xs text-slate-500">
                  {t("Chưa có câu trả lời nào từ giảng viên.", "No lecturer answers yet.")}
                </p>
              ))}

            {activeTab === "Poll" &&
              (inRoomPoll ? (
                <QuickPollCard poll={inRoomPoll} t={t} path={quickPath} />
              ) : (
                <p className="m-auto text-center text-xs text-slate-500">
                  {t(
                    "Hiện chưa có câu hỏi kiểm tra nhanh nào đang mở.",
                    "No active quick poll right now.",
                  )}
                </p>
              ))}
          </div>

          {sendState === "error" && (
            <p role="alert" className="px-3 py-1.5 text-[11px] text-red-400 bg-red-950/40 border-t border-red-900/50">
              {t("Không gửi được câu hỏi. Hãy thử lại.", "Could not send question. Please retry.")}
            </p>
          )}

          <form
            onSubmit={submitQuestion}
            className="p-3 bg-slate-900 border-t border-slate-800 relative flex items-center shrink-0"
          >
            <input
              type="text"
              value={question}
              disabled={!isLive || sendState === "sending"}
              maxLength={maxQuestion}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (sendState !== "idle") setSendState("idle");
              }}
              placeholder={
                isLive
                  ? t("Hỏi ẩn danh (EN hoặc VI)...", "Ask anonymously (EN or VI)...")
                  : t("Chờ buổi học bắt đầu để đặt câu hỏi...", "Wait for class to start...")
              }
              className="w-full bg-slate-950 border border-slate-700/80 text-xs sm:text-sm text-slate-200 rounded-full pl-4 pr-11 py-2.5 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 placeholder:text-slate-500 disabled:opacity-50"
            />
            <button
              type="submit"
              aria-label={t("Gửi câu hỏi", "Send question")}
              disabled={!isLive || !question.trim() || sendState === "sending"}
              className="absolute right-4 p-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-full text-white transition-colors flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </main>

      {/* Thanh Footer tối gọn gàng chuẩn mẫu cũ */}
      <footer className="flex flex-wrap justify-between items-center gap-3 px-4 sm:px-6 py-2.5 bg-[#0f172a] border-t border-slate-800 shrink-0">
        <span className="text-xs text-slate-400">
          {t(
            "Câu hỏi bạn gửi hoàn toàn ẩn danh với cả lớp và được AI gom nhóm cho giảng viên.",
            "Your questions are anonymous to classmates and grouped by AI for the lecturer.",
          )}
        </span>
        <div className="flex items-center gap-2.5 ml-auto">
          <Link
            href={materialsHref}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors"
          >
            <BookOpen size={15} />
            <span>{t("Tài liệu buổi học", "Materials")}</span>
          </Link>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            <PhoneOff size={15} />
            <span>{t("Rời lớp", "Leave")}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
