"use client";

import { useState } from "react";
import { CopyButton } from "./CopyButton";

const TEMPLATES = [
  {
    id: "node",
    label: "Node / TypeScript Bot (3 lines)",
    code: `import { createKillswitchClient } from "./agent/killswitch_sdk.ts";
const ks = createKillswitchClient({ baseUrl: process.env.KILLSWITCH_URL!, apiKey: process.env.BOT_TOKEN!, botId: "sol-momentum" });
ks.startHeartbeatLoop(15000, () => ({ status: "ok", message: "alive" }));`,
  },
  {
    id: "python",
    label: "Python Trading Bot (3 lines)",
    code: `from agent.killswitch_sdk import KillswitchClient
ks = KillswitchClient("https://killswitch.apps.grok.bot", "BOT_TOKEN", "sol-momentum")
ks.run_heartbeat_loop(15, lambda: {"status": "ok", "message": "alive"})`,
  },
  {
    id: "webhook",
    label: "Solana / Base Bot + Kill-Switch Webhook Receiver",
    code: `import { createKillswitchClient } from "./agent/killswitch_sdk.ts";
const ks = createKillswitchClient({ baseUrl: process.env.KILLSWITCH_URL!, apiKey: process.env.BOT_TOKEN!, botId: "base-arb-bot" });
// In your webhook receiver:
const rawBody = await request.text();
const ok = ks.verifyWebhookSignature(rawBody, request.headers.get("x-killswitch-signature") || "", process.env.KILL_SWITCH_SECRET!, request.headers.get("x-killswitch-timestamp") || "");
if (!ok) return new Response("invalid signature", { status: 401 });
// HMAC-SHA256 over timestamp + "." + rawBody, compared in constant time.`,
  },
] as const;

export function SdkTemplates() {
  const [active, setActive] = useState<(typeof TEMPLATES)[number]["id"]>("node");
  const current = TEMPLATES.find((item) => item.id === active) ?? TEMPLATES[0];

  return (
    <section className="card sdk-templates">
      <div className="tabs" role="tablist" aria-label="SDK starter templates">
        {TEMPLATES.map((item) => (
          <button
            key={item.id}
            className={`tab${item.id === active ? " active" : ""}`}
            type="button"
            role="tab"
            aria-selected={item.id === active}
            onClick={() => setActive(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="copy-row">
        <CopyButton value={current.code} label="Copy" />
      </div>
      <pre>{current.code}</pre>
    </section>
  );
}
