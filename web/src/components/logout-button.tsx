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
      className="tap border border-rule px-3 py-1.5 type-small text-slate transition-colors hover:border-seal hover:text-seal disabled:opacity-50"
    >
      {busy ? "Signing out" : "Sign out"}
    </button>
  );
}
