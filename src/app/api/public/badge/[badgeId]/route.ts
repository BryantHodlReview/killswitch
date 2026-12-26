import { badgeForBotId, badgeResponse, demoBadge, unknownBadge } from "@/lib/public-badge";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ badgeId: string }> }) {
  const { badgeId } = await context.params;
  const raw = decodeURIComponent(badgeId || "");
  if (!raw.endsWith(".svg")) return badgeResponse(unknownBadge());
  const id = raw.slice(0, -4);
  if (id === "demo") return badgeResponse(demoBadge());
  return badgeResponse(await badgeForBotId(id));
}
