"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Languages, Save, UserRound } from "lucide-react";
import { setAppLanguage, useAppLanguage } from "@/lib/language";
import ChangePasswordCard from "../../components/shell/ChangePasswordCard";
import api from "../../services/api";
import authService from "../../services/auth.service";
import styles from "./lecturer-account.module.css";

type AccountUser = {
  full_name?: string;
  name?: string;
  email?: string;
  role?: string;
};

export default function ProfileSettingsPage({
  mode,
}: {
  mode: "profile" | "settings";
}) {
  const language = useAppLanguage();
  const [user] = useState<AccountUser | null>(() => {
    try {
      return authService.getCurrentUser();
    } catch {
      return null;
    }
  });
  const [fullName, setFullName] = useState(user?.full_name || user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState(language);
  const [loading, setLoading] = useState(mode === "profile");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (mode !== "profile") return;
    let active = true;
    api
      .get("/auth/lecturer/profile")
      .then(({ data }) => {
        if (!active || !data?.profile) return;
        setFullName(data.profile.fullName || "");
        setEmail(data.profile.email || "");
        setPhone(data.profile.phone || "");
        setDepartment(data.profile.department || "");
        setPreferredLanguage(data.profile.preferredLanguage || "vi");
      })
      .catch(() => {
        if (active) setErr(language === "en" ? "Could not load personal profile." : "Không thể tải hồ sơ cá nhân.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, language]);

  const isEnglish = language === "en";
  const title = mode === "profile"
    ? isEnglish ? "Personal profile" : "Hồ sơ cá nhân"
    : isEnglish ? "Settings" : "Cài đặt";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    setErr("");
    try {
      const { data } = await api.patch("/auth/lecturer/profile", {
        fullName,
        phone,
        department,
        preferredLanguage,
      });
      setMsg(data.message || (isEnglish ? "Profile updated successfully." : "Đã cập nhật hồ sơ thành công."));
      try {
        const stored = JSON.parse(localStorage.getItem("user") || "{}");
        localStorage.setItem("user", JSON.stringify({ ...stored, full_name: fullName }));
      } catch {
        /* ignore */
      }
      if (preferredLanguage === "vi" || preferredLanguage === "en") {
        setAppLanguage(preferredLanguage);
      }
    } catch {
      setErr(
        isEnglish
          ? "Could not save profile. Check your phone number or connection."
          : "Không thể lưu hồ sơ. Vui lòng kiểm tra lại số điện thoại hoặc kết nối.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (mode === "profile") {
    const displayName = fullName || user?.full_name || user?.name || (isEnglish ? "Lecturer" : "Giảng viên");
    const roleLabel = isEnglish ? "Lecturer" : "Giảng viên";
    return (
      <section className={styles.page}>
        <header className={styles.header}>
          <UserRound size={23} aria-hidden="true" />
          <div>
            <h1>{title}</h1>
            <p>{isEnglish ? "Your ClassBridge account information." : "Thông tin tài khoản ClassBridge của bạn."}</p>
          </div>
        </header>
        <article className={styles.profileCard}>
          <div className={styles.avatar} aria-hidden="true">
            {displayName.trim().charAt(0).toLocaleUpperCase()}
          </div>
          <dl>
            <div>
              <dt>{isEnglish ? "Full name" : "Họ và tên"}</dt>
              <dd>{displayName}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{email || "—"}</dd>
            </div>
            <div>
              <dt>{isEnglish ? "Role" : "Vai trò"}</dt>
              <dd>{roleLabel}</dd>
            </div>
          </dl>
        </article>

        <form onSubmit={handleSubmit} className={styles.settingsCard} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2>{isEnglish ? "Update profile" : "Cập nhật thông tin cá nhân"}</h2>
          {loading ? (
            <p style={{ margin: 0, color: "#64748b" }}>{isEnglish ? "Loading..." : "Đang tải thông tin..."}</p>
          ) : (
            <>
              {msg && <div style={{ padding: "10px 12px", borderRadius: 8, background: "#ecfdf5", color: "#047857", fontSize: 13 }}>{msg}</div>}
              {err && <div style={{ padding: "10px 12px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 13 }}>{err}</div>}
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
                {isEnglish ? "Full name" : "Họ và tên giảng viên"}
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  maxLength={100}
                  style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
                {isEnglish ? "Phone number" : "Số điện thoại"}
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={30}
                  placeholder="0905123456"
                  style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
                {isEnglish ? "Department" : "Khoa / Bộ môn"}
                <input
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  maxLength={150}
                  style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a" }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
                {isEnglish ? "Preferred language" : "Ngôn ngữ ưu tiên"}
                <select
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value === "en" ? "en" : "vi")}
                  style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a" }}
                >
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={saving}
                style={{
                  alignSelf: "flex-start",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  background: "#2563eb",
                  color: "#fff",
                  border: "none",
                  borderRadius: 10,
                  padding: "10px 18px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Save size={16} aria-hidden="true" /> {saving ? (isEnglish ? "Saving..." : "Đang lưu...") : (isEnglish ? "Save changes" : "Lưu thay đổi")}
              </button>
            </>
          )}
        </form>

        <div style={{ marginTop: 8 }}>
          <ChangePasswordCard maxWidth={680} />
        </div>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <Languages size={23} aria-hidden="true" />
        <div>
          <h1>{title}</h1>
          <p>{isEnglish ? "Choose the language used across ClassBridge." : "Chọn ngôn ngữ sử dụng trong ClassBridge."}</p>
        </div>
      </header>
      <div className={styles.settingsCard}>
        <h2>{isEnglish ? "Display language" : "Ngôn ngữ hiển thị"}</h2>
        <div className={styles.languageOptions} role="group" aria-label={isEnglish ? "Display language" : "Ngôn ngữ hiển thị"}>
          <button
            type="button"
            className={language === "vi" ? styles.languageActive : ""}
            aria-pressed={language === "vi"}
            onClick={() => setAppLanguage("vi")}
          >
            Tiếng Việt {language === "vi" && <Check size={17} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={language === "en" ? styles.languageActive : ""}
            aria-pressed={language === "en"}
            onClick={() => setAppLanguage("en")}
          >
            English {language === "en" && <Check size={17} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </section>
  );
}
