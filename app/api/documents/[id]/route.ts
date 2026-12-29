import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { forbidden, isAdmin } from "@/lib/permissions";
import { documentFields, documentKinds } from "@/lib/documents";
import { auditDocument, auditFields, patchDocument } from "@/lib/services/documents";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Context) {
  if (!isAdmin(await getSessionUser())) return forbidden();
  const { id } = await params;
  const doc = await prisma.businessDocument.findUnique({ where: { id, ready: true }, select: { orderId: true } });
  if (!doc) return Response.json({ error: "Документ не найден" }, { status: 404 });
  const patch = patchDocument.safeParse(await req.json().catch(() => null));
  if (!patch.success || (patch.data.kind && !documentKinds[doc.orderId ? "order" : "charge"].includes(patch.data.kind))) {
    return Response.json({ error: "Проверьте тип и название" }, { status: 400 });
  }
  return Response.json(await prisma.businessDocument.update({ where: { id }, data: patch.data, select: documentFields }));
}

export async function DELETE(_req: Request, { params }: Context) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user)) return forbidden();
  const { id } = await params;
  await prisma.$transaction(async (tx) => {
    const doc = await tx.businessDocument.delete({ where: { id }, select: { ready: true, ...auditFields } });
    if (doc.ready) await auditDocument(tx, user.id, doc, false);
  });
  return Response.json({ ok: true });
}
