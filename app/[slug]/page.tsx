import { notFound, redirect } from "next/navigation";
import LoginPage from "@/app/(auth)/login/page";
import GuestCompanyCabinet from "@/app/cabinet/page";
import { getCompanyGuestSession, getSessionUser } from "@/lib/auth";
import type { CabinetQuery } from "@/lib/company-cabinet";
import { validCompanySlug } from "@/lib/company-slug.mjs";
import { prisma } from "@/lib/db";

export default async function CompanyEntry({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<CabinetQuery>;
}) {
  const slug = (await params).slug.toLowerCase();
  if (!validCompanySlug(slug)) notFound();
  const company = await prisma.company.findUnique({ where: { slug, status: "active" }, select: { id: true } });
  if (!company) notFound();
  const guest = await getCompanyGuestSession();
  if (!guest) {
    const user = await getSessionUser();
    if (user) redirect(user.role === "admin" ? "/admin/clients/companies/" + company.id + "?view=guest" : "/");
    return <LoginPage />;
  }
  if (guest.companyId !== company.id) redirect("/cabinet");
  return <GuestCompanyCabinet searchParams={searchParams} />;
}
