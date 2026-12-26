"use client";

import { useState } from "react";
import { CopyButton } from "./CopyButton";

const SNIPPETS = {
  curl: `curl -X POST "$KILLSWITCH_URL/api/v1/heartbeat" \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"ok","message":"alive","instance_id":"bot-1","install_id":"install-1","hostname":"bot-host"}'`,
  python: `import json, os, urllib.request
req = urllib.request.Request(
    os.environ["KILLSWITCH_URL"].rstrip("/") + "/api/v1/heartbeat",
    data=json.dumps({"status": "ok", "message": "alive", "instance_id": "bot-1", "install_id": "install-1", "hostname": "bot-host"}).encode(),
    headers={"Authorization": "Bearer " + os.environ["BOT_TOKEN"], "Content-Type": "application/json"},
    method="POST",
)
print(urllib.request.urlopen(req, timeout=10).read().decode())`,
  node: `await fetch(process.env.KILLSWITCH_URL + "/api/v1/heartbeat", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + process.env.BOT_TOKEN,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ status: "ok", message: "alive", instance_id: "bot-1", install_id: "install-1", hostname: "bot-host" }),
});`,
};

export function Quickstart() {
  const [tab, setTab] = useState<keyof typeof SNIPPETS>("curl");
  return (
    <div>
      <div className="tabs">
        {(["curl", "python", "node"] as const).map((key) => (
          <button key={key} type="button" className={`tab ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            {key === "curl" ? "curl" : key === "python" ? "Python" : "Node"}
          </button>
        ))}
      </div>
      <pre>{SNIPPETS[tab]}</pre>
      <div style={{ marginTop: 10 }}>
        <CopyButton value={SNIPPETS[tab]} label="Copy snippet" />
      </div>
    </div>
  );
}
