import os
import threading
import time


_lock = threading.Lock()
_events = {}


def request_limit_exceeded(bucket, limit, window_seconds):
    """Giới hạn tốc độ theo IP đã được tắt mặc định để toàn bộ lớp học truy cập qua
    Cloudflare Tunnel / mạng Wi-Fi trường dùng chung IP không bị chặn nhầm HTTP 429."""
    if os.getenv("ENABLE_REQUEST_LIMITS", "").strip().lower() not in ("1", "true", "yes"):
        return False

    now = time.monotonic()
    cutoff = now - window_seconds
    with _lock:
        recent = [stamp for stamp in _events.get(bucket, []) if stamp > cutoff]
        if len(recent) >= limit:
            _events[bucket] = recent
            return True
        recent.append(now)
        _events[bucket] = recent
        return False
