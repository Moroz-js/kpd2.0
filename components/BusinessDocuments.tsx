"use client";

import { useRef, useState } from "react";
import { EyeOff, FileText, Link2, Paperclip, Plus, Receipt, ScrollText, Trash2 } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui-custom/ConfirmDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CHUNK, MAX_FILE, documentKinds, documentUrl, extensions, type DocumentItem, type Owner } from "@/lib/documents";

type Parent = { owner: Owner; ownerId: string };

function listUrl({ owner, ownerId }: Parent) {
  return "/api/documents?" + new URLSearchParams({ owner, ownerId });
}

async function request(url: string, method = "GET", body?: object) {
  const res = await fetch(url, { method, ...(body instanceof Blob ? { body }
    : body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result) throw new Error(result?.error ?? "Не удалось обработать документ");
  return result;
}

function showError(error: unknown) {
  toast.error(error instanceof Error ? error.message : "Не удалось сохранить документ");
}

export function DocumentLink({ doc, source = false }: { doc: DocumentItem; source?: boolean }) {
  const Icon = doc.kind === "Договор" || doc.kind === "Доп. соглашение" ? ScrollText
    : doc.kind === "Счёт" || doc.kind === "Акт" ? Receipt : doc.url ? Link2 : FileText;
  return <a className="inline-flex max-w-full items-start gap-1 whitespace-normal text-xs text-blue-700 hover:underline"
    href={doc.url ?? "/api/documents/" + doc.id + "/file"} target={doc.url ? "_blank" : undefined}
    rel="noreferrer" title={doc.kind + " · " + (doc.filename ?? doc.url)}>
    <Icon className="size-4 shrink-0" /><span className="wrap-anywhere">{source ? doc.filename ?? doc.url : doc.title}</span>
    {!doc.visible && !source && <span title="Скрыто от клиента"><EyeOff className="size-4 shrink-0 text-neutral-500" /></span>}
  </a>;
}

export function DocumentCount({ count, number, ...parent }: Parent & { count: number; number: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useSWR<number>(listUrl(parent) + "#count", null);
  return <>
    <button type="button" className="inline-flex items-center gap-1 text-blue-700 hover:underline"
      aria-label={"Документы: " + number} onClick={() => setOpen(true)}><Paperclip className="size-3.5" />{data ?? count}</button>
    {open && <Dialog open onOpenChange={setOpen}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Документы: {number}</DialogTitle></DialogHeader>
        <BusinessDocuments {...parent} />
      </DialogContent>
    </Dialog>}
  </>;
}

function DocumentRow({ doc, owner, refresh }: { doc: DocumentItem; owner: Owner; refresh: () => Promise<unknown> }) {
  const [title, setTitle] = useState(doc.title);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const writes = useRef(Promise.resolve());
  function save(patch?: Partial<DocumentItem>) {
    // Blur fires before the click on the next control. Keep it enabled and serialize both writes.
    const setBusy = patch?.title !== undefined ? setRenaming : setPending;
    setBusy(true);
    writes.current = writes.current.then(async () => {
      try {
        await request("/api/documents/" + doc.id, patch ? "PATCH" : "DELETE", patch);
        await refresh();
      } catch (error) {
        if (patch?.title !== undefined) setTitle(doc.title);
        showError(error);
      } finally { setBusy(false); }
    });
    return writes.current;
  }
  return <div className="space-y-1.5 border-b py-2">
    <div className="flex flex-wrap items-center gap-2">
      <select className="h-8 max-w-full rounded-md border px-1" aria-label="Тип" value={doc.kind} disabled={pending}
        onChange={(e) => void save({ kind: e.target.value })}>
        {documentKinds[owner].map((kind) => <option key={kind}>{kind}</option>)}
      </select>
      <Input className="min-w-36 flex-1" aria-label="Название документа" value={title} disabled={pending || renaming}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        onBlur={() => {
          const next = title.trim() || doc.title;
          setTitle(next);
          if (next !== doc.title) void save({ title: next });
        }} />
      <label className="flex items-center gap-1"><input type="checkbox" checked={doc.visible} disabled={pending}
        onChange={(e) => void save({ visible: e.target.checked })} />Видно клиенту</label>
      <Button type="button" variant="ghost" size="icon-sm" disabled={pending} aria-label="Удалить документ" onClick={() => setConfirm(true)}>
        <Trash2 className="text-red-600" />
      </Button>
    </div>
    <DocumentLink doc={doc} source />
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Удалить документ?" description={doc.title}
      destructive confirmLabel="Удалить" onConfirm={() => save()} />
  </div>;
}

function AddDocument({ owner, ownerId, close, refresh }: Parent & { close: () => void; refresh: () => Promise<unknown> }) {
  const [link, setLink] = useState(false);
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File>();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState(documentKinds[owner][0]);
  const [visible, setVisible] = useState(true);
  const [progress, setProgress] = useState<number>();
  const [resolving, setResolving] = useState(false);
  const revision = useRef(0);
  function changeUrl(value: string) {
    setUrl(value);
    setTitle(value);
    setResolving(false);
    const seq = ++revision.current;
    if (!documentUrl(value)) return;
    setResolving(true);
    setTimeout(async () => {
      if (revision.current !== seq) return;
      const result = await request("/api/documents/title", "POST", { url: value }).catch(() => null);
      if (revision.current === seq) {
        setTitle(result?.title || value);
        setResolving(false);
      }
    }, 350);
  }
  async function add() {
    if (link && !documentUrl(url)) return toast.error("Укажите ссылку http или https");
    if (!link && !file) return toast.error("Выберите файл");
    setProgress(0);
    try {
      const { id } = await request("/api/documents", "POST", { owner, ownerId, kind, title, visible,
        ...(link ? { url } : { filename: file!.name, size: file!.size }) });
      if (!link && file) {
        for (let start = 0; start < file.size; start += CHUNK) {
          await request("/api/documents/" + id + "/file?part=" + start / CHUNK, "PUT", file.slice(start, start + CHUNK));
          setProgress(Math.min(100, Math.round((start + CHUNK) / file.size * 100)));
        }
      }
      await refresh();
      close();
    } catch (error) { showError(error); }
    finally { setProgress(undefined); }
  }
  return <fieldset className="space-y-2 rounded-md border bg-neutral-50 p-3" disabled={progress !== undefined}>
    <div className="flex flex-wrap items-center gap-2">
      <label>Тип <select className="h-8 rounded-md border bg-white px-2" value={kind} onChange={(e) => setKind(e.target.value)}>
        {documentKinds[owner].map((value) => <option key={value}>{value}</option>)}
      </select></label>
      {["Файл", "Ссылка"].map((label, i) => <Button key={label} type="button" size="sm"
        variant={link === !!i ? "default" : "outline"} onClick={() => {
          setLink(!!i); changeUrl(""); setFile(undefined);
        }}>{label}</Button>)}
    </div>
    {link ? <Input aria-label="Ссылка" placeholder="https://" value={url} onChange={(e) => changeUrl(e.target.value.trim())} />
      : <><Input aria-label="Файл" type="file" accept={extensions.join(",")} onChange={(e) => {
        const chosen = e.target.files?.[0];
        if (chosen && (chosen.size > MAX_FILE || !chosen.size)) {
          e.target.value = "";
          setFile(undefined); setTitle("");
          return toast.error("Выберите непустой файл до 20 МБ");
        }
        setFile(chosen); setTitle(chosen?.name.replace(/\.[^.]+$/, "") ?? "");
      }} /><p className="text-neutral-500">PDF, DOC/DOCX, XLS/XLSX, JPG/PNG до 20 МБ</p></>}
    <label className="block">Название<Input value={title} onChange={(e) => {
      revision.current++; setResolving(false); setTitle(e.target.value);
    }} /></label>
    <label className="flex items-center gap-1"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />Видно клиенту</label>
    <div className="flex gap-2">
      <Button type="button" size="sm" disabled={!title.trim() || resolving} onClick={add}>
        {progress !== undefined ? progress + "%" : resolving ? "Получаем название…" : "Добавить"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={close}>Отмена</Button>
    </div>
  </fieldset>;
}

export function BusinessDocuments(parent: Parent) {
  const [adding, setAdding] = useState(false);
  const { mutate: updateCache } = useSWRConfig();
  const key = listUrl(parent);
  const { data, mutate, error } = useSWR<DocumentItem[]>(key, (url: string) => request(url), {
    onSuccess: (items) => { void updateCache(key + "#count", items.length, false); },
  });
  return <section className="min-w-0 space-y-2 text-xs">
    <h3 className="text-sm font-medium">Документы</h3>
    {error && <div className="text-red-700">Не удалось загрузить документы</div>}
    {data?.map((doc) => <DocumentRow key={doc.id} doc={doc} owner={parent.owner} refresh={mutate} />)}
    {adding ? <AddDocument {...parent} close={() => setAdding(false)} refresh={mutate} />
      : <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}><Plus />Добавить документ</Button>}
    {parent.owner === "charge" && <p className="text-neutral-500">Договор прикрепляется к заказу</p>}
  </section>;
}
