"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useAppLanguage } from "@/lib/language";
import ChatbotPanel from "./ChatbotPanel";
import "./chatbot.css";

/** Bong bóng chat (logo ClassBridge) cố định ở góc phải dưới; ẩn trên trang /chatbot. */
export default function ChatbotWidget({ raised = false }: { raised?: boolean }) {
  const language = useAppLanguage();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isChatbotPage = pathname === "/chatbot";

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (isChatbotPage) return null;

  const label = language === "en" ? "Open ClassBridge assistant" : "Mở trợ lý ClassBridge";

  return (
    <div className={`cbot-widget ${raised ? "cbot-widget--raised" : ""}`}>
      {open && <ChatbotPanel variant="popup" onClose={() => setOpen(false)} />}
      {!open && (
        <button
          type="button"
          className="cbot-bubble"
          onClick={() => setOpen(true)}
          aria-label={label}
          title={label}
        >
          <Image src="/classbridge-logo-transparent.png" alt="" width={44} height={44} />
        </button>
      )}
    </div>
  );
}
