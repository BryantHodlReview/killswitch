"""Killswitch drop-in bot SDK.

MIT License. Zero dependencies. Python 3 stdlib only.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import threading
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, Optional


def format_heartbeat_payload(bot_id: str, metrics: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    payload = dict(metrics or {})
    payload.setdefault("status", "ok")
    payload.setdefault("message", f"heartbeat from {bot_id}")
    payload["bot_id"] = bot_id
    return payload


def verify_webhook_signature(
    raw_body: str,
    signature_header: str,
    secret: str,
    timestamp: Optional[str] = None,
) -> bool:
    if not raw_body or not signature_header or not secret:
        return False
    provided = signature_header[7:] if signature_header.startswith("sha256=") else signature_header
    signed = f"{timestamp}.{raw_body}" if timestamp else raw_body
    expected = hmac.new(secret.encode("utf-8"), signed.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, provided)


class KillswitchClient:
    def __init__(self, base_url: str, api_key: str, bot_id: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.bot_id = bot_id

    def heartbeat(self, metrics: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        body = json.dumps(format_heartbeat_payload(self.bot_id, metrics)).encode("utf-8")
        request = urllib.request.Request(
            f"{self.base_url}/api/v1/heartbeat",
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                raw = response.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8")
            raise RuntimeError(detail or f"Heartbeat failed ({error.code})") from error

    def verify_webhook_signature(
        self,
        raw_body: str,
        signature_header: str,
        secret: str,
        timestamp: Optional[str] = None,
    ) -> bool:
        return verify_webhook_signature(raw_body, signature_header, secret, timestamp)

    def run_heartbeat_loop(
        self,
        interval_s: float,
        get_metrics: Callable[[], Dict[str, Any]],
        stop_event: Optional[threading.Event] = None,
    ) -> threading.Event:
        halt = stop_event or threading.Event()

        def loop() -> None:
            while not halt.is_set():
                self.heartbeat(get_metrics())
                halt.wait(max(1.0, float(interval_s)))

        thread = threading.Thread(target=loop, name=f"killswitch-{self.bot_id}", daemon=True)
        thread.start()
        return halt
