import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { forbidden, isAdmin } from "@/lib/permissions";
import { documentFields, type Owner } from "@/lib/documents";
import { auditDocument, auditFields, newDocument, ownerSchema } from "@/lib/services/documents";

function parent(owner: Owner, ownerId: string) {
  return owner === "order" ? { orderId: ownerId } : { chargeId: ownerId };
}

export async function GET(req: Request) {
  if (!isAdmin(await getSessionUser())) return forbidden();
  const params = ownerSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!params.success) return Response.json({ error: "Не выбран заказ или начисление" }, { status: 400 });
  const { owner, ownerId } = params.data;
  return Response.json(await prisma.businessDocument.findMany({
    where: { ...parent(owner, ownerId), ready: true }, select: documentFields, orderBy: { createdAt: "asc" },
  }));
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user)) return forbidden();
  const parsed = newDocument.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Проверьте тип, название, ссылку или файл (до 20 МБ)" }, { status: 400 });
  const { owner, ownerId, ...input } = parsed.data;
  const exists = owner === "order" ? await prisma.order.count({ where: { id: ownerId } })
    : await prisma.charge.count({ where: { id: ownerId } });
  if (!exists) return Response.json({ error: "Запись не найдена" }, { status: 404 });
  await prisma.businessDocument.deleteMany({ where: { ready: false, createdAt: { lt: new Date(Date.now() - 86400000) } } });
  const id = await prisma.$transaction(async (tx) => {
    const doc = await tx.businessDocument.create({
      data: { ...input, ...parent(owner, ownerId), authorId: user.id, ready: !!input.url },
      select: { id: true, ...auditFields },
    });
    if (input.url) await auditDocument(tx, user.id, doc, true);
    return doc.id;
  });
  return Response.json({ id }, { status: 201 });
}
