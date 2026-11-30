export const COMMON_PASSWORDS = [
  "password",
  "password1",
  "password123",
  "password123!",
  "qwerty123",
  "admin123",
  "welcome1",
  "letmein123",
  "iloveyou1",
  "abc12345",
  "12345678",
  "123456789",
  "qwerty123!",
  "student123!",
];

export type ApiErrorDetails = {
  hasResponse: boolean;
  status?: number;
  code: string;
  message: string;
};

export function extractApiError(error: unknown): ApiErrorDetails {
  if (!error || typeof error !== "object" || !("response" in error)) {
    return { hasResponse: false, status: undefined, code: "", message: "" };
  }
  const response = error.response;
  if (!response || typeof response !== "object") {
    return { hasResponse: false, status: undefined, code: "", message: "" };
  }
  const data = "data" in response ? response.data : undefined;
  return {
    hasResponse: true,
    status: "status" in response && typeof response.status === "number" ? response.status : undefined,
    code: data && typeof data === "object" && "code" in data && typeof data.code === "string" ? data.code : "",
    message:
      data && typeof data === "object" && "message" in data && typeof data.message === "string"
        ? data.message
        : "",
  };
}
