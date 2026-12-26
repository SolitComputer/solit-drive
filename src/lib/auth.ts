// src/lib/auth.ts
// Versi ramping untuk Solit Drive: verifikasi JWT (cookie `token` dari login POS)
// + withAuth untuk API route. Logic shift/absensi sengaja TIDAK dibawa (Drive bebas absen).
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { expandRolesWithParents } from "@/lib/permissions";
import type { UserRole } from "@/lib/permissions";

export type { UserRole } from "@/lib/permissions";

export interface AuthUser {
  id: string;
  name: string;
  /** Primary role — selalu sama dengan roles[0] */
  role: UserRole;
  /** Semua role user (multi-role) */
  roles: string[];
  shift?: "PAGI" | "SORE";
  iat?: number;
}

export const FULL_ACCESS_ROLES = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"] as const;

export function isFullAccess(role?: string): boolean {
  return !!role && (FULL_ACCESS_ROLES as readonly string[]).includes(role);
}

export function isFullAccessMulti(roles: string[]): boolean {
  return roles.some((r) => isFullAccess(r));
}

/** Sumber tunggal JWT secret — WAJIB sama persis dengan POS biar token POS kebaca. */
export function getJwtSecret(): string {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) {
    throw new Error("JWT_SECRET belum diset atau terlalu pendek (min 16 karakter).");
  }
  return s;
}

const getSecret = () => new TextEncoder().encode(getJwtSecret());

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("token")?.value;
    if (!token) return null;
    const { payload } = await jwtVerify(token, getSecret());
    return normalizeAuthPayload(payload as Record<string, any>);
  } catch {
    return null;
  }
}

export async function verifyToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    return normalizeAuthPayload(payload as Record<string, any>);
  } catch {
    return null;
  }
}

/** Token lama cuma punya `role`, token baru punya `roles[]` — dua-duanya didukung. */
function normalizeAuthPayload(payload: Record<string, any>): AuthUser {
  const roles: string[] =
    Array.isArray(payload.roles) && payload.roles.length > 0
      ? payload.roles
      : [(payload.role ?? "CREW_SALES") as string];
  return {
    id: payload.id,
    name: payload.name,
    role: roles[0] as UserRole,
    roles,
    shift: payload.shift,
    iat: typeof payload.iat === "number" ? payload.iat : undefined,
  };
}

// ── withAuth (sama dengan POS) ───────────────────────────────────────────────
type RouteHandler = (
  req: NextRequest,
  props: any,
  user: AuthUser
) => Promise<NextResponse> | NextResponse;

export function withAuth(handler: RouteHandler, allowedRoles?: UserRole[]) {
  return async (req: NextRequest, ctx: { params: any }) => {
    const token = req.cookies.get("token")?.value;
    if (!token) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const user = await verifyToken(token);
    if (!user) {
      return NextResponse.json({ success: false, message: "Token tidak valid" }, { status: 401 });
    }

    try {
      if (allowedRoles) {
        const effectiveRoles = expandRolesWithParents(user.roles ?? [user.role]);
        const hasAccess = effectiveRoles.some((r) => (allowedRoles as string[]).includes(r));
        if (!hasAccess) {
          return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
        }
      }
      return await handler(req, ctx, user);
    } catch (err) {
      console.error("[withAuth] unhandled error:", err);
      return NextResponse.json(
        { success: false, message: "Terjadi kesalahan internal server: " + String(err) },
        { status: 500 }
      );
    }
  };
}