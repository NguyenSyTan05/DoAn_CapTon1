"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, ImageUp, SwitchCamera } from "lucide-react";
import styles from "./studentDashboard.module.css";

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

function getNativeQrDetector(): BarcodeDetectorLike | null {
  if (typeof window === "undefined" || !("BarcodeDetector" in window)) return null;
  try {
    const Detector = (window as unknown as {
      BarcodeDetector: new (options: { formats: string[] }) => BarcodeDetectorLike;
    }).BarcodeDetector;
    return new Detector({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

function readQrWithJsQr(
  source: HTMLVideoElement | ImageBitmap,
  width: number,
  height: number,
  canvas: HTMLCanvasElement,
  maxDimension = 1400,
  padRatio = 0,
): string | null {
  if (!width || !height) return null;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const drawW = Math.max(1, Math.round(width * scale));
  const drawH = Math.max(1, Math.round(height * scale));
  const pad = Math.round(Math.max(drawW, drawH) * padRatio);
  canvas.width = drawW + pad * 2;
  canvas.height = drawH + pad * 2;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, pad, pad, drawW, drawH);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(pixels.data, pixels.width, pixels.height, {
    inversionAttempts: "attemptBoth",
  })?.data ?? null;
}

export default function ClassQrScanner({ language, onCode }: {
  language: "vi" | "en";
  onCode: (value: string) => boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment" | null>(null);
  const [problem, setProblem] = useState<"camera" | "image" | "code" | null>(null);
  const t = (vi: string, en: string) => language === "vi" ? vi : en;

  useEffect(() => {
    if (!camera) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const preview = video.current;
    const canvas = document.createElement("canvas");
    const nativeDetector = getNativeQrDetector();
    let lastValue: string | null = null;
    let detecting = false;

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera API unavailable");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: facing ? { exact: facing } : { ideal: "environment" } },
        });
        if (cancelled || !preview) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        preview.srcObject = stream;
        await preview.play();
        if (cancelled) return;
        timer = window.setInterval(async () => {
          if (detecting || !preview.videoWidth) return;
          detecting = true;
          try {
            let value: string | null = null;
            if (nativeDetector) {
              try {
                const hits = await nativeDetector.detect(preview);
                value = hits.find(hit => hit.rawValue)?.rawValue ?? null;
              } catch {
                /* fallback to jsQR */
              }
            }
            if (!value) {
              value = readQrWithJsQr(preview, preview.videoWidth, preview.videoHeight, canvas, 1200, 0);
            }
            if (!value || value === lastValue || cancelled) return;
            lastValue = value;
            if (!onCode(value)) setProblem("code");
          } finally {
            detecting = false;
          }
        }, 250);
      } catch {
        if (!cancelled) {
          setProblem("camera");
          setCamera(false);
        }
      }
    };
    void start();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (preview) preview.srcObject = null;
    };
  }, [camera, facing, onCode]);

  const readImage = async (file: File) => {
    setProblem(null);
    let bitmap: ImageBitmap | undefined;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const nativeDetector = getNativeQrDetector();
      let value: string | null = null;
      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(bitmap);
          value = hits.find(hit => hit.rawValue)?.rawValue ?? null;
        } catch {
          /* fallback to jsQR */
        }
      }
      if (!value) {
        value =
          readQrWithJsQr(bitmap, bitmap.width, bitmap.height, canvas, 1800, 0) ??
          readQrWithJsQr(bitmap, bitmap.width, bitmap.height, canvas, 1800, 0.08) ??
          readQrWithJsQr(bitmap, bitmap.width, bitmap.height, canvas, 1000, 0.08);
      }
      if (!value) setProblem("image");
      else if (!onCode(value)) setProblem("code");
    } catch {
      setProblem("image");
    } finally {
      bitmap?.close();
    }
  };

  return (
    <div className={styles.qrScanner}>
      <p>{t("Quét mã QR chứa mã lớp hoặc chọn ảnh mã QR.", "Scan a QR code containing the class code or select a QR image.")}</p>
      {camera && <video ref={video} muted playsInline aria-label={t("Hình ảnh từ camera", "Camera preview")} />}
      {(camera || (problem === "camera" && facing)) && (
        <button type="button" className={styles.qrSwitch} onClick={() => {
          const current = video.current?.srcObject;
          const activeFacing = current instanceof MediaStream ? current.getVideoTracks()[0]?.getSettings().facingMode : undefined;
          setFacing((activeFacing ?? facing) === "user" ? "environment" : "user");
          setProblem(null);
          setCamera(true);
        }}>
          <SwitchCamera size={18} aria-hidden="true" />{t("Đổi camera", "Switch camera")}
        </button>
      )}
      <div className={styles.qrOptions}>
        <button type="button" className={styles.qrOption} onClick={() => {
          setProblem(null);
          if (!camera) setFacing(null);
          setCamera(!camera);
        }}>
          <span className={styles.qrOptionIcon}><Camera size={20} aria-hidden="true" /></span>
          <strong>{camera ? t("Tắt camera", "Stop camera") : t("Mở camera", "Start camera")}</strong>
          <small>{t("Quét trực tiếp", "Scan live")}</small>
        </button>
        <button type="button" className={styles.qrOption} onClick={() => imageInput.current?.click()}>
          <span className={styles.qrOptionIcon}><ImageUp size={20} aria-hidden="true" /></span>
          <strong>{t("Chọn ảnh QR", "Select QR image")}</strong>
          <small>{t("Từ thiết bị của bạn", "From your device")}</small>
        </button>
        <input ref={imageInput} type="file" accept="image/*" hidden onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void readImage(file);
        }} />
      </div>
      {problem && <p className={styles.qrError} role="alert">{{
        camera: t("Không mở được camera. Hãy kiểm tra quyền truy cập hoặc chọn ảnh QR.", "Could not open the camera. Check permissions or select a QR image."),
        image: t("Không đọc được mã QR trong ảnh.", "No QR code could be read from the image."),
        code: t("Mã QR này không chứa mã lớp hợp lệ.", "This QR code does not contain a valid class code."),
      }[problem]}</p>}
    </div>
  );
}
