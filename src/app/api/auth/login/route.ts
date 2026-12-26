// src/app/api/auth/login/route.ts
// Login Drive — pakai akun Solit POS yang sama (satu DB, satu tabel `users`).
// Di-port dari POS (C:\solit-pos\src\app\api\auth\login\route.ts) tanpa logic
// absensi (Drive bebas absen). Payload JWT & cookie `token` DISAMAKAN supaya
// SSO dua arah: login Drive → POS kebaca, login POS → Drive kebaca.
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createClient } from "@supabase/supabase-js";
import { getJwtSecret } from "@/lib/auth";
import { isPKLRole } from "@/lib/permissions";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Sengaja tidak ambil face_embedding (Drive bebas absen). Kolom lain dibuat
// sama persis dengan POS supaya gate (is_active, deleted_at, password_set,
// roles) jalan identik.
const USER_SELECT_FIELDS =
  "id, name, phone_number, email, role, roles, shift, password, password_set, is_active, deleted_at";

function parseDevice(ua: string): string {
  if (!ua) return "Unknown Device";
  let os = "Unknown OS",
    browser = "Unknown Browser";
  if (/Windows NT 10|Windows NT 11/i.test(ua)) os = "Windows 10/11";
  else if (/Windows NT 6\.3/i.test(ua)) os = "Windows 8.1";
  else if (/Windows NT 6\.1/i.test(ua)) os = "Windows 7";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Linux/i.test(ua)) os = "Linux";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  return `${browser} — ${os}`;
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("8")) return "62" + digits;
  if (digits.length >= 9) return "62" + digits;
  return digits;
}

function recordLoginLog(payload: {
  user_id: string | null;
  user_name: string;
  user_role: string;
  identifier: string;
  device: string;
  ip_address: string;
  status: "SUCCESS" | "FAILED";
}) {
  // Non-critical: fire & forget — sama dengan POS, dipakai lockout 5×/15m
  void (async () => {
    try {
      await supabaseAdmin.from("login_logs").insert({
        user_id: payload.user_id,
        user_name: payload.user_name,
        user_role: payload.user_role,
        user_email: payload.identifier,
        device: payload.device,
        ip_address: payload.ip_address,
        status: payload.status,
      });
    } catch {
      /* biarkan gagal */
    }
  })();
}

