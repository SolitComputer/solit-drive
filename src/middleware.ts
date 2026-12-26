// src/middleware.ts
// Solit Drive — gerbang login. SSO pakai cookie `token` hasil login POS (domain .solit.id).
// Sengaja TANPA gate absensi/kontrak: Drive = tempat penyimpanan, absen tetap di POS.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyToken } from "@/lib/auth";
import { isPKLRole } from "@/lib/permissions";

const POS_URL = process.env.NEXT_PUBLIC_POS_URL || "https://pos.solit.id";
const IDENTITY_HEADERS = ["x-user-id", "x-user-role", "x-user-roles", "x-user-name"];
const FL_CHECK_INTERVAL = 300; // cek force-logout max 1x per 5 menit (sama kayak POS)
const FL_COOKIE = "fl_check_drive";

// Path publik — tidak butuh token. /login untuk halaman login, /api/auth/*
// untuk login & logout. /icon.svg buat tab favicon (walaupun static biasanya
// sudah dikecualikan di matcher, kita tegaskan).
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/auth/logout", "/api/auth/me"];
function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

// Auto-logout 03:00 WIB — token yang diterbitkan sebelum jam 03:00 hari ini = basi (sama kayak POS)
function getAutoLogoutThreshold(): number {
  const nowWIB = new Date(Date.now() + 7 * 3600_000);
  const y = nowWIB.getUTCFullYear();
  const mo = nowWIB.getUTCMonth();
  const d = nowWIB.getUTCDate();
  const thresholdUTC =
    nowWIB.getUTCHours() >= 3 ? Date.UTC(y, mo, d, -4, 0, 0) : Date.UTC(y, mo, d - 1, -4, 0, 0);
  return Math.floor(thresholdUTC / 1000);
}

// ⚠️ Target redirect SEKARANG ke /login Drive (BUKAN POS lagi).
// Logic auto-logout 03:00 & force-logout sendiri TIDAK diubah — hanya tujuan
// redirect-nya yang dipindah ke Drive.
function toDriveLogin(
  request: NextRequest,
  reason?: "session_expired" | "force_logout"
) {
  const url = new URL("/login", request.url);
  if (reason) url.searchParams.set("reason", reason);
  // Simpan path awal (tanpa host) supaya setelah login, user balik ke sana.
  const from = request.nextUrl.pathname + request.nextUrl.search;
  if (from && from !== "/" && !from.startsWith("/login")) {
    url.searchParams.set("from", from);
  }
  return NextResponse.redirect(url);
}

function unauthorized(message: string, reason?: string) {
  return NextResponse.json(
    { success: false, message, ...(reason ? { reason } : {}) },
    { status: 401 }
  );
}

// Admin klik "Force Logout" di POS → sesi di Drive juga ikut putus
async function isForceLoggedOut(userId: string, issuedAt: number): Promise<boolean> {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );
    const query = supabase.from("users").select("force_logout_at").eq("id", userId).maybeSingle();
    const timeout = new Promise<{ data: null }>((resolve) => setTimeout(() => resolve({ data: null }), 5000));
    const { data } = (await Promise.race([query, timeout])) as {
      data: { force_logout_at?: string | null } | null;
    };
    if (!data?.force_logout_at) return false;
    const forceAtSec = new Date(data.force_logout_at).getTime() / 1000;
    return issuedAt < forceAtSec - 5;
  } catch {
    return false; // fail-open: DB error jangan sampai nge-block semua orang (sama kayak POS)
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // ⚠️ Anti-spoof identitas — DULUAN, SEBELUM early-return apa pun.
  // Dulu header identitas (x-user-*) cuma dibuang pada jalur bertoken; jalur
  // publik meneruskan header apa adanya sehingga attacker bisa curl ke
  // /api/auth/me (atau path publik lain) sambil kirim `x-user-id: <admin>` dan
  // route yang trust header itu akan ke-impersonate. Sekarang headers client
  // dibersihkan untuk SEMUA request (termasuk path publik) sebelum apa pun
  // di-return. Sumber identitas tetap satu: cookie JWT `token`.
  const requestHeaders = new Headers(request.headers);
  for (const h of IDENTITY_HEADERS) requestHeaders.delete(h);

  // Path publik (login page + API login/logout/me) — bypass gate token,
  // tapi tetap pakai request yang headernya sudah dibersihkan.
  // `/api/auth/me` sendiri verifikasi cookie `token` dari dalam
  // (lihat src/app/api/auth/me/route.ts → getCurrentUser), jadi tanpa
  // token valid akan balas 401; ia tidak pernah membaca x-user-*.
  if (isPublicPath(pathname)) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const token = request.cookies.get("token")?.value;
  if (!token) return isApi ? unauthorized("Unauthorized") : toDriveLogin(request);

  const user = await verifyToken(token);
  if (!user) return isApi ? unauthorized("Token tidak valid") : toDriveLogin(request);

  const issuedAt = user.iat ?? 0;
  if (issuedAt > 0 && issuedAt < getAutoLogoutThreshold()) {
    return isApi
      ? unauthorized("Sesi berakhir (auto-logout 03:00 WIB), silakan login ulang", "session_expired")
      : toDriveLogin(request, "session_expired");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const lastFlCheck = Number(request.cookies.get(FL_COOKIE)?.value ?? 0);
  const shouldCheckFl = nowSec - lastFlCheck > FL_CHECK_INTERVAL;
  if (shouldCheckFl && (await isForceLoggedOut(user.id, issuedAt))) {
    return isApi
      ? unauthorized("Sesi dihentikan paksa (force logout), silakan login ulang", "force_logout")
      : toDriveLogin(request, "force_logout");
  }

  // Aturan Drive (sama kayak POS): khusus karyawan non-PKL, kecuali PKL_MARKETING
  const userRoles = user.roles ?? [user.role];
  const allowed = userRoles.includes("PKL_MARKETING") || userRoles.some((r) => !isPKLRole(r));
  if (!allowed) {
    if (isApi) {
      return NextResponse.json(
        { success: false, message: "Forbidden: Drive hanya untuk karyawan" },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/dashboard", POS_URL));
  }

  requestHeaders.set("x-user-id", user.id);
  requestHeaders.set("x-user-role", user.role);
  requestHeaders.set("x-user-roles", userRoles.join(","));
  requestHeaders.set("x-user-name", encodeURIComponent(user.name));
  const response = NextResponse.next({ request: { headers: requestHeaders } });

  if (shouldCheckFl) {
    response.cookies.set(FL_COOKIE, String(nowSec), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });
  }
  return response;
}

export const config = {
  // Semua halaman & API, kecuali file statis
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml)$).*)"],
};