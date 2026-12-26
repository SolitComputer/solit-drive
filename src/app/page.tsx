// src/app/page.tsx — halaman tes SSO sementara (nanti diganti halaman Drive)
import { getCurrentUser } from "@/lib/auth";

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm max-w-sm w-full">
        <h1 className="text-lg font-bold text-slate-900">Solit Drive</h1>
        <p className="text-sm text-slate-500 mt-1">Tes login SSO</p>
        <div className="mt-4 text-sm text-slate-700 space-y-1">
          <p>Login sebagai: <b>{user?.name}</b></p>
          <p>Role: {user?.roles.join(", ")}</p>
        </div>
      </div>
    </main>
  );
}