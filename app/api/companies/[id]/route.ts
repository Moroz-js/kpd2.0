import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { forbidden, isAdmin, unauthorized } from "@/lib/permissions";
import { companyErrorResponse, updateCompany } from "@/lib/services/companies";

const schema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["active", "archived"]).optional(),
}).refine((value) => value.name !== undefined || value.status !== undefined);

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
