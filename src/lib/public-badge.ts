import { sqlOne } from "./db";
import { xmlEscape } from "./public-badge-shared";

export { badgeHtml, badgeMarkdown, PUBLIC_APP_URL, xmlEscape } from "./public-badge-shared";

export type BadgeTone = "online" | "paused" | "alert" | "demo" | "unknown";

export type BadgeModel = {
  status: number;
  left: string;
  right: string;
  tone: BadgeTone;
};

const TONE_COLOR: Record<BadgeTone, string> = {
  online: "#10b981",
  paused: "#e11d48",
  alert: "#f59e0b",
  demo: "#10b981",
  unknown: "#94a3b8",
};

export function badgeStatusForBot(bot: { status: string; kill_switch: string }): BadgeModel {
  if (bot.kill_switch === "armed" || bot.status === "paused") {
    return { status: 200, left: "PROTECTED BY KILLSWITCH", right: "PAUSED · KILL SWITCH", tone: "paused" };
  }
  if (bot.status === "down" || bot.status === "warning" || bot.status === "pending") {
    return { status: 200, left: "PROTECTED BY KILLSWITCH", right: "ALERT · STALE", tone: "alert" };
  }
  return { status: 200, left: "PROTECTED BY KILLSWITCH", right: "ONLINE · ARMED", tone: "online" };
}

export function demoBadge(): BadgeModel {
  return { status: 200, left: "PROTECTED BY KILLSWITCH", right: "LIVE v1.9", tone: "demo" };
}

export function unknownBadge(): BadgeModel {
  return { status: 404, left: "KILLSWITCH", right: "UNREGISTERED", tone: "unknown" };
}

export function renderBadgeSvg(model: BadgeModel): string {
  const left = xmlEscape(model.left);
  const right = xmlEscape(model.right);
  const color = TONE_COLOR[model.tone];
  const label = xmlEscape(`${model.left} ${model.right}`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="360" height="40" viewBox="0 0 360 40" role="img" aria-label="${label}">
  <rect width="360" height="40" rx="2" fill="#040507" stroke="${color}" stroke-width="2"/>
  <rect x="2" y="2" width="8" height="36" fill="${color}"/>
  <text x="20" y="25" fill="#f4f6fa" font-family="Verdana, Geneva, sans-serif" font-size="11" font-weight="700">${left}</text>
  <text x="348" y="25" text-anchor="end" fill="${color}" font-family="Verdana, Geneva, sans-serif" font-size="11" font-weight="700">${right}</text>
</svg>`;
}

export function badgeResponse(model: BadgeModel): Response {
  return new Response(renderBadgeSvg(model), {
    status: model.status,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=30, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function badgeForBotId(botId: string): Promise<BadgeModel> {
  const id = botId.trim();
  if (!id || id.length > 80) return unknownBadge();
  const bot = await sqlOne<{ status: string; kill_switch: string }>(
    "select status, kill_switch from bots where id = $1",
    [id],
  );
  if (!bot) return unknownBadge();
  return badgeStatusForBot(bot);
}

