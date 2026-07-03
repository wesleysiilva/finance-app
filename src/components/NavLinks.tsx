"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet, CreditCard, LineChart, PiggyBank, Zap } from "lucide-react";

const LINKS = [
  { href: "/cash-flow", label: "Cash Flow", icon: Wallet },
  { href: "/card", label: "Card", icon: CreditCard },
  { href: "/pix", label: "Pix", icon: Zap },
  { href: "/investments", label: "Investments", icon: PiggyBank },
  { href: "/dashboard", label: "Dashboard", icon: LineChart },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1">
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              active
                ? "bg-surface text-ink"
                : "text-muted hover:bg-surface-hover hover:text-ink"
            }`}
          >
            <Icon size={16} className={active ? "text-accent" : ""} />
            <span className="hidden sm:inline">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
