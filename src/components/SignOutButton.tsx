"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function SignOutButton() {
  const router = useRouter();

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <button
      onClick={signOut}
      className="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-ink transition hover:bg-surface-hover hover:text-ink   "
    >
      <LogOut size={16} />
      Sign out
    </button>
  );
}
