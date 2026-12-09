import Link from "next/link";
import { cn } from "@/lib/utils";

export function ClientsTabs({ companies = false }: { companies?: boolean }) {
  return (
    <nav aria-label="Клиенты и компании" className="mb-4 flex shrink-0 border-b border-neutral-200">
      {[
        { href: "/admin/clients", label: "Клиенты", active: !companies },
        { href: "/admin/clients/companies", label: "Компании", active: companies },
      ].map(({ href, label, active }) => (
        <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn(
          "border-b-2 px-4 py-2 text-sm font-medium",
          active ? "border-blue-600 text-blue-600" : "border-transparent text-neutral-500 hover:text-neutral-800",
        )}>{label}</Link>
      ))}
    </nav>
  );
}
