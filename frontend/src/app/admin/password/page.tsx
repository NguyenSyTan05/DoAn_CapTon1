"use client";

import ChangePasswordCard from "@/components/shell/ChangePasswordCard";

export default function AdminChangePasswordPage() {
  return (
    <div style={{ minHeight: "calc(100vh - 64px)", padding: "28px 32px", background: "#f8fafc", color: "#0f172a" }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 24, fontWeight: 700, color: "#0f172a" }}>
        Bảo mật tài khoản Quản trị
      </h1>
      <p style={{ margin: "0 0 20px", color: "#475569", fontSize: 14 }}>
        Thay đổi mật khẩu đăng nhập tài khoản Quản trị viên định kỳ để đảm bảo an toàn hệ thống.
      </p>
      <ChangePasswordCard maxWidth={620} />
    </div>
  );
}
