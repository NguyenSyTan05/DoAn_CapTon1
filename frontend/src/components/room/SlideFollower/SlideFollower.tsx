"use client";

import React, { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { FileText, Presentation } from "lucide-react";
import { aiFetch, aiWsUrl } from "../../../lib/ai";
import styles from "../SlideViewer/SlideViewer.module.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

interface DeckState {
  has_file: boolean;
  filename: string;
  version: number;
  page: number;
}

const RECONNECT_MS = 2000;
const RESYNC_MS = 3000;

export default function SlideFollower({
  onPageChange,
  emptyTitle = "Giảng viên chưa chia sẻ slide",
  emptyDescription = "Slide sẽ tự hiện ở đây khi giảng viên tải lên và tự chuyển trang theo giảng viên.",
  children,
}: {
  onPageChange?: (page: number, total: number) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  children?: React.ReactNode;
}) {
  const [filename, setFilename] = useState("");
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [pageRatio, setPageRatio] = useState(16 / 9);
  const stageRef = useRef<HTMLDivElement>(null);
  const versionRef = useRef(0);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let lastPushAt = 0;

    const loadFile = async (version: number) => {
      try {
        const res = await aiFetch("/api/v1/slides/file", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blobUrl = URL.createObjectURL(await res.blob());
        if (closed) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = blobUrl;
        versionRef.current = version;
        setNumPages(0);
        setFileUrl(blobUrl);
        setError("");
      } catch {
        if (!closed) setError("Không tải được slide của giảng viên.");
      }
    };

    const applyState = (state: DeckState) => {
      setPage(state.page);
      setFilename(state.filename);
      if (state.has_file && state.version !== versionRef.current) void loadFile(state.version);
    };

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(aiWsUrl("/api/v1/ws/slides"));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          lastPushAt = Date.now();
          if (msg.type === "state") applyState(msg as DeckState);
          else if (msg.type === "page") setPage(msg.page);
        } catch (err) {
          console.warn("Slide WebSocket parse error:", err);
        }
      };
      ws.onclose = (ev) => {
        if (!closed && ev.code !== 1008) reconnectTimer = window.setTimeout(connect, RECONNECT_MS);
      };
    };
    connect();

    const resync = window.setInterval(async () => {
      const startedAt = Date.now();
      try {
        const res = await aiFetch("/api/v1/slides/state", { cache: "no-store" });
        if (!res.ok || closed || lastPushAt > startedAt) return;
        applyState(await res.json());
      } catch {
        /* retry next interval */
      }
    }, RESYNC_MS);

    return () => {
      closed = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(resync);
      ws?.close();
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const shownPage = numPages ? Math.min(page, numPages) : page;
  useEffect(() => {
    onPageChange?.(shownPage, numPages);
  }, [shownPage, numPages, onPageChange]);

  const width = Math.max(180, Math.floor(Math.min(size.width - 8, (size.height - 8) * pageRatio)));

  return (
    <div className={styles.container} aria-label={filename || "Slides"}>
      <div className={styles.headerBadge}>
        <span className={styles.badgeTag}>
          <FileText className="w-3.5 h-3.5" /> SLIDES
        </span>
        {fileUrl && (
          <>
            <span className={styles.badgeDivider}>|</span>
            <span className={styles.badgeSharer}>
              Trang {shownPage} / {numPages || "?"}
            </span>
            {filename && (
              <>
                <span className={styles.badgeDivider}>|</span>
                <span className="text-slate-400 truncate max-w-[180px]" title={filename}>
                  {filename}
                </span>
              </>
            )}
          </>
        )}
      </div>

      <div ref={stageRef} className={styles.contentArea}>
        {!fileUrl ? (
          <div className={styles.emptyBox}>
            <div className={styles.iconWrapper}>
              <Presentation className="w-10 h-10 stroke-[1.5]" />
            </div>
            <h3 className={styles.emptyTitle}>{emptyTitle}</h3>
            <p className={styles.emptyDesc}>{error || emptyDescription}</p>
          </div>
        ) : (
          <div className={styles.viewerWrapper}>
            <div className={styles.pdfPage}>
              <Document
                file={fileUrl}
                onLoadSuccess={({ numPages: total }) => setNumPages(total)}
                loading={<p className={styles.loadingText}>Đang tải slide…</p>}
                error={<p className={styles.loadingText}>Không hiển thị được file PDF.</p>}
              >
                {numPages > 0 && size.width > 0 && (
                  <Page
                    pageNumber={shownPage}
                    width={width}
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    onLoadSuccess={(pdfPage) => {
                      const vp = pdfPage.getViewport({ scale: 1 });
                      if (vp.height > 0) setPageRatio(vp.width / vp.height);
                    }}
                  />
                )}
              </Document>
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
