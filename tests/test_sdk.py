"""Killswitch drop-in SDK tests. Run: python3 -m pytest -q tests/test_sdk.py"""
import hashlib
import hmac
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "agent"))

from killswitch_sdk import (  # noqa: E402
    KillswitchClient,
    format_heartbeat_payload,
    verify_webhook_signature,
)


def test_heartbeat_payload_formatting():
    payload = format_heartbeat_payload("sol-momentum", {"status": "ok", "message": "alive"})
    assert payload["status"] == "ok"
    assert payload["message"] == "alive"
    assert payload["bot_id"] == "sol-momentum"

    defaults = format_heartbeat_payload("base-arb-bot")
    assert defaults["status"] == "ok"
    assert defaults["message"] == "heartbeat from base-arb-bot"
    assert defaults["bot_id"] == "base-arb-bot"


def test_hmac_sha256_signature_verification():
    secret = "kill-switch-secret"
    raw_body = '{"kind":"KILL_SWITCH","bot":"sol-momentum"}'
    digest = hmac.new(secret.encode("utf-8"), raw_body.encode("utf-8"), hashlib.sha256).hexdigest()
    assert verify_webhook_signature(raw_body, f"sha256={digest}", secret) is True
    assert verify_webhook_signature(raw_body, digest, secret) is True
    assert verify_webhook_signature(raw_body, f"sha256={digest}", "wrong-secret") is False
    assert verify_webhook_signature(raw_body, "sha256=deadbeef", secret) is False

    timestamp = "1710000000"
    signed = hmac.new(
        secret.encode("utf-8"),
        f"{timestamp}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    assert verify_webhook_signature(raw_body, f"sha256={signed}", secret, timestamp) is True
    assert verify_webhook_signature(raw_body, f"sha256={signed}", secret, "1710000001") is False

    client = KillswitchClient("https://killswitch.apps.grok.bot", "bot-token", "sol-momentum")
    assert client.bot_id == "sol-momentum"
    assert client.verify_webhook_signature(raw_body, f"sha256={digest}", secret) is True
    assert callable(client.heartbeat)
    assert callable(client.run_heartbeat_loop)
