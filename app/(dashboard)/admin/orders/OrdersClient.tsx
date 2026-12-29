"use client";

import * as React from "react";
import useSWR from "swr";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, Pencil, Archive, ArchiveRestore } from "lucide-react";
import { PageHeader } from "@/components/ui-custom/PageHeader";
import { MultiSelectFilter } from "@/components/ui-custom/MultiSelectFilter";
import { FilterResetButton } from "@/components/ui-custom/FilterResetButton";
import { BusinessDocuments, DocumentCount } from "@/components/BusinessDocuments";
import { EntityActivityHistory } from "@/components/ui-custom/EntityActivityHistory";
import { StatusBadge } from "@/components/ui-custom/StatusBadge";
import { ConfirmDialog } from "@/components/ui-custom/ConfirmDialog";
import { ENTITY_STATUSES } from "@/lib/statuses";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableHead } from "@/components/ui-custom/SortableHead";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import { stickyActionsHead, stickyActionsCell, stickyActionsInner } from "@/lib/table-styles";
import { sortByNameRu } from "@/lib/sort";
import {
  usePersistedInterfaceState,
  usePersistedScroll,
} from "@/components/PersistedInterfaceState";
import { useUrlSyncedFilters } from "@/lib/useUrlSyncedFilters";
import { useCompatibleFilterOptions } from "@/lib/useCompatibleFilterOptions";

type Row = {
  id: string;
  orderNumber: string;
  description: string | null;
  contractNumber: string | null;
  status: string;
  projectId: string;
  projectName: string;
  clientId: string | null;
  clientName: string | null;
  company: string | null;
  documentCount: number;
  hasUnpaidCharges: boolean;
  createdAt: string;
};

type ProjectOption = {
  id: string;
  name: string;
  status: string;
};

const fetcher = <T,>(url: string): Promise<T> =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json() as Promise<T>;
  });

type SortField = "orderNumber" | "description" | "projectName" | "clientName" | "status";
type SortDir = "asc" | "desc";

