"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { logout } from "@/lib/agents-client";

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (busy) return;
    setBusy(true);
    try {
      await logout();
    } catch {
      // The local session is cleared regardless: the cookie is deleted by the
      // proxy, and the dashboard will re-check the session server-side.
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="flex h-8 items-center border border-rule bg-vault px-3 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/70 transition-colors hover:border-breach/40 hover:text-breach disabled:opacity-50"
    >
      {busy ? "Revoking…" : "Sign out"}
    </button>
  );
}
