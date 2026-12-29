import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { backfillCompanies } from "./backfill-companies.mjs";
import {
  getDatabaseUrl,
  getMigrationDatabaseUrl,
  isPostgresUrl,
} from "./database-url.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = getDatabaseUrl();
const onVercel = process.env.VERCEL === "1";

if (!isPostgresUrl(url)) {
  if (onVercel) {
    console.error("[prisma] На Vercel нужен DATABASE_URL с postgresql:// (Neon).");
    process.exit(1);
  }
  console.log("[prisma] migrate deploy — только для PostgreSQL (Neon / прод).");
  console.log("[prisma] Локально (SQLite): npm run db:push");
  process.exit(0);
}

const migrationUrl = getMigrationDatabaseUrl();
console.log("[prisma] db push →", migrationUrl.split("@")[1]?.split("?")[0] ?? "postgres");

execSync("node scripts/set-prisma-provider.mjs", { stdio: "inherit", cwd: root, env: process.env });

// Prisma flags every new unique index on a populated table as possible data loss.
// Add only the nullable column and index atomically, preserving all other safety checks.
execSync("npx prisma db execute --stdin --schema prisma/schema.prisma", {
  cwd: root, env: { ...process.env, DATABASE_URL: migrationUrl },
  input: `DO $$
    BEGIN
      IF to_regclass('public.companies') IS NOT NULL THEN
        ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "slug" TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS "companies_slug_key" ON "companies" ("slug");
      END IF;
    END $$;`,
});

execSync("npx prisma db push", {
  stdio: "inherit",
  cwd: root,
  env: { ...process.env, DATABASE_URL: migrationUrl },
});

await backfillCompanies(migrationUrl);
