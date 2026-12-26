// src/hooks/useAuthUser.ts — sama dengan POS, tanpa equipped_border (Solit Coins)
"use client";
import { useEffect, useState, useCallback } from "react";
import type { UserRole } from "@/lib/permissions";

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  roles: UserRole[];
  shift?: "PAGI" | "SORE";
  profile_photo_url?: string | null;
}

let _cached: AuthUser | null = null;
let _promise: Promise<AuthUser | null> | null = null;
const _listeners = new Set<(u: AuthUser | null) => void>();

async function fetchUser(): Promise<AuthUser | null> {
  if (_cached) return _cached;
  if (_promise) return _promise;

  _promise = fetch("/api/auth/me", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => {
      const u = json?.user ?? null;
      if (u) {
        u.roles = Array.isArray(u.roles) && u.roles.length > 0 ? u.roles : [u.role].filter(Boolean);
      }
      _cached = u;
      _listeners.forEach((fn) => fn(_cached));
      return _cached;
    })
    .catch(() => {
      _promise = null;
      return null;
    });

  return _promise;
}

export async function getAuthUser(): Promise<AuthUser | null> {
  return fetchUser();
}

export function getCachedAuthUser(): AuthUser | null {
  return _cached;
}

export function invalidateAuthCache() {
  _cached = null;
  _promise = null;
  _listeners.forEach((fn) => fn(null));
}

export function useAuthUser() {
  const [user, setUser] = useState<AuthUser | null>(_cached);
  const [loading, setLoading] = useState<boolean>(!_cached);

  const refresh = useCallback(async () => {
    _cached = null;
    _promise = null;
    setLoading(true);
    const u = await fetchUser();
    setUser(u);
    setLoading(false);
  }, []);

  useEffect(() => {
    const listener = (u: AuthUser | null) => {
      setUser(u);
      setLoading(false);
    };
    _listeners.add(listener);
    if (!_cached) {
      void fetchUser();
    } else {
      setUser(_cached);
      setLoading(false);
    }
    return () => {
      _listeners.delete(listener);
    };
  }, []);

  return { user, loading, refresh };
}