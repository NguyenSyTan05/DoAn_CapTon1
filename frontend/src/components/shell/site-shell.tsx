"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useAppLanguage } from "@/lib/language";
import Footer from "./footer";
import "./site-shell.css";

const PUBLIC_FOOTER_ROUTES = new Set(["/", "/login", "/register", "/forgot-password"]);

export default function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const isClassroom =
    pathname === "/room" ||
    pathname.startsWith("/room/") ||
    pathname.startsWith("/sinhvien/classroom") ||
    pathname.startsWith("/dashboard/teacher");
  const showFooter = PUBLIC_FOOTER_ROUTES.has(pathname);
  const language = useAppLanguage();

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <div className={isClassroom ? "classbridge-site-shell classbridge-site-shell--room" : "classbridge-site-shell"}>
      {children}
      {showFooter && <Footer language={language} />}
    </div>
  );
}
