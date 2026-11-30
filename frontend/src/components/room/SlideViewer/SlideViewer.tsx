"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { ChevronLeft, ChevronRight, FileText, Upload } from "lucide-react";
import { aiFetch } from "../../../lib/ai";
import api from "../../../services/api";
import styles from "./SlideViewer.module.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

interface SlideViewerProps {
  sessionId?: string | null;
  onSlideChange?: (slideNumber: number, totalPages?: number) => void;
  children?: React.ReactNode;
}

export default function SlideViewer({ sessionId, onSlideChange, children }: SlideViewerProps) {
  const [fileSource, setFileSource] = useState<File | string | null>(null);
  const [fileName, setFileName] = useState("");
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [shareStatus, setShareStatus] = useState<"idle" | "uploading" | "shared" | "failed">("idle");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [pageRatio, setPageRatio] = useState(16 / 9);

  const stageRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reportedSourceRef = useRef<File | string | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  const reportSlideChange = useCallback(
    (slideNumber: number, total?: number) => {
      onSlideChange?.(slideNumber, total);
      aiFetch(
        "/api/v1/slides/event",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slide_number: slideNumber }),
        },
        sessionId ?? undefined,
      ).catch((error) => console.error("Cannot report slide event:", error));
    },
    [onSlideChange, sessionId],
  );

  // Tự động khôi phục PDF đã chia sẻ trong phiên hoặc PDF học liệu đã tải lên trước buổi học
  useEffect(() => {
    if (!sessionId) return;
    const sid: string = sessionId;
    let active = true;

    async function autoRestoreSessionDeck() {
      try {
        const stateRes = await aiFetch("/api/v1/slides/state", { cache: "no-store" }, sid);
        if (stateRes.ok) {
          const state = (await stateRes.json()) as {
            has_file?: boolean;
            filename?: string;
            page?: number;
          };
          if (state.has_file) {
            const pdfRes = await aiFetch("/api/v1/slides/file", { cache: "no-store" }, sid);
            if (pdfRes.ok && active) {
              const url = URL.createObjectURL(await pdfRes.blob());
              if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
              blobUrlRef.current = url;
              reportedSourceRef.current = url;
              setFileSource(url);
              setFileName(state.filename || "Slide bài giảng.pdf");
              setPageNumber(state.page || 1);
              setShareStatus("shared");
              return;
            }
          }
        }

        // Nếu AI deck chưa có file, kiểm tra học liệu PDF gắn sẵn của buổi học
        const matRes = await api.get<{
          material?: { fileName: string; extension: string; previewUrl: string | null } | null;
        }>(`/auth/lecturer/sessions/${encodeURIComponent(sid)}/materials`);
        const mat = matRes.data?.material;
        if (!active || !mat || mat.extension !== "pdf" || !mat.previewUrl) return;

        const blob = mat.previewUrl.startsWith("/")
          ? (await api.get<Blob>(mat.previewUrl, { responseType: "blob" })).data
          : await fetch(mat.previewUrl).then((r) => {
              if (!r.ok) throw new Error();
              return r.blob();
            });
        if (!active) return;

        const uploadRes = await aiFetch(
          "/api/v1/slides/file",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/pdf",
              "X-Filename": encodeURIComponent(mat.fileName),
            },
            body: blob,
          },
          sid,
        );
        if (!active) return;
        const url = URL.createObjectURL(blob);
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = url;
        setFileSource(url);
        setFileName(mat.fileName);
        setPageNumber(1);
        setShareStatus(uploadRes.ok ? "shared" : "idle");
      } catch {
        /* Giảng viên vẫn có thể tự chọn file PDF thủ công */
      }
    }

    void autoRestoreSessionDeck();
    return () => {
      active = false;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [sessionId]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const shareFile = async (pdf: File) => {
    setShareStatus("uploading");
    try {
      const res = await aiFetch(
        "/api/v1/slides/file",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/pdf",
            "X-Filename": encodeURIComponent(pdf.name),
          },
          body: pdf,
        },
        sessionId ?? undefined,
      );
      setShareStatus(res.ok ? "shared" : "failed");
    } catch {
      setShareStatus("failed");
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (selected) {
      setFileSource(selected);
      setFileName(selected.name);
      setNumPages(0);
      setPageNumber(1);
      void shareFile(selected);
    }
  };

  const handleLoadSuccess = ({ numPages: total }: { numPages: number }) => {
    setNumPages(total);
    if (reportedSourceRef.current !== fileSource) {
      reportedSourceRef.current = fileSource;
      reportSlideChange(1, total);
    } else {
      onSlideChange?.(pageNumber, total);
    }
  };

  const goToPage = (next: number) => {
    if (next < 1 || next > numPages) return;
    setPageNumber(next);
    reportSlideChange(next, numPages);
  };

  const availHeight = Math.max(140, size.height - 56);
  const width = Math.max(180, Math.floor(Math.min(size.width - 8, availHeight * pageRatio)));

  return (
    <div className={styles.container}>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        onChange={handleFileChange}
        className="hidden"
      />
      <div className={styles.headerBadge}>
        <span className={styles.badgeTag}>
          <FileText className="w-3.5 h-3.5" /> SLIDES
        </span>
        {fileSource && (
          <>
            <span className={styles.badgeDivider}>|</span>
            <span className={styles.badgeSharer}>
              {pageNumber} / {numPages || "?"}
            </span>
            <span className={styles.badgeDivider}>|</span>
            <span className={styles.badgeSharer}>
              {shareStatus === "uploading" && "Đang đồng bộ cho lớp..."}
              {shareStatus === "shared" && "Đã chia sẻ trực tiếp"}
              {shareStatus === "failed" && "Chưa đồng bộ được"}
              {shareStatus === "idle" && (fileName || "PDF")}
            </span>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="ml-1 rounded bg-slate-800 hover:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-blue-300 cursor-pointer"
            >
              Đổi PDF
            </button>
          </>
        )}
      </div>

      <div ref={stageRef} className={styles.contentArea}>
        {!fileSource ? (
          <div className={styles.emptyBox}>
            <div className={styles.iconWrapper}>
              <Upload className="w-10 h-10 stroke-[1.5]" />
            </div>
            <h3 className={styles.emptyTitle}>Chưa tải lên Slide bài giảng</h3>
            <p className={styles.emptyDesc}>
              Tải lên file PDF bài giảng để trình chiếu và tự động đồng bộ chuyển trang cho toàn bộ sinh viên trong lớp.
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={styles.shareBtn}
            >
              <Upload className="w-4 h-4" /> Tải lên Slide PDF
            </button>
          </div>
        ) : (
          <div className={styles.viewerWrapper}>
            <div className={styles.pdfPage}>
              <Document
                file={fileSource}
                onLoadSuccess={handleLoadSuccess}
                loading={<p className={styles.loadingText}>Đang nạp PDF...</p>}
                error={<p className={styles.loadingText}>Không đọc được file PDF.</p>}
              >
                {numPages > 0 && size.width > 0 && (
                  <Page
                    pageNumber={pageNumber}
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
            {numPages > 0 && (
              <div className={styles.navBar}>
                <button
                  type="button"
                  onClick={() => goToPage(pageNumber - 1)}
                  disabled={pageNumber <= 1}
                  className={styles.navBtn}
                >
                  <ChevronLeft className="w-4 h-4" /> Trước
                </button>
                <span className={styles.pageIndicator}>
                  Slide {pageNumber} / {numPages}
                </span>
                <button
                  type="button"
                  onClick={() => goToPage(pageNumber + 1)}
                  disabled={pageNumber >= numPages}
                  className={styles.navBtn}
                >
                  Sau <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
