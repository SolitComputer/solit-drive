// src/app/login/page.tsx
// Halaman login Solit Drive — desain senada DashboardLayout (indigo/violet +
// slate, dark mode penuh, mobile-first, safe-area). Field disamakan dengan
// login POS (nomor WA + "0" prefix, password), tapi tampilan baru Drive.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export const dynamic = "force-dynamic";

const POS_URL = process.env.NEXT_PUBLIC_POS_URL || "https://pos.solit.id";

// Sanitize `?from=` — HANYA path internal yang valid (diawali "/" tapi bukan "//" / URL luar).
function safeFrom(raw: string | null): string {
  if (!raw) return "/";
  // Mencegah open redirect: harus mulai "/" tapi bukan "//..." atau "/\..."
  if (!raw.startsWith("/")) return "/";
  if (raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // Hindari skema yang disisipkan setelah encoded slash, dsb.
  try {
    // URL constructor akan menolak path murni; kalau sukses dengan base dummy
    // dan host yang bukan dummy → artinya ada host luar yang nyelip.
    const u = new URL(raw, "https://drive.solit.id");
    if (u.origin !== "https://drive.solit.id") return "/";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}

function LoginInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const reason = searchParams.get("reason");
  const from = safeFrom(searchParams.get("from"));

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);

  // Kalau sudah login (cookie token valid), langsung lempar ke tujuan
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch("/api/auth/me", {
          cache: "no-store",
          credentials: "include",
        });
        if (!alive) return;
        if (r.ok) {
          const j = await r.json().catch(() => null);
          if (j?.user) {
            window.location.replace(from);
            return;
          }
        }
      } catch {
        /* abaikan */
      }
      if (alive) setChecking(false);
    })();
    return () => {
      alive = false;
    };
  }, [from]);

  useEffect(() => {
    if (reason) setError("");
  }, [reason]);

  const handleLogin = async () => {
    setError("");
    if (!phone || !password) {
      setError("Nomor WA dan password wajib diisi");
      return;
    }
    if (phone.length < 8) {
      setError("Nomor WA terlalu pendek");
      return;
    }
    try {
      setLoading(true);
      const fullPhone = "0" + phone;
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, password }),
      });
      const result = await res.json().catch(() => ({ success: false }));

      if (!result.success) {
        setError(result.message || "Login gagal");
        return;
      }

      // Full reload supaya Server Components & middleware kebaca token baru
      window.location.replace(from);
    } catch {
      setError("Terjadi kesalahan koneksi");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !loading) handleLogin();
  };

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 dark:bg-slate-950">
        <span
          aria-label="Memeriksa sesi"
          className="h-10 w-10 animate-spin rounded-full border-2 border-indigo-500/30 border-t-indigo-500"
        />
      </main>
    );
  }

  return (
    <main
      className="relative min-h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-white to-indigo-50/60 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/30"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* Orb background — ikut mode, lembut */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-32 -top-32 h-80 w-80 rounded-full bg-indigo-400/20 blur-3xl dark:bg-indigo-500/10" />
        <div className="absolute -bottom-32 -left-32 h-80 w-80 rounded-full bg-violet-400/20 blur-3xl dark:bg-violet-500/10" />
      </div>

      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          {/* Kartu login */}
          <div className="rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-xl shadow-indigo-500/5 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90 dark:shadow-black/40 sm:p-8">
            {/* Logo + judul */}
            <div className="mb-6 flex flex-col items-center text-center">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              </div>
              <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Solit Drive
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Masuk dengan akun Solit POS kamu
              </p>
            </div>

            {/* Banner reason */}
            {reason === "session_expired" && (
              <div
                role="status"
                className="mb-4 flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm dark:border-blue-500/30 dark:bg-blue-500/10"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-300"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                <p className="leading-relaxed text-blue-700 dark:text-blue-200">
                  Sesi kamu berakhir otomatis. Silakan login kembali.
                </p>
              </div>
            )}
            {reason === "force_logout" && (
              <div
                role="status"
                className="mb-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-300"
                  aria-hidden="true"
                >
                  <path d="M12 9v4M12 17h.01" />
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                </svg>
                <p className="leading-relaxed text-amber-700 dark:text-amber-200">
                  Sesi kamu diakhiri oleh admin. Silakan login kembali.
                </p>
              </div>
            )}

            {/* Error login */}
            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm dark:border-rose-500/30 dark:bg-rose-500/10"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="mt-0.5 flex-shrink-0 text-rose-600 dark:text-rose-300"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <p className="leading-relaxed text-rose-700 dark:text-rose-200">{error}</p>
              </div>
            )}

            {/* Form */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="drive-phone"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.09 9.81a19.79 19.79 0 01-3.07-8.67A2 2 0 012 1h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.09 8.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
                  </svg>
                  Nomor WhatsApp
                </label>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-4 select-none font-mono text-sm text-slate-400 dark:text-slate-500"
                  >
                    0
                  </span>
                  <input
                    id="drive-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="8xxxxxxxxxx"
                    className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-4 font-mono text-sm text-slate-900 placeholder:text-slate-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-indigo-400/60"
                    value={phone}
                    onChange={(e) => {
                      let digits = e.target.value.replace(/\D/g, "");
                      if (digits.startsWith("628")) digits = digits.slice(2);
                      else if (digits.startsWith("62")) digits = digits.slice(2);
                      else if (digits.startsWith("08")) digits = digits.slice(1);
                      else if (digits.startsWith("0")) digits = digits.slice(1);
                      setPhone(digits.slice(0, 13));
                    }}
                    onKeyDown={handleKeyDown}
                  />
                </div>
                <p className="mt-1 ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                  Contoh: 81234567890 (nomor setelah 0)
                </p>
              </div>

              <div>
                <label
                  htmlFor="drive-password"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  Password
                </label>
                <div className="relative">
                  <input
                    id="drive-password"
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 pr-12 text-sm text-slate-900 placeholder:text-slate-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-indigo-400/60"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={handleKeyDown}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((p) => !p)}
                    aria-label={showPw ? "Sembunyikan password" : "Tampilkan password"}
                    aria-pressed={showPw}
                    className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    {showPw ? (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogin}
                disabled={loading}
                className="group relative mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-all hover:from-indigo-700 hover:to-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                    />
                    Memproses…
                  </>
                ) : (
                  "Masuk ke Drive"
                )}
              </button>

              {/* Link ke POS */}
              <div className="pt-2 text-center">
                <a
                  href={POS_URL}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700 dark:text-indigo-300 dark:hover:text-indigo-200"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M15 3h6v6M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
                  </svg>
                  Buka Solit POS
                </a>
              </div>
            </div>
          </div>

          <p className="mt-6 text-center text-[11px] tracking-wide text-slate-400 dark:text-slate-500">
            © 2025 Solit — Internal use only
          </p>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-slate-50 dark:bg-slate-950">
          <span
            aria-label="Memuat"
            className="h-10 w-10 animate-spin rounded-full border-2 border-indigo-500/30 border-t-indigo-500"
          />
        </main>
      }
    >
      <LoginInner />
    </Suspense>
  );
}
