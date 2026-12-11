import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { createClient, listClients } from "@/lib/services/clients";
import { companyErrorResponse } from "@/lib/services/companies";

export async function GET() {
  const me = await getSessionUser();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(await listClients());
}

const createSchema = z.object({
  companyId: z.string().min(1, "Выберите компанию"),
  department: z.string().trim().min(1, "Введите департамент"),
});

export async function POST(req: Request) {
  const me = await getSessionUser();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  try {
    const created = await createClient(parsed.data, me.id);
    return NextResponse.json(created, { status: 201 });
  } catch (e) {
    return companyErrorResponse(e, "Клиент с такой парой департамент/компания уже существует");
  }
}
