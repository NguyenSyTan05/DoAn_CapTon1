"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { classJoinCode } from "./class-join";

type StoredUser = { role?: string; full_name?: string; email?: string };

function isJwtExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return true;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payload = JSON.parse(window.atob(padded)) as { exp?: number };
    if (typeof payload.exp !== "number") return false;
    return payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

/** Chỉ render children khi đã đăng nhập đúng vai trò và token còn hạn; ngược lại chuyển về /login. */
export function RoleGuard({
  roles,
  children,
}: {
  roles: string[];
  children: (user: StoredUser) => ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);
  const roleKey = roles.join(",");

  useEffect(() => {
    const joinCode = window.location.pathname === "/sinhvien"
      ? classJoinCode(window.location.search)
      : null;
    try {
      const stored = JSON.parse(localStorage.getItem("user") || "null");
      const token = localStorage.getItem("token");
      if (stored && token && !isJwtExpired(token) && roleKey.split(",").includes(stored.role)) {
        setUser(stored);
        return;
      }
      if (token && isJwtExpired(token)) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        router.replace(joinCode ? `/login?expired=1&join=${encodeURIComponent(joinCode)}` : "/login?expired=1");
        return;
      }
    } catch {
      /* dữ liệu hỏng -> coi như chưa đăng nhập */
    }
    router.replace(joinCode ? `/login?join=${encodeURIComponent(joinCode)}` : "/login");
  }, [roleKey, router]);

  if (!user) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#f8fafc",
          color: "#475569",
          fontSize: 14,
        }}
      >
        Đang xác thực phiên đăng nhập...
      </div>
    );
  }
  return <>{children(user)}</>;
}
