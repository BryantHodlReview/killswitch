"""Read-only probe safety tests. Run: python3 -m pytest -q tests/test_probe.py"""
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "agent"))

from killswitch_probe import UnsafeCommand, assert_read_only  # noqa: E402


@pytest.mark.parametrize("cmd", [
    "systemctl show foo -p ActiveState",
    "sudo -n journalctl -u foo --since -24h --no-pager -o cat",
    "grep send failed /var/log/x | tail -n 1",
    "sha256sum /opt/x.py",
])
def test_read_only_allowed(cmd):
    assert_read_only(cmd)


@pytest.mark.parametrize("cmd", [
    "systemctl restart foo",
    "sudo -n systemctl stop foo",
    "rm -rf /opt/x",
    "echo hi > /opt/x",
    "cat a | tee b",
    "sed -i s/a/b/ f",
    "find / -delete",
    "python3 trade.py",
    "cat $(echo /etc/shadow)",
])
def test_mutations_refused(cmd):
    with pytest.raises(UnsafeCommand):
        assert_read_only(cmd)
