"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { isAxiosError } from "axios";
import { useNavigate } from "@/lib/router-compat";
import { classJoinCode, extractClassJoinCode } from "@/lib/class-join";
import {
  ArrowUpRight,
  BookOpen,
  CameraIcon,
  Hash,
  QrCode,
  X,
} from "lucide-react";
import authService from "../../services/auth.service";
import api from "../../services/api";
import studentService from "../../services/student.service";
import styles from "./home.module.css";
import StudentDashboard from "./StudentDashboard";
import StudentClasses, { type StudentClass } from "./StudentClasses";
import ClassQrScanner from "./ClassQrScanner";
import dashboardStyles from "./studentDashboard.module.css";

type JoinScreen = "none" | "scanQr" | "enterCode";

const formatDateTime = (iso: string | null, language: "vi" | "en") =>
  iso
    ? new Date(iso).toLocaleString(language === "vi" ? "vi-VN" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "";

const waitingText = (
  s: { startTime: string | null; endTime: string | null },
  language: "vi" | "en",
) => {
  if (!s.startTime) {
    return language === "vi"
      ? "Đã lên lịch · chờ giảng viên bắt đầu"
      : "Scheduled · waiting for lecturer";
  }
  const now = Date.now();
  const start = new Date(s.startTime).getTime();
  const end = s.endTime ? new Date(s.endTime).getTime() : Infinity;
  const range = `${formatDateTime(s.startTime, language)}${
    s.endTime ? ` – ${formatDateTime(s.endTime, language)}` : ""
  }`;
  if (now >= start && now <= end) {
    return language === "vi"
      ? `Đã đến giờ (${range}) · chờ giảng viên bắt đầu`
      : `Due now (${range}) · waiting for lecturer`;
  }
  return language === "vi" ? `Buổi tới: ${range}` : `Next session: ${range}`;
};

export default function StudentHome({
  showMyClasses = false,
  showSchedulePage = false,
  showKeywords = false,
  materialFilter,
  initialClassId,
}: {
  showMyClasses?: boolean;
  showSchedulePage?: boolean;
  showKeywords?: boolean;
  initialClassId?: string;
  materialFilter?: { classId?: string; sessionId?: string };
}) {
  const navigate = useNavigate();

  const user = authService.getCurrentUser();
  const studentName: string = user?.full_name || "";

  const [initialJoinCode] = useState(() =>
    typeof window === "undefined" ? null : classJoinCode(window.location.search),
  );
  const [activeTab, setActiveTab] = useState<"ongoing" | "upcoming">("ongoing");
  const [joinScreen, setJoinScreen] = useState<JoinScreen>(initialJoinCode ? "enterCode" : "none");
  const [classCodeInput, setClassCodeInput] = useState(initialJoinCode ?? "");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);
  const [classes, setClasses] = useState<StudentClass[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState("");
  const [classesNotice, setClassesNotice] = useState("");
  const [membershipVersion, setMembershipVersion] = useState(0);

  const isHomeOverview =
    !showMyClasses && !showSchedulePage && !showKeywords && !materialFilter;

  const loadClasses = useCallback(async (signal: AbortSignal) => {
    try {
      const current = await studentService.getMyClasses(signal);
      if (!signal.aborted) {
        setClasses(current);
        setClassesError("");
        // Tự chọn tab có lớp nếu tab Đang diễn ra đang trống
        if (
          current.length > 0 &&
          !current.some((c: StudentClass) => Boolean(c.liveSession))
        ) {
          setActiveTab("upcoming");
        }
      }
    } catch {
      if (!signal.aborted) setClassesError("Không tải được danh sách lớp. Vui lòng thử lại.");
    } finally {
      if (!signal.aborted) setClassesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialJoinCode) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("join");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [initialJoinCode]);

  useEffect(() => {
    if (!showMyClasses && !isHomeOverview) return;
    const controller = new AbortController();
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        await loadClasses(controller.signal);
      } finally {
        loading = false;
      }
    };
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 10_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isHomeOverview, loadClasses, showMyClasses, membershipVersion]);

  const submitJoinCode = useCallback(
    async (rawInput: string) => {
      const code = extractClassJoinCode(rawInput) ?? rawInput.trim();
      if (!code || joining) return;
      setJoining(true);
      setJoinError("");
      try {
        const result = await studentService.joinClassByCode(code);
        setClassCodeInput("");
        setJoinScreen("none");
        setClassesNotice(result.class?.name ?? code);
        setMembershipVersion((version) => version + 1);
        if (result.session?.id) {
          navigate(`/room?session=${encodeURIComponent(result.session.id)}`);
          return;
        }
        setActiveTab("upcoming");
      } catch (error: unknown) {
        const response = isAxiosError<{ message?: string }>(error) ? error.response : undefined;
        setJoinError(response?.data?.message || "Không thể tham gia lớp. Vui lòng thử lại.");
      } finally {
        setJoining(false);
      }
    },
    [joining, navigate],
  );

  const handleJoinByCode = async () => {
    await submitJoinCode(classCodeInput);
  };

  const handleLogout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      /* ignore */
    }
    authService.logout();
    navigate("/login", { replace: true });
  };

  const closeJoin = () => {
    setJoinError("");
    setJoinScreen("none");
  };

  const fillScannedCode = useCallback(
    (raw: string) => {
      const code = extractClassJoinCode(raw);
      if (!code) return false;
      setClassCodeInput(code.toUpperCase());
      setJoinError("");
      setJoinScreen("enterCode");
      void submitJoinCode(code);
      return true;
    },
    [submitJoinCode],
  );

  const joinDialog = useRef<HTMLDialogElement>(null);
  const joinMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      const menu = joinMenu.current;
      if (menu?.open && !event.composedPath().includes(menu)) menu.open = false;
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      const menu = joinMenu.current;
      if (event.key !== "Escape" || !menu?.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, []);

  const openJoin = (screen: "enterCode" | "scanQr") => {
    if (joinMenu.current) joinMenu.current.open = false;
    setJoinError("");
    setJoinScreen(screen);
  };

  useEffect(() => {
    const dialog = joinDialog.current;
    if (!dialog) return;
    if (joinScreen !== "none" && !dialog.open) dialog.showModal();
    if (joinScreen === "none" && dialog.open) dialog.close();
  }, [joinScreen]);

  const ongoingClasses = classes.filter((c) => Boolean(c.liveSession));
  const upcomingClasses = classes.filter((c) => !c.liveSession);

  return (
    <StudentDashboard
      key={user?.email ?? studentName}
      account={user?.email ?? studentName}
      showMyClasses={showMyClasses}
      showSchedulePage={showSchedulePage}
      showKeywords={showKeywords}
      materialFilter={materialFilter}
      onLogout={handleLogout}
      joinNotice={classesNotice}
      membershipVersion={membershipVersion}
      joinActions={(language) => (
        <>
          <details ref={joinMenu}>
            <summary>
              <QrCode size={15} aria-hidden="true" />
              {language === "vi" ? "Nhập mã / Quét QR" : "Enter code / Scan QR"}
            </summary>
            <div>
              <button type="button" onClick={() => openJoin("enterCode")}>
                <Hash size={16} />
                {language === "vi" ? "Nhập mã lớp" : "Enter class code"}
              </button>
              <button type="button" onClick={() => openJoin("scanQr")}>
                <CameraIcon size={16} />
                {language === "vi" ? "Quét mã QR" : "Scan QR code"}
              </button>
            </div>
          </details>
          <dialog
            ref={joinDialog}
            className={dashboardStyles.joinDialog}
            onClose={closeJoin}
            aria-labelledby="join-dialog-title"
          >
            <button
              type="button"
              className={dashboardStyles.joinDialogClose}
              onClick={closeJoin}
              aria-label={language === "vi" ? "Đóng" : "Close"}
            >
              <X size={20} />
            </button>
            {joinScreen === "scanQr" ? (
              <>
                <h2 id="join-dialog-title">
                  {language === "vi" ? "Quét mã QR" : "Scan QR code"}
                </h2>
                <ClassQrScanner language={language} onCode={fillScannedCode} />
                <div className={dashboardStyles.qrFooter}>
                  <button type="button" onClick={() => setJoinScreen("enterCode")}>
                    <Hash size={16} aria-hidden="true" />
                    {language === "vi" ? "Nhập mã lớp" : "Enter class code"}
                  </button>
                </div>
              </>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleJoinByCode();
                }}
              >
                <h2 id="join-dialog-title">
                  {language === "vi" ? "Nhập mã lớp" : "Enter class code"}
                </h2>
                <p>
                  {language === "vi"
                    ? "Dùng mã tham gia do giảng viên cung cấp hoặc dán liên kết tham gia."
                    : "Use the join code provided by your lecturer or paste the join link."}
                </p>
                <label className={styles.selectField}>
                  <Hash size={16} aria-hidden="true" />
                  <input
                    className={styles.selectFieldInput}
                    maxLength={240}
                    value={classCodeInput}
                    placeholder={
                      language === "vi"
                        ? "VD: CS101-12741D33 hoặc dán link tham gia"
                        : "e.g. CS101-12741D33 or paste join link"
                    }
                    aria-label={language === "vi" ? "Mã lớp" : "Class code"}
                    onChange={(event) => {
                      const raw = event.target.value;
                      const extracted = /^https?:\/\//i.test(raw.trim())
                        ? extractClassJoinCode(raw)
                        : null;
                      setClassCodeInput(extracted ? extracted.toUpperCase() : raw.toUpperCase());
                      setJoinError("");
                    }}
                  />
                </label>
                {joinError && (
                  <p className={styles.errorText} role="alert">
                    {language === "vi"
                      ? joinError
                      : "Could not join the class. Check the code and try again."}
                  </p>
                )}
                <div className={styles.modalActions}>
                  <button type="button" className={styles.cancelBtn} onClick={closeJoin}>
                    {language === "vi" ? "Hủy" : "Cancel"}
                  </button>
                  <button
                    type="submit"
                    className={styles.joinBtn}
                    disabled={!classCodeInput.trim() || joining}
                  >
                    {joining
                      ? language === "vi"
                        ? "Đang tham gia…"
                        : "Joining…"
                      : language === "vi"
                        ? "Tham gia"
                        : "Join"}
                  </button>
                </div>
              </form>
            )}
          </dialog>
        </>
      )}
      homeQuickEntry={(query, language) => {
        const t = (vi: string, en: string) => (language === "vi" ? vi : en);
        const q = query.trim().toLowerCase();
        const sourceList = activeTab === "ongoing" ? ongoingClasses : upcomingClasses;
        const visible = q
          ? sourceList.filter((c) =>
              `${c.code} ${c.name} ${c.lecturerName} ${c.courseName ?? ""}`
                .toLowerCase()
                .includes(q),
            )
          : sourceList;

        return (
          <div className="mb-6">
            {studentName && (
              <p className="mb-3 text-sm text-slate-600">
                {t(`Xin chào, ${studentName}! Chọn cách tham gia hoặc vào nhanh lớp học của bạn bên dưới.`, `Welcome, ${studentName}! Scan a QR code, enter a class code, or jump straight into your classes below.`)}
              </p>
            )}

            {/* 2 thẻ lớn Quét mã QR + Nhập mã lớp chuẩn mẫu cũ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
              <button
                type="button"
                onClick={() => openJoin("scanQr")}
                className="flex flex-col items-center justify-center text-center gap-2 p-6 rounded-2xl bg-[#2563eb] hover:bg-blue-700 text-white border border-blue-600 shadow-sm transition-colors cursor-pointer"
              >
                <span className="size-12 rounded-xl bg-white/20 flex items-center justify-center mb-1">
                  <CameraIcon size={24} />
                </span>
                <span className="font-bold text-lg">{t("Quét mã QR", "Scan QR code")}</span>
                <span className="text-sm text-white/85">
                  {t("Dùng camera hoặc chọn ảnh QR để vào lớp", "Use camera or upload QR image")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => openJoin("enterCode")}
                className="flex flex-col items-center justify-center text-center gap-2 p-6 rounded-2xl bg-[#eef3fb] hover:bg-[#e2ecfc] text-[#172033] border border-[#2563eb] shadow-sm transition-colors cursor-pointer"
              >
                <span className="size-12 rounded-xl bg-[#dbeafe] text-[#2563eb] flex items-center justify-center mb-1">
                  <Hash size={24} />
                </span>
                <span className="font-bold text-lg">{t("Nhập mã lớp", "Enter class code")}</span>
                <span className="text-sm text-[#62708a]">
                  {t("Nhập mã lớp do giảng viên cung cấp", "Enter the code shared by your lecturer")}
                </span>
              </button>
            </div>

            {/* Khung Các lớp học của tôi chuẩn mẫu cũ */}
            <section className="rounded-2xl border border-[#dbe3ef] bg-[#f8fafc] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-lg font-bold text-[#172033] flex items-center gap-2">
                  <BookOpen size={19} className="text-[#2563eb]" />
                  <span>{t("Các lớp học của tôi", "My classes")} ({classes.length})</span>
                </h2>
                <Link
                  href="/sinhvien/my-class"
                  className="text-sm font-semibold text-[#2563eb] hover:underline"
                >
                  {t("Xem chi tiết tất cả lớp →", "View all classes →")}
                </Link>
              </div>

              <div className="flex gap-2 mb-4">
                <button
                  type="button"
                  onClick={() => setActiveTab("ongoing")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "ongoing"
                      ? "bg-[#2563eb] text-white"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                  }`}
                >
                  {t("Đang diễn ra", "Live now")} ({ongoingClasses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("upcoming")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "upcoming"
                      ? "bg-[#2563eb] text-white"
                      : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                  }`}
                >
                  {t("Sắp tới / Đã tham gia", "Upcoming / Enrolled")} ({upcomingClasses.length})
                </button>
              </div>

              {classesNotice && (
                <p
                  role="status"
                  className="mb-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800"
                >
                  ✓ {t("Đã tham gia lớp", "Joined class")}: {classesNotice}
                </p>
              )}

              {classesError && (
                <p role="alert" className="mb-3 text-xs font-medium text-red-600">
                  {classesError}
                </p>
              )}

              {classesLoading ? (
                <p className="py-5 text-center text-sm text-slate-500">
                  {t("Đang tải danh sách lớp...", "Loading classes...")}
                </p>
              ) : visible.length === 0 ? (
                <p className="py-5 text-center text-sm text-slate-500">
                  {classes.length === 0
                    ? t(
                        "Bạn chưa tham gia lớp nào. Hãy quét mã QR hoặc nhập mã lớp ở trên.",
                        "You haven't joined any classes yet. Scan a QR code or enter a code above.",
                      )
                    : t("Không có lớp nào ở mục này.", "No classes in this tab.")}
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {visible.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-white border border-slate-200 shadow-xs hover:border-blue-300 transition-colors"
                    >
                      <span className="size-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-lg shrink-0">
                        📘
                      </span>
                      <div className="flex-1 min-w-[180px]">
                        <div className="font-bold text-sm text-[#172033]">
                          {c.code} — {c.name}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          GV: {c.lecturerName}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {c.liveSession
                            ? `${t("Đang học", "Live")}: ${c.liveSession.title}`
                            : c.nextSession
                              ? waitingText(c.nextSession, language)
                              : t("Chưa có buổi học sắp diễn ra", "No upcoming session scheduled")}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 ml-auto">
                        {c.liveSession ? (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/room?session=${encodeURIComponent(c.liveSession!.id)}`)
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors"
                          >
                            <span>{t("Vào lớp", "Enter room")}</span>
                            <ArrowUpRight size={14} />
                          </button>
                        ) : c.nextSession ? (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/room?session=${encodeURIComponent(c.nextSession!.id)}`)
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors"
                          >
                            <span>{t("Vào phòng chờ", "Waiting room")}</span>
                            <ArrowUpRight size={14} />
                          </button>
                        ) : (
                          <Link
                            href={`/sinhvien/materials?classId=${encodeURIComponent(c.id)}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2 text-xs font-semibold transition-colors"
                          >
                            <span>{t("Tài liệu", "Materials")}</span>
                          </Link>
                        )}

                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                            c.liveSession
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-blue-50 text-blue-700"
                          }`}
                        >
                          {c.liveSession
                            ? t("Đang diễn ra", "Live")
                            : t("Đã tham gia", "Enrolled")}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        );
      }}
    >
      {(query, language, openDetails) => (
        <StudentClasses
          key={initialClassId}
          initialClassId={initialClassId}
          classes={classes}
          loading={classesLoading}
          error={Boolean(classesError)}
          query={query}
          language={language}
          onDetails={openDetails}
          membershipVersion={membershipVersion}
          onRetry={() => setMembershipVersion((version) => version + 1)}
        />
      )}
    </StudentDashboard>
  );
}
