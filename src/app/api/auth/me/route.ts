// src/app/api/auth/me/route.ts — data user yang login (dipakai useAuthUser)
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false }, { status: 401 });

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