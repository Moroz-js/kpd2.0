import { companySlug } from "../lib/company-slug.mjs";
import { pathToFileURL } from "node:url";
import { MISC_COMPANY_GROUP } from "../lib/company-cabinet-constants.mjs";
import { getDatabaseUrl } from "./database-url.mjs";

export async function backfillCompanies(url) {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const names = await db.client.groupBy({
      by: ["company"],
      where: { companyId: null, company: { not: "" } },
      _min: { createdAt: true },
    });
    let linked = 0;
    for (const { company: name, _min } of names) {
      if (!name.trim()) continue;
      linked += await db.$transaction(async (tx) => {
        // Точное значение структурированного поля, не разбор Client.name:
        // в названии департамента и самой компании могут быть тире.
        const company = await tx.company.upsert({
          where: { name },
          update: {},
          create: {
            name,
            createdAt: _min.createdAt ?? undefined,
            groups: { create: { name: MISC_COMPANY_GROUP, included: false, fixed: true } },
          },
        });
        // Не трогаем остальные поля, включая updatedAt и существующие связи.
        return tx.$executeRaw`UPDATE "clients" SET "companyId" = ${company.id}
          WHERE "company" = ${name} AND "companyId" IS NULL`;
      });
    }
    const companies = await db.company.findMany({
      select: { id: true, name: true, slug: true }, orderBy: { id: "asc" },
    });
    const used = new Set(companies.map((c) => c.slug).filter(Boolean));
    for (const company of companies) {
      if (company.slug) continue;
      const slug = companySlug(company.name, used);
      used.add(slug);
      await db.$executeRaw`UPDATE "companies" SET "slug" = ${slug} WHERE "id" = ${company.id} AND "slug" IS NULL`;
    }
    console.log(`[companies] Привязано клиентов: ${linked}`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await backfillCompanies(getDatabaseUrl());
}
