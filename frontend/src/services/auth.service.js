import api from "./api";

const login = async (email, password) => {
  const res = await api.post("/auth/login", { email, password });
  if (res.data.access_token) {
    localStorage.setItem("token", res.data.access_token);
    localStorage.setItem("user", JSON.stringify(res.data.user));
  }
  return res.data;
};

const logout = () => {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
};

const getCurrentUser = () => {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
};

const sendRegistrationVerification = async (email) => {
  const res = await api.post("/auth/verification/send", { email });
  return res.data;
};

const checkRegistrationEmail = async (email, studentCode) => {
  const res = await api.post("/auth/email/check", { email, studentCode });
  return res.data;
};

const verifyRegistrationCode = async (challengeId, selectedNumber) => {
  const res = await api.post("/auth/verification/verify", {
    challengeId,
    selectedNumber,
  });
  return res.data;
};

const registerAccount = async (registrationData) => {
  const res = await api.post("/auth/register", registrationData);
  return res.data;
};

const changePassword = async (currentPassword, newPassword, confirmPassword) => {
  const res = await api.post("/auth/change-password", {
    currentPassword,
    newPassword,
    confirmPassword,
  });
  return res.data;
};

let pendingResetEmail = "";
let pendingResetToken = "";

const sendForgotPasswordVerification = async (email) => {
  pendingResetEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  pendingResetToken = "";
  const res = await api.post("/auth/password/forgot/send", { email });
  return res.data;
};

const verifyForgotPasswordCode = async (challengeId, selectedNumber) => {
  const res = await api.post("/auth/password/forgot/verify", {
    challengeId,
    selectedNumber,
  });
  if (res.data?.resetToken) {
    pendingResetToken = res.data.resetToken;
  }
  return res.data;
};

const resetForgotPassword = async (resetData) => {
  const res = await api.post("/auth/password/forgot/reset", resetData);
  return res.data;
};

const requestPasswordReset = (email) => sendForgotPasswordVerification(email);
const verifyPasswordReset = (challengeId, selectedNumber) =>
  verifyForgotPasswordCode(challengeId, selectedNumber);
const resetPassword = (challengeId, password, confirmPassword) =>
  resetForgotPassword({
    email: pendingResetEmail,
    challengeId,
    resetToken: pendingResetToken,
    password,
    confirmPassword,
  });

const authService = {
  login,
  logout,
  getCurrentUser,
  checkRegistrationEmail,
  sendRegistrationVerification,
  verifyRegistrationCode,
  registerAccount,
  changePassword,
  sendForgotPasswordVerification,
  verifyForgotPasswordCode,
  resetForgotPassword,
  requestPasswordReset,
  verifyPasswordReset,
  resetPassword,
};

export default authService;
