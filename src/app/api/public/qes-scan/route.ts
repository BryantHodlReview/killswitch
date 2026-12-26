import { clientIp, json, publicQesRateLimit, rateLimit, readJson } from "@/lib/http";
import { resolvePublicScanTarget, runPublicQesScan } from "@/lib/public-qes";
import { recordPublicQesFeed } from "@/lib/public-qes-feed";
import { rejectIfSecretLeak } from "@/lib/security-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!rateLimit(`public-qes:ip:${ip}`, publicQesRateLimit(), 10 * 60_000)) {
    return json(
      { error: "Too many public QES scans. Wait a few minutes and try again.", code: "RATE_LIMITED" },
      429,
      { "Retry-After": "600" },
    );
  }
  try {
    const body = await readJson(request);
    const leak = await rejectIfSecretLeak(null, body);
    if (leak) return leak;
    const target = resolvePublicScanTarget(String(body.chain || "auto"), String(body.address || ""));
    if (!target.ok) return json({ error: target.error }, 400);
    const scan = await runPublicQesScan(target.chain, target.address);
    try {
      await recordPublicQesFeed(scan);
    } catch {
      // The scan result still returns if the privacy-preserving feed write fails.
    }
    return json(scan);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Public QES scan failed";
    if (/JSON|Body too large|object required/i.test(message)) {
      return json({ error: message }, 400);
    }
    return json(
      {
        error: "Public chain endpoint is temporarily unavailable. Try again shortly.",
        code: "QES_UPSTREAM_UNAVAILABLE",
      },
      503,
    );
  }
}
