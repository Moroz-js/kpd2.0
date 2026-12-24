import { getCompanyGuestSession, getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CHUNK } from "@/lib/documents";
import { forbidden, isAdmin } from "@/lib/permissions";
import { companyChargeScope, companyProjectScope } from "@/lib/services/companies";
import { auditDocument, auditFields, matchesFile } from "@/lib/services/documents";

type Context = { params: Promise<{ id: string }> };
const missing = () => Response.json({ error: "Файл не найден" }, { status: 404 });

export async function GET(_req: Request, { params }: Context) {
  const { id } = await params;
  const guest = await getCompanyGuestSession();
  if (!guest && !isAdmin(await getSessionUser())) return forbidden();
  const company = guest && await prisma.company.findUnique({
    where: { id: guest.companyId, status: "active" }, select: { id: true, name: true },
  });
  if (guest && !company) return missing();
  const doc = await prisma.businessDocument.findFirst({
    where: { id, ready: true, ...(company && {
      visible: true,
      OR: [{ order: { project: companyProjectScope(company) } }, { charge: companyChargeScope(company) }],
    }) },
    select: { filename: true, size: true },
  });
  if (!doc?.filename) return missing();
  let position = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      const chunk = await prisma.documentChunk.findUniqueOrThrow({
        where: { documentId_position: { documentId: id, position } }, select: { data: true },
      });
      controller.enqueue(chunk.data);
      if (++position * CHUNK >= doc.size) controller.close();
    },
  });
  return new Response(stream, { headers: {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(doc.filename).replace(/'/g, "%27"),
    "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
  } });
}

// Small requests keep uploads under the serverless body limit. Publish only a complete, contiguous file.
export async function PUT(req: Request, { params }: Context) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user)) return forbidden();
  const { id } = await params;
  const position = Number(new URL(req.url).searchParams.get("part"));
  const draft = await prisma.businessDocument.findUnique({
    where: { id, ready: false, authorId: user.id }, select: { filename: true, size: true, _count: { select: { chunks: true } } },
  });
  if (!draft?.filename) return missing();
  const expected = Math.min(CHUNK, draft.size - position * CHUNK);
  if (position !== draft._count.chunks || expected <= 0 || Number(req.headers.get("content-length")) !== expected) {
    return Response.json({ error: "Неверный размер или порядок частей файла" }, { status: 400 });
  }
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length !== expected || (position === 0 && !matchesFile(draft.filename, data))) {
    return Response.json({ error: "Содержимое файла не соответствует формату" }, { status: 400 });
  }
  await prisma.$transaction(async (tx) => {
    await tx.documentChunk.create({ data: { documentId: id, position, data }, select: { position: true } });
    if ((position + 1) * CHUNK >= draft.size) {
      const doc = await tx.businessDocument.update({
        where: { id, ready: false }, data: { ready: true }, select: auditFields,
      });
      await auditDocument(tx, user.id, doc, true);
    }
  });
  return Response.json({ ok: true });
}
