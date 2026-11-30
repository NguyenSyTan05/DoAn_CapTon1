import axios from "axios";
import { resolveServiceOrigin } from "@/lib/ai";

function resolveApiBaseUrl() {
  if (typeof window !== "undefined") {
    try {
      if (window.localStorage.getItem("cb_gateway_url")) {
        window.localStorage.removeItem("cb_gateway_url");
      }
    } catch {
      /* ignore storage error */
    }
  }
  return resolveServiceOrigin(
    process.env.NEXT_PUBLIC_API_BASE_URL,
    5000,
    "http://127.0.0.1:5000",
  );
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
      if (typeof FormData !== "undefined" && config.data instanceof FormData) {
        delete config.headers["Content-Type"];
      }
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
    const isAuthAttempt =
      reqUrl.includes("/auth/login") || reqUrl.includes("/auth/register");
    if (
      typeof window !== "undefined" &&
      status === 401 &&
      !isAuthAttempt &&
      !redirectingExpired
    ) {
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
