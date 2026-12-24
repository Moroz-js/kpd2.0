"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ChevronLeft, LogOut } from "lucide-react";
import { toast } from "sonner";
import { signOutAction } from "@/app/(dashboard)/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CabinetTab } from "@/lib/company-cabinet";
import type { CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetInvoices } from "./CabinetInvoices";
import { CabinetAccess, CabinetProjects } from "./CabinetSettings";
import { CabinetSummary } from "./CabinetSummary";
import { CabinetSelect, type SaveCabinet } from "./ui";

const tabs = [
  { id: "summary", label: "Сводка" }, { id: "invoices", label: "Счета" },
  { id: "projects", label: "Проекты СУП" }, { id: "access", label: "Доступ" },
] as const;

export function CompanyCabinet({ data, adminCompanyId, preview = false, tab }: {
  data: CompanyCabinetData; adminCompanyId?: string; preview?: boolean; tab: CabinetTab;
}) {
  const adminPath = adminCompanyId ? `/admin/clients/companies/${adminCompanyId}` : null;
  const router = useRouter();
  const pathname = usePathname();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [refreshing, startTransition] = useTransition();
  const staff = !!adminPath && !preview && !!data.settings;
  const years = tab === "invoices" ? data.invoiceYears : data.plans.map((plan) => plan.year);
  const invoiceNavigationYear = tab === "invoices" || data.invoices.some(({ month }) => month !== null)
    ? data.year : null;

  function href(nextTab = tab, year = data.year, guestView = preview, group = data.filters.group, project = data.filters.project) {
    const params = new URLSearchParams();
    if (group) params.set("group", group);
    if (project) params.set("project", project);
    if (nextTab !== "summary") params.set("tab", nextTab);
    if (year !== null) params.set("year", String(year));
    if (adminPath && guestView) params.set("view", "guest");
    const query = params.toString();
    return `${adminPath ?? pathname}${query ? `?${query}` : ""}`;
  }

  const save: SaveCabinet = async (operation) => {
    if (!staff || !adminCompanyId || busy.current) return null;
    busy.current = true;
    setSaving(true);
    try {
      const res = await fetch(`/api/companies/${adminCompanyId}/cabinet`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(operation),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      if (!result.password) toast.success("Сохранено");
      startTransition(() => {
        if (operation.op === "add-plan") router.replace(href("projects", operation.year), { scroll: false });
        else router.refresh();
      });
      return result;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить");
      return null;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return <div className="space-y-4 pb-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {staff && <Link href="/admin/clients/companies" className="mb-1 inline-flex items-center gap-0.5 text-sm text-neutral-500 hover:text-neutral-900">
          <ChevronLeft className="size-4" />К списку
        </Link>}
        <h1 className="break-words text-2xl font-semibold text-neutral-900">Контент-производство – {data.name}</h1>
        {data.departments.length > 0 && <p className="mt-1 text-sm text-neutral-500">Клиенты – {data.departments.join(", ")}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {adminPath ? <CabinetSelect aria-label="Вид кабинета" value={preview ? "guest" : "staff"} onChange={(event) => {
          const guest = event.target.value === "guest";
          router.replace(href(guest && (tab === "projects" || tab === "access") ? "summary" : tab, data.year, guest), { scroll: false });
        }}><option value="staff">Вид сотрудника</option><option value="guest">Вид гостя</option></CabinetSelect> : (
          <form action={signOutAction}><Button type="submit" variant="ghost" size="sm"><LogOut />Выйти</Button></form>
        )}
        {tab !== "access" && data.year !== null && years.length > 0 && <CabinetSelect aria-label="Год" value={data.year} onChange={(e) => router.push(href(tab, Number(e.target.value)), { scroll: false })}>
          {years.map((year) => <option key={year} value={year}>{year}</option>)}
        </CabinetSelect>}
      </div>
    </header>
    <nav aria-label="Кабинет компании" className="flex flex-wrap border-b">
      {(staff ? tabs : tabs.slice(0, 2)).map(({ id, label }) => (
        <Link key={id} href={href(id, id === "invoices" ? invoiceNavigationYear : data.year)} prefetch={false} scroll={false} aria-current={tab === id ? "page" : undefined} className={cn(
          "border-b-2 px-4 py-2 text-sm font-medium", tab === id ? "border-blue-600 text-blue-600" : "border-transparent text-neutral-500 hover:text-neutral-900",
        )}>{label}</Link>
      ))}
    </nav>
    {tab === "summary" && <div className="flex flex-wrap gap-3">
      <label className="grid min-w-0 max-w-full gap-1 text-xs text-neutral-600">Группа проектов
        <CabinetSelect aria-label="Группа проектов" className="w-56" value={data.filters.group ?? ""} onChange={(e) => {
          const group = e.target.value;
          const keepProject = !group || data.filters.projectGroups.includes(group);
          router.replace(href(tab, data.year, preview, group, keepProject ? data.filters.project : ""), { scroll: false });
        }}>
          <option value="">Все</option>
          {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </CabinetSelect>
      </label>
      <label className="grid min-w-0 max-w-full gap-1 text-xs text-neutral-600">Проект
        <CabinetSelect aria-label="Проект" className="w-56" value={data.filters.project ?? ""} onChange={(e) =>
          router.replace(href(tab, data.year, preview, data.filters.group, e.target.value), { scroll: false })}>
          <option value="">Все</option>
          {data.filters.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </CabinetSelect>
      </label>
    </div>}
    {tab === "summary" && <CabinetSummary key={data.year} data={data} />}
    {tab === "invoices" && <CabinetInvoices data={data} save={staff ? save : undefined} saving={saving || refreshing} />}
    {staff && data.settings && tab === "projects" && <CabinetProjects data={data} settings={data.settings} save={save} pending={saving || refreshing} />}
    {staff && data.settings && tab === "access" && <CabinetAccess settings={data.settings} save={save} pending={saving || refreshing} />}
  </div>;
}
