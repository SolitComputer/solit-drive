"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";

export default function ShareLinkPage() {
  const params = useParams();
  const router = useRouter();
  const token = String(params?.token ?? "");
  const [state, setState] = useState<"loading" | "error" | "file">("loading");
  const [err, setErr] = useState("");
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || !token) return;
    ran.current = true;
    (async () => {
      try {
        const r = await fetch(`/api/drive/share-links/${token}`, { method: "POST" });
        const j = await r.json();
        if (!j.success) { setErr(j.message ?? "Link tidak valid"); setState("error"); return; }
        if (j.kind === "folder") {
          router.replace(`/?ownerId=${j.ownerId}&folderId=${j.resourceId}`);
        } else {
          setFile({ id: j.resourceId, name: j.name });
          setState("file");
        }
      } catch (e: any) { setErr(e?.message ?? "Gagal membuka link"); setState("error"); }
    })();
  }, [token, router]);

  const openFile = async () => {
    if (!file) return;
    const r = await fetch(`/api/drive/files/${file.id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) window.open(j.url, "_blank");
    else toast.error(j.message ?? "Gagal membuka file");
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-violet-50/40 p-6 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950"
      style={{ paddingTop: "calc(1.5rem + env(safe-area-inset-top))", paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-sm shadow-indigo-500/30">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          </svg>
        </div>

        {state === "loading" && (
          <>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Membuka link…</p>
            <div className="mt-4 flex justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600 dark:border-slate-700 dark:border-t-indigo-400" />
            </div>
          </>
        )}

        {state === "error" && (
          <>
            <p className="text-base font-bold text-rose-600 dark:text-rose-400">Link tidak bisa dibuka</p>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{err}</p>
            <button
              onClick={() => router.replace("/")}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/30 transition-colors hover:from-indigo-700 hover:to-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              Ke Drive
            </button>
          </>
        )}

        {state === "file" && file && (
          <>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">File dibagikan ke kamu</p>
            <p className="mt-1.5 break-words text-base font-bold text-slate-900 dark:text-slate-100">{file.name}</p>
            <button
              onClick={openFile}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/30 transition-colors hover:from-indigo-700 hover:to-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              Buka / Unduh
            </button>
            <button
              onClick={() => router.replace("/")}
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Ke Drive
            </button>
          </>
        )}
      </div>
    </div>
  );
}
