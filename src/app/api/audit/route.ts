import { isUser, requireUser } from "@/lib/auth";
import { listAudit, verifyAuditChain } from "@/lib/audit";
import { json } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (!isUser(user)) return user;
  const events = await listAudit(user.id);
  const chain = await verifyAuditChain(user.id);
  return json({
    events,
    headHash: chain.headHash,
    checkedCount: chain.checkedCount,
  });
}
