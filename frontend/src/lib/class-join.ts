export function classJoinCode(search: string): string | null {
  const params = new URLSearchParams(search);
  const code = (
    params.get("join") ??
    params.get("code") ??
    params.get("classCode")
  )?.trim();
  return code && code.length <= 30 ? code : null;
}

export function extractClassJoinCode(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  let candidate = value;
  if (/^https?:\/\//i.test(value) || value.startsWith("/")) {
    try {
      const url = new URL(
        value,
        typeof window !== "undefined" ? window.location.origin : "http://localhost",
      );
      candidate = classJoinCode(url.search) ?? "";
    } catch {
      return null;
    }
  } else if (value.includes("join=") || value.includes("code=")) {
    const queryIndex = value.indexOf("?");
    candidate = classJoinCode(queryIndex >= 0 ? value.slice(queryIndex) : value) ?? "";
  }

  candidate = candidate.trim();
  if (!candidate || candidate.length > 30) return null;
  if (!/^[\p{L}\p{N}\s._-]+$/u.test(candidate)) return null;
  return candidate;
}

const PUBLIC_WEB_FALLBACK =
  process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
  "https://do-an-cap-ton1.vercel.app";

export function publicJoinOrigin(origin: string): string {
  try {
    const parsed = new URL(origin);
    if (["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
      return PUBLIC_WEB_FALLBACK;
    }
    return parsed.origin;
  } catch {
    return PUBLIC_WEB_FALLBACK;
  }
}

export function studentJoinPath(code: string): string {
  return `/sinhvien?join=${encodeURIComponent(code)}`;
}

export function studentJoinUrl(code: string, origin?: string): string {
  const base = origin
    ? publicJoinOrigin(origin)
    : typeof window !== "undefined"
      ? publicJoinOrigin(window.location.origin)
      : PUBLIC_WEB_FALLBACK;
  return `${base}${studentJoinPath(code)}`;
}
