"use client";

import {
  ExternalLink,
  Fingerprint,
  LayoutDashboard,
  ScrollText,
  ShieldCheck,
  Wallet,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { API_DOCS_URL } from "@/lib/config";

type RailItem = {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  external?: boolean;
};

const ITEMS: RailItem[] = [
  { label: "Console", href: "/dashboard", icon: LayoutDashboard },
  { label: "Agents", href: "#agents-heading", icon: Fingerprint },
  { label: "Treasury", href: "#treasury-heading", icon: Wallet },
  { label: "Workflows", href: "#workflow-heading", icon: Workflow },
  { label: "Ledger", href: "#ledger-heading", icon: ScrollText },
];

function RailLink({
  item,
  active,
  compact,
}: {
  item: RailItem;
  active: boolean;
  compact?: boolean;
}) {
  const Icon = item.icon;
  const tone = active
    ? "border-signal/30 bg-signal/10 text-signal"
    : "border-transparent text-muted/70 hover:border-rule hover:bg-vault hover:text-paper";

  const shell = compact
    ? `flex h-8 shrink-0 items-center gap-1.5 border px-2 transition-colors ${tone}`
    : `group relative grid size-10 place-items-center border transition-colors ${tone}`;

  if (item.external) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        title={item.label}
        className={shell}
      >
        <Icon aria-hidden className="size-4" strokeWidth={1.5} />
        {compact ? (
          <span className="font-mono text-[9px] uppercase tracking-[0.12em]">
            {item.label}
          </span>
        ) : null}
      </a>
    );
  }

  return (
    <Link
      href={item.href}
      title={item.label}
      aria-current={active ? "page" : undefined}
      className={shell}
    >
      <Icon aria-hidden className="size-4" strokeWidth={1.5} />
      {active && !compact ? (
        <span
          aria-hidden
          className="absolute -left-px top-1/2 h-5 w-0.5 -translate-y-1/2 bg-signal"
        />
      ) : null}
      {compact ? (
        <span className="whitespace-nowrap font-mono text-[9px] uppercase tracking-[0.12em]">
          {item.label}
        </span>
      ) : (
        <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap border border-rule bg-raised px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {item.label}
        </span>
      )}
    </Link>
  );
}

/**
 * The 72px instrument rail.
 *
 * Rendered only on the control-plane surface; the landing page and the passkey
 * ceremonies keep their own editorial headers. Under `lg` it collapses into a
 * horizontal tab strip that stays under the status bar.
 */
export function SideRail() {
  const pathname = usePathname();
  if (!pathname.startsWith("/dashboard")) return null;

  return (
    <>
      <aside className="fixed bottom-0 left-0 top-8 z-40 hidden w-[76px] flex-col items-center justify-between border-r border-rule bg-ink/80 py-4 backdrop-blur-sm lg:flex">
        <div className="flex flex-col items-center gap-1.5">
          <Link
            href="/"
            aria-label="AegisPass home"
            className="grid size-10 place-items-center border border-rule bg-vault font-mono text-sm text-signal transition-colors hover:border-signal/40"
          >
            AP
          </Link>
          <span aria-hidden className="my-2 h-px w-8 bg-rule" />
          {ITEMS.map((item) => (
            <RailLink
              key={item.label}
              item={item}
              active={pathname === item.href}
            />
          ))}
        </div>

        <div className="flex flex-col items-center gap-3">
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="API docs"
            aria-label="API docs"
            className="grid size-8 place-items-center border border-transparent text-muted/60 transition-colors hover:border-rule hover:text-paper"
          >
            <ExternalLink aria-hidden className="size-3.5" strokeWidth={1.5} />
          </a>
          <span
            className="flex flex-col items-center gap-1.5"
            title="Control plane · phase 5"
          >
            <ShieldCheck
              aria-hidden
              className="size-3.5 text-signal/70"
              strokeWidth={1.5}
            />
            <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-muted/40 [writing-mode:vertical-rl]">
              Phase 05
            </span>
          </span>
        </div>
      </aside>

      <nav
        aria-label="Control plane sections"
        className="sticky top-8 z-40 flex items-center gap-1 overflow-x-auto border-b border-rule bg-ink/90 px-3 py-2 backdrop-blur-sm lg:hidden"
      >
        <span className="mr-1 font-mono text-[8px] uppercase tracking-[0.16em] text-muted/40">
          Nav
        </span>
        {ITEMS.map((item) => (
          <RailLink
            key={item.label}
            item={item}
            active={pathname === item.href}
            compact
          />
        ))}
        <a
          href={API_DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto grid size-9 shrink-0 place-items-center border border-transparent text-muted/60 transition-colors hover:border-rule hover:text-paper"
          aria-label="API docs"
        >
          <ExternalLink aria-hidden className="size-3.5" strokeWidth={1.5} />
        </a>
      </nav>
    </>
  );
}
