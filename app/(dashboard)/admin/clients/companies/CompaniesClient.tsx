"use client";

import { useRef, useState } from "react";
import { copyCabinetField } from "@/components/company-cabinet/copy";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui-custom/ConfirmDialog";
import { FilterResetButton } from "@/components/ui-custom/FilterResetButton";
import { MultiSelectFilter } from "@/components/ui-custom/MultiSelectFilter";
import { PageHeader } from "@/components/ui-custom/PageHeader";
import { formatDate, formatMoney } from "@/lib/format";
import { compactCell, compactHead, compactTable, stickyActionsCell, stickyActionsHead, stickyActionsInner } from "@/lib/table-styles";
import { cn } from "@/lib/utils";
import type { listCompanies } from "@/lib/services/companies";
import { ClientsTabs } from "../ClientsTabs";

type Row = Awaited<ReturnType<typeof listCompanies>>[number];
const statuses = [{ value: "active", label: "Активные" }, { value: "archived", label: "Архивные" }];
const clientPresenceLabels = { all: "Все компании", yes: "Да", no: "Нет" };

export function CompaniesClient({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [status, setStatus] = useState(["active"]);
  const [clientPresence, setClientPresence] = useState<keyof typeof clientPresenceLabels>("all");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [archive, setArchive] = useState<Row | null>(null);
  const visible = rows.filter((r) => !status.length || status.includes(r.status))
    .filter((r) => clientPresence === "all" || (r.clients.length > 0) === (clientPresence === "yes"))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));

  async function save(id: string | null, input: { name: string; slug: string } | { status: string }) {
    try {
      const res = await fetch(id ? `/api/companies/${id}` : "/api/companies", {
        method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      toast.success(id ? "Компания обновлена" : "Компания создана");
      router.refresh();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить компанию");
      return false;
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Клиенты" actions={<Button onClick={() => setEditing("new")}><Plus />Добавить компанию</Button>} />
      <ClientsTabs companies />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterResetButton active={status.length > 0 || clientPresence !== "all"} onClick={() => {
          setStatus([]);
          setClientPresence("all");
        }} />
        <MultiSelectFilter label="Статус" options={statuses} value={status} onChange={setStatus} />
        <Select value={clientPresence} onValueChange={(value) => setClientPresence(value ?? "all")}>
          <SelectTrigger aria-label="Есть клиенты" className={cn("rounded-md bg-white text-xs", clientPresence !== "all" && "border-neutral-400 bg-neutral-50")}>
            <SelectValue>{clientPresence === "all" ? "Есть клиенты" : `Есть клиенты: ${clientPresenceLabels[clientPresence]}`}</SelectValue>
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false}>
            {Object.entries(clientPresenceLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Table className={cn(compactTable, "min-w-[620px]")} containerClassName="min-h-0 flex-1 overflow-auto rounded-md border bg-white">
        <TableHeader>
          <TableRow>
            <TableHead className={compactHead}>Компания</TableHead>
            <TableHead className={compactHead}>Клиенты компании</TableHead>
            <TableHead className={cn(compactHead, "w-32 text-right")}>Выручка</TableHead>
            <TableHead className={cn(compactHead, "w-20 text-right")}>Гости</TableHead>
            <TableHead className={cn(compactHead, "w-28")}>Создана</TableHead>
            <TableHead className={stickyActionsHead}><span className="sr-only">Действия</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!visible.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-neutral-500">Нет компаний</TableCell></TableRow>}
          {visible.map((r) => (
            <TableRow key={r.id} className={r.status === "archived" ? "bg-neutral-100 text-neutral-500" : undefined}>
              <TableCell className={cn(compactCell, "whitespace-normal font-medium")}>
                <Link href={`/admin/clients/companies/${r.id}`} prefetch={false} className={cn("hover:underline", r.status === "active" && "text-blue-700")}>
                  {r.name}
                </Link>
              </TableCell>
              <TableCell className={compactCell}>
                <div className="flex flex-wrap gap-1">
                  {r.clients.map((client) => {
                    const department = client.department.trim();
                    return <Badge key={client.id} variant="secondary" className="whitespace-normal"
                      title={department ? client.name : "Департамент не указан"}>
                      {department || client.name.trim() || "Без департамента"}
                    </Badge>;
                  })}
                  {!r.clients.length && "—"}
                </div>
              </TableCell>
              <TableCell className={cn(compactCell, "text-right tabular-nums")}>{formatMoney(r.revenue)}</TableCell>
              <TableCell className={cn(compactCell, "text-right tabular-nums")}>{r.guests}</TableCell>
              <TableCell className={compactCell}>{formatDate(r.createdAt)}</TableCell>
              <TableCell className={cn(stickyActionsCell, r.status === "archived" && "bg-neutral-100")}>
                <div className={stickyActionsInner}>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditing(r)} aria-label={`Редактировать: ${r.name}`} title="Редактировать"><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" title={r.status === "active" ? "В архив" : "Вернуть из архива"}
                    aria-label={r.status === "active" ? `В архив: ${r.name}` : `Вернуть из архива: ${r.name}`}
                    onClick={() => r.status === "active" ? setArchive(r) : void save(r.id, { status: "active" })}>
                    {r.status === "active" ? <Archive /> : <ArchiveRestore />}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <CompanyDialog key={editing === "new" ? "new" : editing.id} row={editing === "new" ? null : editing}
        onClose={() => setEditing(null)} onSave={async (name, slug) => { if (await save(editing === "new" ? null : editing.id, { name, slug })) setEditing(null); }} />}
      <ConfirmDialog open={!!archive} onOpenChange={(open) => !open && setArchive(null)} title="Архивировать компанию?"
        description={`Гости компании «${archive?.name ?? ""}» потеряют доступ к кабинету.`} confirmLabel="Архивировать" destructive
        onConfirm={async () => { if (archive) await save(archive.id, { status: "archived" }); }} />
    </div>
  );
}

function CompanyDialog({ row, onClose, onSave }: { row: Row | null; onClose: () => void; onSave: (name: string, slug: string) => Promise<void> }) {
  const [name, setName] = useState(row?.name ?? "");
  const [slug, setSlug] = useState(row?.slug ?? "");
  const origin = window.location.hostname.endsWith(".vercel.app") ? window.location.origin : "https://kpd.kpd.moscow";
  const urlRef = useRef<HTMLInputElement>(null);
  const url = origin + "/" + slug;
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{row ? "Редактировать компанию" : "Новая компания"}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim() || pending) return;
          setPending(true);
          try { await onSave(name.trim(), slug); } finally { setPending(false); }
        }}>
          <div className="space-y-2"><Label htmlFor="company-name">Название</Label>
            <Input id="company-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required autoFocus />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-slug">Имя в адресе кабинета</Label>
            <Input id="company-slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())}
              maxLength={200} pattern="[a-z0-9\-]+" title="Латинские буквы, цифры и дефис" placeholder="nornickel" required />
            <div className="flex items-center gap-2">
              <input ref={urlRef} readOnly aria-label="Ссылка на кабинет" value={url}
                className="min-w-0 flex-1 text-xs text-neutral-500" />
              <Button type="button" size="sm" variant="outline" disabled={!slug} onClick={async () => {
                if (urlRef.current && await copyCabinetField(urlRef.current)) toast.success("Ссылка скопирована");
                else toast.error("Ссылка выделена. Скопируйте её вручную.");
              }}>Скопировать ссылку</Button>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>Отмена</Button>
            <Button type="submit" disabled={pending || !name.trim()}>Сохранить</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
