"use client";

import { useRef, useState, type ReactNode } from "react";
import { copyCabinetField } from "./copy";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui-custom/ConfirmDialog";
import { StatusBadge } from "@/components/ui-custom/StatusBadge";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { compactCell, compactHead, compactTable } from "@/lib/table-styles";
import { ENTITY_STATUSES } from "@/lib/statuses";
import { cn } from "@/lib/utils";
import type { CabinetSettings, CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetSection, CabinetSelect, noGroupLabel, type SaveCabinet } from "./ui";

const tableBox = "rounded-md border bg-white";

function AddButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <Button type="button" size="sm" variant="outline" onClick={onClick}><Plus />{children}</Button>;
}

function Headers({ labels }: { labels: string[] }) {
  return <TableHeader><TableRow>{labels.map((title) => <TableHead key={title} className={compactHead}>{title}</TableHead>)}</TableRow></TableHeader>;
}

function EditDialog({ title, children, submit, close, pending }: {
  title: string; children: ReactNode; submit: (form: FormData) => Promise<void>; close: () => void; pending: boolean;
}) {
  return <Dialog open onOpenChange={(open) => !open && !pending && close()}>
    <DialogContent>
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!pending) void submit(new FormData(event.currentTarget)); }}>
        {children}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={close} disabled={pending}>Отмена</Button>
          <Button type="submit" disabled={pending}>Сохранить</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function Field({ label, id, ...props }: React.ComponentProps<typeof Input> & { label: string; id: string }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} {...props} /></div>;
}

function InlineSetting({ label, value, display, onSave, pending, inputMode }: {
  label: string; value: string; display?: string;
  onSave: (value: string) => Promise<unknown>; pending: boolean; inputMode?: "decimal";
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const original = display ?? value;
  return <Input aria-label={label} value={draft ?? original} placeholder="—" inputMode={inputMode} maxLength={200}
    disabled={pending} className={cn("h-7 min-w-20 border-transparent bg-transparent px-1.5 text-xs hover:border-neutral-200", inputMode && "text-right tabular-nums")}
    onChange={(e) => setDraft(e.target.value)}
    onKeyDown={(e) => {
      if (e.key === "Enter") e.currentTarget.blur();
      if (e.key === "Escape") setDraft(null);
    }}
    onBlur={async (event) => {
      const next = event.currentTarget.value.trim();
      if (next !== original) await onSave(next);
      setDraft(null);
    }} />;
}

function parseAmount(value: string) {
  const normalized = value.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized) || Number(normalized) > Number.MAX_SAFE_INTEGER / 100) {
    toast.error("Введите сумму в рублях");
    return null;
  }
  return Number(normalized);
}

