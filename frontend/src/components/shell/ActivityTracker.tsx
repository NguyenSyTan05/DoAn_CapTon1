"use client";

import { useEffect } from "react";
import api from "../../services/api";

export default function ActivityTracker() {
  useEffect(() => {
    function recordClick(event: MouseEvent) {
      if (!window.localStorage.getItem("token")) return;
      const clicked = event.target instanceof Element ? event.target : null;
      if (!clicked) return;
      const element = clicked.closest(
        "button, a, [role='button'], [role='link']",
      );
      if (!element) return;
      const label =
        element.getAttribute("aria-label") ||
        element.getAttribute("data-audit-label") ||
        element.getAttribute("title") ||
        (element as HTMLElement).innerText ||
        element.textContent ||
        "";

      void api
        .post("/auth/activity", {
          page: window.location.pathname,
          tag: element.tagName.toLowerCase(),
          label: label.trim().slice(0, 240),
          elementId: element.id || "",
        })
        .catch(() => {});
    }

    document.addEventListener("click", recordClick, true);
    return () => document.removeEventListener("click", recordClick, true);
  }, []);

  return null;
}
