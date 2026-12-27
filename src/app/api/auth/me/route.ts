// src/app/api/auth/me/route.ts — data user yang login (dipakai useAuthUser)
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";

// === AUTO_LOGOUT_THRESHOLD_HELPER — HARUS SINKRON dengan src/middleware.ts ===
// Token yang diterbitkan sebelum 03:00 WIB hari ini dianggap basi.
// Tanpa helper ini, middleware & endpoint ini kasih jawaban beda → loop redirect.
function getAutoLogoutThreshold(): number {
  const nowWIB = new Date(Date.now() + 7 * 3600_000);
  const y = nowWIB.getUTCFullYear();
  const mo = nowWIB.getUTCMonth();
  const d = nowWIB.getUTCDate();
  const thresholdUTC =
    nowWIB.getUTCHours() >= 3 ? Date.UTC(y, mo, d, -4, 0, 0) : Date.UTC(y, mo, d - 1, -4, 0, 0);
  return Math.floor(thresholdUTC / 1000);
}
// === END AUTO_LOGOUT_THRESHOLD_HELPER ===

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false }, { status: 401 });

  // === AUTO_LOGOUT_SYNC_WITH_MIDDLEWARE === (FIX LOOP /login?reason=session_expired)
  // Middleware menolak token dengan iat < threshold 03:00 WIB. Endpoint ini wajib
  // menolak dengan alasan sama — kalau tidak, login page kira user masih login,
  // redirect balik → middleware tolak lagi → loop tak berujung (lihat log dev).
  const issuedAt = user.iat ?? 0;
  if (issuedAt > 0 && issuedAt < getAutoLogoutThreshold()) {
    return NextResponse.json(
      { success: false, reason: "session_expired" },
      { status: 401 }
    );
  }
  // === END AUTO_LOGOUT_SYNC_WITH_MIDDLEWARE ===

  const { data: dbUser } = await supabaseAdmin
    .from("users")
    .select("profile_photo_url")
    .eq("id", user.id)
    .maybeSingle();

  const res = NextResponse.json({
    success: true,
    user: {
      id: user.id,
      name: user.name,
      role: user.roles[0] ?? user.role,
      roles: user.roles,
      shift: user.shift ?? "PAGI",
      profile_photo_url: dbUser?.profile_photo_url ?? null,
      iat: user.iat,
    },
  });
  res.headers.set("Cache-Control", "private, max-age=30, stale-while-revalidate=60");
  return res;
}