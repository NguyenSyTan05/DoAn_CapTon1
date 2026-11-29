"use client";

import { useState } from "react";
import { NavLink, useNavigate } from "@/lib/router-compat";
import {
  Activity,
  BookOpen,
  ChevronLeft,
  ClipboardList,
  LayoutDashboard,
  Lock,
  Menu,
  UsersRound,
} from "lucide-react";
import styles from "./dashboard.module.css";

const NAV_ITEMS = [
  { label: "Dashboard", href: "/admin", icon: LayoutDashboard, end: true },
  {
    label: "Quản lý người dùng",
    href: "/admin/users",
    icon: UsersRound,
  },
  { label: "Ghi log", href: "/admin/logs", icon: ClipboardList },
  {
    label: "Mức độ tương tác",
    href: "/admin/engagement",
    icon: Activity,
  },
  {
    label: "Quản lý danh sách lớp",
    href: "/admin/classes",
    icon: BookOpen,
  },
  {
    label: "Đổi mật khẩu",
    href: "/admin/password",
    icon: Lock,
  },
];

export default function AdminSidebar() {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const navigate = useNavigate();

  return (
    <aside
      className={`${styles.sidebar} ${
        isCollapsed ? styles.sidebarCollapsed : ""
      }`}
    >
      <div className={styles.sidebarHeaderToggle}>
        {!isCollapsed && (
          <button
            type="button"
            className={styles.sidebarBrandButton}
            onClick={() => navigate("/")}
            aria-label="Về trang chủ"
            title="Về trang chủ"
          >
            <span className={styles.sidebarBrand}>ClassBridge</span>
          </button>
        )}
        <button
          type="button"
          className={styles.sidebarCollapseToggle}
          aria-label={isCollapsed ? "Mở rộng menu" : "Thu gọn menu"}
          aria-expanded={!isCollapsed}
          onClick={() => setIsCollapsed((collapsed) => !collapsed)}
        >
          {isCollapsed ? (
            <Menu size={20} aria-hidden="true" />
          ) : (
            <ChevronLeft size={20} aria-hidden="true" />
          )}
        </button>
      </div>
      <nav className={styles.navMenu} aria-label="Menu quản trị">
        {NAV_ITEMS.map(({ label, href, icon: Icon, end }) => (
          <NavLink
            key={href}
            to={href}
            end={end}
            className={({ isActive }) =>
              `${styles.navItem} ${isActive ? styles.navItemActive : ""}`
            }
            title={isCollapsed ? label : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}