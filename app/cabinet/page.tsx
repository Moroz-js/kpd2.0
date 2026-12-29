import { redirect } from "next/navigation";
import { CompanyCabinet } from "@/components/company-cabinet/CompanyCabinet";
import { PersistedInterfaceStateProvider } from "@/components/PersistedInterfaceState";
import { getCompanyGuestSession } from "@/lib/auth";
import { cabinetTab, type CabinetQuery } from "@/lib/company-cabinet";
import { readCompanyCabinet } from "@/lib/services/company-cabinet";

export default async function GuestCompanyCabinet({ searchParams }: { searchParams: Promise<CabinetQuery> }) {
  const guest = await getCompanyGuestSession();
  if (!guest) redirect("/login");
  const query = await searchParams;
  const tab = cabinetTab(query.tab, false);
  // В guest-маршруте ID компании берётся только из актуальной учётной записи.
  const data = await readCompanyCabinet(guest.companyId, "guest", Number(query.year), { tab, query });
  if (!data) redirect("/login");
  return <PersistedInterfaceStateProvider userId={guest.userId}>
    <main className="h-dvh overflow-y-auto bg-neutral-50 p-4 sm:p-6">
      <CompanyCabinet data={data} tab={tab} />
    </main>
  </PersistedInterfaceStateProvider>;
}