export function CabinetProjects({ data, settings, save, pending }: { data: CompanyCabinetData; settings: CabinetSettings; save: SaveCabinet; pending: boolean }) {
  const [dialog, setDialog] = useState<"plan" | { group: CompanyCabinetData["groups"][number] | null } | null>(null);
  const [deleteGroup, setDeleteGroup] = useState<{ id: string; name: string } | null>(null);
  const groupDialog = typeof dialog === "object" ? dialog : null;
  const nextYear = data.plans.length ? (data.plans.at(-1)!.year + 1) : Number(data.currentMonth.slice(0, 4));
  return <>
    <CabinetSection title="План клиента">
      <AddButton onClick={() => setDialog("plan")}>Добавить план на год</AddButton>
      <Table className={compactTable} containerClassName={cn(tableBox, "max-w-sm")}>
        <TableHeader><TableRow><TableHead className={cn(compactHead, "w-24")}>Год</TableHead><TableHead className={cn(compactHead, "text-right")}>План клиента, ₽</TableHead></TableRow></TableHeader>
        <TableBody>{data.plans.map(({ year, amount }) => <TableRow key={year}>
          <TableCell className={compactCell}>{year}</TableCell>
          <TableCell className="px-2 py-0.5"><InlineSetting label={`План клиента на ${year} год`} value={String(amount)} display={formatMoney(amount)} inputMode="decimal" pending={pending} onSave={(value) => {
            const next = parseAmount(value);
            return next === null ? Promise.resolve(null) : save({ op: "edit-plan", year, amount: next });
          }} /></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </CabinetSection>
    <CabinetSection title="Группы проектов" action={<AddButton onClick={() => setDialog({ group: null })}>Создать группу</AddButton>}>
      <Table className={cn(compactTable, "min-w-[730px]")} containerClassName={tableBox}>
        <Headers labels={["Группа", "Проекты", "Заказчик", "Департамент", "В плане клиента", "Действия"]} />
        <TableBody>{data.groups.map((group) => {
          const projects = settings.projects.filter((project) => project.groupId === group.id);
          return <TableRow key={group.id}>
            <TableCell className={cn(compactCell, "whitespace-normal font-medium")}>{group.name}</TableCell>
            <TableCell className={compactCell}><div className="flex flex-wrap gap-1">{projects.length ? projects.map((project) => (
              <Badge key={project.id} variant="secondary" className="whitespace-normal" title={project.name}>{project.shortName}</Badge>
            )) : "—"}</div></TableCell>
            <TableCell className="px-2 py-0.5"><InlineSetting label={`Заказчик: ${group.name}`} value={group.customer ?? ""} pending={pending}
              onSave={(customer) => save({ op: "edit-group", groupId: group.id, customer: customer || null })} /></TableCell>
            <TableCell className="px-2 py-0.5"><InlineSetting label={`Департамент: ${group.name}`} value={group.department ?? ""} pending={pending}
              onSave={(department) => save({ op: "edit-group", groupId: group.id, department: department || null })} /></TableCell>
            <TableCell className={compactCell}>
              {group.fixed ? <span className="text-neutral-500">Не учитывается</span> : <CabinetSelect aria-label={`В плане клиента: ${group.name}`} value={String(group.included)} disabled={pending}
                onChange={(e) => void save({ op: "edit-group", groupId: group.id, included: e.target.value === "true" })}>
                <option value="true">Учитывается</option><option value="false">Не учитывается</option>
              </CabinetSelect>}
            </TableCell>
            <TableCell className={compactCell}>
              {!group.fixed && <Button type="button" size="icon-sm" variant="ghost" disabled={pending}
                aria-label={`Редактировать: ${group.name}`} title="Редактировать" onClick={() => setDialog({ group })}><Pencil /></Button>}
              {settings.removableGroups.includes(group.id) && <Button type="button" size="icon-sm" variant="ghost" disabled={pending}
                aria-label={`Удалить: ${group.name}`} title="Удалить" onClick={() => setDeleteGroup(group)}><Trash2 /></Button>}
            </TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </CabinetSection>
    <CabinetSection title="Проекты">
      <Table className={cn(compactTable, "min-w-[730px]")} containerClassName={tableBox}>
        <Headers labels={["Номер", "Проект", "Статус", "Группа проектов", "Начислено за год"]} />
        <TableBody>
          {!settings.projects.length && <TableRow><TableCell colSpan={5} className="py-5 text-center text-neutral-500">Нет проектов</TableCell></TableRow>}
          {settings.projects.map((project) => {
            const archived = project.status === "archived";
            return <TableRow key={project.id} className={cn(archived && "bg-neutral-50 text-neutral-500")}>
              <TableCell className={compactCell}>{project.number ?? "—"}</TableCell>
              <TableCell className={cn(compactCell, "whitespace-normal font-medium")}>{project.name}</TableCell>
              <TableCell className={compactCell}><StatusBadge {...ENTITY_STATUSES[archived ? "archived" : "active"]} tone={archived ? "gray" : "green"} /></TableCell>
              <TableCell className={compactCell}>
                <CabinetSelect aria-label={`Группа для проекта: ${project.name}`} value={project.groupId ?? ""} disabled={pending}
                  className={cn("w-full", !archived && !project.groupId && "border-amber-200 bg-amber-50")}
                  onChange={(e) => void save({ op: "project-group", projectId: project.id, groupId: e.target.value || null })}>
                  <option value="">{noGroupLabel}</option>
                  {data.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </CabinetSelect>
              </TableCell>
              <TableCell className={cn(compactCell, "text-right tabular-nums")}>{formatMoney(data.year === null ? null : project.amount)}</TableCell>
            </TableRow>;
          })}
        </TableBody>
      </Table>
    </CabinetSection>
    {dialog === "plan" && <EditDialog title="Добавить план на год" pending={pending} close={() => setDialog(null)} submit={async (form) => {
      const amount = parseAmount(String(form.get("amount") ?? ""));
      if (amount !== null && await save({ op: "add-plan", year: Number(form.get("year")), amount })) setDialog(null);
    }}>
      <Field id="new-plan-year" name="year" label="Год" type="number" min={1900} max={9999} defaultValue={nextYear} required autoFocus />
      <Field id="new-plan-amount" name="amount" label="Сумма" inputMode="decimal" required />
    </EditDialog>}
    {groupDialog && <EditDialog title={groupDialog.group ? "Редактировать группу проектов" : "Новая группа проектов"} pending={pending} close={() => setDialog(null)} submit={async (form) => {
      const name = String(form.get("name") ?? "").trim();
      const customer = String(form.get("customer") ?? "").trim() || null;
      const department = String(form.get("department") ?? "").trim() || null;
      const included = !form.has("exclude");
      const group = groupDialog.group;
      const result = group ? await save({
        op: "edit-group", groupId: group.id,
        ...(name !== group.name && { name }),
        ...(customer !== group.customer && { customer }),
        ...(department !== group.department && { department }),
        ...(included !== group.included && { included }),
      }) : await save({ op: "add-group", name, customer, department, included });
      if (result) setDialog(null);
    }}>
      <Field id="group-name" name="name" label="Название" defaultValue={groupDialog.group?.name} maxLength={200} required autoFocus />
      <Field id="group-customer" name="customer" label="Заказчик" defaultValue={groupDialog.group?.customer ?? ""} maxLength={200} />
      <Field id="group-department" name="department" label="Департамент" defaultValue={groupDialog.group?.department ?? ""} maxLength={200} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="exclude" defaultChecked={groupDialog.group?.included === false} />Не учитывается в плане клиента</label>
    </EditDialog>}
    <ConfirmDialog open={!!deleteGroup} onOpenChange={(open) => !open && setDeleteGroup(null)} title="Удалить группу проектов?" description={deleteGroup?.name}
      destructive confirmLabel="Удалить" onConfirm={async () => { if (deleteGroup) await save({ op: "delete-group", groupId: deleteGroup.id }); }} />
  </>;
}

export function CabinetAccess({ settings, save, pending }: { settings: CabinetSettings; save: SaveCabinet; pending: boolean }) {
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [credential, setCredential] = useState<{ name: string; password: string } | null>(null);
  return <>
    <CabinetSection title="Гости" action={<AddButton onClick={() => setOpen(true)}>Добавить гостя</AddButton>}>
      <Table className={cn(compactTable, "min-w-[700px]")} containerClassName={tableBox}>
        <Headers labels={["Имя", "Email", "Добавлен", "Последний вход", "Действия"]} />
        <TableBody>
          {!settings.guests.length && <TableRow><TableCell colSpan={5} className="py-5 text-center text-neutral-500">Нет гостей</TableCell></TableRow>}
          {settings.guests.map((guest) => <TableRow key={guest.id}>
            <TableCell className={cn(compactCell, "whitespace-normal font-medium")}>{guest.name}</TableCell>
            <TableCell className={cn(compactCell, "whitespace-normal break-all")}>{guest.email}</TableCell>
            <TableCell className={compactCell}>{formatDate(guest.addedAt)}</TableCell>
            <TableCell className={compactCell}>{formatDateTime(guest.lastLoginAt)}</TableCell>
            <TableCell className={cn(compactCell, "whitespace-normal")}>
              {removing === guest.id ? <div className="flex flex-wrap items-center gap-1">
                <span>Удалить доступ?</span>
                <Button size="xs" variant="destructive" disabled={pending} onClick={async () => { if (await save({ op: "delete-guest", guestId: guest.id })) setRemoving(null); }}>Удалить</Button>
                <Button size="xs" variant="ghost" disabled={pending} onClick={() => setRemoving(null)}>Отмена</Button>
              </div> : <div className="flex flex-wrap gap-1">
                <Button size="xs" variant="ghost" disabled={pending} onClick={async () => {
                  const result = await save({ op: "reset-guest", guestId: guest.id });
                  if (result?.password && result.name) setCredential({ name: result.name, password: result.password });
                }}>Сбросить пароль</Button>
                <Button size="xs" variant="ghost" disabled={pending} onClick={() => setRemoving(guest.id)}>Удалить</Button>
              </div>}
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </CabinetSection>
    {open && <EditDialog title="Добавить гостя" pending={pending} close={() => setOpen(false)} submit={async (form) => {
      const result = await save({ op: "add-guest", name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") });
      if (result?.password && result.name) {
        setOpen(false);
        setCredential({ name: result.name, password: result.password });
      }
    }}>
      <Field id="guest-name" name="name" label="Имя" required autoFocus maxLength={200} />
      <Field id="guest-email" name="email" label="Email" required type="email" maxLength={254} />
    </EditDialog>}
    {credential && <Dialog open onOpenChange={(visible) => !visible && setCredential(null)}>
      <DialogContent>
        <DialogHeader><DialogTitle>Пароль для {credential.name}</DialogTitle><DialogDescription>Передайте его гостю.</DialogDescription></DialogHeader>
        <Input ref={passwordRef} aria-label="Пароль гостя" readOnly autoComplete="off" value={credential.password} className="font-mono" />
        <DialogFooter><Button type="button" onClick={async () => {
          if (passwordRef.current && await copyCabinetField(passwordRef.current)) toast.success("Пароль скопирован");
          else toast.error("Пароль выделен. Скопируйте его вручную.");
        }}><Copy />Скопировать</Button></DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}
