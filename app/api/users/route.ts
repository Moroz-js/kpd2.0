import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { assertAdmin, forbidden, unauthorized } from "@/lib/permissions";
import { COMPANY_GUEST_ROLE } from "@/lib/company-cabinet-constants.mjs";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  try { assertAdmin(user); } catch { return forbidden(); }

  const role = req.nextUrl.searchParams.get("role");
  if (role === COMPANY_GUEST_ROLE) return NextResponse.json([]);
  const where = { role: role ?? { not: COMPANY_GUEST_ROLE } };

  const users = await prisma.user.findMany({
    where,
    select: { id: true, fullName: true, email: true, role: true, isActive: true },
    orderBy: { fullName: "asc" },
  });

  return NextResponse.json(users);
}
