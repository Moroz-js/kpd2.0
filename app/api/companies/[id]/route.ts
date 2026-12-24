import { companyInput } from "@/lib/company-input";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { forbidden, isAdmin, unauthorized } from "@/lib/permissions";
import { companyErrorResponse, updateCompany } from "@/lib/services/companies";

const schema = companyInput.or(z.object({ status: z.enum(["active", "archived"]) }).strict());

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!isAdmin(user)) return forbidden();
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return Response.json({ error: "Проверьте данные компании" }, { status: 400 });
  const { id } = await params;
  try {
    return Response.json(await updateCompany(id, result.data));
  } catch (e) {
    return companyErrorResponse(e, "Компания с таким названием уже существует");
  }
}
