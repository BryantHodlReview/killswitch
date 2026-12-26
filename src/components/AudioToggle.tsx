"use client";

import { useState } from "react";
import { setDreadAudio } from "@/lib/dreadAudio";

export function AudioToggle() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <button
      className={`btn audio-toggle${on ? " is-on" : ""}`}
      type="button"
      aria-pressed={on}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const next = await setDreadAudio(!on);
          setOn(next);
        } finally {
          setBusy(false);
        }
      }}
    >
      {on ? "AUDIO ON" : "AUDIO OFF"}
    </button>
  );
}
