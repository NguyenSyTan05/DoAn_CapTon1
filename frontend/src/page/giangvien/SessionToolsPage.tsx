"use client";

import { useEffect, useState } from "react";
import { ArrowRight, LoaderCircle, MessageSquareText, Sparkles } from "lucide-react";
import { useNavigate } from "@/lib/router-compat";
import { useAppLanguage } from "@/lib/language";
import api from "../../services/api";
import styles from "./lecturer-tools.module.css";

type SessionStatus = "live" | "upcoming" | "ended";
type Session = {
  id: string;
  title: string;
  className: string;
  classCode: string;
  startsAt: string | null;
  status: SessionStatus;
};
type Tool = "qna" | "questions" | "answers" | "clusters";

const COPY = {
  vi: {
    qnaTitle: "Hỏi đáp ẩn danh",
    qnaDescription: "Chọn một phiên học để mở không gian hỏi đáp của lớp.",
    questionsTitle: "Câu hỏi nhanh",
    questionsDescription: "Chọn phiên học đang diễn ra để tạo và quản lý câu hỏi nhanh.",
    answersTitle: "Câu trả lời",
    answersDescription: "Mở phòng học để theo dõi câu hỏi và câu trả lời trong phiên.",
    clustersTitle: "Gom cụm câu hỏi AI",
    clustersDescription: "Chọn phiên học để mở bảng điều phối gom cụm câu hỏi theo ngữ nghĩa.",
    openClusters: "Mở bảng gom cụm AI",
    loading: "Đang tải danh sách phiên học...",
    loadError: "Không thể tải danh sách phiên học. Vui lòng thử lại.",
    empty: "Chưa có phiên học. Hãy tạo phiên trong mục Phòng học trước.",
    live: "Đang diễn ra",
    upcoming: "Sắp diễn ra",
    ended: "Đã kết thúc",
    openRoom: "Mở phòng học",
    manageQuestions: "Quản lý câu hỏi",
    details: "Chi tiết phiên học",
    dateMissing: "Chưa có lịch",
  },
  en: {
    qnaTitle: "Anonymous Q&A",
    qnaDescription: "Choose a class session to open its Q&A room.",
    questionsTitle: "Quick questions",
    questionsDescription: "Choose a live session to create and manage quick questions.",
    answersTitle: "Answers",
    answersDescription: "Open a classroom to follow questions and answers in the session.",
    clustersTitle: "AI Question Clusters",
    clustersDescription: "Choose a session to open the semantic question clustering dashboard.",
    openClusters: "Open AI clustering",
    loading: "Loading classroom sessions...",
    loadError: "Could not load classroom sessions. Please try again.",
    empty: "No sessions yet. Create one in Classroom first.",
    live: "Live",
    upcoming: "Upcoming",
    ended: "Ended",
    openRoom: "Open classroom",
    manageQuestions: "Manage questions",
    details: "Session details",
    dateMissing: "Not scheduled",
  },
} as const;

const DATE_LOCALE = { vi: "vi-VN", en: "en-US" } as const;

export default function SessionToolsPage({ tool }: { tool: Tool }) {
  const language = useAppLanguage();
  const t = COPY[language];
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const title =
    tool === "qna"
      ? t.qnaTitle
      : tool === "questions"
        ? t.questionsTitle
        : tool === "clusters"
          ? t.clustersTitle
          : t.answersTitle;
  const description =
    tool === "qna"
      ? t.qnaDescription
      : tool === "questions"
        ? t.questionsDescription
        : tool === "clusters"
          ? t.clustersDescription
          : t.answersDescription;

  useEffect(() => {
    let active = true;
    api
      .get<{ sessions?: Session[] }>("/auth/lecturer/dashboard/classroom-sessions")
      .then(({ data }) => {
        if (active) setSessions(data.sessions ?? []);
      })
      .catch(() => {
        if (active) setHasError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openSession = (session: Session) => {
    if (tool === "clusters") {
      window.open(`/dashboard/teacher?session=${encodeURIComponent(session.id)}`, "_blank");
      return;
    }
    if (tool === "questions" && session.status === "live") {
      navigate(`/giangvien/classroom/${encodeURIComponent(session.id)}/cauhoi`);
      return;
    }
    if (session.status === "live") {
      navigate(`/dashboard/teacher?session=${encodeURIComponent(session.id)}`);
      return;
    }
    navigate(
      `/giangvien/classroom/${encodeURIComponent(session.id)}?status=${encodeURIComponent(session.status)}`,
    );
  };

  const statusLabel = (status: SessionStatus) =>
    status === "live" ? t.live : status === "ended" ? t.ended : t.upcoming;

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleIcon} aria-hidden="true">
          {tool === "questions" || tool === "clusters" ? <Sparkles size={22} /> : <MessageSquareText size={22} />}
        </div>
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
      </header>

      {loading ? (
        <div className={styles.state} role="status">
          <LoaderCircle className={styles.spinner} size={20} />
          {t.loading}
        </div>
      ) : hasError ? (
        <p className={styles.error} role="alert">{t.loadError}</p>
      ) : sessions.length === 0 ? (
        <p className={styles.state}>{t.empty}</p>
      ) : (
        <div className={styles.sessionGrid}>
          {sessions.map((session) => (
            <article className={styles.sessionCard} key={session.id}>
              <div className={styles.cardTop}>
                <span className={`${styles.status} ${styles[session.status]}`}>
                  {statusLabel(session.status)}
                </span>
                <span className={styles.classCode}>{session.classCode}</span>
              </div>
              <h2>{session.title || session.className}</h2>
              <p className={styles.className}>{session.className}</p>
              <p className={styles.sessionDate}>
                {session.startsAt
                  ? new Intl.DateTimeFormat(DATE_LOCALE[language], {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(session.startsAt))
                  : t.dateMissing}
              </p>
              <button
                type="button"
                className={styles.action}
                onClick={() => openSession(session)}
              >
                {tool === "clusters"
                  ? t.openClusters
                  : tool === "questions" && session.status === "live"
                    ? t.manageQuestions
                    : session.status === "live"
                      ? t.openRoom
                      : t.details}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
