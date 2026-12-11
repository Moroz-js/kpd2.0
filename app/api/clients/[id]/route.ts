import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { updateClient } from "@/lib/services/clients";
import { companyErrorResponse } from "@/lib/services/companies";

const patchSchema = z.object({
  companyId: z.string().min(1).optional(),
  department: z.string().trim().min(1).optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await getSessionUser();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await ctx.params;
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  try {
    const updated = await updateClient(id, parsed.data, me.id);
    return NextResponse.json(updated);
  } catch (e) {
    return companyErrorResponse(e, "Клиент с такой парой департамент/компания уже существует");
  }
}
