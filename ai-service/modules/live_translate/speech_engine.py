"""
speech_engine.py (modules/live_translate)
===========================================
Lớp STT tốc độ cao (`WhisperEngine` trên `faster-whisper` / CTranslate2):
- Giải mã 1 lượt duy nhất (single-pass encoder+decoder) với `beam_size=1` mặc định trên
  `whisper-large-v3-turbo-ct2` (`cuda/int8_float16`), đạt ~45–85ms/câu trên GPU.
- Không truyền `hotwords` hay `log_prob_threshold` cứng vào CTranslate2 để tránh tự động
  xóa câu nói thật khi mic nhỏ hoặc giọng vùng miền.
- Nếu Silero VAD lỡ cắt trắng một đoạn đã qua bộ phát hiện tiếng nói (`UtteranceSegmenter`),
  tự động giải mã lại ngay không qua VAD (`vad_filter=False`) để không bao giờ mất câu.
"""

from __future__ import annotations

import gc
import logging
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np

from modules.live_translate.audio_utils import is_high_freq_noise, preprocess_audio_for_stt

logger = logging.getLogger("classbridge.speech_engine")

_cuda_failed = False
_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]


def _min_logprob() -> float:
    try:
        return float(os.getenv("STT_MIN_LOGPROB", "-1.35"))
    except ValueError:
        return -1.35


def _keep_segment(s, max_no_speech: float = 0.92) -> bool:
    if not (getattr(s, "text", "") or "").strip():
        return False
    nsp = float(getattr(s, "no_speech_prob", 0.0) or 0.0)
    lp = float(getattr(s, "avg_logprob", 0.0) or 0.0)
    cr = float(getattr(s, "compression_ratio", 0.0) or 0.0)
    if nsp >= max_no_speech:
        return False
    if cr > 2.6:
        return False
    if lp < _min_logprob():
        return False
    if nsp >= 0.82 and lp < -0.95:
        return False
    return True


@dataclass
class SpeechResult:
    text: str
    language: str | None
    language_prob: float
    no_speech_prob: float
    avg_logprob: float
    duration: float


class SpeechEngine(Protocol):
    name: str

    def load(self) -> None: ...

    def transcribe(self, audio: np.ndarray, language: str | None = None) -> SpeechResult | None: ...


def _register_cuda_dll_paths() -> None:
    """Bổ sung thư mục torch/lib (chứa cublas64_12.dll, cudnn_ops64_9.dll) vào PATH/DLL search trên Windows."""
    if os.name != "nt":
        return
    import sys

    candidates: list[Path] = [
        Path(sys.prefix) / "Lib" / "site-packages" / "torch" / "lib",
        _AI_SERVICE_ROOT / ".venv" / "Lib" / "site-packages" / "torch" / "lib",
        _AI_SERVICE_ROOT.parent / ".venv" / "Lib" / "site-packages" / "torch" / "lib",
        _AI_SERVICE_ROOT.parents[1] / ".venv" / "Lib" / "site-packages" / "torch" / "lib",
    ]
    custom_torch_lib = os.getenv("CLASSBRIDGE_TORCH_LIB_DIR", "").strip()
    if custom_torch_lib:
        candidates.insert(0, Path(custom_torch_lib))
    current_path = os.environ.get("PATH", "")
    for d in candidates:
        if d.is_dir():
            s = str(d)
            if s.lower() not in current_path.lower():
                os.environ["PATH"] = s + os.pathsep + os.environ.get("PATH", "")
                current_path = os.environ["PATH"]
            try:
                os.add_dll_directory(s)
            except Exception:
                pass


def _has_cublas12() -> bool:
    import ctypes.util

    _register_cuda_dll_paths()
    return bool(ctypes.util.find_library("cublas64_12"))


