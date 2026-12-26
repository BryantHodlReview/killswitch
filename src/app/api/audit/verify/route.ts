import { isUser, requireUser } from "@/lib/auth";
import { verifyAuditChain } from "@/lib/audit";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  return json(await verifyAuditChain(user.id));
}
