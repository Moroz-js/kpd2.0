import { getSessionUser } from "@/lib/auth";
import { forbidden, isAdmin, unauthorized } from "@/lib/permissions";
import { companyErrorResponse } from "@/lib/services/companies";
import { cabinetOperationSchema, saveCabinetSetting } from "@/lib/services/company-cabinet-settings";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (!isAdmin(user)) return forbidden();
  const parsed = cabinetOperationSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Проверьте введённые данные" }, { status: 400 });
  const { id } = await params;
  try {
    const result = await saveCabinetSetting(id, user.id, parsed.data);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const duplicateMessage = parsed.data.op === "add-guest" ? "Пользователь с таким email уже существует"
      : parsed.data.op === "add-plan" ? "План на этот год уже есть" : "Группа с таким названием уже существует";
    return companyErrorResponse(e, duplicateMessage);
  }
}