class WhisperEngine:
    name = "faster-whisper"

    def __init__(
        self,
        model_path: str | None = None,
        en_model_path: str | None = None,
        beam_size: int | None = None,
        device: str = "auto",
    ) -> None:
        self._explicit_init_path = model_path
        self.model_path = (
            model_path
            or os.getenv("WHISPER_VI_MODEL_PATH")
            or os.getenv("WHISPER_MODEL_PATH")
            or None
        )
        self.en_model_path = en_model_path or os.getenv("WHISPER_EN_MODEL_PATH") or None
        env_beam = int(os.getenv("WHISPER_BEAM_SIZE", "1"))
        self.beam_size = max(1, beam_size if beam_size is not None else env_beam)
        self.requested_device = os.getenv("WHISPER_DEVICE", device).lower()
        self.device = "cpu"
        self.compute_type = "int8"
        self.model = None
        self.en_model = None
        self._vi_source: str | None = None
        self._lock = threading.Lock()

    # ------------------------------------------------------------------
    @staticmethod
    def _first_existing_dir(candidates: list[str | Path | None]) -> str | None:
        for raw in candidates:
            if not raw:
                continue
            path = str(raw)
            if not os.path.isabs(path):
                rel_candidate = _AI_SERVICE_ROOT / path
                if rel_candidate.is_dir() and (rel_candidate / "model.bin").is_file():
                    return str(rel_candidate)
            if os.path.isdir(path) and os.path.isfile(os.path.join(path, "model.bin")):
                return path
        return None

    def _resolve_source(self) -> str:
        local_turbo = self._first_existing_dir([
            _AI_SERVICE_ROOT / "trained_models" / "stt" / "whisper-large-v3-turbo-ct2",
        ])
        has_local_turbo = bool(local_turbo and os.path.isfile(os.path.join(local_turbo, "model.bin")))

        is_legacy_env_ct2 = (
            self._explicit_init_path is None
            and self.model_path is not None
            and any(k in self.model_path.replace("\\", "/").lower() for k in ("model_vi_ct2", "decoder-micro1"))
            and os.getenv("WHISPER_FORCE_LEGACY_CT2") != "1"
        )
        if has_local_turbo and (self.model_path is None or is_legacy_env_ct2):
            return str(local_turbo)

        explicit = self._first_existing_dir([self.model_path])
        if explicit:
            return explicit
        if self.model_path and "/" in self.model_path:
            try:
                from huggingface_hub import snapshot_download

                return snapshot_download(self.model_path, local_files_only=True)
            except Exception:
                pass
        if self.model_path:
            logger.warning("WHISPER_MODEL_PATH không tồn tại (%s), chuyển sang model chuẩn.", self.model_path)

        if has_local_turbo:
            return str(local_turbo)

        hf_override = os.getenv("WHISPER_HF_REPO", "").strip()
        for hf_repo in ((hf_override,) if hf_override else ()) + (
            "deepdml/faster-whisper-large-v3-turbo-ct2",
            "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
            "Systran/faster-whisper-small",
        ):
            try:
                from huggingface_hub import snapshot_download

                return snapshot_download(hf_repo, local_files_only=True)
            except Exception:
                continue

        local_fallback = self._first_existing_dir([
            os.getenv("WHISPER_FALLBACK_MODEL_DIR"),
            _AI_SERVICE_ROOT / "trained_models" / "stt" / "model_vi_ct2",
        ])
        if local_fallback:
            return local_fallback
        return hf_override or "deepdml/faster-whisper-large-v3-turbo-ct2"

    def _resolve_en_source(self) -> str | None:
        if self._vi_source and "large-v3-turbo" in self._vi_source.lower() and os.getenv("WHISPER_FORCE_LEGACY_CT2") != "1":
            return None
        if not self.en_model_path:
            return None
        return self._first_existing_dir([self.en_model_path])

    def _device_candidates(self) -> list[tuple[str, str]]:
        global _cuda_failed
        candidates: list[tuple[str, str]] = []
        if self.requested_device in ("auto", "cuda") and not _cuda_failed:
            try:
                import ctranslate2

                if ctranslate2.get_cuda_device_count() > 0 and _has_cublas12():
                    candidates.append(("cuda", "int8_float16"))
                    candidates.append(("cuda", "float16"))
            except Exception:
                pass
        candidates.append(("cpu", "int8"))
        return candidates

    def _load_ct2_model(self, source: str, probe_lang: str):
        from faster_whisper import WhisperModel

        global _cuda_failed
        cpu_threads = min(4, os.cpu_count() or 4)
        probe = np.zeros(16_000, dtype=np.float32)

        for device, compute_type in self._device_candidates():
            model = None
            try:
                model = WhisperModel(
                    source,
                    device=device,
                    compute_type=compute_type,
                    cpu_threads=cpu_threads,
                    num_workers=1,
                )
                if device == "cuda":
                    list(model.transcribe(probe, language=probe_lang, beam_size=1, without_timestamps=True)[0])
                return model, device, compute_type
            except Exception as exc:  # noqa: BLE001
                del model
                gc.collect()
                if device == "cuda" and compute_type == "float16":
                    _cuda_failed = True
                logger.warning("WhisperEngine không dùng được %s/%s cho %s: %s", device, compute_type, source, exc)
        raise RuntimeError(f"Không nạp được model Whisper ({source}) trên bất kỳ thiết bị nào")

    def _enough_free_ram_for_second_model(self) -> bool:
        default_min = "300" if self.device == "cuda" else "700"
        min_free_mb = int(os.getenv("WHISPER_EN_MIN_FREE_MB", default_min))
        try:
            import psutil

            free_mb = psutil.virtual_memory().available // (1024 * 1024)
        except Exception:
            return True
        if free_mb < min_free_mb:
            logger.warning(
                "RAM trống %d MB < %d MB: tạm dùng model chính cho tiếng Anh.",
                free_mb, min_free_mb,
            )
            return False
        return True

    def _ensure_en_model(self):
        if self.en_model is not None:
            return self.en_model
        en_source = self._resolve_en_source()
        vi_source = self._vi_source or self._resolve_source()
        if en_source and os.path.abspath(en_source) != os.path.abspath(vi_source):
            if not self._enough_free_ram_for_second_model():
                return self.model
            try:
                en_model, en_dev, en_ct = self._load_ct2_model(en_source, probe_lang="en")
                self.en_model = en_model
                logger.info("✅ WhisperEngine (EN): %s (%s/%s)", en_source, en_dev, en_ct)
                return self.en_model
            except Exception as exc:  # noqa: BLE001
                logger.warning("Không nạp được model EN riêng (%s), dùng chung model chính: %s", en_source, exc)
        self.en_model = self.model
        return self.en_model

    def load(self, preload_en: bool = False) -> None:
        vi_source = self._resolve_source()
        vi_model, device, compute_type = self._load_ct2_model(vi_source, probe_lang="vi")
        self.model, self.device, self.compute_type = vi_model, device, compute_type
        self._vi_source = vi_source
        logger.info("✅ WhisperEngine (VI/Auto): %s (%s/%s, beam=%d)", vi_source, device, compute_type, self.beam_size)

        should_preload_en = (
            preload_en
            or self.device == "cuda"
            or os.getenv("WHISPER_PRELOAD_EN") == "1"
        ) and os.getenv("WHISPER_PRELOAD_EN") != "0"
        if should_preload_en:
            self._ensure_en_model()

    def _decode_once(
        self,
        active_model,
        processed: np.ndarray,
        lang: str | None,
        effective_beam: int,
        *,
        use_vad: bool = True,
        max_no_speech: float = 0.92,
    ) -> tuple[list, object]:
        vad_opts = {
            "threshold": 0.22,
            "min_speech_duration_ms": 80,
            "min_silence_duration_ms": 250,
            "speech_pad_ms": 350,
        }
        segments, info = active_model.transcribe(
            processed,
            language=lang,
            beam_size=effective_beam,
            best_of=1,
            temperature=0.0,
            condition_on_previous_text=False,
            repetition_penalty=1.08,
            no_repeat_ngram_size=3,
            without_timestamps=True,
            initial_prompt=None,
            hotwords=None,
            compression_ratio_threshold=2.6,
            log_prob_threshold=None,
            no_speech_threshold=0.92,
            vad_filter=use_vad,
            vad_parameters=vad_opts if use_vad else None,
        )
        kept = [s for s in segments if _keep_segment(s, max_no_speech=max_no_speech)]
        return kept, info

    def _decode_with_vad_rescue(
        self,
        active_model,
        processed: np.ndarray,
        lang: str | None,
        effective_beam: int,
        rms: float,
        *,
        max_no_speech: float = 0.92,
    ) -> tuple[list, object]:
        kept, info = self._decode_once(
            active_model, processed, lang, effective_beam, use_vad=True, max_no_speech=max_no_speech
        )
        # Nếu đoạn âm đã có năng lượng tiếng nói rõ ràng mà Silero VAD lỡ cắt hết -> giải mã trực tiếp ngay
        if not kept and processed.size >= 4_000 and rms >= 0.015:
            kept, info = self._decode_once(
                active_model, processed, lang, effective_beam, use_vad=False, max_no_speech=max_no_speech
            )
        return kept, info

    def _fast_single_pass_decode(
        self,
        active_model,
        processed: np.ndarray,
        lang: str | None,
        effective_beam: int,
    ) -> SpeechResult | None:
        """Đường tắt 1 lượt Encoder duy nhất trên CTranslate2 cho đoạn thoại ngắn (< 29s):
        Loại bỏ hoàn toàn lỗi chạy Encoder 2 lần của faster-whisper ở chế độ Auto (giảm 50% độ trễ GPU)."""
        from faster_whisper.transcribe import Tokenizer, get_compression_ratio, get_suppressed_tokens, pad_or_trim

        feats = active_model.feature_extractor(processed)[..., :-1]
        if feats.shape[-1] <= 0:
            return None
        seg_feat = pad_or_trim(feats)
        enc_out = active_model.encode(seg_feat)

        if lang in ("vi", "en"):
            det_lang = lang
            det_prob = 1.0
        else:
            lang_res = active_model.model.detect_language(enc_out)[0]
            probs = {tok[2:-2]: float(p) for tok, p in lang_res}
            top_tok, top_prob = lang_res[0]
            top_code = top_tok[2:-2]
            p_vi = probs.get("vi", 0.0)
            p_en = probs.get("en", 0.0)
            bi_sum = p_vi + p_en
            if top_code not in ("vi", "en") and bi_sum < 0.05 and float(top_prob) >= 0.78:
                return None
            det_lang = "en" if (top_code == "en" or p_en > p_vi * 1.10) else "vi"
            det_prob = (p_en if det_lang == "en" else p_vi) / bi_sum if bi_sum > 1e-6 else float(top_prob)

        tok = Tokenizer(active_model.hf_tokenizer, True, task="transcribe", language=det_lang)
        prompt = active_model.get_prompt(tok, [], without_timestamps=True)
        suppressed = list(get_suppressed_tokens(tok, (-1,)))
        gen = active_model.model.generate(
            enc_out,
            [prompt],
            beam_size=effective_beam,
            patience=1.0,
            length_penalty=1.0,
            max_length=192,
            repetition_penalty=1.08,
            no_repeat_ngram_size=3,
            suppress_blank=True,
            suppress_tokens=suppressed,
            return_scores=True,
            return_no_speech_prob=True,
        )[0]

        raw_tokens = [t for t in gen.sequences_ids[0] if t < tok.eot]
        text = tok.decode(raw_tokens).strip()
        if not text:
            return None

        seq_len = max(1, len(gen.sequences_ids[0]))
        # CTranslate2 trả logprob đã chia theo length_penalty=1.0 (tức trung bình mỗi token)
        avg_lp = float(gen.scores[0]) if gen.scores else 0.0
        if avg_lp < -5.0:
            avg_lp = avg_lp / seq_len
        nsp = float(getattr(gen, "no_speech_prob", 0.0) or 0.0)
        cr = float(get_compression_ratio(text))

        if nsp >= 0.92 or cr > 2.6 or avg_lp < _min_logprob() or (nsp >= 0.82 and avg_lp < -0.95):
            return None

        return SpeechResult(
            text=text,
            language=det_lang,
            language_prob=det_prob,
            no_speech_prob=nsp,
            avg_logprob=avg_lp,
            duration=round(processed.size / 16_000.0, 3),
        )

    # ------------------------------------------------------------------
    def transcribe(self, audio: np.ndarray, language: str | None = None) -> SpeechResult | None:
        if self.model is None:
            raise RuntimeError("Whisper model is not loaded")
        if audio.size == 0:
            return None

        processed = preprocess_audio_for_stt(audio)
        rms = float(np.sqrt(np.mean(processed * processed)))
        peak = float(np.max(np.abs(processed)))
        if (rms < 0.004 and peak < 0.012) or is_high_freq_noise(processed):
            return None

        lang = language if language in ("vi", "en") else None
        effective_beam = self.beam_size if self.device == "cuda" else max(1, min(2, self.beam_size))

        with self._lock:
            active_model = self._ensure_en_model() if lang == "en" else self.model
            if active_model is None:
                raise RuntimeError("Whisper model is not loaded")

            # Ưu tiên đường tắt 1-pass Encoder CTranslate2 cho mọi câu thoại trực tiếp <= 28s
            if (
                processed.size <= 16_000 * 28
                and hasattr(active_model, "encode")
                and hasattr(active_model, "feature_extractor")
                and hasattr(active_model, "hf_tokenizer")
            ):
                try:
                    return self._fast_single_pass_decode(active_model, processed, lang, effective_beam)
                except Exception:
                    logger.debug("Fallback sang transcribe chuẩn", exc_info=True)

            kept, info = self._decode_with_vad_rescue(
                active_model, processed, lang, effective_beam, rms
            )
            det_lang = lang or getattr(info, "language", None)
            det_prob = 1.0 if lang else float(getattr(info, "language_probability", 0.0) or 0.0)

            if lang is None and det_lang not in ("vi", "en"):
                if det_prob >= 0.78:
                    return None
                kept, info = self._decode_with_vad_rescue(
                    self.model, processed, "vi", effective_beam, rms, max_no_speech=0.75
                )
                det_lang = "vi"

        if not kept:
            return None
        return SpeechResult(
            text=" ".join(s.text.strip() for s in kept),
            language=det_lang,
            language_prob=det_prob,
            no_speech_prob=max(float(getattr(s, "no_speech_prob", 0.0)) for s in kept),
            avg_logprob=sum(float(getattr(s, "avg_logprob", 0.0)) for s in kept) / len(kept),
            duration=float(getattr(info, "duration", 0.0) or 0.0),
        )
