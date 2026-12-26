// src/app/api/auth/logout/route.ts
// Hapus cookie `token` di Drive — sekaligus hapus versi domain (.solit.id)
// supaya SSO ke Solit POS ikut putus (sama kayak clearTokenCookie di POS).
import { NextResponse } from "next/server";

export async function POST() {
  const response = NextResponse.json({ success: true });

  // Hapus cookie host-only (versi lama / localhost)
  response.cookies.set("token", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  // Hapus cookie domain SSO (.solit.id) — WAJIB header manual, PALING AKHIR,
  // karena response.cookies.set() nulis ulang header Set-Cookie dan header
  // manual yang di-append sebelumnya bisa ketimpa.
  const domain = process.env.COOKIE_DOMAIN;
  if (domain) {
    response.headers.append(
      "Set-Cookie",
      `token=; Path=/; Domain=${domain}; Max-Age=0; HttpOnly; SameSite=Lax` +
        (process.env.NODE_ENV === "production" ? "; Secure" : "")
    );
  }

  return response;
}
