import { notFound, redirect } from "next/navigation";
import { CompanyCabinet } from "@/components/company-cabinet/CompanyCabinet";
import { getSessionUser } from "@/lib/auth";
import { cabinetTab, type CabinetQuery } from "@/lib/company-cabinet";
import { isAdmin } from "@/lib/permissions";
import { readCompanyCabinet } from "@/lib/services/company-cabinet";

export default async function AdminCompanyCabinet({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<CabinetQuery>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) notFound();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const preview = query.view === "guest";
  const tab = cabinetTab(query.tab, !preview);
  const data = await readCompanyCabinet(id, preview ? "preview" : "staff", Number(query.year), { tab, query });
  if (!data) notFound();
  return <CompanyCabinet data={data} adminCompanyId={id} preview={preview} tab={tab} />;
}
