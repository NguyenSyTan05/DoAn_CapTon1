"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  BarChart2,
  ExternalLink,
  HelpCircle,
  ListChecks,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Send,
  UserPlus,
  Users,
} from "lucide-react";
import Header from "@/components/layout/Header/Header";
import QAToast from "@/components/room/QAToast/QAToast";
import Transcript from "@/components/room/Transcript/Transcript";
import { aiFetch } from "@/lib/ai";
import { studentJoinUrl } from "@/lib/class-join";
import authService from "@/services/auth.service";
import api from "@/services/api";
import type { TranScript } from "@/types";
import { control, primary, StageVideo } from "./LiveClassroomView";
import { LecturerPollStage, LecturerQuickPoll, type LecturerPoll } from "./LecturerQuickPoll";
import { useRoomMedia } from "./useRoomMedia";

const SlideViewer = dynamic(() => import("@/components/room/SlideViewer/SlideViewer"), {
  ssr: false,
});

type Session = {
  id: string;
  title: string;
  classCode?: string;
  className: string;
  status: string;
  deliveryMode: string;
  studentCount: number;
  startedAt?: string | null;
};
type Question = { id: string; text: string; timestamp: string };
type Cluster = {
  representative_id: string;
  representative_text: string;
  total_count: number;
  questions: Question[];
};
type Answer = {
  representative_id: string;
  representative_text?: string;
  total_count?: number;
  answer_text: string;
  answered_at?: string;
};
type Author = { clientId: string; studentName: string | null; studentEmail: string | null };

interface Props {
  sessionId: string;
  enTrans: TranScript[];
  vnTrans: TranScript[];
  speechLang: "auto" | "en" | "vi";
  onSpeechLang: (value: Props["speechLang"]) => void;
  onMic: (isMuted: boolean) => Promise<boolean>;
  onExit: () => void;
}

const apiRoot = "/auth/lecturer/sessions/";

export default function LecturerClassroomView(props: Props) {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const { data } = await api.get<{ session: Session }>(
          apiRoot + encodeURIComponent(props.sessionId),
          { signal: request.signal },
        );
        if (!request.signal.aborted) {
          setSession(data.session);
          setError(false);
        }
      } catch {
        if (!request.signal.aborted) setError(true);
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = window.setInterval(load, 20_000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [props.sessionId, retry]);

  if (!session || session.status !== "live") {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0b1120] px-6 text-center text-slate-200">
        <div>
          <p role={error ? "alert" : "status"}>
            {error
              ? "Không tải được phòng học hoặc bạn không phụ trách buổi học này."
              : session
                ? "Buổi học chưa bắt đầu hoặc đã kết thúc."
                : "Đang vào phòng học…"}
          </p>
          <div className="mt-4 flex justify-center gap-2.5">
            {error && (
              <button
                className={primary}
                type="button"
                onClick={() => {
                  setError(false);
                  setRetry((value) => value + 1);
                }}
              >
                Thử lại
              </button>
            )}
            <button className={control} type="button" onClick={props.onExit}>
              Về danh sách buổi học
            </button>
          </div>
        </div>
      </main>
    );
  }

  return <LecturerRoom {...props} session={session} />;
}

