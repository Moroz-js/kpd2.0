import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listCompanies } from "@/lib/services/companies";
import { CompaniesClient } from "./CompaniesClient";

export default async function CompaniesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) notFound();
  return <CompaniesClient rows={await listCompanies()} />;
}
