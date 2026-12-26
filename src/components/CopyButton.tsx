"use client";

import { useState } from "react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copyValue() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error("clipboard unavailable");
      }
      setFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "true");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      if (ok) {
        setFailed(false);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        return;
      }
      setFailed(true);
      setTimeout(() => setFailed(false), 1600);
    }
  }

  return (
    <button type="button" className="btn" onClick={() => void copyValue()}>
      {copied ? "Copied" : failed ? "Copy failed" : label}
    </button>
  );
}