function LecturerRoom({
  session,
  enTrans,
  vnTrans,
  speechLang,
  onSpeechLang,
  onMic,
  onExit,
}: Props & { session: Session }) {
  const sid = session.id;
  const path = apiRoot + encodeURIComponent(sid);
  const quickPath = path + "/quick-questions";
  const isOnline = session.deliveryMode?.toUpperCase() !== "OFFLINE";
  const media = useRoomMedia(isOnline);

  const userName = authService.getCurrentUser()?.full_name || "Giảng viên";
  const [activeTab, setActiveTab] = useState<"Chat" | "Q&A" | "Poll">("Chat");
  const [micOn, setMicOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const [notice, setNotice] = useState("");
  const [poll, setPoll] = useState<LecturerPoll>();
  const [closingPoll, setClosingPoll] = useState(false);
  const [pollReload, setPollReload] = useState(0);

  const [groups, setGroups] = useState<Cluster[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replying, setReplying] = useState("");
  const [qaReload, setQaReload] = useState(0);

  const quickDialog = useRef<HTMLDialogElement>(null);

  // Tải câu hỏi nhanh đang mở
  useEffect(() => {
    const request = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const { data } = await api.get<{ questions: LecturerPoll[] }>(quickPath, {
          signal: request.signal,
        });
        if (!request.signal.aborted) {
          setPoll(
            data.questions.find(
              (item) =>
                item.isOpen && ["POLL", "MULTIPLE_CHOICE", "TRUE_FALSE"].includes(item.questionType),
            ),
          );
        }
      } catch {
        /* ignore transient poll error */
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = window.setInterval(load, 4000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [quickPath, pollReload]);

  // Gom cụm câu hỏi sinh viên realtime trong phòng
  useEffect(() => {
    const request = new AbortController();
    let loading = false;
    let previousSig = "";

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const [questionsResponse, answersResponse] = await Promise.all([
          aiFetch("/api/v1/questions", { signal: request.signal }, sid),
          aiFetch("/api/v1/answers", { signal: request.signal }, sid),
        ]);
        if (!questionsResponse.ok || !answersResponse.ok) return;
        const { questions } = (await questionsResponse.json()) as { questions: Question[] };
        const { answers: fetchedAnswers } = (await answersResponse.json()) as { answers: Answer[] };
        if (request.signal.aborted) return;
        setAnswers(fetchedAnswers);

        if (questions.length > 0) {
          void aiFetch("/api/v1/questions/authors", { signal: request.signal }, sid)
            .then(async (res) => {
              if (!res.ok || request.signal.aborted) return;
              const data = (await res.json()) as {
                authors?: Record<string, { name?: string | null } | string>;
              };
              if (!request.signal.aborted && data.authors) {
                setAuthors(
                  Object.entries(data.authors).map(([clientId, val]) => ({
                    clientId,
                    studentName: typeof val === "string" ? val : (val?.name ?? null),
                    studentEmail: null,
                  })),
                );
              }
            })
            .catch(() => {});
        }

        const sig = JSON.stringify(questions);
        if (sig === previousSig) return;
        if (!questions.length) {
          previousSig = sig;
          setGroups([]);
          return;
        }
        const clusterRes = await aiFetch(
          "/api/v1/questions/aggregate",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ questions }),
            signal: request.signal,
          },
          null,
        );
        if (!clusterRes.ok) return;
        const { clusters } = (await clusterRes.json()) as { clusters: Cluster[] };
        if (!request.signal.aborted) {
          previousSig = sig;
          setGroups(clusters);
        }
      } catch {
        /* retry next interval */
      } finally {
        loading = false;
      }
    }

    void load();
    const timer = window.setInterval(load, 5000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [path, qaReload, sid]);

  const toggleMic = useCallback(async () => {
    if (micBusy) return;
    setMicBusy(true);
    try {
      const wantMute = micOn;
      const ok = await onMic(wantMute);
      if (ok) setMicOn(!wantMute);
    } finally {
      setMicBusy(false);
    }
  }, [micBusy, micOn, onMic]);

  const replyToCluster = async (cluster: Cluster) => {
    const text = (drafts[cluster.representative_id] ?? "").trim();
    if (!text || replying) return;
    setReplying(cluster.representative_id);
    try {
      const res = await aiFetch(
        "/api/v1/answers",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            representative_id: cluster.representative_id,
            representative_text: cluster.representative_text,
            total_count: cluster.total_count,
            answer_text: text,
            question_ids: cluster.questions.map((q) => q.id),
          }),
        },
        sid,
      );
      if (!res.ok) throw new Error();
      setDrafts((prev) => ({ ...prev, [cluster.representative_id]: "" }));
      setQaReload((v) => v + 1);
    } catch {
      setNotice("Không gửi được câu trả lời. Vui lòng thử lại.");
    } finally {
      setReplying("");
    }
  };

  const closePoll = async () => {
    if (!poll || closingPoll) return;
    setClosingPoll(true);
    try {
      await api.post(`${quickPath}/${encodeURIComponent(poll.id)}/close`);
      setPollReload((v) => v + 1);
    } catch {
      setNotice("Không đóng được câu hỏi nhanh.");
    } finally {
      setClosingPoll(false);
    }
  };

  const handleInviteCopy = async () => {
    const link = session.classCode
      ? studentJoinUrl(session.classCode)
      : window.location.href;
    try {
      await navigator.clipboard.writeText(link);
      setNotice(`Đã sao chép liên kết mời lớp: ${link}`);
      window.setTimeout(() => setNotice(""), 3000);
    } catch {
      setNotice("Không sao chép được liên kết.");
    }
  };

  const handleEndSession = async () => {
    if (ending || !window.confirm("Kết thúc buổi học sẽ đóng phiên trực tiếp của cả lớp. Tiếp tục?")) {
      return;
    }
    setEnding(true);
    try {
      if (micOn) await onMic(true);
      await api.post(`${path}/end`);
      onExit();
    } catch {
      setNotice("Không kết thúc được buổi học. Vui lòng thử lại.");
      setEnding(false);
    }
  };

  const authorMap = new Map(
    authors.map((a) => [a.clientId, a.studentName || a.studentEmail || "Ẩn danh"]),
  );
  const answerMap = new Map(answers.map((a) => [a.representative_id, a.answer_text]));
  const dashboardHref = `/dashboard/teacher?session=${encodeURIComponent(sid)}`;

  return (
    <div className="h-dvh w-full bg-[#0b1120] text-slate-200 font-sans overflow-hidden flex flex-col select-none">
      <QAToast />

      {/* Thanh Header tối chuẩn mẫu cũ */}
      <div className="flex flex-wrap justify-between items-center bg-[#0f172a] border-b border-slate-800 pr-4 gap-3 shrink-0">
        <Header
          roomtitle={`${session.className} · ${session.title}`}
          thoigiantao={session.startedAt ?? new Date().toISOString()}
        />
        <div className="flex flex-wrap items-center gap-2.5 py-2 pl-4 sm:pl-0 ml-auto">
          <span
            title="Tài khoản đang đăng nhập"
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap bg-violet-600 text-white"
          >
            Giảng viên: {userName}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-sky-400 whitespace-nowrap">
            <Users size={14} /> {session.studentCount ?? 0} SV
          </span>
          <select
            value={speechLang}
            onChange={(e) => onSpeechLang(e.target.value as Props["speechLang"])}
            aria-label="Ngôn ngữ nói"
            className="bg-slate-800 text-slate-200 border border-slate-600 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer"
          >
            <option value="auto">Tự nhận ngôn ngữ</option>
            <option value="vi">Tiếng Việt (VI → EN)</option>
            <option value="en">English (EN → VI)</option>
          </select>
          <Link
            href={dashboardHref}
            target="_blank"
            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
          >
            <span>Dashboard Gom Cụm</span>
            <ExternalLink size={13} />
          </Link>
        </div>
      </div>

      {notice && (
        <div className="bg-blue-950/80 border-b border-blue-800/60 text-blue-200 text-xs py-1.5 px-4 text-center shrink-0">
          {notice}
        </div>
      )}

      {/* Bố cục 3 cột chuẩn mẫu cũ: SlideViewer | Phụ đề song ngữ EN-VN | Câu hỏi SV & Poll */}
      <main className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden p-3 md:p-4 gap-3 md:gap-4 min-h-0">
        {/* Cột 1: Slide PDF của Giảng viên */}
        <SlideViewer sessionId={sid}>
          {media.stream && (
            <div className="absolute inset-0 z-10 p-2 bg-slate-950">
              <StageVideo stream={media.stream} />
            </div>
          )}
        </SlideViewer>

        {/* Cột 2: Phụ đề song ngữ trực tiếp EN / VN */}
        <Transcript enTrans={enTrans} vnTrans={vnTrans} />

        {/* Cột 3: Bảng điều phối nhanh 3 Tab (Câu hỏi SV | Đã trả lời | Poll) */}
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
              <span>Câu hỏi</span>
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
              {answers.length > 0 && (
                <span className="rounded-full bg-emerald-900/70 px-1.5 py-0.2 text-[10px] text-emerald-300">
                  {answers.length}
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
              {poll && <span className="size-2 rounded-full bg-emerald-400" />}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3 min-h-0">
            {activeTab === "Chat" &&
              (groups.length === 0 ? (
                <p className="m-auto text-center text-xs text-slate-500 px-3">
                  Chưa có câu hỏi nào từ sinh viên trong phiên học này.
                </p>
              ) : (
                groups.map((cluster) => {
                  const existingAnswer = answerMap.get(cluster.representative_id);
                  const sender = authorMap.get(cluster.representative_id) || "Sinh viên";
                  return (
                    <article
                      key={cluster.representative_id}
                      className="bg-slate-800/75 border border-slate-700/80 rounded-lg p-3 text-xs text-slate-200 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="font-semibold text-blue-300 truncate">{sender}</span>
                        <span className="rounded-full bg-blue-950/70 border border-blue-800/50 px-2 py-0.5 text-[10px] text-blue-200">
                          {cluster.total_count} câu hỏi
                        </span>
                      </div>
                      <p className="text-sm font-medium text-white break-words">
                        {cluster.representative_text}
                      </p>
                      {existingAnswer && (
                        <p className="rounded bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1.5 text-xs text-emerald-300 break-words">
                          <strong>Đã trả lời: </strong>
                          {existingAnswer}
                        </p>
                      )}
                      <div className="flex items-center gap-1.5 mt-1">
                        <input
                          type="text"
                          value={drafts[cluster.representative_id] ?? ""}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [cluster.representative_id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void replyToCluster(cluster);
                            }
                          }}
                          placeholder={
                            existingAnswer ? "Cập nhật câu trả lời..." : "Nhập câu trả lời cho nhóm..."
                          }
                          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          disabled={
                            !(drafts[cluster.representative_id] ?? "").trim() ||
                            replying === cluster.representative_id
                          }
                          onClick={() => void replyToCluster(cluster)}
                          className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 text-white cursor-pointer disabled:cursor-not-allowed"
                          title="Gửi câu trả lời"
                        >
                          <Send size={14} />
                        </button>
                      </div>
                    </article>
                  );
                })
              ))}

            {activeTab === "Q&A" &&
              (answers.length === 0 ? (
                <p className="m-auto text-center text-xs text-slate-500">
                  Chưa có câu trả lời nào được phát tới lớp.
                </p>
              ) : (
                answers.map((ans) => (
                  <article
                    key={ans.representative_id}
                    className="bg-slate-800/75 border border-slate-700/80 rounded-lg p-3 text-xs text-slate-200"
                  >
                    {ans.representative_text && (
                      <p className="font-medium text-slate-100 mb-1.5 break-words">
                        {ans.representative_text}
                      </p>
                    )}
                    <p className="rounded bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1.5 text-xs text-emerald-300 break-words">
                      <strong>Trả lời: </strong>
                      {ans.answer_text}
                    </p>
                  </article>
                ))
              ))}

            {activeTab === "Poll" && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => quickDialog.current?.showModal()}
                  className={primary + " w-full"}
                >
                  <ListChecks size={15} />
                  <span>Tạo câu hỏi kiểm tra nhanh</span>
                </button>
                {poll ? (
                  <div className="rounded-xl bg-white p-2 text-slate-900">
                    <LecturerPollStage poll={poll} endpoint={quickPath} closing={closingPoll} onClose={closePoll} />
                  </div>
                ) : (
                  <p className="text-center text-xs text-slate-500 py-6">
                    Chưa có câu hỏi nhanh nào đang mở.
                  </p>
                )}
              </div>
            )}
          </div>
        </aside>
      </main>

      {/* Thanh điều khiển dưới cùng chuẩn mẫu cũ */}
      <footer className="min-h-16 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleInviteCopy()}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
          >
            <UserPlus size={15} />
            <span>Mời lớp</span>
          </button>

          {isOnline && (
            <button
              type="button"
              onClick={() => (media.isPresenting ? media.stop() : void media.start("screen"))}
              className={`inline-flex items-center gap-2 px-3.5 py-2 border rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                media.isPresenting
                  ? "bg-blue-600 border-blue-500 text-white"
                  : "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300"
              }`}
            >
              <MonitorUp size={15} />
              <span>{media.isPresenting ? "Dừng chia sẻ" : "Chia sẻ màn hình"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveTab("Poll");
              quickDialog.current?.showModal();
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-medium text-slate-300 transition-colors cursor-pointer"
          >
            <ListChecks size={15} />
            <span>Câu hỏi nhanh</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 ml-auto">
          <button
            type="button"
            disabled={micBusy}
            onClick={() => void toggleMic()}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold transition-all shadow-md cursor-pointer ${
              micOn
                ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                : "bg-slate-900 border border-slate-700 hover:bg-slate-800 text-red-400"
            }`}
            title={micOn ? "Tắt micro phát phụ đề" : "Bật micro phát phụ đề trực tiếp"}
          >
            {micOn ? <Mic size={16} /> : <MicOff size={16} />}
            <span>{micBusy ? "Đang bật..." : micOn ? "Đang thu Mic" : "Bật Mic"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (micOn) void onMic(true);
              onExit();
            }}
            className="px-3.5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            Rời phòng
          </button>

          <button
            type="button"
            disabled={ending}
            onClick={() => void handleEndSession()}
            className="px-4 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <PhoneOff size={15} />
            <span>{ending ? "Đang đóng..." : "Kết thúc"}</span>
          </button>
        </div>
      </footer>

      <LecturerQuickPoll
        dialog={quickDialog}
        endpoint={quickPath}
        onPublish={() => {
          setActiveTab("Poll");
          setPollReload((v) => v + 1);
        }}
      />
    </div>
  );
}