export function OrdersClient() {
  const { data, isLoading, mutate } = useSWR<Row[]>("/api/orders", fetcher);
  const { data: projects } = useSWR<ProjectOption[]>("/api/projects/options", fetcher);

  const [companyFilter, setCompanyFilter] = React.useState<string[]>([]);
  const [clientFilter, setClientFilter] = React.useState<string[]>([]);
  const [projectFilter, setProjectFilter] = React.useState<string[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<string[]>(["active"]);
  const [sort, setSort] = React.useState<{ field: SortField; dir: SortDir }>({
    field: "orderNumber",
    dir: "desc",
  });
  const hasActiveFilters =
    companyFilter.length > 0 || clientFilter.length > 0 ||
    projectFilter.length > 0 || statusFilter.length > 0;
  const resetFilters = () => {
    setCompanyFilter([]);
    setClientFilter([]);
    setProjectFilter([]);
    setStatusFilter([]);
  };
  const urlFilters = useUrlSyncedFilters([
    { stateKey: "companyFilter", param: "company", kind: "array", value: companyFilter, defaultValue: [], setValue: setCompanyFilter },
    { stateKey: "clientFilter", param: "client", kind: "array", value: clientFilter, defaultValue: [], setValue: setClientFilter },
    { stateKey: "projectFilter", param: "project", kind: "array", value: projectFilter, defaultValue: [], setValue: setProjectFilter },
    { stateKey: "statusFilter", param: "status", kind: "array", value: statusFilter, defaultValue: [], setValue: setStatusFilter },
  ]);
  const [editing, setEditing] = React.useState<Row | "new" | null>(null);
  const [archiveTarget, setArchiveTarget] = React.useState<Row | null>(null);
  const [unarchiveTarget, setUnarchiveTarget] = React.useState<Row | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  usePersistedInterfaceState(
    "orders",
    { companyFilter, clientFilter, projectFilter, statusFilter, sort },
    (stored) => {
      urlFilters.restorePersisted(stored);
      if (stored.sort) setSort(stored.sort);
    }
  );
  usePersistedScroll(scrollRef, "orders-table", {
    enabled: !isLoading && !!data,
    signature: { companyFilter, clientFilter, projectFilter, statusFilter, sort },
  });

  const companyOptions = React.useMemo(() => {
    const companies = Array.from(new Set((data ?? []).map((r) => r.company ?? "__empty__")));
    return companies
      .map((c) => ({ value: c, label: c === "__empty__" ? "Пусто" : c }))
      .sort((a, b) => a.label.localeCompare(b.label, "ru"));
  }, [data]);

  const clientOptions = React.useMemo(() => {
    const list = data ?? [];
    const map = new Map<string, string>();
    for (const r of list) {
      if (!r.clientId || !r.clientName) continue;
      map.set(r.clientId, r.clientName);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[1].localeCompare(b[1], "ru"))
      .map(([value, label]) => ({ value, label }));
  }, [data]);

  const projectOptions = React.useMemo(() => {
    const list = data ?? [];
    const map = new Map<string, string>();
    for (const r of list) map.set(r.projectId, r.projectName);
    return Array.from(map.entries())
      .sort((a, b) => a[1].localeCompare(b[1], "ru"))
      .map(([value, label]) => ({ value, label }));
  }, [data]);

  const rows = React.useMemo(() => {
    let list = data ?? [];
    if (companyFilter.length) list = list.filter((r) => companyFilter.includes(r.company ?? "__empty__"));
    if (clientFilter.length) list = list.filter((r) => clientFilter.includes(r.clientId ?? ""));
    if (projectFilter.length) list = list.filter((r) => projectFilter.includes(r.projectId));
    if (statusFilter.length) list = list.filter((r) => statusFilter.includes(r.status));
    list = [...list].sort((a, b) => {
      const av = a[sort.field];
      const bv = b[sort.field];
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av ?? "").localeCompare(String(bv ?? ""), "ru");
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [data, companyFilter, clientFilter, projectFilter, statusFilter, sort]);

  const compatibleValues = useCompatibleFilterOptions(data, [
    {
      key: "company",
      value: companyFilter,
      setValue: setCompanyFilter,
      matches: (row, value) => !value.length || value.includes(row.company ?? "__empty__"),
      values: (row) => [row.company ?? "__empty__"],
    },
    {
      key: "client",
      value: clientFilter,
      setValue: setClientFilter,
      matches: (row, value) => !value.length || value.includes(row.clientId ?? ""),
      values: (row) => [row.clientId ?? ""],
    },
    {
      key: "project",
      value: projectFilter,
      setValue: setProjectFilter,
      matches: (row, value) => !value.length || value.includes(row.projectId),
      values: (row) => [row.projectId],
    },
    {
      key: "status",
      value: statusFilter,
      setValue: setStatusFilter,
      matches: (row, value) => !value.length || value.includes(row.status),
      values: (row) => [row.status],
    },
  ]);

  function handleSort(field: string, dir: SortDir) {
    setSort({ field: field as SortField, dir });
  }

  async function handleArchive(row: Row) {
    const res = await fetch(`/api/orders/${row.id}/archive`, { method: "POST" });
    if (!res.ok) return toast.error("Не удалось архивировать");
    toast.success(`Заказ №${row.orderNumber} архивирован`);
    mutate();
  }
  async function handleUnarchive(row: Row) {
    const res = await fetch(`/api/orders/${row.id}/archive`, { method: "DELETE" });
    if (!res.ok) return toast.error("Не удалось вернуть из архива");
    toast.success(`Заказ №${row.orderNumber} снова активен`);
    mutate();
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <PageHeader
        title="Заказы"
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4 mr-1" /> Добавить заказ
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <FilterResetButton active={hasActiveFilters} onClick={resetFilters} />
        <MultiSelectFilter
          label="Компания"
          options={companyOptions.filter((option) => compatibleValues.company?.has(option.value))}
          value={companyFilter}
          onChange={setCompanyFilter}
        />
        <MultiSelectFilter
          label="Клиент"
          options={clientOptions.filter((option) => compatibleValues.client?.has(option.value))}
          value={clientFilter}
          onChange={setClientFilter}
        />
        <MultiSelectFilter
          label="Проект"
          options={projectOptions.filter((option) => compatibleValues.project?.has(option.value))}
          value={projectFilter}
          onChange={setProjectFilter}
        />
        <MultiSelectFilter
          label="Статус"
          options={Object.entries(ENTITY_STATUSES)
            .map(([value, { label }]) => ({ value, label }))
            .filter((option) => compatibleValues.status?.has(option.value))}
          value={statusFilter}
          onChange={setStatusFilter}
        />
      </div>

      <Table containerRef={scrollRef} containerClassName="rounded-md border bg-white flex-1 min-h-0 overflow-auto">
          <TableHeader>
            <TableRow>
              <SortableHead
                field="orderNumber"
                sortBy={sort.field}
                sortDir={sort.dir}
                onSort={handleSort}
              >
                №
              </SortableHead>
              <SortableHead
                field="description"
                sortBy={sort.field}
                sortDir={sort.dir}
                onSort={handleSort}
              >
                Описание
              </SortableHead>
              <SortableHead
                field="clientName"
                sortBy={sort.field}
                sortDir={sort.dir}
                onSort={handleSort}
              >
                Клиент
              </SortableHead>
              <SortableHead
                field="projectName"
                sortBy={sort.field}
                sortDir={sort.dir}
                onSort={handleSort}
              >
                Проект
              </SortableHead>
              <TableHead>Договор / ДС</TableHead>
              <SortableHead
                field="status"
                sortBy={sort.field}
                sortDir={sort.dir}
                onSort={handleSort}
              >
                Статус
              </SortableHead>
              <TableHead>Документы</TableHead>
              <TableHead className={stickyActionsHead} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-neutral-500 py-8">
                  Загрузка...
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-neutral-500 py-8">
                  Нет заказов
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id} className={r.status === "archived" ? "bg-neutral-100 text-neutral-400" : ""}>
                  <TableCell className="font-medium tabular-nums">{r.orderNumber}</TableCell>
                  <TableCell>{r.description}</TableCell>
                  <TableCell className="text-sm">{r.clientName ?? "—"}</TableCell>
                  <TableCell className="text-sm">
                    <Link
                      href={`/admin/projects/${r.projectId}`}
                      className="hover:underline text-neutral-900"
                    >
                      {r.projectName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">{r.contractNumber ?? "—"}</TableCell>
                  <TableCell>
                    <StatusBadge dict={ENTITY_STATUSES} value={r.status} />
                  </TableCell>
                  <TableCell><DocumentCount owner="order" ownerId={r.id} number={r.orderNumber} count={r.documentCount} /></TableCell>
                  <TableCell className={cn(stickyActionsCell, r.status === "archived" && "bg-neutral-100 text-neutral-400")}>
                    <div className={stickyActionsInner}>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(r)} title="Редактировать">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {r.status === "active" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setArchiveTarget(r)}
                          title="Архивировать"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setUnarchiveTarget(r)}
                          title="Вернуть из архива"
                        >
                          <ArchiveRestore className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

      {editing && projects && (
        <OrderEditDialog key={editing === "new" ? "new" : editing.id}
          row={editing === "new" ? null : editing}
          projects={projects}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            mutate();
          }}
        />
      )}

      <ConfirmDialog
        open={!!archiveTarget}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title="Архивировать заказ?"
        description={
          archiveTarget?.hasUnpaidCharges
            ? `У заказа №${archiveTarget.orderNumber} есть неоплаченные начисления. Архивировать всё равно? Начисления продолжат работать со ссылкой на архивный заказ.`
            : `Заказ №${archiveTarget?.orderNumber} исчезнет из выпадающих списков (Начисления). История останется.`
        }
        confirmLabel="Архивировать"
        destructive
        onConfirm={async () => {
          if (archiveTarget) await handleArchive(archiveTarget);
        }}
      />
      <ConfirmDialog
        open={!!unarchiveTarget}
        onOpenChange={(o) => !o && setUnarchiveTarget(null)}
        title="Вернуть заказ из архива?"
        description={`Заказ №${unarchiveTarget?.orderNumber} снова станет доступен в активных списках.`}
        confirmLabel="Вернуть"
        onConfirm={async () => {
          if (unarchiveTarget) await handleUnarchive(unarchiveTarget);
        }}
      />
    </div>
  );
}