// Drive menolak role PKL kecuali PKL_MARKETING — SAMA dengan src/middleware.ts.
// Di tolak SEBELUM set cookie, supaya user PKL tidak pernah bikin sesi di Drive.
function isAllowedInDrive(userRoles: string[]): boolean {
  return userRoles.includes("PKL_MARKETING") || userRoles.some((r) => !isPKLRole(r));
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { phone, email, password } = body ?? {};
    const rawIdentifier: string = ((phone ?? email) ?? "").toString().trim();

    const ua = request.headers.get("user-agent") ?? "";
    const device = parseDevice(ua);
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "Unknown";

    if (!rawIdentifier || !password) {
      return NextResponse.json(
        { success: false, message: "Nomor WA dan password wajib diisi" },
        { status: 400 }
      );
    }

    // ── Key kanonik untuk rate-limit & log (SAMA kayak POS) ──────────────────
    const looksLikePhone =
      /^[\d\+\s\-\(\)]+$/.test(rawIdentifier) &&
      rawIdentifier.replace(/\D/g, "").length >= 8;
    const lockKey = looksLikePhone
      ? normalizePhone(rawIdentifier)
      : rawIdentifier.toLowerCase();

    // ── Rate-limit brute-force ────────────────────────────────────────────────
    const LOCK_WINDOW_MIN = 15;
    const LOCK_THRESHOLD = 5;
    try {
      const windowStart = new Date(
        Date.now() - LOCK_WINDOW_MIN * 60_000
      ).toISOString();
      const { count } = await supabaseAdmin
        .from("login_logs")
        .select("id", { count: "exact", head: true })
        .eq("status", "FAILED")
        .eq("user_email", lockKey)
        .gte("created_at", windowStart);
      if ((count ?? 0) >= LOCK_THRESHOLD) {
        return NextResponse.json(
          {
            success: false,
            message: `Terlalu banyak percobaan gagal. Coba lagi dalam ${LOCK_WINDOW_MIN} menit.`,
          },
          { status: 429 }
        );
      }
    } catch {
      // fail-open biar login sah tetap bisa jalan kalau DB error
    }

    // ── Cari user: coba phone_number dulu (3 variasi), fallback ke email ─────
    let user: any = null;
    if (looksLikePhone) {
      const normalized = normalizePhone(rawIdentifier); // 628xxx
      const rawDigits = rawIdentifier.replace(/\D/g, ""); // digit mentah
      const withZero = rawDigits.replace(/^62/, "0"); // 08xxx

      const [r1, r2, r3] = await Promise.all([
        supabaseAdmin.from("users").select(USER_SELECT_FIELDS).eq("phone_number", normalized).maybeSingle(),
        supabaseAdmin.from("users").select(USER_SELECT_FIELDS).eq("phone_number", rawDigits).maybeSingle(),
        supabaseAdmin.from("users").select(USER_SELECT_FIELDS).eq("phone_number", withZero).maybeSingle(),
      ]);
      user = r1.data ?? r2.data ?? r3.data ?? null;
    }
    if (!user) {
      const { data } = await supabaseAdmin
        .from("users")
        .select(USER_SELECT_FIELDS)
        .eq("email", rawIdentifier)
        .maybeSingle();
      user = data ?? null;
    }

    if (!user) {
      recordLoginLog({
        user_id: null,
        user_name: rawIdentifier,
        user_role: "UNKNOWN",
        identifier: lockKey,
        device,
        ip_address: ip,
        status: "FAILED",
      });
      return NextResponse.json(
        {
          success: false,
          message: looksLikePhone ? "Nomor WA tidak ditemukan" : "Email tidak ditemukan",
        },
        { status: 400 }
      );
    }

    // ── Gate akun nonaktif / soft-deleted (SEBELUM cek password_set) ─────────
    if (user.is_active === false) {
      return NextResponse.json(
        {
          success: false,
          message: "Akun Anda dinonaktifkan. Hubungi admin untuk mengaktifkan kembali.",
        },
        { status: 403 }
      );
    }
    if (user.deleted_at) {
      // Pesan disamakan dengan "tidak ditemukan" — tidak bocorin ke penyerang
      return NextResponse.json(
        {
          success: false,
          message: looksLikePhone ? "Nomor WA tidak ditemukan" : "Email tidak ditemukan",
        },
        { status: 400 }
      );
    }

    // ── Belum pernah set password? Minta buat password lewat Solit POS ───────
    // Drive memang TIDAK punya halaman set-password sendiri. Arahkan ke POS,
    // nanti tokennya otomatis kebaca di Drive karena SSO cookie `.solit.id`.
    if (!user.password_set) {
      return NextResponse.json(
        {
          success: false,
          needSetPassword: true,
          message:
            "Akun kamu belum punya password. Silakan buat password dulu di Solit POS, lalu kembali ke sini.",
        },
        { status: 400 }
      );
    }

    // ── Verifikasi password ───────────────────────────────────────────────────
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      recordLoginLog({
        user_id: user.id,
        user_name: user.name,
        user_role: user.role,
        identifier: lockKey,
        device,
        ip_address: ip,
        status: "FAILED",
      });
      return NextResponse.json(
        { success: false, message: "Password salah" },
        { status: 400 }
      );
    }

    // ── Normalisasi roles (text[] di Supabase bisa null untuk user lama) ─────
    const userRolesArray: string[] =
      Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];

    // ── Tolak role yang tidak boleh pakai Drive (SAMA dgn middleware.ts) ─────
    // Pengecekan di sini supaya user tidak dapat cookie `token` kalau role-nya
    // memang terlarang. Lebih ramah daripada diterima tapi langsung dilempar
    // ke POS pada request berikutnya.
    if (!isAllowedInDrive(userRolesArray)) {
      // Catat sebagai SUCCESS login (password benar) tapi JANGAN set cookie.
      // Tetap panggil recordLoginLog agar admin bisa lihat upaya akses.
      recordLoginLog({
        user_id: user.id,
        user_name: user.name,
        user_role: user.role,
        identifier: lockKey,
        device,
        ip_address: ip,
        status: "FAILED",
      });
      return NextResponse.json(
        {
          success: false,
          roleNotAllowed: true,
          message:
            "Role kamu tidak diizinkan memakai Solit Drive. Silakan login ke Solit POS seperti biasa.",
        },
        { status: 403 }
      );
    }

    // ── Clear force_logout_at supaya tidak langsung ditolak middleware ───────
    try {
      await supabaseAdmin
        .from("users")
        .update({ force_logout_at: null })
        .eq("id", user.id);
    } catch {
      // Non-critical: middleware punya buffer 5 detik
    }

    // ── Build JWT payload — struktur SAMA PERSIS dgn POS buildTokenPayload ───
    const userShift = user.shift ?? "PAGI";
    const jwtPayload = {
      id: user.id,
      name: user.name,
      role: userRolesArray[0], // primary role (backward compat middleware lama)
      roles: userRolesArray,
      shift: userShift,
    };
    const token = jwt.sign(jwtPayload, getJwtSecret(), { expiresIn: "7d" });

    recordLoginLog({
      user_id: user.id,
      user_name: user.name,
      user_role: user.role,
      identifier: rawIdentifier,
      device,
      ip_address: ip,
      status: "SUCCESS",
    });

    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          name: user.name,
          role: userRolesArray[0],
          roles: userRolesArray,
        },
      },
      { status: 200 }
    );
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    response.headers.set("Pragma", "no-cache");

    // ── Set cookie `token` ────────────────────────────────────────────────────
    // Produksi: COOKIE_DOMAIN=.solit.id → cookie ikut ke semua subdomain (SSO).
    // Localhost: COOKIE_DOMAIN kosong → cookie host-only (default).
    const cookieDomain = process.env.COOKIE_DOMAIN || undefined;
    response.cookies.set("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 hari, sama dgn POS
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    });

    // Hapus cookie "token" HOST-ONLY lama (tanpa domain) supaya tidak kebentur
    // dua cookie "token" sekaligus. Header manual, ditaruh PALING AKHIR karena
    // response.cookies.set() menulis ulang header Set-Cookie.
    if (cookieDomain) {
      response.headers.append(
        "Set-Cookie",
        "token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" +
          (process.env.NODE_ENV === "production" ? "; Secure" : "")
      );
    }

    return response;
  } catch (err) {
    console.error("[drive-login] exception:", err);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
