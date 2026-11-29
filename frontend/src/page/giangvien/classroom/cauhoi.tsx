"use client";

import axios from "axios";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CircleHelp,
  ImagePlus,
  Loader2,
  Mic,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "@/lib/router-compat";
import { useAppLanguage } from "@/lib/language";
import api from "../../../services/api";
import styles from "./cauhoi.module.css";

type QuestionType =
  | "POLL"
  | "MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "SHORT_ANSWER"
  | "ORDERING"
  | "MATCHING";
type Option = {
  id?: string;
  text: string;
  isCorrect: boolean;
  imageDataUrl: string | null;
  imageName: string | null;
  hasImage?: boolean;
};
type Pair = { left: string; right: string };
type SavedQuestion = {
  id: string;
  question: string;
  questionType: QuestionType;
  payload: { pairs?: Pair[]; correctOrder?: string[] };
  options: Option[];
  createdAt: string;
};
type SessionInfo = {
  title: string;
  className: string;
  status: "upcoming" | "live" | "ended";
};

const TYPES: { id: QuestionType; name: string; description: string }[] = [
  { id: "POLL", name: "Hỏi nhanh", description: "Khảo sát ngắn, không cần đáp án đúng." },
  { id: "MULTIPLE_CHOICE", name: "Chọn đáp án", description: "Chọn một đáp án đúng; có thể dùng ảnh." },
  { id: "TRUE_FALSE", name: "Đúng / Sai", description: "Chọn đúng hoặc sai." },
  { id: "ORDERING", name: "Sắp xếp", description: "Sắp các mục theo thứ tự đúng." },
  { id: "MATCHING", name: "Nối đôi", description: "Ghép các mục ở hai cột." },
  { id: "SHORT_ANSWER", name: "Trả lời ngắn", description: "Sinh viên nhập câu trả lời." },
];
const TYPE_NAMES_EN: Record<QuestionType, string> = {
  POLL: "Poll",
  MULTIPLE_CHOICE: "Multiple choice",
  TRUE_FALSE: "True / False",
  SHORT_ANSWER: "Short answer",
  ORDERING: "Ordering",
  MATCHING: "Matching",
};
const TYPE_DESCRIPTIONS_EN: Record<QuestionType, string> = {
  POLL: "A short poll with no correct answer.",
  MULTIPLE_CHOICE: "Choose one correct answer; images are supported.",
  TRUE_FALSE: "Choose true or false.",
  SHORT_ANSWER: "Students enter a short response.",
  ORDERING: "Arrange the items in the correct order.",
  MATCHING: "Match items from the two columns.",
};
const emptyOption = (text = ""): Option => ({
  text,
  isCorrect: false,
  imageDataUrl: null,
  imageName: null,
});
const errorText = (error: unknown, fallback: string) => {
  if (!axios.isAxiosError<{ message?: string; msg?: string }>(error)) {
    return error instanceof Error ? error.message : fallback;
  }
  return (
    error.response?.data?.message ||
    error.response?.data?.msg ||
    fallback
  );
};
const fileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Không thể đọc file ảnh."));
    reader.onerror = () => reject(new Error("Không thể đọc file ảnh."));
    reader.readAsDataURL(file);
  });

