import { getSessionUser } from "@/lib/auth";
import { forbidden, isAdmin } from "@/lib/permissions";
import { documentUrl } from "@/lib/documents";
import { documentTitle } from "@/lib/services/document-title";

export async function POST(req: Request) {
  if (!isAdmin(await getSessionUser())) return forbidden();
  const input = await req.json().catch(() => null);
  const url = typeof input?.url === "string" && input.url.length <= 4096 && documentUrl(input.url);
  return Response.json({ title: url ? await documentTitle(url) : null });
}
