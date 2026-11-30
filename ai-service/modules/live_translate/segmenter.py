"""
segmenter.py (modules/live_translate)
=======================================
Cắt luồng PCM 16 kHz thành CÂU NÓI (utterance) theo khung 50 ms siêu nhẹ (< 0.2 ms/khung):
- Giữ pre-roll 300 ms để không bao giờ cắt mất phụ âm đầu câu.
- Phát mệnh đề sớm ngay khi đã nói >= 2.0 s và có nhịp nghỉ tự nhiên 150 ms.
- Kết thúc câu nhanh sau 250 ms khoảng lặng (hoặc 300 ms cho từ ngắn "Dạ", "OK").
- Khi giảng liên tục >= 3.8 s không nghỉ, tự cắt tại khe năng lượng thấp nhất mà không lặp từ.
"""

from __future__ import annotations

import numpy as np

try:
    from scipy.signal import butter, sosfilt

    _SEG_HP_SOS: np.ndarray | None = np.asarray(
        butter(4, 100.0, btype="highpass", fs=16_000, output="sos"),
        dtype=np.float64,
    )
except Exception:
    _SEG_HP_SOS = None
    sosfilt = None

SAMPLE_RATE = 16_000
FRAME_SAMPLES = 800  # 50 ms / khung


class UtteranceSegmenter:
    def __init__(
        self,
        max_utterance_s: float = 3.8,
        pre_roll_frames: int = 6,   # 300 ms pre-roll (6 khung * 50 ms)
        min_samples: int = 2_400,   # giữ cả từ ngắn >= 0.15 s
    ) -> None:
        self.max_utterance_s = max_utterance_s
        self.max_samples = int(SAMPLE_RATE * max_utterance_s)
        self.pre_roll_frames = pre_roll_frames
        self.min_samples = min_samples
        self._carry = np.empty(0, dtype=np.float32)
        self._pre_roll: list[tuple[np.ndarray, float]] = []
        self._frames: list[np.ndarray] = []
        self._energies: list[float] = []
        self._speech = 0
        self._silence = 0
        self._noise_floor = 0.0035
        self._hp_zi = (
            np.zeros((_SEG_HP_SOS.shape[0], 2), dtype=np.float64)
            if _SEG_HP_SOS is not None
            else None
        )

    # ------------------------------------------------------------------
    def feed(self, samples: np.ndarray) -> list[np.ndarray]:
        """Nạp PCM float32 16 kHz; trả về danh sách câu nói đã hoàn thành (có thể rỗng)."""
        if samples.size == 0:
            return []
        sample_f32 = samples.astype(np.float32, copy=False)
        buf = np.concatenate([self._carry, sample_f32]) if self._carry.size else sample_f32
        usable = (len(buf) // FRAME_SAMPLES) * FRAME_SAMPLES
        self._carry = buf[usable:].copy() if usable < len(buf) else np.empty(0, dtype=np.float32)
        out: list[np.ndarray] = []
        for start in range(0, usable, FRAME_SAMPLES):
            utt = self._step(buf[start : start + FRAME_SAMPLES])
            if utt is not None:
                out.append(utt)
        return out

    def flush(self) -> np.ndarray | None:
        """Trả nốt câu đang dở (khi tắt mic / kết thúc phiên)."""
        if self._carry.size:
            rms = self._frame_rms(self._carry)
            self._frames.append(self._carry)
            self._energies.append(rms)
            if rms >= max(0.005, self._noise_floor * 1.12):
                self._speech += 1
            self._carry = np.empty(0, dtype=np.float32)
        if self._speech < 1:
            self._reset()
            return None
        return self._emit_all()

    # ------------------------------------------------------------------
    def _emit_all(self) -> np.ndarray | None:
        audio = np.concatenate(self._frames) if self._frames else None
        self._reset()
        if audio is None or len(audio) < self.min_samples:
            return None
        return audio

    def _reset(self) -> None:
        self._frames = []
        self._energies = []
        self._speech = 0
        self._silence = 0

    def _frame_rms(self, frame: np.ndarray) -> float:
        """Đo RMS sau khử DC và lọc thông cao bậc 4 (100 Hz) để bỏ tiếng ù quạt/điều hoà."""
        if frame.size == 0:
            return 0.0
        centered = frame.astype(np.float64) - float(np.mean(frame))
        if _SEG_HP_SOS is not None and sosfilt is not None and self._hp_zi is not None:
            filtered, self._hp_zi = sosfilt(_SEG_HP_SOS, centered, zi=self._hp_zi)
            if not np.all(np.isfinite(self._hp_zi)):
                self._hp_zi.fill(0.0)
                return float(np.sqrt(np.mean(centered * centered)))
            return float(np.sqrt(np.mean(filtered * filtered)))
        return float(np.sqrt(np.mean(centered * centered)))

    def _step(self, frame: np.ndarray) -> np.ndarray | None:
        rms = self._frame_rms(frame)

        # Trạng thái nghỉ: theo dõi ồn nền thích nghi, giữ 300 ms pre-roll bảo toàn đầu câu
        if not self._frames:
            self._noise_floor = min(0.015, max(0.003, 0.95 * self._noise_floor + 0.05 * rms))
            if rms < max(0.0075, self._noise_floor * 1.55):
                self._pre_roll.append((frame.copy(), rms))
                if len(self._pre_roll) > self.pre_roll_frames:
                    self._pre_roll.pop(0)
                return None
            self._frames = [f for f, _ in self._pre_roll] + [frame.copy()]
            self._energies = [e for _, e in self._pre_roll] + [rms]
            self._pre_roll = []
            self._speech, self._silence = 1, 0
            return None

        # Đang gom câu (vẫn cho phép _noise_floor hạ mượt nếu phòng yên lặng dần trong buổi giảng dài)
        if rms < self._noise_floor:
            self._noise_floor = max(0.003, 0.97 * self._noise_floor + 0.03 * rms)
        self._frames.append(frame.copy())
        self._energies.append(rms)
        sustain_th = max(0.005, self._noise_floor * 1.12)
        if rms >= sustain_th:
            self._speech += 1
            self._silence = 0
        else:
            self._silence += 1

        total = len(self._frames) * FRAME_SAMPLES
        # 1) Đã gom >= 2.0s và có nhịp ngắt hơi tự nhiên 150ms (3 khung) -> phát mệnh đề ngay
        if total >= int(SAMPLE_RATE * 2.0) and self._speech >= 8 and self._silence >= 3:
            return self._emit_all()
        # 2) Câu thông thường (>= 200ms tiếng nói) + nghỉ 250ms (5 khung) -> xuất câu ngay
        if self._speech >= 4 and self._silence >= 5:
            return self._emit_all()
        # 3) Từ ngắn ("Dạ", "Vâng", "OK" >= 100ms) + nghỉ 300ms (6 khung) -> không bỏ sót từ ngắn
        if self._speech >= 2 and self._silence >= 6:
            return self._emit_all()
        # 4) Nghỉ >= 400ms (8 khung): xuất nếu có tiếng nói, ngược lại bỏ xung tạp âm ngắn
        if self._silence >= 8:
            return self._emit_all() if self._speech >= 2 else self._drop()
        # 5) Nói liên tục >= max_utterance_s (3.8s) không nghỉ -> cắt mượt tại khe năng lượng thấp nhất
        if total >= self.max_samples:
            return self._split_at_dip()
        return None

    def _drop(self) -> None:
        self._reset()
        return None

    def _split_at_dip(self) -> np.ndarray | None:
        frames = self._frames
        energies = self._energies
        # Tìm khe năng lượng thấp nhất trong 0.8s cuối (16 khung * 50ms) để không cắt ngang âm tiết
        lo, hi = max(2, len(frames) - 18), max(3, len(frames) - 2)
        cut = min(range(lo, hi), key=lambda i: energies[i], default=len(frames))
        head = frames[:cut]
        self._frames = frames[cut:]
        self._energies = energies[cut:]
        sustain_th = max(0.005, self._noise_floor * 1.12)
        speech_flags = [e >= sustain_th for e in self._energies]
        self._speech = sum(1 for ok in speech_flags if ok)
        trailing_silence = 0
        for ok in reversed(speech_flags):
            if ok:
                break
            trailing_silence += 1
        self._silence = trailing_silence
        audio = np.concatenate(head) if head else None
        if audio is None or len(audio) < self.min_samples:
            return None
        return audio
