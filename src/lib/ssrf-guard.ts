import { allowPrivateWebhooks, assertSafeWebhookUrl, type UrlCheck } from "./ssrf";

export { allowPrivateWebhooks, isPrivateIp } from "./ssrf";

export async function guardWebhookUrl(
  raw: string,
  opts: { allowPrivate?: boolean } = {},
): Promise<UrlCheck> {
  const allowPrivate = opts.allowPrivate ?? allowPrivateWebhooks();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "Webhook URL is not valid" };
  }
  if (!allowPrivate && url.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use https" };
  }
  return assertSafeWebhookUrl(raw, { allowPrivate });
}
