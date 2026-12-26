// src/components/layout/DashboardLayout.tsx
// Layout Solit Drive — pengganti DashboardLayout POS (tanpa sidebar menu POS).
// Nama & lokasi file SENGAJA sama dengan POS, supaya DriveClient.tsx tidak perlu diubah.
"use client";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useAuthUser } from "@/hooks/useAuthUser";

const POS_URL = process.env.NEXT_PUBLIC_POS_URL || "https://pos.solit.id";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { user } = useAuthUser();
  const initial = (user?.name ?? "?").trim().charAt(0).toUpperCase();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isDark = mounted && (resolvedTheme ?? theme) === "dark";
  const toggleTheme = () => setTheme(isDark ? "light" : "dark");

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Safe area top — penting buat APK Android (status bar) & iOS notch */}
      <div
        aria-hidden="true"
        className="sticky top-0 z-40 bg-white/95 backdrop-blur-md dark:bg-slate-900/95"
        style={{ height: "env(safe-area-inset-top)" }}
      />

      <header className="sticky z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90"
        style={{ top: "env(safe-area-inset-top)" }}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white min-w-0" aria-label="Solit Drive — ke beranda">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm text-white shadow-sm shadow-indigo-500/30">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
            </span>
            <span className="truncate text-base tracking-tight sm:text-lg">Solit Drive</span>
          </Link>

          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            {/* Toggle dark mode — hormati prefers-reduced-motion lewat transition-colors */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
              title={isDark ? "Mode terang" : "Mode gelap"}
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              {/* Beri icon placeholder sebelum mounted agar tidak hydration mismatch */}
              {!mounted ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="" /></svg>
              ) : isDark ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            {user && (
              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-1 py-1 pr-2.5 dark:border-slate-700 dark:bg-slate-800 sm:px-2 sm:py-1.5 sm:pr-3">
                {user.profile_photo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.profile_photo_url} alt="" className="h-7 w-7 rounded-full object-cover sm:h-8 sm:w-8" />
                ) : (
                  <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white sm:h-8 sm:w-8">
                    {initial}
                  </span>
                )}
                <span className="hidden max-w-[140px] truncate text-sm font-semibold text-slate-700 dark:text-slate-200 sm:block">
                  {user.name}
                </span>
              </div>
            )}

            <a
              href={POS_URL}
              className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:inline-flex"
              aria-label="Buka Solit POS"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h6v6M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
              </svg>
              Ke POS
            </a>
            {/* HP: tombol Ke POS ringkas (ikon saja) */}
            <a
              href={POS_URL}
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 sm:hidden"
              aria-label="Buka Solit POS"
              title="Ke POS"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h6v6M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
              </svg>
            </a>
          </div>
        </div>
      </header>

      <main className="px-3 py-4 sm:px-6">{children}</main>
    </div>
  );
}
