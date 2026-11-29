"use client";

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import axios from "axios";
import {
  CalendarDays,
  Clock3,
  MessageSquare,
  Plus,
  Presentation,
  Radio,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { useAppLanguage } from "@/lib/language";
import api from "../../../services/api";
import styles from "./classroom.module.css";

const COPY = {
  vi: {
    title: "Phòng học",
    subtitle: "Quản lý các phiên học",
    addSession: "Đi tới lớp học để quản lý lịch phiên",
    search: "Tìm theo tên phiên hoặc lớp...",
    searchLabel: "Tìm kiếm phiên học",
    class: "Lớp",
    classCode: "Mã lớp",
    schedule: "Lịch học",
    period: "Chọn khoảng thời gian",
    today: "Hôm nay",
    thisWeek: "Tuần này",
    loading: "Đang tải phiên học...",
    loadError: "Không thể tải phiên học. Vui lòng thử lại.",
    noResults: "Không có phiên học phù hợp với bộ lọc.",
    live: "Đang diễn ra",
    next: "Gần diễn ra nhất",
    upcoming: "Sắp diễn ra",
    sessionOptions: "Tùy chọn phiên học",
    noTime: "Chưa có thời gian",
    students: "sinh viên",
    questions: "câu hỏi",
    joinNow: "Vào lớp ngay",
    details: "Xem chi tiết",
  },
  en: {
    title: "Classroom",
    subtitle: "Manage classroom sessions",
    addSession: "Go to My Classes to manage session schedules",
    search: "Search by session or class name...",
    searchLabel: "Search sessions",
    class: "Class",
    classCode: "Class code",
    schedule: "Schedule",
    period: "Choose a time period",
    today: "Today",
    thisWeek: "This week",
    loading: "Loading classroom sessions...",
    loadError: "Could not load classroom sessions. Please try again.",
    noResults: "No sessions match the selected filters.",
    live: "Live",
    next: "Next up",
    upcoming: "Upcoming",
    sessionOptions: "Session options",
    noTime: "Not scheduled",
    students: "students",
    questions: "questions",
    joinNow: "Join classroom",
    details: "View details",
  },
} as const;

type ClassroomSession = {
  id: string;
  classCode: string;
  className: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  status: "live" | "upcoming";
  questionCount: number;
  studentCount: number;
};

const weekdayLabel = (value: string | null, language: "vi" | "en") => {
  if (!value) return "";
  return new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en-US", {
    weekday: "long",
  }).format(new Date(value));
};

const formatDateTime = (
  value: string | null,
  language: "vi" | "en",
  fallback: string,
) =>
  value
    ? new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en-US", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(value))
    : fallback;

