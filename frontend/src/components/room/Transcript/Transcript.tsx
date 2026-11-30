"use client";

import { useEffect, useRef } from "react";
import { Globe, Languages } from "lucide-react";
import type { TranScript } from "../../../types";
import styles from "./Transcript.module.css";

interface LiveTranScriptProps {
  enTrans?: TranScript[];
  vnTrans?: TranScript[];
}

export default function Transcript({ enTrans = [], vnTrans = [] }: LiveTranScriptProps) {
  const enScrollRef = useRef<HTMLDivElement>(null);
  const vnScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (enScrollRef.current) {
      enScrollRef.current.scrollTop = enScrollRef.current.scrollHeight;
    }
  }, [enTrans]);

  useEffect(() => {
    if (vnScrollRef.current) {
      vnScrollRef.current.scrollTop = vnScrollRef.current.scrollHeight;
    }
  }, [vnTrans]);

  return (
    <div className={styles.transScriptBox}>
      <div className={styles.tranScriptContainerEN}>
        <div className={styles.tranScriptEN}>
          <span className={styles.EN}>
            <Globe className="w-3.5 h-3.5" /> EN (English)
          </span>
          {enTrans.length > 0 && (
            <span className="text-[11px] text-slate-400 font-medium">{enTrans.length} câu</span>
          )}
        </div>
        <div ref={enScrollRef} className={styles.scrollbar}>
          {enTrans.length === 0 ? (
            <p className="text-xs text-slate-400 italic">Đang chờ phụ đề tiếng Anh trực tiếp...</p>
          ) : (
            enTrans.map((sub) => (
              <p key={sub.id} className={styles.subId}>
                <span className={styles.subtTimeStamp}>[{sub.timestamp}]</span>
                <strong className={styles.subSpeaker}>{sub.speaker}:</strong>
                <span>{sub.text}</span>
              </p>
            ))
          )}
        </div>
      </div>

      <div className={styles.transScriptContainerVN}>
        <div className={styles.tranScriptVN}>
          <span className={styles.EN}>
            <Languages className="w-3.5 h-3.5" /> VN (Tiếng Việt)
          </span>
          {vnTrans.length > 0 && (
            <span className="text-[11px] text-slate-400 font-medium">{vnTrans.length} câu</span>
          )}
        </div>
        <div ref={vnScrollRef} className={styles.scrollbar}>
          {vnTrans.length === 0 ? (
            <p className="text-xs text-slate-400 italic">Đang chờ phụ đề tiếng Việt trực tiếp...</p>
          ) : (
            vnTrans.map((sub) => (
              <p key={sub.id} className={styles.subId}>
                <span className={styles.subtTimeStamp}>[{sub.timestamp}]</span>
                <strong className={styles.subSpeaker}>{sub.speaker}:</strong>
                <span>{sub.text}</span>
              </p>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
