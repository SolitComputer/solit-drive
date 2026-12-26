// src/components/layout/DashboardLayout.tsx
// Layout Solit Drive — pengganti DashboardLayout POS (tanpa sidebar menu POS).
// Nama & lokasi file SENGAJA sama dengan POS, supaya DriveClient.tsx tidak perlu diubah.
"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { useAuthUser } from "@/hooks/useAuthUser";

const POS_URL = process.env.NEXT_PUBLIC_POS_URL || "https://pos.solit.id";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { user } = useAuthUser();
  const initial = (user?.name ?? "?").trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex h-14 items-center justify-between gap-3 px-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm text-white">SD</span>
            <span>Solit Drive</span>
          </Link>

          <div className="flex min-w-0 items-center gap-3">
            {user && (
              <div className="flex min-w-0 items-center gap-2">
                {user.profile_photo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.profile_photo_url} alt={user.name} className="h-8 w-8 rounded-full object-cover" />
                ) : (
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-100">
                    {initial}
                  </span>
                )}
                <span className="hidden max-w-[160px] truncate text-sm font-medium text-slate-700 dark:text-slate-200 sm:block">
                  {user.name}
                </span>
              </div>
            )}
            <a
              href={POS_URL}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Ke POS
            </a>
          </div>
        </div>
      </header>

      <main className="px-3 py-4 sm:px-6">{children}</main>
    </div>
  );
}