export default function ClassroomPage() {
  const navigate = useNavigate();
  const language = useAppLanguage();
  const t = COPY[language];
  const [searchQuery, setSearchQuery] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [classCodeFilter, setClassCodeFilter] = useState("");
  const [scheduleFilter, setScheduleFilter] = useState("");
  const [period, setPeriod] = useState<"today" | "week">("today");
  const [sessions, setSessions] = useState<ClassroomSession[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get("/auth/lecturer/dashboard/classroom-sessions")
      .then(({ data }) => {
        if (active) {
          setSessions(data.sessions ?? []);
          setCurrentTime(Date.now());
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (axios.isAxiosError(error)) {
          const status = error.response?.status;
          if (status === 401) {
            setLoadError(true);
          } else if (status === 403) {
            setLoadError(true);
          } else if (status === 404) {
            setLoadError(true);
          } else if (status) {
            setLoadError(true);
          } else {
            setLoadError(true);
          }
        } else {
          setLoadError(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filterOptions = useMemo(
    () => ({
      classes: [...new Set(sessions.map((session) => session.className))],
      classCodes: [...new Set(sessions.map((session) => session.classCode))],
      schedules: [...new Set(
        sessions
          .map((session) => weekdayLabel(session.startsAt, language))
          .filter(Boolean),
      )],
    }),
    [sessions, language],
  );

  const visibleSessions = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    return sessions.filter((session) => {
      const startsAt = session.startsAt ? new Date(session.startsAt) : null;
      const matchesQuery =
        !query ||
        [session.title, session.className, session.classCode].some((value) =>
          value.toLocaleLowerCase().includes(query),
        );
      const matchesClass = !classFilter || session.className === classFilter;
      const matchesCode =
        !classCodeFilter || session.classCode === classCodeFilter;
      const matchesSchedule =
        !scheduleFilter || weekdayLabel(session.startsAt, language) === scheduleFilter;
      const matchesPeriod =
        !startsAt ||
        (period === "today"
          ? startsAt >= today && startsAt < new Date(today.getTime() + 86400000)
          : startsAt >= weekStart && startsAt < weekEnd);
      return (
        matchesQuery &&
        matchesClass &&
        matchesCode &&
        matchesSchedule &&
        matchesPeriod
      );
    });
  }, [
    sessions,
    searchQuery,
    classFilter,
    classCodeFilter,
    scheduleFilter,
    period,
    language,
  ]);

  // Thứ 3 chính là lớp đang diễn ra hoặc gần diễn ra nhất trong danh sách đang hiển thị
  const featuredSessionId = useMemo(() => {
    const live = visibleSessions.find((session) => session.status === "live");
    if (live) return live.id;
    const upcoming = visibleSessions
      .filter(
        (session) =>
          session.startsAt && new Date(session.startsAt).getTime() >= currentTime,
      )
      .sort(
        (a, b) =>
          new Date(a.startsAt!).getTime() - new Date(b.startsAt!).getTime(),
      );
    if (upcoming.length > 0) return upcoming[0].id;
    // Fallback: phiên gần nhất theo thời gian (quá khứ gần nhất hoặc đầu danh sách)
    const sorted = [...visibleSessions].sort((a, b) => {
      const ta = a.startsAt
        ? new Date(a.startsAt).getTime()
        : Number.MAX_SAFE_INTEGER;
      const tb = b.startsAt
        ? new Date(b.startsAt).getTime()
        : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });
    return sorted[0]?.id ?? null;
  }, [currentTime, visibleSessions]);

  const openSessionDetails = (session: ClassroomSession) => {
    navigate(
      `/giangvien/classroom/${encodeURIComponent(session.id)}?status=${encodeURIComponent(session.status)}`,
    );
  };

  return (
    <section className={styles.page}>
      <div className={styles.titleRow}>
        <div className={styles.heading}>
          <h1>Classroom</h1>
          <p>Qu&#7843;n l&#253; c&#225;c phi&#234;n h&#7885;c</p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.addButton}
            aria-label={t.addSession}
            title={t.addSession}
            onClick={() => navigate("/giangvien/classes")}
          >
            <Plus size={20} />
          </button>
        </div>
      </div>
      <div className={styles.filterToolbar}>
        <div className={styles.filtersLeft}>
          <input
            className={styles.searchInput}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t.search}
            aria-label={t.searchLabel}
          />
          <select
            aria-label={t.class}
            value={classFilter}
            onChange={(event) => setClassFilter(event.target.value)}
          >
            <option value="">{t.class}</option>
            {filterOptions.classes.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label={t.classCode}
            value={classCodeFilter}
            onChange={(event) => setClassCodeFilter(event.target.value)}
          >
            <option value="">{t.classCode}</option>
            {filterOptions.classCodes.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <select
            aria-label={t.schedule}
            value={scheduleFilter}
            onChange={(event) => setScheduleFilter(event.target.value)}
          >
            <option value="">{t.schedule}</option>
            {filterOptions.schedules.map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.periodSwitch} aria-label={t.period}>
          <button
            type="button"
            className={period === "today" ? styles.periodActive : ""}
            onClick={() => setPeriod("today")}
          >
            {t.today}
          </button>
          <button
            type="button"
            className={period === "week" ? styles.periodActive : ""}
            onClick={() => setPeriod("week")}
          >
            {t.thisWeek}
          </button>
        </div>
      </div>
      <div className={styles.sessionsList} aria-live="polite">
        {loading ? (
          <p className={styles.sessionsMessage}>{t.loading}</p>
        ) : loadError ? (
          <p className={styles.sessionsMessage} role="alert">
            {t.loadError}
          </p>
        ) : visibleSessions.length === 0 ? (
          <p className={styles.sessionsMessage}>
            {t.noResults}
          </p>
        ) : (
          visibleSessions.map((session) => (
            <article
              key={session.id}
              role="link"
              tabIndex={0}
              onClick={() => openSessionDetails(session)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openSessionDetails(session);
                }
              }}
              className={[
                styles.sessionCard,
                session.status === "live"
                  ? styles.liveCard
                  : styles.upcomingCard,
                session.id === featuredSessionId ? styles.featuredCard : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {session.id === featuredSessionId && (
                <span className={styles.featuredTag}>
                  {session.status === "live" ? (
                    <>
                      <Radio size={12} /> {t.live}
                    </>
                  ) : (
                    <>
                      <Sparkles size={12} /> {t.next}
                    </>
                  )}
                </span>
              )}
              <div className={styles.sessionCardTop}>
                <div className={styles.sessionIdentity}>
                  <span className={styles.sessionIcon}>
                    <Presentation size={19} />
                  </span>
                  <div>
                    <div className={styles.sessionTitleLine}>
                      <h2>{session.title || session.className}</h2>
                      <span
                        className={
                          session.status === "live"
                            ? styles.liveBadge
                            : styles.upcomingBadge
                        }
                      >
                        {session.status === "live" ? (
                          <>
                            <Radio size={12} /> {t.live}
                          </>
                        ) : (
                          <>
                            <Clock3 size={12} /> {t.upcoming}
                          </>
                        )}
                      </span>
                    </div>
                    <p>
                      {session.className} · {session.classCode}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.moreButton}
                  aria-label={t.sessionOptions}
                  onClick={(event) => event.stopPropagation()}
                >
                  ⋯
                </button>
              </div>
              <div className={styles.sessionMeta}>
                <span>
                  <CalendarDays size={15} /> {weekdayLabel(session.startsAt, language)} ·{" "}
                  {formatDateTime(session.startsAt, language, t.noTime)} →{" "}
                  {session.endsAt
                    ? new Intl.DateTimeFormat("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      }).format(new Date(session.endsAt))
                    : "—"}
                </span>
                <span>
                  <Users size={15} /> {session.studentCount} {t.students}
                </span>
                <span
                  className={
                    session.status === "live" ? styles.metaHighlight : ""
                  }
                >
                  <MessageSquare size={15} /> {session.questionCount} {t.questions}
                </span>
              </div>
              <button
                type="button"
                className={styles.detailsButton}
                onClick={(event) => {
                  event.stopPropagation();
                  openSessionDetails(session);
                }}
              >
                {session.status === "live" ? (
                  <>
                    <Zap size={15} /> {t.joinNow}
                  </>
                ) : (
                  t.details
                )}
              </button>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
