import { companyInput } from "@/lib/company-input";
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

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!isAdmin(user)) return forbidden();
  const result = companyInput.safeParse(await req.json().catch(() => null));
  if (!result.success) return Response.json({ error: result.error.issues[0].message }, { status: 400 });
  try {
    return Response.json(await createCompany(result.data.name, result.data.slug), { status: 201 });
  } catch (e) {
    return companyErrorResponse(e, "Компания с таким названием уже существует");
  }
}