function OrderEditDialog({
  row,
  projects,
  onClose,
  onSaved,
}: {
  row: Row | null;
  projects: ProjectOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [description, setDescription] = React.useState(row?.description ?? "");
  const [projectId, setProjectId] = React.useState(row?.projectId ?? "");
  const [contractNumber, setContractNumber] = React.useState(row?.contractNumber ?? "");
  const [submitting, setSubmitting] = React.useState(false);

  const activeProjects = sortByNameRu(
    projects.filter((p) => p.status === "active" || p.id === row?.projectId)
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!description.trim()) return toast.error("Введите описание заказа");
    if (!projectId) return toast.error("Выберите проект");
    if (!contractNumber.trim()) return toast.error("Введите номер договора / допсоглашения");

    setSubmitting(true);
    const isNew = !row;
    const res = await fetch(isNew ? "/api/orders" : `/api/orders/${row.id}`, {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: description.trim(),
        projectId,
        contractNumber: contractNumber.trim() || null,
      }),
    });
    setSubmitting(false);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? "Не удалось сохранить");
      return;
    }
    toast.success(isNew ? "Заказ создан" : "Заказ обновлён");
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{row ? `Редактировать заказ №${row.orderNumber}` : "Новый заказ"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="description">Описание заказа</Label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Например: SMM-ведение, Q3 2026"
              autoFocus
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="projectId">Проект</Label>
            <SearchableSelect
              id="projectId"
              value={projectId}
              onValueChange={setProjectId}
              options={activeProjects.map((project) => ({
                value: project.id,
                label: `${project.name}${project.status === "archived" ? " (архив)" : ""}`,
              }))}
              placeholder={projectId || "Выберите проект"}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="contractNumber">Номер договора / допсоглашения *</Label>
            <Input
              id="contractNumber"
              value={contractNumber}
              onChange={(e) => setContractNumber(e.target.value)}
              placeholder="Например: ДС №12 от 01.06.2026"
              required
            />
          </div>
          {!row && (
            <div className="rounded-md bg-neutral-50 border border-neutral-200 px-3 py-2 text-sm text-neutral-600">
              Номер заказа будет назначен автоматически (следующий после максимального; стартовый — 3000).
            </div>
          )}
          {row && <BusinessDocuments owner="order" ownerId={row.id} />}
          {row && (
            <EntityActivityHistory entityType="Order" entityId={row.id} />
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Сохранение..." : "Сохранить"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
