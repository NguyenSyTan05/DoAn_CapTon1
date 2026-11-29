"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import axios from "axios";
import { CalendarClock, ClipboardCheck, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { useAppLanguage } from "@/lib/language";
import api from "@/services/api";
import {
  cancelAssessment,
  createAssessment,
  fetchAssessments,
  type ScheduleItem,
} from "@/services/schedule.service";
import styles from "./kiemtra.module.css";

type ClassOption = { id: string; name: string; classCode: string };

const COPY = {
  vi: {
    title: "Kiểm tra",
    subtitle: "Lên lịch bài kiểm tra và kỳ thi cho các lớp của bạn",
    add: "Thêm lịch kiểm tra",
    close: "Đóng",
    classLabel: "Lớp học",
    chooseClass: "Chọn lớp",
    type: "Loại",
    quiz: "Kiểm tra",
    exam: "Thi",
    name: "Tên bài kiểm tra",
    date: "Ngày",
    start: "Bắt đầu",
    end: "Kết thúc",
    room: "Phòng / địa điểm",
    description: "Ghi chú",
    save: "Lưu lịch",
    saving: "Đang lưu...",
    upcoming: "Sắp diễn ra",
    past: "Đã qua",
    emptyUpcoming: "Chưa có lịch kiểm tra sắp tới.",
    emptyPast: "Chưa có bài kiểm tra nào đã diễn ra.",
    cancel: "Hủy lịch",
    cancelConfirm: "Hủy lịch kiểm tra này?",
    loading: "Đang tải...",
    loadError: "Không thể tải danh sách kiểm tra. Vui lòng thử lại.",
    saveError: "Không thể lưu lịch kiểm tra.",
    cancelError: "Không thể hủy lịch kiểm tra.",
    timeError: "Giờ kết thúc phải sau giờ bắt đầu.",
    locale: "vi-VN",
  },
  en: {
    title: "Assessments",
    subtitle: "Schedule quizzes and exams for your classes",
    add: "Add assessment",
    close: "Close",
    classLabel: "Class",
    chooseClass: "Choose a class",
    type: "Type",
    quiz: "Quiz",
    exam: "Exam",
    name: "Assessment name",
    date: "Date",
    start: "Start",
    end: "End",
    room: "Room / location",
    description: "Notes",
    save: "Save",
    saving: "Saving...",
    upcoming: "Upcoming",
    past: "Past",
    emptyUpcoming: "No upcoming assessments.",
    emptyPast: "No past assessments.",
    cancel: "Cancel",
    cancelConfirm: "Cancel this assessment?",
    loading: "Loading...",
    loadError: "Could not load assessments. Please try again.",
    saveError: "Could not save the assessment.",
    cancelError: "Could not cancel the assessment.",
    timeError: "End time must be after start time.",
    locale: "en-US",
  },
} as const;

function errorMessage(error: unknown, fallback: string) {
  return axios.isAxiosError(error) && typeof error.response?.data?.message === "string"
    ? error.response.data.message
    : fallback;
}

const EMPTY_FORM = {
  classId: "",
  type: "QUIZ" as "QUIZ" | "EXAM",
  title: "",
  date: "",
  start: "",
  end: "",
  roomName: "",
  description: "",
};

export default function AssessmentsPage() {
  const language = useAppLanguage();
  const t = COPY[language];
  const [items, setItems] = useState<ScheduleItem[] | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const reload = useCallback(async () => {
    try {
      setItems(await fetchAssessments());
      setLoadFailed(false);
      setNow(Date.now());
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchAssessments()
      .then((list) => {
        if (!active) return;
        setItems(list);
        setNow(Date.now());
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    api
      .get<{ classes?: ClassOption[] }>("/auth/lecturer/classes")
      .then(({ data }) => {
        if (active) setClasses(data.classes ?? []);
      })
      .catch(() => {
        /* danh sách lớp chỉ phục vụ form; lỗi sẽ hiện khi lưu */
      });
    return () => {
      active = false;
    };
  }, []);

  const { upcoming, past } = useMemo(() => {
    const all = items ?? [];
    return {
      upcoming: all.filter((item) => new Date(item.endsAt).getTime() >= now).reverse(),
      past: all.filter((item) => new Date(item.endsAt).getTime() < now),
    };
  }, [items, now]);

  const formatRange = (item: ScheduleItem) => {
    const start = new Date(item.startsAt);
    const end = new Date(item.endsAt);
    const date = new Intl.DateTimeFormat(t.locale, {
      weekday: "long", day: "2-digit", month: "2-digit", year: "numeric",
    }).format(start);
    const time = new Intl.DateTimeFormat(t.locale, { hour: "2-digit", minute: "2-digit", hour12: false });
    return `${date} · ${time.format(start)} – ${time.format(end)}`;
  };

  const update = (key: keyof typeof EMPTY_FORM, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const startAt = new Date(`${form.date}T${form.start}`);
    const endAt = new Date(`${form.date}T${form.end}`);
    if (!(endAt > startAt)) {
      setMessage(t.timeError);
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await createAssessment({
        classId: form.classId,
        type: form.type,
        title: form.title.trim(),
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        roomName: form.roomName.trim(),
        description: form.description.trim(),
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      await reload();
    } catch (error) {
      setMessage(errorMessage(error, t.saveError));
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (item: ScheduleItem) => {
    if (!window.confirm(t.cancelConfirm)) return;
    try {
      await cancelAssessment(item.id);
      await reload();
    } catch (error) {
      setMessage(errorMessage(error, t.cancelError));
    }
  };

  const renderList = (list: ScheduleItem[], empty: string, canCancel: boolean) =>
    list.length === 0 ? (
      <p className={styles.state}>{empty}</p>
    ) : (
      <div className={styles.grid}>
        {list.map((item) => (
          <article key={item.id} className={styles.card}>
            <div className={styles.cardTop}>
              <span className={item.type === "EXAM" ? styles.badgeExam : styles.badgeQuiz}>
                {item.type === "EXAM" ? t.exam : t.quiz}
              </span>
              <span className={styles.classCode}>{item.classCode}</span>
            </div>
            <h3>{item.title}</h3>
            <p className={styles.className}>{item.className}</p>
            <p className={styles.when}>
              <CalendarClock size={14} aria-hidden="true" /> {formatRange(item)}
            </p>
            {item.roomName && <p className={styles.room}>{t.room}: {item.roomName}</p>}
            {item.description && <p className={styles.note}>{item.description}</p>}
            {canCancel && (
              <button type="button" className={styles.dangerBtn} onClick={() => void cancel(item)}>
                <Trash2 size={14} aria-hidden="true" /> {t.cancel}
              </button>
            )}
          </article>
        ))}
      </div>
    );

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleIcon} aria-hidden="true">
          <ClipboardCheck size={22} />
        </div>
        <div className={styles.titleText}>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        <button type="button" className={styles.primaryBtn} onClick={() => setShowForm((open) => !open)}>
          <Plus size={16} aria-hidden="true" /> {showForm ? t.close : t.add}
        </button>
      </header>

      {message && <p className={styles.error} role="alert">{message}</p>}

      {showForm && (
        <form className={styles.form} onSubmit={submit}>
          <label>
            {t.classLabel}
            <select required value={form.classId} onChange={(e) => update("classId", e.target.value)}>
              <option value="">{t.chooseClass}</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>{cls.name} ({cls.classCode})</option>
              ))}
            </select>
          </label>
          <label>
            {t.type}
            <select value={form.type} onChange={(e) => update("type", e.target.value)}>
              <option value="QUIZ">{t.quiz}</option>
              <option value="EXAM">{t.exam}</option>
            </select>
          </label>
          <label className={styles.wide}>
            {t.name}
            <input required maxLength={200} value={form.title} onChange={(e) => update("title", e.target.value)} />
          </label>
          <label>
            {t.date}
            <input required type="date" value={form.date} onChange={(e) => update("date", e.target.value)} />
          </label>
          <label>
            {t.start}
            <input required type="time" value={form.start} onChange={(e) => update("start", e.target.value)} />
          </label>
          <label>
            {t.end}
            <input required type="time" value={form.end} onChange={(e) => update("end", e.target.value)} />
          </label>
          <label>
            {t.room}
            <input maxLength={100} value={form.roomName} onChange={(e) => update("roomName", e.target.value)} />
          </label>
          <label className={styles.wide}>
            {t.description}
            <textarea rows={2} value={form.description} onChange={(e) => update("description", e.target.value)} />
          </label>
          <div className={`${styles.wide} ${styles.formActions}`}>
            <button type="submit" className={styles.primaryBtn} disabled={saving}>
              {saving ? t.saving : t.save}
            </button>
          </div>
        </form>
      )}

      {items === null && !loadFailed ? (
        <p className={styles.state} role="status">
          <LoaderCircle className={styles.spinner} size={18} /> {t.loading}
        </p>
      ) : loadFailed && items === null ? (
        <p className={styles.error} role="alert">{t.loadError}</p>
      ) : (
        <>
          <h2 className={styles.sectionTitle}>{t.upcoming}</h2>
          {renderList(upcoming, t.emptyUpcoming, true)}
          <h2 className={styles.sectionTitle}>{t.past}</h2>
          {renderList(past, t.emptyPast, false)}
        </>
      )}
    </section>
  );
}
