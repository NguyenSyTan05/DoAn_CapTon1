import axios from "axios";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);
const DEFAULT_CLOUD_GATEWAY = "https://thinking-students-radical-nelson.trycloudflare.com";

function shouldUseCloudGateway(url) {
  if (!url) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return LOOPBACK_HOSTS.has(host) || host.endsWith(".trycloudflare.com");
  } catch {
    return true;
  }
}

function isTrustedGateway(url) {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    if (LOOPBACK_HOSTS.has(host)) return true;
    if (typeof window !== "undefined" && host === window.location.hostname.toLowerCase()) {
      return true;
    }
    const configuredBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim();
    if (configuredBase) {
      try {
        if (new URL(configuredBase).hostname.toLowerCase() === host) return true;
      } catch {
        /* ignore invalid env */
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Tự động ánh xạ địa chỉ Flask sang IP mạng LAN khi sinh viên mở web từ điện thoại
 * (ví dụ quét mã QR vào http://192.168.1.x:4000) kể cả khi .env.local để 127.0.0.1:5000.
 */
function resolveApiBaseUrl() {
  const configured = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim().replace(/\/$/, "");
  if (typeof window === "undefined") {
    return configured || "http://127.0.0.1:5000";
  }

  // Xóa gateway URL cũ không tin cậy nếu từng lưu trong localStorage
  try {
    const legacyGateway = window.localStorage.getItem("cb_gateway_url");
    if (legacyGateway && !isTrustedGateway(legacyGateway)) {
      window.localStorage.removeItem("cb_gateway_url");
    }
  } catch {
    /* ignore storage error */
  }

  const pageHost = window.location.hostname;
  const isVercelHost = pageHost.includes("vercel.app") || pageHost.includes("vercel.sh");
  if (isVercelHost && shouldUseCloudGateway(configured)) {
    return DEFAULT_CLOUD_GATEWAY;
  }
  if (!configured) {
    return `${window.location.protocol}//${pageHost}:5000`;
  }
  try {
    const parsed = new URL(configured);
    if (LOOPBACK_HOSTS.has(parsed.hostname) && !LOOPBACK_HOSTS.has(pageHost)) {
      parsed.hostname = pageHost;
      return parsed.origin;
    }
  } catch {
    // Giữ nguyên nếu URL cấu hình tùy chỉnh
  }
  return configured;
}

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use(
  (config) => {
    if (typeof window !== "undefined") {
      config.baseURL = resolveApiBaseUrl();
      const token = localStorage.getItem("token");
      if (token) config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

let redirectingExpired = false;
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || "");
    const isAuthAttempt = reqUrl.includes("/auth/login") || reqUrl.includes("/auth/register");
    if (typeof window !== "undefined" && status === 401 && !isAuthAttempt && !redirectingExpired) {
      const hasToken = Boolean(window.localStorage.getItem("token"));
      if (hasToken) {
        redirectingExpired = true;
        window.localStorage.removeItem("token");
        window.localStorage.removeItem("user");
        window.location.replace("/login?expired=1");
      }
    }
    return Promise.reject(error);
  },
);

export default api;
