#!/usr/bin/env python3
"""Killswitch read-only probe agent.

Runs strictly READ-ONLY checks against monitored hosts and pushes the results to a
Killswitch server. It never writes, restarts, or stops anything on a monitored host:
every remote command is checked against an allowlist of read-only programs before
it is executed, and anything else is refused.

Targets are NOT hardcoded. Provide them with --config <file> (JSON, gitignored) or
environment variables. See examples/probe_targets.example.json.

Create the bot in the Killswitch dashboard first, then pass its bearer token.

Usage:
  python3 agent/killswitch_probe.py --config probe_targets.local.json \\
      --killswitch-url https://your-killswitch-host --bot-token "$BOT_TOKEN"
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import platform
import re
import shlex
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

# Programs the probe is allowed to run on a monitored host. All are read-only.
READ_ONLY_PROGRAMS = {"systemctl", "journalctl", "sha256sum", "stat", "cat", "grep", "tail", "head",
                      "ls", "wc", "find", "date", "awk", "sed", "sort", "uniq", "cut", "true"}
FORBIDDEN_SYSTEMCTL = {"start", "stop", "restart", "reload", "enable", "disable", "kill", "mask",
                       "unmask", "reset-failed", "daemon-reload", "edit", "set-property", "isolate"}
PROBE_INSTANCE_ID = uuid.uuid4().hex


def probe_identity() -> dict[str, str]:
    hostname = socket.gethostname()
    machine = hashlib.sha256(f"{platform.system()}|{platform.machine()}|{uuid.getnode()}".encode()).hexdigest()
    install_id = os.environ.get("KILLSWITCH_INSTALL_ID") or hashlib.sha256(
        f"{hostname}|{machine}".encode()
    ).hexdigest()[:32]
    return {
        "instance_id": PROBE_INSTANCE_ID,
        "install_id": install_id,
        "hostname": hostname,
        "machine_fingerprint": machine,
    }


class UnsafeCommand(Exception):
    pass


def assert_read_only(cmd: str) -> None:
    """Refuse any command that is not composed solely of allowlisted read-only programs."""
    if re.search(r"(?<![0-9<>])>>?|\btee\b|\$\(|`", cmd):
        raise UnsafeCommand(f"refused (redirection/substitution): {cmd}")
    for segment in re.split(r"\||;|&&", cmd):
        words = shlex.split(segment.strip())
        if not words:
            continue
        if words[0] == "sudo":
            words = [w for w in words[1:] if w != "-n"]
        if not words:
            continue
        prog = os.path.basename(words[0])
        if prog not in READ_ONLY_PROGRAMS:
            raise UnsafeCommand(f"refused (program {prog!r} not in read-only allowlist): {cmd}")
        if prog == "systemctl" and any(w in FORBIDDEN_SYSTEMCTL for w in words[1:]):
            raise UnsafeCommand(f"refused (systemctl mutation): {cmd}")
        if prog == "find" and any(w in ("-delete", "-exec", "-execdir", "-ok") for w in words):
            raise UnsafeCommand(f"refused (find mutation): {cmd}")
        if prog == "sed" and any(w.startswith("-i") for w in words[1:]):
            raise UnsafeCommand(f"refused (sed -i): {cmd}")


class Host:
    def __init__(self, ssh_alias: str | None = None, use_sudo: bool = False, timeout: float = 90):
        self.ssh_alias = ssh_alias
        self.use_sudo = use_sudo
        self.timeout = timeout

    def run(self, cmd: str) -> tuple[int, str]:
        if self.use_sudo and not cmd.startswith("sudo "):
            cmd = "sudo -n " + cmd
        assert_read_only(cmd)
        if self.ssh_alias:
            argv = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", self.ssh_alias, cmd]
        else:
            argv = ["bash", "-c", cmd]
        p = subprocess.run(argv, capture_output=True, text=True, timeout=self.timeout)
        return p.returncode, p.stdout


def check(rule, passed, severity="warning", detail=None, observed=None, expected=None):
    return {"rule": rule, "passed": bool(passed), "severity": severity, "detail": detail,
            "observed": observed, "expected": expected}


def unit_props(host: Host, unit: str) -> dict:
    props = "ActiveState,SubState,UnitFileState,Result,ExecMainStatus,NRestarts,ExecMainExitTimestamp,ExecMainStartTimestamp,LastTriggerUSec"
    rc, out = host.run(f"systemctl show {shlex.quote(unit)} -p {props} --no-pager")
    d = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            d[k] = v
    return d


def journal_counts(host: Host, unit: str, since: str) -> dict:
    rc, out = host.run(f"journalctl -u {shlex.quote(unit)} --since {shlex.quote(since)} --no-pager -o cat")
    lines = out.splitlines()
    tb = sum(1 for l in lines if "Traceback (most recent call last)" in l)
    err = [l for l in lines if re.search(r"\b(ERROR|CRITICAL)\b", l)]
    warn = sum(1 for l in lines if re.search(r"\bWARNING\b", l))
    groups: dict[str, int] = {}
    for l in err:
        key = re.sub(r"[0-9a-f]{16,}", "<hex>", l)
        key = re.sub(r"\d+", "N", key)[:120]
        groups[key] = groups.get(key, 0) + 1
    top = sorted(groups.items(), key=lambda kv: -kv[1])[:3]
    return {"lines": len(lines), "tracebacks": tb, "errors": len(err), "warnings": warn,
            "top_errors": top}


def file_sha256(host: Host, path: str) -> str | None:
    rc, out = host.run(f"sha256sum {shlex.quote(path)}")
    if rc != 0 or not out.strip():
        return None
    return out.split()[0]


def file_text(host: Host, path: str) -> str | None:
    rc, out = host.run(f"cat {shlex.quote(path)}")
    return out if rc == 0 else None


def file_mtime(host: Host, path: str) -> float | None:
    rc, out = host.run(f"stat -c %Y {shlex.quote(path)}")
    try:
        return float(out.strip())
    except ValueError:
        return None


def local_sha256(path: str) -> str | None:
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return None


def syntax_ok(text: str | None) -> bool:
    if text is None:
        return False
    try:
        ast.parse(text)
        return True
    except SyntaxError:
        return False


def systemd_time_epoch(s: str) -> float | None:
    # e.g. "Fri 2026-12-25 15:21:09 UTC"
    m = re.search(r"(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)?(?: ([A-Z]+))?", s or "")
    if not m:
        return None
    import calendar
    t = time.strptime(m.group(1) + " " + m.group(2), "%Y-%m-%d %H:%M:%S")
    if (m.group(3) or "UTC") == "UTC":
        return calendar.timegm(t)
    return time.mktime(t)


def probe_service(host: Host, t: dict) -> dict:
    """A long-running systemd service that should be active."""
    u = t["unit"]
    p = unit_props(host, u)
    checks = [check("service_active", p.get("ActiveState") == "active" and p.get("SubState") == "running",
                    "critical",
                    f"{u}: {p.get('ActiveState')}/{p.get('SubState')}, enabled={p.get('UnitFileState')}, restarts={p.get('NRestarts')}",
                    observed=f"{p.get('ActiveState')}/{p.get('SubState')}", expected="active/running")]
    j = journal_counts(host, u, t.get("journal_since", "-24h"))
    checks.append(check("no_tracebacks_24h", j["tracebacks"] <= t.get("max_tracebacks", 0), "critical",
                        f"{j['tracebacks']} tracebacks in {j['lines']} journal lines (24h)", observed=j["tracebacks"], expected=0))
    max_err = t.get("max_errors_24h")
    if max_err is not None:
        top = "; ".join(f"{n}x {k}" for k, n in j["top_errors"])
        checks.append(check("journal_errors_24h", j["errors"] <= max_err, "warning",
                            f"{j['errors']} ERROR lines in 24h (limit {max_err})" + (f"; top: {top}" if top else ""),
                            observed=j["errors"], expected=max_err))
    for extra in t.get("extra_checks", []):
        checks.append(run_extra(host, extra))
    return {"checks": checks, "running": checks[0]["passed"], "journal": j}


def probe_expected_inactive(host: Host, t: dict) -> dict:
    u = t["unit"]
    p = unit_props(host, u)
    inactive = p.get("ActiveState") == "inactive"
    disabled = p.get("UnitFileState") in ("disabled", "masked")
    checks = [
        check("stays_inactive", inactive, "critical", f"{u}: {p.get('ActiveState')}/{p.get('SubState')}",
              observed=p.get("ActiveState"), expected="inactive"),
        check("stays_disabled", disabled, "critical", f"{u}: UnitFileState={p.get('UnitFileState')}",
              observed=p.get("UnitFileState"), expected="disabled"),
    ]
    return {"checks": checks, "running": False}


def probe_timer(host: Host, t: dict) -> dict:
    u = t["unit"]
    svc = unit_props(host, u + ".service")
    tim = unit_props(host, u + ".timer")
    checks = [check("timer_enabled_active", tim.get("ActiveState") == "active", "critical",
                    f"{u}.timer: {tim.get('ActiveState')}/{tim.get('UnitFileState')}",
                    observed=tim.get("ActiveState"), expected="active")]
    ok = svc.get("Result") == "success" and svc.get("ExecMainStatus") == "0"
    detail = f"{u}.service last result={svc.get('Result')} exit={svc.get('ExecMainStatus')} finished={svc.get('ExecMainExitTimestamp')}"
    if t.get("failure_log"):
        rc, tail = host.run(f"tail -n {int(t.get('failure_log_lines', 3))} {shlex.quote(t['failure_log'])}")
        if tail.strip():
            detail += " | log: " + " / ".join(x.strip() for x in tail.strip().splitlines())[-300:]
    checks.append(check("last_run_success", ok, t.get("fail_severity", "warning"), detail,
                        observed=f"{svc.get('Result')}/{svc.get('ExecMainStatus')}", expected="success/0"))
    last = systemd_time_epoch(svc.get("ExecMainExitTimestamp", ""))
    if last is None:
        # oneshot currently running: exit timestamp is cleared, fall back to the timer's last trigger
        last = systemd_time_epoch(tim.get("LastTriggerUSec", "")) or systemd_time_epoch(svc.get("ExecMainStartTimestamp", ""))
    age = time.time() - last if last else None
    if t.get("max_age_s"):
        checks.append(check("last_run_fresh", age is not None and age <= t["max_age_s"], "warning",
                            f"last finished {age/60:.1f} min ago (limit {t['max_age_s']/60:.0f} min)" if age is not None else "no last-run timestamp",
                            observed=round(age) if age is not None else None, expected=t["max_age_s"]))
    j = journal_counts(host, u + ".service", t.get("journal_since", "-24h"))
    checks.append(check("no_tracebacks_24h", j["tracebacks"] == 0, "critical", f"{j['tracebacks']} tracebacks (24h)",
                        observed=j["tracebacks"], expected=0))
    for extra in t.get("extra_checks", []):
        checks.append(run_extra(host, extra))
    return {"checks": checks, "running": tim.get("ActiveState") == "active", "last_run_age_s": age, "journal": j}


def run_extra(host: Host, extra: dict) -> dict:
    kind = extra["type"]
    if kind == "file_contains":
        text = file_text(host, extra["path"])
        found = text is not None and re.search(extra["pattern"], text) is not None
        det = extra.get("detail_ok") if found else extra.get("detail_fail")
        return check(extra["rule"], found, extra.get("severity", "critical"),
                     det or (f"pattern found in {os.path.basename(extra['path'])}" if found else f"pattern NOT found in {os.path.basename(extra['path'])}"),
                     observed="present" if found else "absent", expected="present")
    if kind == "file_absent":
        rc, out = host.run(f"stat -c %Y {shlex.quote(extra['path'])}")
        absent = rc != 0
        return check(extra["rule"], absent, extra.get("severity", "warning"),
                     extra.get("detail_ok") if absent else extra.get("detail_fail"),
                     observed="absent" if absent else "present", expected="absent")
    if kind == "log_pattern_count":
        rc, out = host.run(f"grep -c {shlex.quote(extra['pattern'])} {shlex.quote(extra['path'])}")
        try:
            n = int(out.strip().splitlines()[0])
        except (ValueError, IndexError):
            n = 0
        limit = int(extra.get("max", 0))
        rc2, last = host.run(f"grep {shlex.quote(extra['pattern'])} {shlex.quote(extra['path'])} | tail -n 1")
        rc3, first = host.run(f"grep {shlex.quote(extra['pattern'])} {shlex.quote(extra['path'])} | head -n 1")
        return check(extra["rule"], n <= limit, extra.get("severity", "warning"),
                     f"{n} lines matching '{extra['pattern']}' in {os.path.basename(extra['path'])} (limit {limit})"
                     + (f"; first: {first.strip()[:60]}; latest: {last.strip()[:140]}" if n else ""),
                     observed=n, expected=limit)
    if kind == "file_fresh":
        mt = file_mtime(host, extra["path"])
        age = time.time() - mt if mt else None
        return check(extra["rule"], age is not None and age <= extra["max_age_s"], extra.get("severity", "warning"),
                     f"{os.path.basename(extra['path'])} updated {age/60:.1f} min ago (limit {extra['max_age_s']/60:.0f} min)" if age is not None else "file missing/unreadable",
                     observed=round(age) if age is not None else None, expected=extra["max_age_s"])
    raise ValueError(f"unknown extra check type {kind}")


def probe_files(host_remote: Host, t: dict, local_root: str | None) -> dict:
    checks = []
    for f in t["files"]:
        rpath = f["remote"]
        text = file_text(host_remote, rpath)
        rsha = file_sha256(host_remote, rpath)
        name = f.get("name") or os.path.basename(rpath)
        ok = syntax_ok(text)
        checks.append(check(f"syntax_ok:{name}", ok, "critical",
                            f"{name}: {'parses as Python' if ok else 'missing or syntax error'} ({len(text or '')} bytes)",
                            observed=rsha[:12] if rsha else None, expected="valid python"))
        if local_root and f.get("local"):
            lsha = local_sha256(os.path.join(local_root, f["local"]))
            same = bool(lsha and rsha and lsha == rsha)
            checks.append(check(f"matches_reference:{name}", same, "warning",
                                f"{name}: remote sha256 {str(rsha)[:12]} vs reference {str(lsha)[:12]} -> {'identical' if same else 'DRIFT'}",
                                observed=str(rsha)[:12], expected=str(lsha)[:12]))
    return {"checks": checks, "running": True}


def api(url, path, payload=None, token=None, method="POST"):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url.rstrip("/") + path, data=data, method=method,
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}"), (time.time() - t0) * 1000
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), (time.time() - t0) * 1000


def load_state(path):
    try:
        return json.load(open(path))
    except (OSError, ValueError):
        return {}


def save_state(path, state):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(state, f)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Read-only Killswitch probe agent")
    ap.add_argument("--config", default=os.environ.get("KILLSWITCH_PROBE_CONFIG"))
    ap.add_argument("--killswitch-url", default=os.environ.get("KILLSWITCH_URL", "http://127.0.0.1:3000"))
    ap.add_argument("--bot-token", default=os.environ.get("KILLSWITCH_BOT_TOKEN"))
    ap.add_argument("--dry-run", action="store_true", help="run checks and print results, do not push")
    ap.add_argument("--out", help="write full JSON report to this local file")
    args = ap.parse_args(argv)
    if not args.config:
        ap.error("--config or KILLSWITCH_PROBE_CONFIG is required")
    cfg = json.load(open(args.config))
    token = args.bot_token
    if not args.dry_run and not token:
        ap.error("--bot-token or KILLSWITCH_BOT_TOKEN is required unless --dry-run")

    hosts = {name: Host(h.get("ssh_alias"), h.get("use_sudo", False)) for name, h in cfg["hosts"].items()}
    report = {"started_at": time.time(), "targets": []}

    for t in cfg["targets"]:
        host = hosts[t["host"]]
        t0 = time.time()
        kind = t["kind"]
        if kind == "service":
            res = probe_service(host, t)
        elif kind == "expected_inactive":
            res = probe_expected_inactive(host, t)
        elif kind == "timer":
            res = probe_timer(host, t)
        elif kind == "files":
            res = probe_files(host, t, cfg.get("local_reference_root"))
        else:
            raise ValueError(kind)
        res["elapsed_ms"] = round((time.time() - t0) * 1000)
        failed = [c for c in res["checks"] if not c["passed"]]
        if kind == "service" and not res["running"]:
            status = "down"
        elif failed:
            status = "warning"
        else:
            status = "ok"
        entry = {"bot": t["bot"], "label": t.get("label"), "owner": t.get("owner"), "kind": kind,
                 "status": status, "checks": res["checks"], "failed": len(failed), "elapsed_ms": res["elapsed_ms"]}
        report["targets"].append(entry)

        if args.dry_run:
            continue
        msg = "; ".join(c["detail"] or c["rule"] for c in failed) or "all checks passed"
        target_token = t.get("bot_token") or token
        code, body, ms = api(args.killswitch_url, "/api/v1/heartbeat", {
            "status": status, "message": msg[:900], "source": "probe", "checks": res["checks"],
            **probe_identity(),
        }, token=target_token)
        entry["push"] = {"http": code, "latency_ms": round(ms, 1), "killswitch_status": body.get("status")}

    report["finished_at"] = time.time()
    if args.out:
        with open(args.out, "w") as f:
            json.dump(report, f, indent=2, default=str)
    for e in report["targets"]:
        print(f"[{e['status'].upper():7}] {e['bot']:28} checks={len(e['checks'])} failed={e['failed']} probe={e['elapsed_ms']}ms push={e.get('push', e.get('push_error', 'dry-run'))}")
        for c in e["checks"]:
            print(f"     {'PASS' if c['passed'] else 'FAIL'} {c['rule']:34} {c['severity']:8} {c['detail']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
