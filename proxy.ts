import { validCompanySlug } from "@/lib/company-slug.mjs";
import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";
import { COMPANY_GUEST_ROLE } from "@/lib/company-cabinet-constants.mjs";

/**
 * Маршруты по ролям (см. TZ Приложение B):
 *   /admin/...        — только admin
 *   /responsible/...  — только responsible
 *   /me/...           — только executor
 *   /projects/[id]    — admin или назначенный responsible (общий дашборд проекта)
 *   /cabinet          — гость компании (права сверяются с БД на странице)
 *   /login            — публичный
 */
export default auth((req) => {
  const { pathname } = req.nextUrl;
  const user = req.auth?.user as Record<string, unknown> | undefined;
  const role = user?.role as string | undefined;
  const executorId = user?.executorId as string | null | undefined;
  const executorType = user?.executorType as string | null | undefined;
  const isPm =
    role === "responsible" ||
    (role === "executor" &&
      user?.isResponsible === true &&
      user?.responsibleActive !== false);
  const isPermanentExec = role === "executor" && executorType === "permanent";
  // Раздел /executor/* (прочие траты, исполнители) — постоянный исполнитель и PM
  const canUseExecutorSection = isPermanentExec || isPm;
  const hasProfile = !!executorId;

  // Public cabinet entry. The page resolves the company from a verified guest session.
  if (validCompanySlug(pathname.slice(1).toLowerCase())) return NextResponse.next();

  if (role === COMPANY_GUEST_ROLE) {
    if (req.method === "GET" && /^\/api\/documents\/[a-z0-9]+\/file$/.test(pathname)) return NextResponse.next();
    if (pathname === "/login" || pathname === "/cabinet" || pathname.startsWith("/api/auth/")) {
      return NextResponse.next();
    }
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.redirect(new URL("/cabinet", req.url));
  }
  if (pathname === "/cabinet") return NextResponse.redirect(new URL(role ? "/" : "/login", req.url));

  if (pathname.startsWith("/api/")) {
    const method = req.method.toUpperCase();
    const source = req.nextUrl.searchParams.get("snapshot") ?? req.nextUrl.searchParams.get("source");
    const historicalContext =
      req.headers.get("x-kpd-read-only") === "1" ||
      req.nextUrl.searchParams.get("compare") === "1" ||
      (!!source && source !== "live");
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && historicalContext) {
      return NextResponse.json(
        { error: "Исторические данные и режим сравнения доступны только для чтения" },
        { status: 409 }
      );
    }
    return NextResponse.next();
  }

  // Корень / login
  if (pathname === "/login" || pathname === "/") {
    if (role) {
      const redirectPath =
        role === "admin"
          ? "/admin/cashflow"
          : isPm
          ? "/responsible/projects"
          : isPermanentExec
          ? "/executor/other-expenses"
          : "/me";
      return NextResponse.redirect(new URL(redirectPath, req.url));
    }
    return NextResponse.next();
  }

  if (!role) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (pathname === "/admin") {
    return NextResponse.redirect(new URL("/admin/cashflow", req.url));
  }

  if (pathname.startsWith("/admin") && role !== "admin") {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (pathname.startsWith("/responsible") && !isPm) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // /me/* — личный профиль для любой роли с привязанным исполнителем
  if (pathname.startsWith("/me") && !hasProfile) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // /executor/* — прочие траты и исполнители для постоянного исполнителя и PM
  if (pathname.startsWith("/executor") && !canUseExecutorSection) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  return NextResponse.next();
});

export const config = {
  // Статические файлы из public не должны проходить через auth-proxy, иначе
  // вместо изображения браузер получает редирект на страницу входа.
  matcher: ["/api/:path*", "/((?!_next/static|_next/image|.*\\..*).*)"],
};
