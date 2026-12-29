export const documentFields = {
  id: true, kind: true, title: true, visible: true, url: true, filename: true, size: true,
} as const;
export type DocumentItem = {
  id: string; kind: string; title: string; visible: boolean; url: string | null; filename: string | null; size: number;
};
export const documentKinds = {
  order: ["Договор", "Доп. соглашение", "Другое"],
  charge: ["Счёт", "Акт", "Другое"],
};
export type Owner = keyof typeof documentKinds;
export const MAX_FILE = 20 * 1024 * 1024;
export const CHUNK = 2 * 1024 * 1024;
export const extensions = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".jpg", ".jpeg", ".png"];

export function documentUrl(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}
