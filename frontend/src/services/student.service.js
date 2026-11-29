import api from "./api";

// Sinh viên tham gia lớp bằng mã lớp và xem các lớp của mình.
const joinClassByCode = async (code) => {
  const res = await api.post("/auth/student/classes/join", { code });
  return res.data;
};

const getMyClasses = async () => {
  const res = await api.get("/auth/student/classes");
  return res.data.classes;
};

// Phiên học mà sinh viên đang vào (chỉ khi đã là thành viên của lớp)
const getSession = async (sessionId) => {
  const res = await api.get(`/auth/student/sessions/${encodeURIComponent(sessionId)}`);
  return res.data.session;
};

// Điểm danh vào/ra phiên học (join chỉ thành công khi phiên đang LIVE)
const joinSession = async (sessionId) => {
  const res = await api.post(`/auth/student/sessions/${encodeURIComponent(sessionId)}/join`);
  return res.data;
};

const leaveSession = async (sessionId) => {
  const res = await api.post(`/auth/student/sessions/${encodeURIComponent(sessionId)}/leave`);
  return res.data;
};

// Bài giảng đã lưu của phiên học / lớp học
const getSessionMaterials = async (sessionId) => {
  const res = await api.get(
    `/auth/sessions/${encodeURIComponent(sessionId)}/materials`,
  );
  return res.data.materials ?? [];
};

const downloadSessionMaterial = async (sessionId, fileId) => {
  const res = await api.get(
    `/auth/sessions/${encodeURIComponent(sessionId)}/materials/${encodeURIComponent(fileId)}/download`,
    { responseType: "blob" },
  );
  return res.data;
};

// Câu hỏi nhanh (Quick Questions / Poll / Quiz) phía sinh viên
const getQuickQuestions = async (sessionId) => {
  const res = await api.get(
    `/auth/student/sessions/${encodeURIComponent(sessionId)}/quick-questions`,
  );
  return res.data.questions ?? [];
};

const respondQuickQuestion = async (sessionId, questionId, payload) => {
  const res = await api.post(
    `/auth/student/sessions/${encodeURIComponent(sessionId)}/quick-questions/${encodeURIComponent(questionId)}/respond`,
    payload,
  );
  return res.data;
};

// Đánh giá & phản hồi sau buổi học
const submitSessionFeedback = async (sessionId, rating, comment) => {
  const res = await api.post(
    `/auth/sessions/${encodeURIComponent(sessionId)}/feedback`,
    { rating, comment },
  );
  return res.data;
};

const studentService = {
  joinClassByCode,
  getMyClasses,
  getSession,
  joinSession,
  leaveSession,
  getSessionMaterials,
  downloadSessionMaterial,
  getQuickQuestions,
  respondQuickQuestion,
  submitSessionFeedback,
};

export default studentService;
