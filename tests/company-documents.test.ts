import { describe, expect, it } from "vitest";
import { companySlug, validCompanySlug } from "@/lib/company-slug.mjs";
import { companyInput } from "@/lib/company-input";
import { newDocument, matchesFile } from "@/lib/services/documents";
import { MAX_FILE } from "@/lib/documents";
import { documentTitle } from "@/lib/services/document-title";

describe("KD-408 — адрес кабинета", () => {
  it("транслитерирует, нормализует, разрешает совпадения и сохраняет служебные маршруты", () => {
    expect(companySlug("ООО «Ёж и Ко»", new Set(["ooo-yozh-i-ko"]))).toBe("ooo-yozh-i-ko-2");
    expect(companySlug("Admin")).toBe("admin-2");
    expect(companyInput.parse({ name: "Норникель", slug: "Nornickel" }).slug).toBe("nornickel");
    for (const slug of ["", "api", "cabinet", "login", "клиент", "a/b", "one.two", "test?"]) {
      expect(validCompanySlug(slug)).toBe(false);
    }
  });
});

describe("KD-411 — документы", () => {
  const file = { owner: "charge", ownerId: "a", title: "Счёт", kind: "Счёт", filename: "Счёт.PDF", size: MAX_FILE };
  it("принимает 20 МБ, исключает смешанные вложения, несовместимые типы и подмену формата", () => {
    expect(newDocument.parse(file).visible).toBe(true);
    for (const patch of [{ size: MAX_FILE + 1 }, { filename: "a.html" }, { kind: "Договор" }, { url: "https://example.org" }]) {
      expect(newDocument.safeParse({ ...file, ...patch }).success).toBe(false);
    }
    expect(matchesFile("Счёт.PDF", Buffer.from("%PDF-1.4"))).toBe(true);
    expect(matchesFile("Счёт.PDF", Buffer.from("<html>"))).toBe(false);
  });
  it("валидирует URL, не запрашивает локальные адреса и распознаёт имя файла", async () => {
    const link = { owner: "order", ownerId: "a", title: "ДС", kind: "Доп. соглашение" };
    expect(newDocument.safeParse({ ...link, url: "javascript:alert(1)" }).success).toBe(false);
    expect(newDocument.safeParse({ ...link, url: "https://example.org/" }).success).toBe(true);
    expect(await documentTitle(new URL("https://127.0.0.1/"))).toBeNull();
    expect(await documentTitle(new URL("https://example.org/Договор.pdf?download=1"))).toBe("Договор.pdf");
  });
});
