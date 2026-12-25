import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  const now = Date.now() / 1000;
  return json({
    generated_at: now,
    bots: [
      {
        name: "sol-momentum",
        label: "SOL momentum bot",
        status: "green",
        heartbeat_age_s: 12,
        timeout_s: 300,
        kill_switch: "disarmed",
        message: "All hard rules passing. Last fill 18s ago.",
        rules: [{ rule: "mcap_floor", passed: true, severity: "warning", detail: "mcap 82,000 ≥ 50,000" }],
      },
      {
        name: "base-arb-bot",
        label: "Base arb bot",
        status: "warning",
        heartbeat_age_s: 41,
        timeout_s: 180,
        kill_switch: "disarmed",
        message: "max_slippage_bps failed: observed 48, cap 30.",
        rules: [{ rule: "max_slippage_bps", passed: false, severity: "warning", detail: "48 bps > 30 bps cap" }],
      },
      {
        name: "silent-scanner",
        label: "Silent scanner",
        status: "down",
        heartbeat_age_s: 1840,
        timeout_s: 120,
        kill_switch: "disarmed",
        message: "No heartbeat for 31 minutes. The process looks dead.",
        rules: [],
      },
      {
        name: "vault-guard",
        label: "Vault guard",
        status: "warning",
        heartbeat_age_s: 19,
        timeout_s: 300,
        kill_switch: "armed",
        message: "max_outflow breached: 2.4 SOL left the watched wallet.",
        rules: [{ rule: "max_outflow", passed: false, severity: "critical", detail: "2.4 SOL outflow > 1.0 SOL cap" }],
      },
    ],
  });
}