export default function LecturerQuestionPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const language = useAppLanguage();
  const copy = useCallback(
    (vi: string, en: string) => language === "en" ? en : vi,
    [language],
  );
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [savedQuestions, setSavedQuestions] = useState<SavedQuestion[]>([]);
  const [questionType, setQuestionType] = useState<QuestionType>("POLL");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<Option[]>([emptyOption(), emptyOption()]);
  const [pairs, setPairs] = useState<Pair[]>([
    { left: "", right: "" },
    { left: "", right: "" },
  ]);
  const [loading, setLoading] = useState(Boolean(sessionId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [micMessage, setMicMessage] = useState(false);
  const [dismissedMissingSession, setDismissedMissingSession] = useState(false);

  const loadData = useCallback(async () => {
    if (!sessionId) return;
    try {
      const [sessionResponse, questionsResponse] = await Promise.all([
        api.get<{ session: SessionInfo }>(
          `/auth/lecturer/sessions/${encodeURIComponent(sessionId)}`,
        ),
        api.get<{ questions: SavedQuestion[] }>(
          `/auth/lecturer/sessions/${encodeURIComponent(sessionId)}/quick-questions`,
        ),
      ]);
      setSession(sessionResponse.data.session);
      setSavedQuestions(questionsResponse.data.questions);
      setError("");
    } catch (loadError: unknown) {
      setError(errorText(loadError, copy("Không thể tải câu hỏi.", "Could not load questions.")));
    } finally {
      setLoading(false);
    }
  }, [copy, sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const timer = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(timer);
  }, [loadData, sessionId]);

  const selectType = (type: QuestionType) => {
    setQuestionType(type);
    setError("");
    setOptions(
      type === "TRUE_FALSE"
        ? [
            { ...emptyOption("Đúng"), isCorrect: true },
            emptyOption("Sai"),
          ]
        : [emptyOption(), emptyOption()],
    );
    if (type === "MATCHING") {
      setPairs([
        { left: "", right: "" },
        { left: "", right: "" },
      ]);
    }
  };

  const editOption = (index: number, patch: Partial<Option>) =>
    setOptions((current) =>
      current.map((option, i) => (i === index ? { ...option, ...patch } : option)),
    );

  const handleImage = async (index: number, file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(copy("Ảnh lựa chọn chỉ hỗ trợ JPG, PNG hoặc WebP.", "Choice images must be JPG, PNG, or WebP."));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError(copy("Dung lượng mỗi ảnh tối đa 2 MB.", "Each image must be no larger than 2 MB."));
      return;
    }
    try {
      editOption(index, {
        imageDataUrl: await fileAsDataUrl(file),
        imageName: file.name,
      });
      setError("");
    } catch (readError: unknown) {
      setError(errorText(readError, copy("Không thể đọc file ảnh.", "Could not read the image file.")));
    }
  };

  const submitQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sessionId) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await api.post(
        `/auth/lecturer/sessions/${encodeURIComponent(sessionId)}/quick-questions`,
        {
          question,
          questionType,
          options:
            questionType === "SHORT_ANSWER"
              ? []
              : options.map((option) => ({ ...option, text: option.text.trim() })),
          pairs:
            questionType === "MATCHING"
              ? pairs.map((pair) => ({
                  left: pair.left.trim(),
                  right: pair.right.trim(),
                }))
              : undefined,
        },
      );
      setQuestion("");
      setSuccess(copy("Đã thêm câu hỏi vào buổi học.", "Question added to the session."));
      await loadData();
    } catch (saveError: unknown) {
      setError(errorText(saveError, copy("Không thể thêm câu hỏi.", "Could not add the question.")));
    } finally {
      setSaving(false);
    }
  };

  const typeName = (type: QuestionType) =>
    language === "en"
      ? TYPE_NAMES_EN[type]
      : TYPES.find((item) => item.id === type)?.name || type;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.backButton}
          onClick={() =>
            navigate(`/giangvien/classroom/${encodeURIComponent(sessionId || "")}/offline`)
          }
        >
          <ArrowLeft size={17} /> {copy("Quay lại phòng học", "Back to classroom")}
        </button>
        <div className={styles.headerText}>
          <span className={styles.eyebrow}>{copy("TƯƠNG TÁC TRONG BUỔI HỌC", "SESSION INTERACTION")}</span>
          <h1>{copy("Tạo câu hỏi nhanh", "Create a quick question")}</h1>
          <p>
            {session?.className || copy("Lớp học", "Class")}
            {session?.title ? ` · ${session.title}` : ""}
          </p>
        </div>
        {session && (
          <span className={styles.status}>
            {session.status === "live"
              ? copy("Đang diễn ra", "Live")
              : session.status === "upcoming"
                ? copy("Sắp diễn ra", "Upcoming")
                : copy("Đã kết thúc", "Ended")}
          </span>
        )}
      </header>

      {(error || (!sessionId && !dismissedMissingSession)) && (
        <div className={styles.errorBanner} role="alert">
          {error || copy("Không có mã phiên học trong địa chỉ trang.", "No session ID was provided in the page address.")}
          <button
            type="button"
            onClick={() => {
              setError("");
              setDismissedMissingSession(true);
            }}
            aria-label={copy("Đóng", "Close")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {success && <div className={styles.successBanner} role="status">{success}</div>}

      <div className={styles.layout}>
        <section className={styles.builder}>
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>{copy("BƯỚC 1", "STEP 1")}</span><h2>{copy("Chọn dạng câu hỏi", "Choose a question type")}</h2></div>
          </div>
          <div className={styles.typeGrid}>
            {TYPES.map((type) => (
              <button
                type="button"
                key={type.id}
                className={`${styles.typeCard} ${type.id === questionType ? styles.typeActive : ""}`}
                onClick={() => selectType(type.id)}
              >
                <strong>{language === "en" ? TYPE_NAMES_EN[type.id] : type.name}</strong>
                <span>{language === "en" ? TYPE_DESCRIPTIONS_EN[type.id] : type.description}</span>
              </button>
            ))}
          </div>

          <form onSubmit={(event) => void submitQuestion(event)}>
            <div className={styles.questionLabel}>
              <label className={styles.fieldLabel} htmlFor="question-text">{copy("Nội dung câu hỏi", "Question")}</label>
              <button type="button" className={styles.micButton} onClick={() => setMicMessage(true)}>
                <Mic size={16} /> {copy("Nói câu hỏi", "Speak question")}
              </button>
            </div>
            <textarea
              id="question-text"
              className={styles.questionInput}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={copy("Nhập câu hỏi ngắn gọn...", "Enter a concise question...")}
              maxLength={500}
              rows={3}
              required
            />
            {micMessage && (
              <p className={styles.helperNotice} role="status">
                {copy("Mic sẽ được tích hợp sau; hiện tại trang chưa thu âm.", "Microphone input will be added later; this page does not currently record audio.")}
              </p>
            )}

            {questionType === "MATCHING" ? (
              <section className={styles.answers}>
                <div className={styles.answersHeading}>
                  <div><span className={styles.eyebrow}>{copy("BƯỚC 2", "STEP 2")}</span><h3>{copy("Các cặp cần nối", "Pairs to match")}</h3></div>
                  {pairs.length < 8 && (
                    <button
                      type="button"
                      className={styles.addButton}
                      onClick={() => setPairs((items) => [...items, { left: "", right: "" }])}
                    >
                      <Plus size={16} /> {copy("Thêm cặp", "Add pair")}
                    </button>
                  )}
                </div>
                <div className={styles.pairLabels}><span>{copy("Cột A", "Column A")}</span><span>{copy("Cột B", "Column B")}</span></div>
                {pairs.map((pair, index) => (
                  <div className={styles.pairRow} key={index}>
                    <span className={styles.indexBadge}>{index + 1}</span>
                    <input
                      value={pair.left}
                      onChange={(event) => setPairs((items) => items.map((item, i) =>
                        i === index ? { ...item, left: event.target.value } : item))}
                      placeholder={`${copy("Mục", "Item")} ${index + 1}`}
                      maxLength={200}
                      required
                    />
                    <span className={styles.matchMark}>↔</span>
                    <input
                      value={pair.right}
                      onChange={(event) => setPairs((items) => items.map((item, i) =>
                        i === index ? { ...item, right: event.target.value } : item))}
                      placeholder={copy("Nối với...", "Match with...")}
                      maxLength={200}
                      required
                    />
                    {pairs.length > 2 && (
                      <button
                        type="button"
                        className={styles.iconButton}
                        onClick={() => setPairs((items) => items.filter((_, i) => i !== index))}
                        aria-label={`${copy("Xóa cặp", "Remove pair")} ${index + 1}`}
                      ><Trash2 size={16} /></button>
                    )}
                  </div>
                ))}
                <p className={styles.helperText}>{copy("Các cặp được lưu làm đáp án đúng.", "Pairs are saved as the correct answers.")}</p>
              </section>
            ) : questionType === "SHORT_ANSWER" ? (
              <p className={styles.shortHint}>{copy("Sinh viên nhập câu trả lời ngắn; không cần thêm lựa chọn.", "Students enter a short response; no choices are needed.")}</p>
            ) : (
              <section className={styles.answers}>
                <div className={styles.answersHeading}>
                  <div>
                    <span className={styles.eyebrow}>{copy("BƯỚC 2", "STEP 2")}</span>
                    <h3>{questionType === "ORDERING" ? copy("Thứ tự đúng", "Correct order") : copy("Lựa chọn trả lời", "Answer choices")}</h3>
                  </div>
                  {questionType !== "TRUE_FALSE" && options.length < 8 && (
                    <button
                      type="button"
                      className={styles.addButton}
                      onClick={() => setOptions((items) => [...items, emptyOption()])}
                    ><Plus size={16} /> {copy("Thêm lựa chọn", "Add choice")}</button>
                  )}
                </div>
                {questionType === "POLL" && <p className={styles.helperText}>{copy("Câu hỏi khảo sát không có đáp án đúng.", "Polls do not have a correct answer.")}</p>}
                {questionType === "ORDERING" && <p className={styles.helperText}>{copy("Sắp xếp mục theo đáp án đúng bằng các nút mũi tên.", "Use the arrow buttons to arrange items in the correct order.")}</p>}
                {options.map((option, index) => (
                  <div className={styles.optionRow} key={index}>
                    {questionType === "ORDERING" ? (
                      <span className={styles.indexBadge}>{index + 1}</span>
                    ) : questionType === "POLL" ? (
                      <span className={styles.choiceBadge}>{String.fromCharCode(65 + index)}</span>
                    ) : (
                      <input
                        type="radio"
                        className={styles.correctRadio}
                        name="correct-answer"
                        checked={option.isCorrect}
                        onChange={() =>
                          setOptions((items) =>
                            items.map((item, i) => ({
                              ...item,
                              isCorrect: i === index,
                            })),
                          )
                        }
                        aria-label={`${copy("Đáp án đúng", "Correct answer")} ${index + 1}`}
                      />
                    )}
                    {questionType === "TRUE_FALSE" ? (
                      <span className={styles.fixedChoice}>
                        {option.text === "Đúng" ? copy("Đúng", "True") : copy("Sai", "False")}
                      </span>
                    ) : (
                      <input
                        className={styles.optionInput}
                        value={option.text}
                        onChange={(event) => setOptions((items) => items.map((item, i) =>
                          i === index ? { ...item, text: event.target.value } : item))}
                        placeholder={questionType === "ORDERING" ? `${copy("Mục", "Item")} ${index + 1}` : `${copy("Lựa chọn", "Choice")} ${index + 1}`}
                        maxLength={200}
                        required={!option.imageDataUrl}
                      />
                    )}
                    {questionType === "MULTIPLE_CHOICE" && (
                      <label className={styles.imageButton}>
                        <ImagePlus size={16} /><span>{option.imageName ? copy("Đổi ảnh", "Change image") : copy("Thêm ảnh", "Add image")}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            void handleImage(index, file);
                          }}
                        />
                      </label>
                    )}
                    {questionType === "ORDERING" && (
                      <div className={styles.orderButtons}>
                        <button type="button" disabled={index === 0} onClick={() => setOptions((items) => {
                          const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next;
                        })} aria-label="Di chuyển lên"><ArrowUp size={15} /></button>
                        <button type="button" disabled={index === options.length - 1} onClick={() => setOptions((items) => {
                          const next = [...items]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next;
                        })} aria-label="Di chuyển xuống"><ArrowDown size={15} /></button>
                      </div>
                    )}
                    {questionType !== "TRUE_FALSE" && questionType !== "ORDERING" && options.length > 2 && (
                      <button type="button" className={styles.iconButton} onClick={() =>
                        setOptions((items) => items.filter((_, i) => i !== index))}
                        aria-label={`Xóa lựa chọn ${index + 1}`}><Trash2 size={16} /></button>
                    )}
                    {option.imageDataUrl && (
                      <span className={styles.imagePreview}>
                        <img src={option.imageDataUrl} alt={option.imageName || "Ảnh lựa chọn"} />
                        <button type="button" onClick={() => editOption(index, {
                          imageDataUrl: null, imageName: null,
                        })} aria-label={copy("Xóa ảnh", "Remove image")}><X size={14} /></button>
                      </span>
                    )}
                  </div>
                ))}
                {questionType === "MULTIPLE_CHOICE" && (
                  <p className={styles.helperText}>{copy("Chọn nút tròn để đánh dấu đáp án đúng. Sinh viên có thể chọn hình ảnh làm đáp án. Mỗi ảnh tối đa 2 MB.", "Select the radio button to mark the correct answer. Students can answer with images. Maximum image size: 2 MB.")}</p>
                )}
                {questionType === "TRUE_FALSE" && <p className={styles.helperText}>{copy("Chọn nút tròn cạnh Đúng hoặc Sai làm đáp án.", "Select the radio button next to True or False as the answer.")}</p>}
              </section>
            )}

            <div className={styles.formFooter}>
              <button type="button" className={styles.cancelButton} onClick={() =>
                navigate(`/giangvien/classroom/${encodeURIComponent(sessionId || "")}/offline`)}>
                {copy("Hủy", "Cancel")}
              </button>
              <button type="submit" className={styles.submitButton}
                disabled={saving || loading || session?.status !== "live"}>
                {saving ? <Loader2 size={17} className={styles.spinner} /> : <Save size={17} />}
                {saving ? copy("Đang lưu...", "Saving...") : copy("Thêm câu hỏi vào buổi học", "Add question to session")}
              </button>
            </div>
            {session && session.status !== "live" && (
              <p className={styles.helperNotice}>{copy("Chỉ có thể thêm câu hỏi khi buổi học đang diễn ra.", "Questions can only be added while the session is live.")}</p>
            )}
          </form>
        </section>

        <aside className={styles.savedCard}>
          <div className={styles.sectionHeading}>
            <div><span className={styles.eyebrow}>{copy("BUỔI HỌC NÀY", "THIS SESSION")}</span><h2>{copy("Câu hỏi đã tạo", "Created questions")}</h2></div>
            <span className={styles.countBadge}>{savedQuestions.length}</span>
          </div>
          {loading ? (
            <p className={styles.helperText}>{copy("Đang tải câu hỏi...", "Loading questions...")}</p>
          ) : savedQuestions.length ? (
            <div className={styles.savedList}>
              {savedQuestions.map((item) => (
                <article className={styles.savedQuestion} key={item.id}>
                  <div className={styles.savedMeta}>
                    <span>{typeName(item.questionType)}</span>
                    <span>{new Intl.DateTimeFormat("vi-VN", {
                      hour: "2-digit", minute: "2-digit",
                    }).format(new Date(item.createdAt))}</span>
                  </div>
                  <strong>{item.question}</strong>
                  {item.questionType === "MATCHING" ? (
                    <small>{item.payload.pairs?.length || 0} {copy("cặp nối", "matching pairs")}</small>
                  ) : item.options.length ? (
                    <div className={styles.savedOptions}>
                      {item.options.map((option, index) => (
                        <span key={option.id || index}>
                          {option.hasImage && (
                            <span className={styles.savedImageTag}>
                              <ImagePlus size={13} />
                              {option.imageName || copy("Ảnh đáp án", "Answer image")}
                            </span>
                          )}
                          {option.text}{option.isCorrect && <Check size={13} className={styles.correctIcon} />}
                        </span>
                      ))}
                    </div>
                  ) : <small>{copy("Câu trả lời ngắn", "Short answer")}</small>}
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.emptyState}><CircleHelp size={25} /><span>{copy("Chưa có câu hỏi nào.", "No questions yet.")}</span></div>
          )}
          <button className={styles.returnButton} type="button" onClick={() =>
            navigate(`/giangvien/classroom/${encodeURIComponent(sessionId || "")}/offline`)}>
            <ArrowLeft size={16} /> {copy("Quay lại phòng học", "Back to classroom")}
          </button>
        </aside>
      </div>
    </main>
  );
}