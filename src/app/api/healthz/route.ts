import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  return json({ ok: true, service: "killswitch", time: Date.now() / 1000 });
}
