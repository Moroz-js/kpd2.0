import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { forbidden, isAdmin, unauthorized } from "@/lib/permissions";
import { companyErrorResponse, createCompany, listCompanies } from "@/lib/services/companies";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!isAdmin(user)) return forbidden();
  if (new URL(req.url).searchParams.get("options") === "1") {
    return Response.json(await prisma.company.findMany({
      orderBy: { name: "asc" }, select: { id: true, name: true, status: true },
    }));
  }
  return Response.json(await listCompanies());
}

const schema = z.object({ name: z.string().trim().min(1).max(200) });

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!isAdmin(user)) return forbidden();
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return Response.json({ error: "Укажите название компании" }, { status: 400 });
  try {
    return Response.json(await createCompany(result.data.name), { status: 201 });
  } catch (e) {
    return companyErrorResponse(e, "Компания с таким названием уже существует");
  }
}
