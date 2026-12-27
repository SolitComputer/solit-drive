"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@supabase/supabase-js";
import { enqueueDriveUploads, driveUploads, useDriveUploads, type DriveUploadJob } from "@/lib/driveUploadManager";
import { canAdminDrive, formatBytes, youtubeEmbedUrl, DRIVE_PIPELINE_STAGES, DRIVE_PIPELINE_CUSTOM_STAGES, type DriveFolder, type DriveFile, type DriveDivision, type DrivePipelineStage, type DrivePipelineOption, type DriveAwarenessAccount } from "@/lib/drive";
import { isPKLRole } from "@/lib/permissions";
import DashboardLayout from "@/components/layout/DashboardLayout";

// Client Storage (browser) — pakai env public; uploadToSignedUrl diotorisasi token.
const storage = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// Picu download ke device (bukan buka tab baru).
// URL harus signed URL dari API dengan ?download=1 (Content-Disposition: attachment).
function triggerDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

type Me = { id: string; name: string; roles: string[] };
type Crumb = { id: string; name: string };
type AdminUser = { id: string; name: string; role: string; max_bytes: number; used_bytes: number; percent: number };
type DetailTarget = { scope: "item"; type: "folder" | "file"; folder?: DriveFolder; file?: DriveFile } | { scope: "folder" };

export default function DriveClient() {
  const sp = useSearchParams();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const isAdmin = !!me && canAdminDrive(me.roles);

  const [entered, setEntered] = useState(false);        // false = BERANDA (kartu drive)
  const [viewOwnerId, setViewOwnerId] = useState<string>("");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [breadcrumb, setBreadcrumb] = useState<Crumb[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [locked, setLocked] = useState<{ folderId: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const [quota, setQuota] = useState<{ max: number; used: number; percent: number } | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [sharedFolders, setSharedFolders] = useState<{ id: string; owner_id: string; owner_name: string; name: string; permission: string }[]>([]);
  const [sharedFiles, setSharedFiles] = useState<{ id: string; owner_id: string; owner_name: string; name: string; mime_type: string | null; size_bytes: number; permission: string }[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [homeSearch, setHomeSearch] = useState("");
  const [homeTab, setHomeTab] = useState<"drive" | "shared">("drive");

  // ── Toolbar Drive pribadi (ala Google Drive): filter jenis / urutkan / tampilan ──
  const [driveViewMode, setDriveViewMode] = useState<"grid" | "list">("grid");
  const [typeFilter, setTypeFilter] = useState<string>("");            // "" | folder | image | video | doc | sheet | pdf | other
  const [sortBy, setSortBy] = useState<"name" | "date" | "size">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);

  // ── UX Drive pribadi: drag-drop & FAB HP ──
  const [dragOver, setDragOver] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  // FAB Divisi (HP)
  const [divFabOpen, setDivFabOpen] = useState(false);

  // ── Drive Divisi ──
  const [divisions, setDivisions] = useState<DriveDivision[]>([]);
  const [divView, setDivView] = useState<{ id: string; name: string; canEdit: boolean; canManage: boolean } | null>(null);
  const [divFolderId, setDivFolderId] = useState<string | null>(null);
  const [divDate, setDivDate] = useState<string | null>(null); // YYYY-MM-DD, khusus Drive Marketing
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth() + 1); // 1-12
  const [divFolders, setDivFolders] = useState<DriveFolder[]>([]);
  const [divFiles, setDivFiles] = useState<DriveFile[]>([]);
  const [divBreadcrumb, setDivBreadcrumb] = useState<Crumb[]>([]);
  const [divLoading, setDivLoading] = useState(false);
  const [infoModal, setInfoModal] = useState<{ title: string; url: string | null; note: string | null; canManage: boolean; onSave: (d: { url: string | null; note: string | null }) => Promise<void> } | null>(null);
  const [accessDiv, setAccessDiv] = useState<{ id: string; name: string } | null>(null);
  const [divDragOver, setDivDragOver] = useState(false);
  const [noteModal, setNoteModal] = useState<{ mode: "create" | "edit"; id?: string; name: string; content: string; canEdit: boolean } | null>(null);
  const divFileRef = useRef<HTMLInputElement>(null);
  const divCamRef = useRef<HTMLInputElement>(null);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [divViewMode, setDivViewMode] = useState<"grid" | "pipeline" | "table">("grid");
  const [pipeStatus, setPipeStatusState] = useState<Record<string, { checked: boolean; value: string | null; value_ref: string | null }>>({});
  const [pipeOptions, setPipeOptions] = useState<DrivePipelineOption[]>([]);
  const [awAccounts, setAwAccounts] = useState<DriveAwarenessAccount[]>([]);
  const [optionsModalOpen, setOptionsModalOpen] = useState(false);
  const [folderCreateOpen, setFolderCreateOpen] = useState(false);
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [postingGroups, setPostingGroups] = useState<{ id: string; name: string }[]>([]);
  const [fbAccounts, setFbAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [ecomAccounts, setEcomAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [threadsAccounts, setThreadsAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [columnInfo, setColumnInfo] = useState<Record<string, { note: string | null; youtube_url: string | null }>>({});
  const [linkModal, setLinkModal] = useState<{ folderId: string; name: string; current: { id: string; label: string } | null } | null>(null);

  const [prompt, setPrompt] = useState<{ title: string; label: string; value: string; onSubmit: (v: string) => void } | null>(null);
  const [pinModal, setPinModal] = useState<{ folderId: string; mode: "set" | "verify"; name: string } | null>(null);
  const [shareItem, setShareItem] = useState<{ type: "folder" | "file"; id: string; name: string } | null>(null);
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [quotaModal, setQuotaModal] = useState<{ userId: string; name: string; currentGb: number } | null>(null);
  const [preview, setPreview] = useState<{ name: string; url: string; mime: string | null; apiPath: string } | null>(null);

  // Progress upload dari antrian global (tetap jalan walau pindah halaman)
  const uploadJobs = useDriveUploads();
  const summarizeUpload = (kind: DriveUploadJob["kind"]) => {
    const list = uploadJobs.filter((j) => j.kind === kind);
    if (!list.some((j) => j.status === "queued" || j.status === "uploading")) return null;
    const done = list.filter((j) => j.status === "done" || j.status === "error").length;
    const cur = list.find((j) => j.status === "uploading");
    return { done, total: list.length, pct: cur?.pct ?? 0 };
  };
  const uploading = summarizeUpload("personal");
  const divUploading = summarizeUpload("division");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isOwnDrive = !!me && viewOwnerId === me.id;
  const canManage = isOwnDrive || isAdmin;
  const ownerName = isOwnDrive
    ? (me?.name ?? "Saya")
    : (adminUsers.find((u) => u.id === viewOwnerId)?.name ?? "Karyawan");

  // ── Init identitas + deep-link (dari "salin link") ─────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const mod = await import("@/hooks/useAuthUser");
        const u: any = await mod.getAuthUser();
        if (!u) return;
        const roles: string[] = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role].filter(Boolean);
        setMe({ id: u.id, name: u.name ?? "Saya", roles });
        const urlOwner = sp.get("ownerId"); const urlFolder = sp.get("folderId");
        if (urlOwner) { setViewOwnerId(urlOwner); setCurrentFolderId(urlFolder || null); setEntered(true); }
      } catch { /* abaikan */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const loadList = useCallback(async () => {
    if (!viewOwnerId) return;
    setLoading(true); setLocked(null); setOpenMenuId(null);
    try {
      const qs = new URLSearchParams({ ownerId: viewOwnerId });
      if (currentFolderId) qs.set("folderId", currentFolderId);
      const r = await fetch(`/api/drive/folders?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      if (j.pinRequired) {
        setLocked({ folderId: j.lockedFolderId, name: j.lockedFolderName });
        setFolders([]); setFiles([]); setBreadcrumb([]); setCanEdit(false);
        return;
      }
      setFolders(j.folders ?? []); setFiles(j.files ?? []);
      setBreadcrumb(j.breadcrumb ?? []); setCanEdit(!!j.canEdit);
    } catch (e: any) {
      toast.error("Gagal memuat: " + (e?.message ?? "unknown"));
    } finally { setLoading(false); }
  }, [viewOwnerId, currentFolderId]);

  const loadQuota = useCallback(async () => {
    if (!viewOwnerId) return;
    try {
      const r = await fetch(`/api/drive/quota/${viewOwnerId}`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setQuota({ max: Number(j.max_bytes), used: Number(j.used_bytes), percent: Number(j.percent) });
    } catch { /* abaikan */ }
  }, [viewOwnerId]);

  const loadAdminUsers = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/admin/users", { cache: "no-store" });
      const j = await r.json();
      if (j.success) setAdminUsers(j.users ?? []);
    } catch { /* abaikan */ }
  }, []);

  const loadShared = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/shares/mine", { cache: "no-store" });
      const j = await r.json();
      if (j.success) { setSharedFolders(j.folders ?? []); setSharedFiles(j.files ?? []); }
    } catch { /* abaikan */ }
  }, []);

  useEffect(() => { if (entered && viewOwnerId) { loadList(); loadQuota(); } }, [entered, viewOwnerId, currentFolderId, loadList, loadQuota]);
  useEffect(() => { if (isAdmin) loadAdminUsers(); }, [isAdmin, loadAdminUsers]);
  useEffect(() => { if (me) loadShared(); }, [me, loadShared]);
  // ── Divisi: daftar kartu + isi folder ──
  const loadDivisions = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (j.success) setDivisions(j.divisions ?? []);
    } catch { /* abaikan */ }
  }, []);

  const loadDivContents = useCallback(async () => {
    if (!divView) return;
    setDivLoading(true); setOpenMenuId(null);
    try {
      const qs = new URLSearchParams();
      if (divFolderId) qs.set("folderId", divFolderId);
      else if (divDate) qs.set("date", divDate);
      const r = await fetch(`/api/drive/divisions/${divView.id}/contents?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      setDivFolders(j.folders ?? []); setDivFiles(j.files ?? []); setDivBreadcrumb(j.breadcrumb ?? []);
      setPostingGroups(j.groups ?? []);
      setFbAccounts(j.fbAccounts ?? []);
      setEcomAccounts(j.ecomAccounts ?? []);
      setThreadsAccounts(j.threadsAccounts ?? []);
      setColumnInfo(j.columnInfo ?? {});
    } catch (e: any) {
      toast.error("Gagal memuat: " + (e?.message ?? "unknown"));
    } finally { setDivLoading(false); }
  }, [divView, divFolderId, divDate]);

  useEffect(() => { loadDivisions(); }, [loadDivisions]);
  useEffect(() => { if (divView) loadDivContents(); }, [divView, divFolderId, loadDivContents]);
  // Antrian upload selesai (meski sempat pindah halaman) → refresh isi Drive yang sedang dibuka
  useEffect(() => driveUploads.onIdle(() => { loadList(); loadQuota(); loadDivContents(); }), [loadList, loadQuota, loadDivContents]);

  const nearFull = quota && quota.max > 0 && quota.used / quota.max >= 0.9;
  const isMarketingDiv = !!divView && /marketing/i.test(divView.name);

  // ── Filter "Jenis" + urutkan isi Drive pribadi (ala Google Drive) ──
  const TYPE_OPTIONS: { id: string; label: string }[] = [
    { id: "folder", label: "Folder" },
    { id: "doc", label: "Dokumen" },
    { id: "sheet", label: "Spreadsheet" },
    { id: "image", label: "Gambar" },
    { id: "video", label: "Video" },
    { id: "pdf", label: "PDF" },
    { id: "other", label: "Lainnya" },
  ];
  const fileMatchesType = (mime: string | null) => {
    const m = (mime ?? "").toLowerCase();
    switch (typeFilter) {
      case "image": return m.startsWith("image/");
      case "video": return m.startsWith("video/");
      case "pdf": return m === "application/pdf";
      case "doc": return m.includes("word") || m.includes("document") || m.startsWith("text/") || m === "application/msword";
      case "sheet": return m.includes("sheet") || m.includes("excel") || m.includes("csv");
      case "other": return !(m.startsWith("image/") || m.startsWith("video/") || m === "application/pdf" || m.includes("word") || m.includes("document") || m.startsWith("text/") || m.includes("sheet") || m.includes("excel") || m.includes("csv"));
      default: return true; // "" (Semua)
    }
  };
  const { visFolders, visFiles } = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const cmp = (a: any, b: any) => {
      if (sortBy === "size") return (Number(a.size_bytes || 0) - Number(b.size_bytes || 0)) * dir;
      if (sortBy === "date") return (new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()) * dir;
      return (a.name || "").localeCompare(b.name || "", "id", { numeric: true }) * dir;
    };
    const vf = (typeFilter && typeFilter !== "folder") ? [] : [...folders].sort(cmp);
    const vx = (typeFilter === "folder") ? [] : [...files].filter((f) => fileMatchesType(f.mime_type)).sort(cmp);
    return { visFolders: vf, visFiles: vx };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders, files, typeFilter, sortBy, sortDir]);

  // ── Navigasi beranda <-> drive ─────────────────────────────────────────────
  const enterDrive = (ownerId: string) => { setViewOwnerId(ownerId); setCurrentFolderId(null); setEntered(true); };
  const openShared = (ownerId: string, folderId: string) => { setViewOwnerId(ownerId); setCurrentFolderId(folderId); setEntered(true); };
  // Unduh file ke device (link attachment dari API).
  const downloadFrom = async (apiPath: string) => {
    const r = await fetch(`${apiPath}?download=1`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) triggerDownload(j.url);
    else toast.error(j.message ?? "Gagal mengunduh file");
  };
  // Buka file di popup dalam POS (foto/video/PDF). File lain → langsung unduh.
  const openPreview = async (apiPath: string, name: string, mime: string | null) => {
    const m = (mime ?? "").toLowerCase();
    const canPreview = m.startsWith("image/") || m.startsWith("video/") || m === "application/pdf";
    if (!canPreview) { await downloadFrom(apiPath); return; }
    const r = await fetch(`${apiPath}?preview=1`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) setPreview({ name, url: j.url, mime, apiPath });
    else toast.error(j.message ?? "Gagal membuka file");
  };
  const openSharedFile = (s: { id: string; name: string; mime_type: string | null }) =>
    openPreview(`/api/drive/files/${s.id}`, s.name, s.mime_type);
  const goHome = () => {
    setEntered(false); setCurrentFolderId(null); setViewOwnerId("");
    setFolders([]); setFiles([]); setBreadcrumb([]); setLocked(null); setQuota(null);
  };
  const openFolder = (f: DriveFolder) => setCurrentFolderId(f.id);
  const goCrumb = (id: string | null) => setCurrentFolderId(id);

  // ── Divisi nav ──
  const enterDivision = (d: DriveDivision) => {
    setDivView({ id: d.id, name: d.name, canEdit: !!d.can_edit, canManage: !!d.can_manage });
    setDivFolderId(null); setDivFolders([]); setDivFiles([]); setDivBreadcrumb([]);
    setDivDate(null); setCalYear(new Date().getFullYear()); setCalMonth(new Date().getMonth() + 1);
  };
  const goHomeFromDiv = () => {
    setDivView(null); setDivFolderId(null);
    setDivFolders([]); setDivFiles([]); setDivBreadcrumb([]);
    loadDivisions();
  };
  const openDivInfo = (d: DriveDivision) => setInfoModal({
    title: `Info — ${d.name}`,
    url: d.info_youtube_url ?? null,
    note: d.info_note ?? null,
    canManage: !!d.can_manage,
    onSave: async ({ url, note }) => {
      const r = await fetch(`/api/drive/divisions/${d.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ infoYoutubeUrl: url, infoNote: note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); loadDivisions(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  // ── Divisi: aksi (butuh canEdit) ──
  const reloadDiv = () => { loadDivContents(); };

  const createDivFolder = () => {
    // Folder ROOT (level 1) → modal + picker barang. Folder nested → prompt biasa.
    if (divFolderId === null) { setFolderCreateOpen(true); return; }
    setPrompt({
      title: "Folder Baru", label: "Nama folder", value: "",
      onSubmit: async (name) => {
        if (!divView) return;
        const r = await fetch(`/api/drive/divisions/${divView.id}/folders`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, parentId: divFolderId }),
        });
        const j = await r.json();
        if (j.success) { toast.success("Folder dibuat (+ folder channel)"); reloadDiv(); }
        else toast.error(j.message ?? "Gagal");
      },
    });
  };

  const submitDivRootFolder = async (name: string, laptop: { id: string; label: string } | null, categories: string[] = []) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, parentId: null, linkedLaptopId: laptop?.id ?? null, linkedLaptopLabel: laptop?.label ?? null, workDate: divDate, categories }),
    });
    const j = await r.json();
    if (j.success) { toast.success("Folder dibuat (+ folder channel)"); reloadDiv(); }
    else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
  };

  const openLaptopOfFolder = (f: DriveFolder) => {
       // Halaman Data Barang ada di POS, bukan di Solit Drive → buka di pos.solit.id
    if (f.linked_laptop_id) window.location.assign(`${process.env.NEXT_PUBLIC_POS_URL || "https://pos.solit.id"}/dashboard/laptops/${f.linked_laptop_id}`);
  };

  const saveFolderLink = async (folderId: string, v: { id: string; label: string } | null) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${folderId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ linkedLaptopId: v?.id ?? null, linkedLaptopLabel: v?.label ?? null }),
    });
    const j = await r.json();
    if (j.success) { toast.success(v ? "Barang terhubung" : "Link barang dilepas"); reloadDiv(); }
    else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
  };

  const doDivUpload = (fileList: FileList | null) => {
    if (!divView || !fileList || fileList.length === 0) return;
    // Titip ke antrian global → upload tetap jalan walau pindah halaman
    enqueueDriveUploads(Array.from(fileList), { kind: "division", divisionId: divView.id, folderId: divFolderId });
    if (divFileRef.current) divFileRef.current.value = "";
    if (divCamRef.current) divCamRef.current.value = "";
  };

  const onDivDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDivDragOver(false);
    if (divView?.canEdit) doDivUpload(e.dataTransfer.files);
  };

  const openDivFile = async (f: DriveFile) => {
    if (!divView) return;
    if (f.kind === "note") {
      setNoteModal({ mode: "edit", id: f.id, name: f.name, content: f.content ?? "", canEdit: divView.canEdit });
      return;
    }
    await openPreview(`/api/drive/divisions/${divView.id}/files/${f.id}`, f.name, f.mime_type);
  };

  // Unduh banyak foto sekaligus (khusus file gambar, bukan catatan)
  const downloadDivPhotos = async (filesToDl: DriveFile[]) => {
    if (!divView || filesToDl.length === 0) return;
    let ok = 0;
    for (const f of filesToDl) {
      try {
        const r = await fetch(`/api/drive/divisions/${divView.id}/files/${f.id}?download=1`, { cache: "no-store" });
        const j = await r.json();
        if (!j.success || !j.url) { toast.error(`${f.name}: gagal ambil link`); continue; }
        triggerDownload(j.url); // langsung ke device, tanpa tampung blob di memori
        ok++;
        await new Promise((res) => setTimeout(res, 400)); // jeda biar browser gak block multi-download
      } catch (e: any) {
        toast.error(`${f.name}: ${e?.message ?? "gagal unduh"}`);
      }
    }
    if (ok > 0) toast.success(`${ok} foto diunduh`);
  };

  const renameDivFolder = (id: string, current: string) => setPrompt({
    title: "Ganti Nama Folder", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const renameDivFile = (id: string, current: string) => setPrompt({
    title: "Ganti Nama", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const deleteDivFolder = async (id: string, name: string) => {
    if (!divView || !confirm(`Hapus folder "${name}" beserta isinya? Tidak bisa dibatalkan.`)) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const deleteDivFile = async (id: string, name: string, isNote: boolean) => {
    if (!divView || !confirm(`Hapus ${isNote ? "catatan" : "file"} "${name}"? Tidak bisa dibatalkan.`)) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const accDivFile = async (id: string, approve: boolean) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approve }),
    });
    const j = await r.json();
    if (j.success) { toast.success(approve ? "File di-ACC" : "ACC dibatalkan"); reloadDiv(); }
    else toast.error(j.message ?? "Gagal");
  };

  const toggleChecklist = async (f: DriveFolder, done: boolean) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${f.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklistDone: done }),
    });
    const j = await r.json();
    if (j.success) { reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const togglePosting = async (folderId: string, group: string, sent: boolean, kind: string = "internal") => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${folderId}/postings`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group, sent, kind }),
    });
    const j = await r.json();
    if (j.success) { reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const editDivFolderInfo = (f: DriveFolder) => setInfoModal({
    title: `Info — ${f.name}`,
    url: f.info_youtube_url ?? null,
    note: f.info_note ?? null,
    canManage: !!divView?.canManage,
    onSave: async ({ url, note }) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${f.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ infoYoutubeUrl: url, infoNote: note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); reloadDiv(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  const editColumnInfo = (kind: string, label: string) => setInfoModal({
    title: `Info — ${label}`,
    url: columnInfo[kind]?.youtube_url ?? null,
    note: columnInfo[kind]?.note ?? null,
    canManage: !!divView?.canManage,
    onSave: async ({ url, note }) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/column-info`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, youtubeUrl: url, note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); reloadDiv(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  const createDivNote = () => setNoteModal({ mode: "create", name: "", content: "", canEdit: true });

  const saveDivNote = async (data: { mode: "create" | "edit"; id?: string; name: string; content: string }) => {
    if (!divView) return;
    if (data.mode === "create") {
      const r = await fetch(`/api/drive/divisions/${divView.id}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content, folderId: divFolderId }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan dibuat"); reloadDiv(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    } else {
      const r = await fetch(`/api/drive/divisions/${divView.id}/files/${data.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan disimpan"); reloadDiv(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    }
  };

  // ── Divisi: pipeline (status + opsi custom + akun Awareness) ──
  const loadPipeline = useCallback(async () => {
    if (!divView) return;
    try {
      const [sr, or, ar] = await Promise.all([
        fetch(`/api/drive/divisions/${divView.id}/pipeline`, { cache: "no-store" }),
        fetch(`/api/drive/divisions/${divView.id}/pipeline-options`, { cache: "no-store" }),
        fetch(`/api/drive/divisions/${divView.id}/awareness-accounts`, { cache: "no-store" }),
      ]);
      const sj = await sr.json(); const oj = await or.json(); const aj = await ar.json();
      if (sj.success) {
        const map: Record<string, { checked: boolean; value: string | null; value_ref: string | null }> = {};
        for (const s of sj.statuses ?? []) map[`${s.resource_type}:${s.resource_id}:${s.stage}`] = { checked: s.checked, value: s.value, value_ref: s.value_ref };
        setPipeStatusState(map);
      }
      if (oj.success) setPipeOptions(oj.options ?? []);
      if (aj.success) setAwAccounts(aj.accounts ?? []);
    } catch { /* abaikan */ }
  }, [divView]);

  const setPipeStatus = async (
    resourceType: "folder" | "file", resourceId: string, stage: DrivePipelineStage,
    patch: { checked?: boolean; value?: string | null; valueRef?: string | null }
  ) => {
    if (!divView) return;
    const key = `${resourceType}:${resourceId}:${stage}`;
    const cur = pipeStatus[key] ?? { checked: false, value: null, value_ref: null };
    const next = {
      checked: patch.checked ?? cur.checked,
      value: patch.value !== undefined ? patch.value : cur.value,
      value_ref: patch.valueRef !== undefined ? patch.valueRef : cur.value_ref,
    };
    setPipeStatusState((prev) => ({ ...prev, [key]: next }));
    const r = await fetch(`/api/drive/divisions/${divView.id}/pipeline`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType, resourceId, stage, checked: next.checked, value: next.value, valueRef: next.value_ref }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal simpan"); loadPipeline(); }
  };

  useEffect(() => { if (divView) loadPipeline(); }, [divView, loadPipeline]);

  // ── Aksi: buat folder / upload ─────────────────────────────────────────────
  const createFolder = () => setPrompt({
    title: "Folder Baru", label: "Nama folder", value: "",
    onSubmit: async (name) => {
      const r = await fetch("/api/drive/folders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId: currentFolderId }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Folder dibuat"); loadList(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const onPickFiles = () => fileInputRef.current?.click();

  const doUpload = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    // Titip ke antrian global → upload tetap jalan walau pindah halaman
    enqueueDriveUploads(Array.from(fileList), { kind: "personal", folderId: currentFolderId });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Aksi item ──────────────────────────────────────────────────────────────
  const openFile = (f: DriveFile) => openPreview(`/api/drive/files/${f.id}`, f.name, f.mime_type);
  const downloadFile = (f: DriveFile) => downloadFrom(`/api/drive/files/${f.id}`);

  const renameItem = (type: "folder" | "file", id: string, current: string) => setPrompt({
    title: "Ganti Nama", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      const r = await fetch(`/api/drive/${type === "folder" ? "folders" : "files"}/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); loadList(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const deleteItem = async (type: "folder" | "file", id: string, name: string) => {
    const msg = type === "folder"
      ? `Hapus folder "${name}" beserta semua isinya? Tidak bisa dibatalkan.`
      : `Hapus file "${name}"? Tidak bisa dibatalkan.`;
    if (!confirm(msg)) return;
    const r = await fetch(`/api/drive/${type === "folder" ? "folders" : "files"}/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); loadList(); loadQuota(); } else toast.error(j.message ?? "Gagal");
  };

  const togglePublic = async (f: DriveFolder) => {
    const r = await fetch(`/api/drive/folders/${f.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublic: !f.is_public }),
    });
    const j = await r.json();
    if (j.success) { toast.success(f.is_public ? "Folder jadi privat" : "Folder jadi publik"); loadList(); } else toast.error(j.message ?? "Gagal");
  };

  const removePin = async (f: DriveFolder) => {
    const r = await fetch(`/api/drive/folders/${f.id}/pin`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("PIN dilepas"); loadList(); } else toast.error(j.message ?? "Gagal");
  };

  const copyLink = async (type: "folder" | "file", id: string) => {
    const r = await fetch("/api/drive/share-links", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: type, resourceId: id, permission: "view" }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal buat link"); return; }
    const url = `${window.location.origin}${j.path}`;
    try { await navigator.clipboard.writeText(url); toast.success("Link disalin ke clipboard"); }
    catch { toast.success("Link: " + url); }
  };

  // ── Beranda: "Drive Kamu" (diri sendiri) vs "Drive Karyawan" + search ───────
  // Drive pribadi cuma buat karyawan non-PKL. PKL_MARKETING (PKL murni) tidak
  // punya "Drive Kamu" — dia cuma lihat Drive Divisi yang di-grant Kepala Marketing.
  const canUsePersonalDrive = !!me && me.roles.some((r) => !isPKLRole(r));
  const selfCard: AdminUser | null = (me && canUsePersonalDrive)
    ? (adminUsers.find((u) => u.id === me.id) ?? { id: me.id, name: me.name, role: "", max_bytes: 0, used_bytes: 0, percent: 0 })
    : null;
  const homeQuery = homeSearch.trim().toLowerCase();
  const otherFiltered = adminUsers
    .filter((u) => u.id !== me?.id)
    // ✅ Filter PKL — Drive cuma buat karyawan tetap
    .filter((u) => !isPKLRole(u.role))
    // ✅ Filter user arsip — hilangkan "(Ex PKL/Karyawan Solit)"
    .filter((u) => !u.name.includes("(Ex ") && !u.role?.startsWith("EX_"))
    .filter((u) => (homeQuery ? u.name.toLowerCase().includes(homeQuery) : true));

  const driveCard = (u: AdminUser, showUsage: boolean, highlight?: boolean) => {
    const initial = u.name.charAt(0).toUpperCase();
    const hasQuota = showUsage && Number(u.max_bytes) > 0;
    const pct = hasQuota ? Math.min(100, Math.round((Number(u.used_bytes) / Number(u.max_bytes)) * 100)) : 0;
    const warn = pct >= 90;
    return (
      <button
        key={u.id}
        onClick={() => enterDrive(u.id)}
        aria-label={`Buka drive ${u.name}`}
        className={`group flex flex-col gap-2.5 rounded-xl border p-3 text-left transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${
          highlight
            ? "border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-violet-50/40 hover:border-indigo-400 hover:shadow-md hover:shadow-indigo-500/15 dark:border-indigo-500/30 dark:from-indigo-500/10 dark:via-slate-900 dark:to-violet-500/10 dark:hover:border-indigo-400/60"
            : "border-slate-200/80 bg-white hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-500/10 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40"
        }`}
      >
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-500 text-sm font-bold text-white shadow-sm shadow-indigo-500/30 transition-transform duration-200 group-hover:scale-105">
            {initial}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-800 transition-colors group-hover:text-indigo-700 dark:text-slate-100 dark:group-hover:text-indigo-300">
              {u.name}
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-400 dark:text-slate-500">
              {hasQuota ? `${formatBytes(Number(u.used_bytes))} / ${formatBytes(Number(u.max_bytes))}` : "Folder pribadi"}
            </span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 dark:text-slate-500"><path d="M9 18l6-6-6-6" /></svg>
        </span>
        {hasQuota && (
          <span className="block">
            <span className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Penyimpanan</span>
              <span className={`text-[11px] font-bold ${warn ? "text-rose-600 dark:text-rose-400" : "text-indigo-700 dark:text-indigo-300"}`}>{pct}%</span>
            </span>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <span
                className={`block h-full rounded-full transition-all duration-500 ${warn ? "bg-gradient-to-r from-rose-400 to-rose-600" : "bg-gradient-to-r from-indigo-500 to-violet-500"}`}
                style={{ width: `${pct}%` }}
              />
            </span>
          </span>
        )}
      </button>
    );
  };

  return (
    <DashboardLayout>
      <div className="pb-[calc(90px+env(safe-area-inset-bottom))] sm:pb-24 lg:pb-8">
        <div className="max-w-7xl mx-auto px-3 py-3 sm:px-4 lg:px-6 lg:py-5 space-y-3 sm:space-y-3.5 lg:space-y-4">
          <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => doUpload(e.target.files)} />

          {divView ? (
            (isMarketingDiv && !divDate) ? (
              <DivDateGate
                divisionName={divView.name}
                year={calYear}
                month={calMonth}
                onYear={setCalYear}
                onMonth={setCalMonth}
                onBack={goHomeFromDiv}
                onPick={(d) => { setDivFolderId(null); setDivDate(d); }}
              />
            ) : (
              /* ───────────────── ISI DRIVE DIVISI ───────────────── */
              <>
                {/* Header */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      onClick={goHomeFromDiv}
                      aria-label="Kembali ke beranda"
                      className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl text-slate-500 transition-colors hover:bg-violet-50 hover:text-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 dark:text-slate-400 dark:hover:bg-violet-500/10 dark:hover:text-violet-300"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                    </button>
                    <h1 className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">Drive {divView.name}</h1>
                    <button
                      onClick={() => { const d = divisions.find((x) => x.id === divView.id); if (d) openDivInfo(d); }}
                      aria-label="Info / video divisi"
                      title="Info / video divisi"
                      className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-500/10 dark:hover:text-violet-300"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                    </button>
                  </div>
                  {/* Aksi: hanya tampil penuh di desktop; HP pakai FAB */}
                  <div className="hidden flex-wrap items-center gap-2 sm:flex">
                    {divView.canEdit && (
                      <>
                        <button
                          onClick={createDivFolder}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                          Folder
                        </button>
                        {/* + Catatan & Upload hanya muncul di DALAM folder channel (biar file gak nyasar ke campaign/root) */}
                        {(!isMarketingDiv || divBreadcrumb.length >= 2) && (<>
                          <button
                            onClick={createDivNote}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
                            Catatan
                          </button>
                          <div className="relative">
                            <button
                              onClick={() => setUploadMenuOpen((v) => !v)}
                              aria-haspopup="menu"
                              aria-expanded={uploadMenuOpen}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition-all hover:from-indigo-700 hover:to-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                              Upload
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                            </button>
                            {uploadMenuOpen && (
                              <>
                                <div className="fixed inset-0 z-10" onClick={() => setUploadMenuOpen(false)} aria-hidden="true" />
                                <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-xl border border-slate-100 bg-white py-1 shadow-lg dark:border-slate-800 dark:bg-slate-900 sd-anim-pop-in">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setUploadMenuOpen(false); divCamRef.current?.click(); }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-500/10"
                                  >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                                    Kamera
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setUploadMenuOpen(false); divFileRef.current?.click(); }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-500/10"
                                  >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
                                    Dari Galeri
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </>)}
                        <button
                          onClick={() => setGroupsModalOpen(true)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 transition-colors hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-indigo-500/30 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6" /></svg>
                          Kelola Grup
                        </button>
                      </>
                    )}
                    {divView.canManage && (
                      <button
                        onClick={() => setAccessDiv({ id: divView.id, name: divView.name })}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                        Atur Akses
                      </button>
                    )}
                  </div>
                </div>

                {/* Chip tanggal (Marketing) + tombol ganti */}
                {isMarketingDiv && divDate && (
                  <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-sm dark:border-indigo-500/30 dark:bg-indigo-500/10">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-indigo-500 dark:text-indigo-300"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                    <span className="text-slate-500 dark:text-slate-400">Tanggal:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{divDate.split("-").reverse().join("-")}</span>
                    <button onClick={() => setDivDate(null)} className="ml-auto rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Ganti tanggal</button>
                  </div>
                )}
                <input ref={divFileRef} type="file" multiple hidden onChange={(e) => doDivUpload(e.target.files)} />
                <input ref={divCamRef} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => doDivUpload(e.target.files)} />

                {/* Breadcrumb */}
                <nav aria-label="Breadcrumb divisi" className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-2 text-sm dark:border-slate-800 dark:bg-slate-900/60 sm:px-3 sm:py-2.5">
                  <button onClick={goHomeFromDiv} className="rounded-lg px-2 py-1 font-medium text-slate-600 transition-all hover:bg-white hover:text-slate-900 hover:shadow-sm dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">Beranda</button>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-slate-300 dark:text-slate-600"><path d="M9 18l6-6-6-6" /></svg>
                  <button
                    onClick={() => setDivFolderId(null)}
                    aria-current={divBreadcrumb.length === 0 ? "page" : undefined}
                    className={`max-w-[40vw] truncate rounded-lg px-2 py-1 font-medium transition-all hover:bg-white hover:shadow-sm dark:hover:bg-slate-800 ${divBreadcrumb.length === 0 ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-600 dark:text-slate-300"}`}
                  >
                    {divView.name}
                  </button>
                  {divBreadcrumb.map((c, i) => (
                    <span key={c.id} className="flex items-center gap-1">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-slate-300 dark:text-slate-600"><path d="M9 18l6-6-6-6" /></svg>
                      <button
                        onClick={() => setDivFolderId(c.id)}
                        aria-current={i === divBreadcrumb.length - 1 ? "page" : undefined}
                        className={`max-w-[40vw] truncate rounded-lg px-2 py-1 font-medium transition-all hover:bg-white hover:shadow-sm dark:hover:bg-slate-800 ${i === divBreadcrumb.length - 1 ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-600 dark:text-slate-300"}`}
                      >
                        {c.name}
                      </button>
                    </span>
                  ))}
                </nav>

                {/* Upload progress card */}
                {divUploading && (
                  <div className="rounded-2xl border border-indigo-200/60 bg-gradient-to-r from-indigo-50 to-violet-50 px-4 py-3 shadow-sm dark:border-indigo-500/30 dark:from-indigo-500/10 dark:to-violet-500/10">
                    <div className="flex items-center gap-3">
                      <span aria-hidden="true" className="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent dark:border-indigo-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-indigo-700 dark:text-indigo-200">
                          Mengupload {Math.min(divUploading.done + 1, divUploading.total)}/{divUploading.total}
                          {divUploading.pct ? ` · ${divUploading.pct}%` : ""}
                        </p>
                        {uploadJobs.find((j) => j.kind === "division" && j.status === "uploading") && (
                          <p className="truncate text-[11px] text-indigo-600/80 dark:text-indigo-300/80">
                            {uploadJobs.find((j) => j.kind === "division" && j.status === "uploading")?.name}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100 dark:bg-indigo-500/20">
                      <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300" style={{ width: `${divUploading.total > 0 ? ((divUploading.done + (divUploading.pct ?? 0) / 100) / divUploading.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                )}

                {/* Drag-drop area + konten */}
                <div
                  onDragOver={(e) => { if (divView.canEdit) { e.preventDefault(); setDivDragOver(true); } }}
                  onDragLeave={() => setDivDragOver(false)}
                  onDrop={onDivDrop}
                  className={`relative rounded-2xl transition-all duration-200 ${divDragOver ? "ring-4 ring-indigo-500/20" : ""}`}
                >
                  {divDragOver && divView.canEdit && (
                    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-white/80 backdrop-blur-sm dark:bg-slate-900/80">
                      <div className="rounded-2xl border-2 border-dashed border-indigo-400 bg-indigo-50/70 px-6 py-4 text-center dark:border-indigo-400/70 dark:bg-indigo-500/10">
                        <p className="text-sm font-semibold text-indigo-700 dark:text-indigo-200">Lepas file di sini</p>
                        <p className="mt-0.5 text-xs text-indigo-600/80 dark:text-indigo-300/80">File akan diupload ke folder ini</p>
                      </div>
                    </div>
                  )}
                  <DivisionTable
                    folders={divFolders}
                    files={divFiles}
                    loading={divLoading}
                    canEdit={divView.canEdit}
                    canManage={divView.canManage}
                    divisionId={divView.id}
                    webAccount={awAccounts.find((a) => (a.platform ?? "").toLowerCase() === "web") ?? null}
                    groups={postingGroups}
                    fbAccounts={fbAccounts}
                    ecomAccounts={ecomAccounts}
                    threadsAccounts={threadsAccounts}
                    showPosting={divFolderId === null}
                    onOpenFolder={(f) => setDivFolderId(f.id)}
                    onOpenFile={(f) => openDivFile(f)}
                    onInfo={(f) => editDivFolderInfo(f)}
                    onColumnInfo={editColumnInfo}
                    onToggleChecklist={toggleChecklist}
                    onTogglePosting={togglePosting}
                    onAcc={accDivFile}
                    onDeleteFile={(f) => deleteDivFile(f.id, f.name, f.kind === "note")}
                    onRenameFolder={(f) => renameDivFolder(f.id, f.name)}
                    onDeleteFolder={(f) => deleteDivFolder(f.id, f.name)}
                    onLinkFolder={(f) => setLinkModal({ folderId: f.id, name: f.name, current: f.linked_laptop_id ? { id: f.linked_laptop_id, label: f.linked_laptop_label ?? "Barang" } : null })}
                    onOpenLaptop={(f) => openLaptopOfFolder(f)}
                    onDownloadPhotos={downloadDivPhotos}
                  />
                </div>

                {/* FAB HP: tambah folder/catatan/upload/foto */}
                {divView.canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDivFabOpen(true)}
                      aria-label="Tambah folder, catatan atau upload"
                      className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xl shadow-indigo-500/40 transition-transform hover:scale-105 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:hidden"
                      style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
                    >
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                    </button>
                    {divFabOpen && (
                      <BottomSheet title="Tambah" onClose={() => setDivFabOpen(false)}>
                        <div className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
                          <button
                            type="button"
                            onClick={() => { setDivFabOpen(false); createDivFolder(); }}
                            className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                          >
                            <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                            </span>
                            Folder baru
                          </button>
                          {(!isMarketingDiv || divBreadcrumb.length >= 2) && (
                            <>
                              <button
                                type="button"
                                onClick={() => { setDivFabOpen(false); divFileRef.current?.click(); }}
                                className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                              >
                                <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                                </span>
                                Upload file
                              </button>
                              <button
                                type="button"
                                onClick={() => { setDivFabOpen(false); divCamRef.current?.click(); }}
                                className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                              >
                                <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                                </span>
                                Ambil foto
                              </button>
                              <button
                                type="button"
                                onClick={() => { setDivFabOpen(false); createDivNote(); }}
                                className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                              >
                                <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
                                </span>
                                Catatan baru
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => { setDivFabOpen(false); setGroupsModalOpen(true); }}
                            className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                          >
                            <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6" /></svg>
                            </span>
                            Kelola Grup Posting
                          </button>
                          {divView.canManage && (
                            <button
                              type="button"
                              onClick={() => { setDivFabOpen(false); setAccessDiv({ id: divView.id, name: divView.name }); }}
                              className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                            >
                              <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                              </span>
                              Atur Akses
                            </button>
                          )}
                        </div>
                      </BottomSheet>
                    )}
                  </>
                )}
                {/* FAB khusus canManage tanpa canEdit: hanya "Atur Akses" */}
                {!divView.canEdit && divView.canManage && (
                  <button
                    type="button"
                    onClick={() => setAccessDiv({ id: divView.id, name: divView.name })}
                    aria-label="Atur akses divisi"
                    className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xl shadow-indigo-500/40 transition-transform hover:scale-105 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:hidden"
                    style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                  </button>
                )}
              </>
            )
          ) : !entered ? (
            /* ───────────────── BERANDA (kartu drive) ───────────────── */
            <>
              {/* Banner — compact + quick stats di kanan (desktop) */}
              <section
                aria-labelledby="sd-banner-title"
                className="relative overflow-hidden rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 p-3.5 shadow-lg shadow-indigo-500/20 sm:rounded-2xl sm:p-5"
              >
                {/* BANNER_DECO_ORBS — gradient blur orbs lebih dramatic */}
                <div aria-hidden="true" className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-gradient-to-br from-fuchsia-400/30 to-violet-400/10 blur-2xl" />
                <div aria-hidden="true" className="absolute -bottom-20 -left-16 h-48 w-48 rounded-full bg-gradient-to-tr from-indigo-400/25 to-cyan-400/10 blur-2xl" />
                <div aria-hidden="true" className="absolute right-1/3 top-1/2 h-20 w-20 -translate-y-1/2 rounded-full bg-white/10 blur-xl" />
                {/* BANNER_DECO_DOTS_PATTERN — tekstur titik-titik subtle */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 opacity-[0.07]"
                  style={{
                    backgroundImage: "radial-gradient(circle, white 1px, transparent 1px)",
                    backgroundSize: "20px 20px",
                  }}
                />
                <div className="relative flex items-center justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-white/15 shadow-inner backdrop-blur-sm sm:h-12 sm:w-12">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <h1 id="sd-banner-title" className="truncate text-lg font-bold tracking-tight text-white sm:text-2xl">
                        Halo, {me?.name?.split(" ")[0] ?? "Tim Solit"}
                      </h1>
                      <p className="mt-0.5 text-[11px] text-indigo-100 sm:text-xs">Kelola semua file &amp; dokumen di satu tempat</p>
                    </div>
                  </div>
                  {/* BANNER_DECO_FOLDER_STACK — ilustrasi folder bertumpuk + sparkle, hanya desktop */}
                  <div aria-hidden="true" className="hidden flex-shrink-0 items-center sm:flex">
                    <svg width="130" height="80" viewBox="0 0 130 80" fill="none" className="transition-transform duration-500 hover:rotate-2">
                      {/* Folder paling belakang (shadow depth) */}
                      <rect x="6" y="26" width="64" height="48" rx="6" fill="white" fillOpacity="0.1" />
                      {/* Folder tengah */}
                      <rect x="26" y="14" width="64" height="48" rx="6" fill="white" fillOpacity="0.2" />
                      {/* Folder depan dengan tab */}
                      <path d="M40 24 Q40 20 44 20 L56 20 L60 24 L86 24 Q90 24 90 28 L90 50 Q90 54 86 54 L44 54 Q40 54 40 50 Z" fill="white" fillOpacity="0.45" />
                      {/* Garis file dalam folder depan */}
                      <rect x="48" y="32" width="34" height="2.5" rx="1.25" fill="white" fillOpacity="0.55" />
                      <rect x="48" y="38" width="26" height="2.5" rx="1.25" fill="white" fillOpacity="0.45" />
                      <rect x="48" y="44" width="30" height="2.5" rx="1.25" fill="white" fillOpacity="0.4" />
                      {/* Sparkles dekoratif di kanan atas */}
                      <circle cx="108" cy="18" r="3.5" fill="white" fillOpacity="0.55" />
                      <circle cx="118" cy="30" r="2" fill="white" fillOpacity="0.4" />
                      <circle cx="102" cy="34" r="1.5" fill="white" fillOpacity="0.35" />
                      {/* Star sparkle 4-poin */}
                      <path d="M114 50 L116 54 L120 56 L116 58 L114 62 L112 58 L108 56 L112 54 Z" fill="white" fillOpacity="0.4" />
                    </svg>
                  </div>
                </div>
              </section>

              {/* Tab: Drive vs Dibagikan kepada saya */}
              <div role="tablist" aria-label="Tab beranda" className="flex w-full gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/70 sm:w-fit">
                <button
                  type="button"
                  role="tab"
                  aria-selected={homeTab === "drive"}
                  onClick={() => setHomeTab("drive")}
                  className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors sm:flex-initial ${homeTab === "drive" ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
                >
                  Drive
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={homeTab === "shared"}
                  onClick={() => setHomeTab("shared")}
                  className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors sm:flex-initial ${homeTab === "shared" ? "bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
                >
                  Dibagikan{sharedFolders.length + sharedFiles.length > 0 ? ` · ${sharedFolders.length + sharedFiles.length}` : ""}
                </button>
              </div>

              {homeTab === "drive" && isAdmin && (
                <div className="relative max-w-md">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500">
                    <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
                  </svg>
                  <input
                    type="search"
                    value={homeSearch}
                    onChange={(e) => setHomeSearch(e.target.value)}
                    placeholder="Cari nama karyawan…"
                    aria-label="Cari karyawan"
                    className="w-full rounded-lg border border-slate-200/80 bg-white py-2 pl-10 pr-4 text-sm shadow-sm outline-none transition-all focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {homeTab === "drive" && selfCard && (
                <section aria-labelledby="sd-sec-own">
                  <div className="mb-3 flex items-center gap-2.5">
                    <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-violet-500" />
                    <p id="sd-sec-own" className="text-sm font-bold text-slate-800 dark:text-slate-100">Drive Kamu</p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {driveCard(selfCard, true, true)}
                  </div>
                </section>
              )}

              {homeTab === "shared" && (
                <section aria-labelledby="sd-sec-shared">
                  <div className="mb-3 flex items-center gap-2.5">
                    <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-emerald-500 to-teal-500" />
                    <p id="sd-sec-shared" className="text-sm font-bold text-slate-800 dark:text-slate-100">Dibagikan kepada saya</p>
                  </div>
                  {sharedFolders.length === 0 && sharedFiles.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 p-8 text-center dark:border-slate-700 dark:bg-slate-900/40">
                      <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" />
                        </svg>
                      </div>
                      <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Belum ada yang dibagikan</p>
                      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">Folder atau file yang dibagikan rekan ke kamu bakal muncul di sini.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">                      {sharedFolders.map((s) => (
                        <button
                          key={`sf-${s.id}`}
                          onClick={() => openShared(s.owner_id, s.id)}
                          aria-label={`Buka folder ${s.name} dari ${s.owner_name}`}
                          className="group flex items-center gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-4 text-left transition-all duration-200 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500/40"
                        >
                          <span aria-hidden="true" className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 shadow-sm shadow-emerald-500/30 transition-transform duration-200 group-hover:scale-105">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800 transition-colors group-hover:text-emerald-700 dark:text-slate-100 dark:group-hover:text-emerald-300">{s.name}</span>
                            <span className="mt-0.5 block text-[11px] text-slate-400 dark:text-slate-500">dari {s.owner_name} · {s.permission === "edit" ? "Bisa edit" : "Bisa lihat"}</span>
                          </span>
                        </button>
                      ))}
                      {sharedFiles.map((s) => (
                        <button
                          key={`sx-${s.id}`}
                          onClick={() => openSharedFile(s)}
                          aria-label={`Buka file ${s.name}`}
                          className="group flex items-center gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-4 text-left transition-all duration-200 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500/40"
                        >
                          <span aria-hidden="true" className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-slate-50 dark:bg-slate-800"><FileIcon mime={s.mime_type} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{s.name}</span>
                            <span className="mt-0.5 block text-[11px] text-slate-400 dark:text-slate-500">dari {s.owner_name} · {formatBytes(Number(s.size_bytes))}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {homeTab === "drive" && isAdmin && (
                <section aria-labelledby="sd-sec-emp">
                  <div className="mb-3 flex items-center gap-2.5">
                    <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-violet-500" />
                    <p id="sd-sec-emp" className="text-sm font-bold text-slate-800 dark:text-slate-100">Drive Karyawan</p>
                    {otherFiltered.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">{otherFiltered.length}</span>}
                  </div>
                  {adminUsers.length === 0 ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                          <div className="h-11 w-11 flex-shrink-0 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
                          <div className="flex-1 space-y-2">
                            <div className="h-3 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                            <div className="h-2.5 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : otherFiltered.length === 0 ? (
                    <p className="text-sm text-slate-400 dark:text-slate-500">Tidak ada karyawan yang cocok dengan &ldquo;{homeSearch}&rdquo;.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {otherFiltered.map((u) => driveCard(u, true))}
                    </div>
                  )}
                </section>
              )}

              {homeTab === "drive" && divisions.length > 0 && (
                <section aria-labelledby="sd-sec-div">
                  <div className="mb-3 flex items-center gap-2.5">
                    <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-violet-500 to-purple-500" />
                    <p id="sd-sec-div" className="text-sm font-bold text-slate-800 dark:text-slate-100">Drive Divisi</p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {divisions.map((d) => (
                      <div key={d.id} className="group relative flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 transition-all duration-200 hover:border-violet-300 hover:shadow-md hover:shadow-violet-500/10 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-violet-500/40">
                        <button onClick={() => enterDivision(d)} aria-label={`Buka drive divisi ${d.name}`} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500">
                          <span aria-hidden="true" className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-500 shadow-sm shadow-violet-500/30 transition-transform duration-200 group-hover:scale-105">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="2.5" /></svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800 transition-colors group-hover:text-violet-700 dark:text-slate-100 dark:group-hover:text-violet-300">Drive {d.name}</span>
                            <span className="mt-0.5 block text-[11px] text-slate-400 dark:text-slate-500">Divisi{d.can_manage ? " · Kelola" : ""}</span>
                          </span>
                        </button>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          <button onClick={() => openDivInfo(d)} aria-label="Info / video" className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-500/10 dark:hover:text-violet-300">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                          </button>
                          {d.can_manage && (
                            <button onClick={() => setAccessDiv({ id: d.id, name: d.name })} aria-label="Atur akses" className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {homeTab === "drive" && !selfCard && !isAdmin && divisions.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 p-8 text-center dark:border-slate-700 dark:bg-slate-900/40">
                  <p className="text-sm font-medium text-slate-500 dark:text-slate-300">Belum ada Drive Divisi yang bisa kamu akses.</p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">Minta Kepala Marketing memberi akses lewat tombol &quot;Atur Akses&quot;.</p>
                </div>
              )}
            </>
          ) : (
            /* ───────────────── ISI DRIVE ───────────────── */
            <>
              {/* Header */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <button
                    onClick={goHome}
                    aria-label="Kembali ke beranda"
                    className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300 sm:h-10 sm:w-10 sm:rounded-xl"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                  </button>
                  <h1 className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                    {isOwnDrive ? "Drive Saya" : `Drive ${ownerName}`}
                  </h1>
                </div>
                {(isOwnDrive || canEdit) && (
                  <div className="hidden gap-2 sm:flex">
                    <button
                      onClick={createFolder}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                      Folder Baru
                    </button>
                    <button
                      onClick={onPickFiles}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25transition-all hover:from-indigo-700 hover:to-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                      Upload
                    </button>
                  </div>
                )}
              </div>

                             {/* Storage bar — compact horizontal (icon + info+bar + tombol Atur Kuota) */}
              {quota && (
                <div className="rounded-xl border border-slate-200/80 bg-gradient-to-br from-white via-indigo-50/30 to-violet-50/20 px-3.5 py-2.5 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-500/5">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Penyimpanan
                          <span className="ml-2 font-normal text-[11px] text-slate-500 dark:text-slate-400">{formatBytes(quota.used)} / {formatBytes(quota.max)}</span>
                        </p>
                        <span className={`text-xs font-bold ${nearFull ? "text-rose-600 dark:text-rose-400" : "text-indigo-700 dark:text-indigo-300"}`}>{quota.percent}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.min(100, quota.percent)}
                          className={`h-full rounded-full transition-all duration-500 ${nearFull ? "bg-gradient-to-r from-rose-400 to-rose-600" : "bg-gradient-to-r from-indigo-500 to-violet-500"}`}
                          style={{ width: `${Math.min(100, quota.percent)}%` }}
                        />
                      </div>
                    </div>
                    {isAdmin && (
                      <button
                        onClick={() => setQuotaModal({ userId: viewOwnerId, name: ownerName, currentGb: Math.round(quota.max / 1024 ** 3) })}
                        title="Atur Kuota"
                        aria-label="Atur Kuota"
                        className="flex-shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-indigo-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-slate-800"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                        <span className="hidden sm:inline">Atur Kuota</span>
                      </button>
                    )}
                  </div>
                  {nearFull && (
                    <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                      Penyimpanan hampir penuh ({quota.percent}% terpakai). Hapus file lama atau minta admin menambah kuota.
                    </p>
                  )}
                </div>
              )}

              {/* Breadcrumb */}
              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-100 bg-slate-50/80 px-1.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/60 sm:gap-1 sm:rounded-xl sm:px-3 sm:py-2.5 sm:text-sm">
                <button onClick={goHome} className="rounded-lg px-2 py-1 font-medium text-slate-600 transition-all hover:bg-white hover:text-slate-900 hover:shadow-sm dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">Beranda</button>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-slate-300 dark:text-slate-600"><path d="M9 18l6-6-6-6" /></svg>
                <button onClick={() => goCrumb(null)} className="max-w-[40vw] truncate rounded-lg px-2 py-1 font-medium text-slate-600 transition-all hover:bg-white hover:text-slate-900 hover:shadow-sm dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white">
                  {isOwnDrive ? "Drive Saya" : ownerName}
                </button>
                {breadcrumb.map((c, i) => (
                  <span key={c.id} className="flex items-center gap-1">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-slate-300 dark:text-slate-600"><path d="M9 18l6-6-6-6" /></svg>
                    <button
                      onClick={() => goCrumb(c.id)}
                      aria-current={i === breadcrumb.length - 1 ? "page" : undefined}
                      className={`max-w-[40vw] truncate rounded-lg px-2 py-1 font-medium transition-all hover:bg-white hover:shadow-sm dark:hover:bg-slate-800 ${i === breadcrumb.length - 1 ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white" : "text-slate-600 dark:text-slate-300"}`}
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
              </nav>

              {/* Toolbar: filter jenis + urutkan + tampilan (ala Google Drive) */}
              {!loading && !locked && (folders.length > 0 || files.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <button
                        onClick={() => setTypeMenuOpen((v) => !v)}
                        aria-haspopup="menu"
                        aria-expanded={typeMenuOpen}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${typeFilter ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"}`}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
                        {typeFilter ? (TYPE_OPTIONS.find((t) => t.id === typeFilter)?.label ?? "Jenis") : "Jenis"}
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                      </button>
                      {typeMenuOpen && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setTypeMenuOpen(false)} aria-hidden="true" />
                          <div role="menu" className="absolute left-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-xl border border-slate-100 bg-white py-1 shadow-lg dark:border-slate-800 dark:bg-slate-900 sd-anim-pop-in">
                            <button
                              type="button"
                              role="menuitemradio"
                              aria-checked={!typeFilter}
                              onClick={() => { setTypeFilter(""); setTypeMenuOpen(false); }}
                              className={`w-full px-3 py-2 text-left text-sm transition-colors hover:bg-indigo-50 dark:hover:bg-indigo-500/10 ${!typeFilter ? "bg-indigo-50/50 font-semibold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300" : "text-slate-700 dark:text-slate-200"}`}
                            >
                              Semua
                            </button>
                            {TYPE_OPTIONS.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={typeFilter === t.id}
                                onClick={() => { setTypeFilter(t.id); setTypeMenuOpen(false); }}
                                className={`w-full px-3 py-2 text-left text-sm transition-colors hover:bg-indigo-50 dark:hover:bg-indigo-500/10 ${typeFilter === t.id ? "bg-indigo-50/50 font-semibold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300" : "text-slate-700 dark:text-slate-200"}`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                    <select
                      value={sortBy}
                                            onChange={(e) => setSortBy(e.target.value as "name" | "date" | "size")}
                      aria-label="Urutkan berdasarkan"
                      className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <option value="name">Nama</option>
                      <option value="date">Tanggal</option>
                      <option value="size">Ukuran</option>
                    </select>
                    <button
                      onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                      title={sortDir === "asc" ? "Urutan naik" : "Urutan turun"}
                          aria-label={sortDir === "asc" ? "Urutan naik" : "Urutan turun"}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={sortDir === "asc" ? "" : "rotate-180"}><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                    </button>
                    {typeFilter && (
                      <button onClick={() => setTypeFilter("")} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Hapus filter</button>
                    )}
                    <button
                       onClick={() => setDetail({ scope: "folder" })}
                      title="Aktivitas & detail folder"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                      Aktivitas
                    </button>
                  </div>
                  <div role="group" aria-label="Tampilan" className="flex flex-shrink-0 items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/70">
                    <button
                      onClick={() => setDriveViewMode("list")}
                      aria-pressed={driveViewMode === "list"}
                      aria-label="Tampilan daftar"
                      className={`grid h-8 w-8 place-items-center rounded-lg transition-colors ${driveViewMode === "list" ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
                    </button>
                    <button
                      onClick={() => setDriveViewMode("grid")}
                      aria-pressed={driveViewMode === "grid"}
                      aria-label="Tampilan grid"
                      className={`grid h-8 w-8 place-items-center rounded-lg transition-colors ${driveViewMode === "grid" ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></svg>
                    </button>
                  </div>
                </div>
              )}

              {/* Uploading — kartu progress dengan nama file berjalan */}
              {uploading && (
                <div className="rounded-2xl border border-indigo-200/60 bg-gradient-to-r from-indigo-50 to-violet-50 px-4 py-3 shadow-sm dark:border-indigo-500/30 dark:from-indigo-500/10 dark:to-violet-500/10">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent dark:border-indigo-400" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-indigo-700 dark:text-indigo-200">
                        Mengupload {uploading.done + 1}/{uploading.total}
                        {uploading.pct ? ` · ${uploading.pct}%` : ""}
                      </p>
                      {uploadJobs.find((j) => j.kind === "personal" && j.status === "uploading") && (
                        <p className="truncate text-[11px] text-indigo-600/80 dark:text-indigo-300/80">
                          {uploadJobs.find((j) => j.kind === "personal" && j.status === "uploading")?.name}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100 dark:bg-indigo-500/20">
                    <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300" style={{ width: `${uploading.total > 0 ? ((uploading.done + (uploading.pct ?? 0) / 100) / uploading.total) * 100 : 0}%` }} />
                  </div>
                </div>
              )}

              {/* Grid / List — dengan drag-drop area di desktop */}
              <div
                onDragOver={(e) => { if (canEdit || isOwnDrive) { e.preventDefault(); setDragOver(true); } }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault(); setDragOver(false);
                  if ((canEdit || isOwnDrive) && e.dataTransfer.files?.length) doUpload(e.dataTransfer.files);
                }}
                className={`relative min-h-[240px] overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors dark:bg-slate-900 ${dragOver ? "border-indigo-400 ring-4 ring-indigo-500/20 dark:border-indigo-400/70" : "border-slate-200/80 dark:border-slate-800"}`}
              >
                {dragOver && (canEdit || isOwnDrive) && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/80 backdrop-blur-sm dark:bg-slate-900/80">
                    <div className="rounded-2xl border-2 border-dashed border-indigo-400 bg-indigo-50/70 px-6 py-4 text-center dark:border-indigo-400/70 dark:bg-indigo-500/10">
                      <p className="text-sm font-semibold text-indigo-700 dark:text-indigo-200">Lepas file di sini</p>
                      <p className="mt-0.5 text-xs text-indigo-600/80 dark:text-indigo-300/80">File akan diupload ke folder ini</p>
                    </div>
                  </div>
                )}

                {loading ? (
                  <DriveSkeleton mode={driveViewMode} />
                ) : locked ? (
                  <div className="p-10 text-center sm:p-14">
                    <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-2xl bg-gradient-to-br from-amber-50 to-amber-100/80 shadow-inner dark:from-amber-500/10 dark:to-amber-500/20">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    </div>
                    <p className="text-base font-bold text-slate-800 dark:text-slate-100">Folder &ldquo;{locked.name}&rdquo; terkunci</p>
                    <p className="mb-5 mt-1.5 text-sm text-slate-400 dark:text-slate-500">Masukkan PIN untuk membuka folder ini.</p>
                    <div className="flex flex-col justify-center gap-2.5 sm:flex-row">
                      <button
                        onClick={() => setPinModal({ folderId: locked.folderId, mode: "verify", name: locked.name })}
                        className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition-all hover:from-indigo-700 hover:to-violet-700"
                      >
                        Masukkan PIN
                      </button>
                      <button
                        onClick={() => goCrumb(null)}
                        className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Kembali
                      </button>
                    </div>
                  </div>
                ) : folders.length === 0 && files.length === 0 ? (
                  <div className="p-10 text-center sm:p-14">
                    <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-2xl bg-gradient-to-br from-indigo-50 to-violet-50 shadow-inner dark:from-indigo-500/10 dark:to-violet-500/10">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                    </div>
                    <p className="text-base font-bold text-slate-800 dark:text-slate-100">Folder ini masih kosong</p>
                    {(isOwnDrive || canEdit) && (
                      <>
                        <p className="mb-4 mt-1.5 text-xs text-slate-400 dark:text-slate-500">Upload file atau buat folder baru untuk mulai mengelola dokumen.</p>
                        <div className="flex flex-col justify-center gap-2 sm:flex-row">
                          <button
                            onClick={onPickFiles}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition-all hover:from-indigo-700 hover:to-violet-700"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                            Upload File
                          </button>
                          <button
                            onClick={createFolder}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                            Folder Baru
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : visFolders.length === 0 && visFiles.length === 0 ? (
                  <div className="p-10 text-center sm:p-14">
                    <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Tidak ada item yang cocok dengan filter.</p>
                    <button onClick={() => setTypeFilter("")} className="mt-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Hapus filter</button>
                  </div>
                ) : driveViewMode === "list" ? (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visFolders.map((f) => (
                      <div key={f.id} className="group relative flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50 sm:px-4">
                        <button onClick={() => openFolder(f)} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
                          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-50 to-indigo-100/80 dark:from-indigo-500/10 dark:to-indigo-500/20">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                          </span>
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{f.name}</span>
                            {f.is_public && <span className="flex-shrink-0 rounded bg-emerald-50 px-1 text-[9px] font-bold uppercase text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">Publik</span>}
                            {f.has_pin && <span className="flex-shrink-0 rounded bg-amber-50 px-1 text-[9px] font-bold uppercase text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">PIN</span>}
                          </span>
                        </button>
                        <ItemMenu
                          open={openMenuId === `f-${f.id}`}
                          onToggle={() => setOpenMenuId(openMenuId === `f-${f.id}` ? null : `f-${f.id}`)}
                          items={[
                            { label: "Buka", onClick: () => openFolder(f) },
                            { label: "Detail", onClick: () => setDetail({ scope: "item", type: "folder", folder: f }) },
                            ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("folder", f.id, f.name) }] : []),
                            ...(canManage ? [
                              { label: f.is_public ? "Jadikan Privat" : "Jadikan Publik", onClick: () => togglePublic(f) },
                              f.has_pin
                                ? { label: "Lepas PIN", onClick: () => removePin(f) }
                                : { label: "Kunci dengan PIN", onClick: () => setPinModal({ folderId: f.id, mode: "set", name: f.name }) },
                              { label: "Bagikan", onClick: () => setShareItem({ type: "folder", id: f.id, name: f.name }) },
                              { label: "Salin link", onClick: () => copyLink("folder", f.id) },
                            ] : []),
                            ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("folder", f.id, f.name) }] : []),
                          ]}
                        />
                      </div>
                    ))}
                    {visFiles.map((f) => (
                      <div key={f.id} className="group relative flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50 sm:px-4">
                        <button onClick={() => openFile(f)} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
                          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-slate-50 dark:bg-slate-800">
                            <FileIcon mime={f.mime_type} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 dark:text-slate-100">{f.name}</span>
                          <span className="hidden flex-shrink-0 text-[11px] text-slate-400 dark:text-slate-500 sm:block">{formatBytes(Number(f.size_bytes))}</span>
                        </button>
                        <ItemMenu
                          open={openMenuId === `x-${f.id}`}
                          onToggle={() => setOpenMenuId(openMenuId === `x-${f.id}` ? null : `x-${f.id}`)}
                          items={[
                            { label: "Buka", onClick: () => openFile(f) },
                            { label: "Unduh", onClick: () => downloadFile(f) },
                            { label: "Detail", onClick: () => setDetail({ scope: "item", type: "file", file: f }) },
                            ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("file", f.id, f.name) }] : []),
                            ...(canManage ? [
                              { label: "Bagikan", onClick: () => setShareItem({ type: "file", id: f.id, name: f.name }) },
                              { label: "Salin link", onClick: () => copyLink("file", f.id) },
                            ] : []),
                            ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("file", f.id, f.name) }] : []),
                          ]}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-5 p-3 sm:p-4">
                    {visFolders.length > 0 && (
                      <section>
                        <div className="mb-3 flex items-center gap-2.5">
                          <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-violet-500" />
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Folder</p>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">{visFolders.length}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                          {visFolders.map((f) => (
                            <div key={f.id} className="group relative rounded-xl border border-slate-200/70 p-3 transition-all duration-200 hover:border-indigo-300 hover:bg-gradient-to-br hover:from-indigo-50/50 hover:to-white hover:shadow-md hover:shadow-indigo-500/5 dark:border-slate-800 dark:hover:border-indigo-500/40">
                              <button onClick={() => openFolder(f)} className="flex w-full items-center gap-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
                                <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-50 to-indigo-100/80 transition-transform duration-200 group-hover:scale-105 dark:from-indigo-500/10 dark:to-indigo-500/20">
                                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate pr-7 text-sm font-semibold text-slate-800 dark:text-slate-100">{f.name}</span>
                                  <span className="mt-0.5 flex items-center gap-1">
                                    {f.is_public && <span className="rounded bg-emerald-50 px-1 text-[9px] font-bold uppercase text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">Publik</span>}
                                    {f.has_pin && <span className="rounded bg-amber-50 px-1 text-[9px] font-bold uppercase text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">PIN</span>}
                                  </span>
                                </span>
                              </button>
                              <ItemMenu
                                open={openMenuId === `f-${f.id}`}
                                onToggle={() => setOpenMenuId(openMenuId === `f-${f.id}` ? null : `f-${f.id}`)}
                                items={[
                                  { label: "Buka", onClick: () => openFolder(f) },
                                  { label: "Detail", onClick: () => setDetail({ scope: "item", type: "folder", folder: f }) },
                                  ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("folder", f.id, f.name) }] : []),
                                  ...(canManage ? [
                                    { label: f.is_public ? "Jadikan Privat" : "Jadikan Publik", onClick: () => togglePublic(f) },
                                    f.has_pin
                                      ? { label: "Lepas PIN", onClick: () => removePin(f) }
                                      : { label: "Kunci dengan PIN", onClick: () => setPinModal({ folderId: f.id, mode: "set", name: f.name }) },
                                    { label: "Bagikan", onClick: () => setShareItem({ type: "folder", id: f.id, name: f.name }) },
                                    { label: "Salin link", onClick: () => copyLink("folder", f.id) },
                                  ] : []),
                                  ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("folder", f.id, f.name) }] : []),
                                ]}
                              />
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {visFiles.length > 0 && (
                      <section>
                        <div className="mb-3 flex items-center gap-2.5">
                          <span aria-hidden="true" className="h-5 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-violet-500" />
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">File</p>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">{visFiles.length}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                          {visFiles.map((f) => (
                            <div key={f.id} className="group relative rounded-xl border border-slate-200/70 bg-white transition-all duration-200 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-500/10 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40">
                              <div className="flex items-center gap-2 border-b border-slate-100 px-2.5 py-2 pr-11 dark:border-slate-800">
                                <span aria-hidden="true" className="flex-shrink-0"><FileIcon mime={f.mime_type} size={16} /></span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">{f.name}</span>
                                  <span className="block text-[11px] text-slate-400 dark:text-slate-500">{formatBytes(Number(f.size_bytes))}</span>
                                </span>
                              </div>
                               <button onClick={() => openFile(f)} title={f.name} aria-label={`Buka ${f.name}`} className="relative block aspect-square w-full overflow-hidden rounded-b-xl bg-slate-50 dark:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-500 sm:aspect-[4/3]">
                                <FileThumb file={f} />
                              </button>
                              <ItemMenu
                                open={openMenuId === `x-${f.id}`}
                                onToggle={() => setOpenMenuId(openMenuId === `x-${f.id}` ? null : `x-${f.id}`)}
                                items={[
                                  { label: "Buka", onClick: () => openFile(f) },
                                  { label: "Unduh", onClick: () => downloadFile(f) },
                                  { label: "Detail", onClick: () => setDetail({ scope: "item", type: "file", file: f }) },
                                  ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("file", f.id, f.name) }] : []),
                                  ...(canManage ? [
                                    { label: "Bagikan", onClick: () => setShareItem({ type: "file", id: f.id, name: f.name }) },
                                    { label: "Salin link", onClick: () => copyLink("file", f.id) },
                                  ] : []),
                                  ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("file", f.id, f.name) }] : []),
                                ]}
                              />
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>

              {/* FAB mobile untuk upload / folder baru / kamera */}
              {(isOwnDrive || canEdit) && !locked && (
                <>
                  <button
                    type="button"
                    onClick={() => setFabOpen(true)}
                    aria-label="Tambah file atau folder"
                    className="fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xl shadow-indigo-500/40 transition-transform hover:scale-105 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:hidden"
                    style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
                  >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                  </button>
                  <input ref={cameraInputRef} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => doUpload(e.target.files)} />
                  {fabOpen && (
                    <BottomSheet title="Tambah" onClose={() => setFabOpen(false)}>
                      <div className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
                        <button
                          type="button"
                          onClick={() => { setFabOpen(false); onPickFiles(); }}
                          className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                        >
                          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                          </span>
                          Upload file
                        </button>
                        <button
                          type="button"
                          onClick={() => { setFabOpen(false); cameraInputRef.current?.click(); }}
                          className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                        >
                          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                          </span>
                          Ambil foto
                        </button>
                        <button
                          type="button"
                          onClick={() => { setFabOpen(false); createFolder(); }}
                          className="flex items-center gap-3 px-5 py-4 text-left text-[15px] font-medium text-slate-800 transition-colors hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/10"
                        >
                          <span aria-hidden="true" className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                          </span>
                          Folder baru
                        </button>
                      </div>
                    </BottomSheet>
                  )}
                </>
              )}
            </>
          )}
        </div>
        {prompt && <PromptModal {...prompt} onClose={() => setPrompt(null)} />}
        {pinModal && <PinModal {...pinModal} onClose={() => setPinModal(null)} onDone={() => { setPinModal(null); loadList(); }} />}
        {shareItem && <ShareModal item={shareItem} onClose={() => setShareItem(null)} />}
        {detail && (
          <DrivePanel
            target={detail}
            ownerName={ownerName}
            isOwnDrive={isOwnDrive}
            breadcrumb={breadcrumb}
            folders={folders}
            files={files}
            canManage={canManage}
            onClose={() => setDetail(null)}
            onManageAccess={(type, id, name) => { setDetail(null); setShareItem({ type, id, name }); }}
          />
        )}
        {quotaModal && <QuotaModal {...quotaModal} onClose={() => setQuotaModal(null)} onSaved={() => { setQuotaModal(null); loadQuota(); loadAdminUsers(); }} />}
        {infoModal && <InfoYoutubeModal {...infoModal} onClose={() => setInfoModal(null)} />}
        {accessDiv && <DivisionAccessModal division={accessDiv} onClose={() => setAccessDiv(null)} />}
        {noteModal && <NoteModal {...noteModal} onSave={saveDivNote} onClose={() => setNoteModal(null)} />}
        {optionsModalOpen && divView && <DivisionOptionsModal divisionId={divView.id} options={pipeOptions} onClose={() => setOptionsModalOpen(false)} onChanged={loadPipeline} />}
        {folderCreateOpen && divView && <DivFolderCreateModal divisionId={divView.id} onClose={() => setFolderCreateOpen(false)} onSubmit={submitDivRootFolder} />}
        {groupsModalOpen && divView && <PostingGroupsModal divisionId={divView.id} groups={postingGroups} canManage={divView.canManage} onClose={() => setGroupsModalOpen(false)} onChanged={reloadDiv} />}
        {linkModal && divView && <LaptopLinkModal divisionId={divView.id} folderName={linkModal.name} current={linkModal.current} onClose={() => setLinkModal(null)} onSave={(v) => saveFolderLink(linkModal.folderId, v)} />}
        {preview && <FilePreviewModal name={preview.name} url={preview.url} mime={preview.mime} onDownload={() => downloadFrom(preview.apiPath)} onClose={() => setPreview(null)} />}
      </div>
    </DashboardLayout>
  );
}

// ── Ikon file sederhana per MIME ──────────────────────────────────────────────
function FileIcon({ mime, size = 20 }: { mime: string | null; size?: number }) {
  const color = mime?.startsWith("image/") ? "#10b981" : mime?.startsWith("video/") ? "#8b5cf6" : mime === "application/pdf" ? "#ef4444" : "#64748b";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" />
    </svg>
  );
}
// ── Thumbnail preview file (gambar tampil preview asli, lazy-load) ─────────────
function FileThumb({ file }: { file: DriveFile }) {
  const isImage = (file.mime_type ?? "").startsWith("image/");
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // FILE_THUMB_NON_IMAGE_META — placeholder gradient + label per tipe
  const mm = (file.mime_type ?? "").toLowerCase();
  const nonImageMeta = (() => {
    if (mm.startsWith("video/")) return { label: "VIDEO", bg: "from-violet-100 to-violet-50 dark:from-violet-500/20 dark:to-violet-500/5", text: "text-violet-600 dark:text-violet-300" };
    if (mm === "application/pdf") return { label: "PDF", bg: "from-rose-100 to-rose-50 dark:from-rose-500/20 dark:to-rose-500/5", text: "text-rose-600 dark:text-rose-300" };
    if (mm.includes("sheet") || mm.includes("excel") || mm.includes("csv")) return { label: "SHEET", bg: "from-emerald-100 to-emerald-50 dark:from-emerald-500/20 dark:to-emerald-500/5", text: "text-emerald-600 dark:text-emerald-300" };
    if (mm.includes("word") || mm.includes("document") || mm.startsWith("text/")) return { label: "DOC", bg: "from-sky-100 to-sky-50 dark:from-sky-500/20 dark:to-sky-500/5", text: "text-sky-600 dark:text-sky-300" };
    return { label: "FILE", bg: "from-slate-100 to-slate-50 dark:from-slate-700/60 dark:to-slate-800/60", text: "text-slate-500 dark:text-slate-400" };
  })();

  // Lazy: cuma fetch kalau kartunya mendekati layar (hemat request API)
  useEffect(() => {
    if (!isImage || visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [isImage, visible]);

  // Ambil signed URL via endpoint yang SUDAH ada (/api/drive/files/:id)
  useEffect(() => {
    if (!isImage || !visible || url || failed) return;
    let alive = true;
    (async () => {
      try {
        const r = await fetch(`/api/drive/files/${file.id}`, { cache: "no-store" });
        const j = await r.json();
        if (!alive) return;
        if (j.success && j.url) setUrl(j.url); else setFailed(true);
      } catch { if (alive) setFailed(true); }
    })();
    return () => { alive = false; };
  }, [isImage, visible, url, failed, file.id]);

  return (
    <div ref={ref} className={`absolute inset-0 flex flex-col items-center justify-center ${!isImage ? `bg-gradient-to-br ${nonImageMeta.bg}` : ""}`}>
      {isImage && url && !failed ? (
        <img src={url} alt={file.name} onError={() => setFailed(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
      ) : isImage && !failed ? (
        <div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
      ) : (
        <>
          <FileIcon mime={file.mime_type} size={64} />
          <span className={`mt-2 rounded-md bg-white/70 px-2 py-0.5 text-[10px] font-bold tracking-wider ${nonImageMeta.text} dark:bg-slate-900/60`}>
            {nonImageMeta.label}
          </span>
        </>
      )}
    </div>
  );
}

// ── Format tanggal + jam (buat Detail & Aktivitas) ─────────────────────────────
function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  const bln = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${bln[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function driveTypeLabel(mime: string | null | undefined, isFolder: boolean): string {
  if (isFolder) return "Folder";
  const m = (mime ?? "").toLowerCase();
  if (m.startsWith("image/")) return "Gambar";
  if (m.startsWith("video/")) return "Video";
  if (m === "application/pdf") return "PDF";
  if (m.includes("word") || m.includes("document")) return "Dokumen";
  if (m.includes("sheet") || m.includes("excel") || m.includes("csv")) return "Spreadsheet";
  if (m.startsWith("text/")) return "Teks";
  return "File";
}

// ── Panel Detail + Aktivitas (ala Google Drive) ────────────────────────────────
function DrivePanel({ target, ownerName, isOwnDrive, breadcrumb, folders, files, canManage, onClose, onManageAccess }: {
  target: DetailTarget;
  ownerName: string;
  isOwnDrive: boolean;
  breadcrumb: Crumb[];
  folders: DriveFolder[];
  files: DriveFile[];
  canManage: boolean;
  onClose: () => void;
  onManageAccess: (type: "folder" | "file", id: string, name: string) => void;
}) {
  const [tab, setTab] = useState<"detail" | "aktivitas">("detail");

  const isFolderScope = target.scope === "folder";
  const folder = target.scope === "item" ? target.folder : undefined;
  const file = target.scope === "item" ? target.file : undefined;

  const lokasi = [isOwnDrive ? "Drive Saya" : ownerName, ...breadcrumb.map((c) => c.name)].join(" › ");
  const title = isFolderScope
    ? (breadcrumb.length ? breadcrumb[breadcrumb.length - 1].name : (isOwnDrive ? "Drive Saya" : ownerName))
    : (folder?.name ?? file?.name ?? "-");

  // Aktivitas (derived dari data yang ada)
  const activity: { icon: "up" | "new" | "edit"; text: string; when: string }[] = [];
  if (isFolderScope) {
    const items = [
      ...folders.map((f) => ({ name: f.name, created: f.created_at, kind: "folder" as const })),
      ...files.map((f) => ({ name: f.name, created: f.created_at, kind: "file" as const })),
    ].sort((a, b) => new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime());
    for (const it of items) {
      activity.push({
        icon: it.kind === "folder" ? "new" : "up",
        text: it.kind === "folder" ? `Folder "${it.name}" dibuat` : `"${it.name}" diupload`,
        when: fmtDateTime(it.created),
      });
    }
  } else if (folder) {
    activity.push({ icon: "new", text: `Folder dibuat oleh ${ownerName}`, when: fmtDateTime(folder.created_at) });
    if (folder.updated_at && folder.updated_at !== folder.created_at)
      activity.push({ icon: "edit", text: "Terakhir diubah", when: fmtDateTime(folder.updated_at) });
  } else if (file) {
    activity.push({ icon: "up", text: `Diupload oleh ${ownerName}`, when: fmtDateTime(file.created_at) });
    if (file.updated_at && file.updated_at !== file.created_at)
      activity.push({ icon: "edit", text: "Terakhir diubah", when: fmtDateTime(file.updated_at) });
  }

  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 py-2.5 last:border-0 dark:border-slate-800">
      <span className="flex-shrink-0 text-xs text-slate-400 dark:text-slate-500">{k}</span>
      <span className="min-w-0 break-words text-right text-xs font-medium text-slate-700 dark:text-slate-200">{v}</span>
    </div>
  );

  // Escape untuk menutup
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm sd-anim-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* HP: bottom sheet. Desktop (sm+): side panel kanan */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Detail ${title}`}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sd-anim-slide-up dark:bg-slate-900 sm:inset-auto sm:right-0 sm:top-0 sm:h-full sm:w-96 sm:max-h-full sm:rounded-none sm:sd-anim-fade-in"
      >
        <div className="flex items-center justify-center pt-2 pb-1 sm:hidden">
          <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-50 to-indigo-100/80">
            {isFolderScope || folder ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            ) : <FileIcon mime={file?.mime_type ?? null} size={18} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">{title}</p>
            <p className="text-[11px] text-slate-400 dark:text-slate-500">{isFolderScope ? "Aktivitas folder" : driveTypeLabel(file?.mime_type, !!folder)}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div role="tablist" aria-label="Detail atau aktivitas" className="flex gap-1 px-4 pt-3">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "detail"}
            onClick={() => setTab("detail")}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${tab === "detail" ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
          >Detail</button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "aktivitas"}
            onClick={() => setTab("aktivitas")}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${tab === "aktivitas" ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`}
          >Aktivitas</button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
          {tab === "detail" ? (
            <div className="space-y-1">
              {!isFolderScope ? (
                <>
                  <Row k="Jenis" v={driveTypeLabel(file?.mime_type, !!folder)} />
                  {file && <Row k="Ukuran" v={formatBytes(Number(file.size_bytes))} />}
                  {folder && <Row k="Status" v={<span className="inline-flex gap-1"><span>{folder.is_public ? "Publik" : "Privat"}</span>{folder.has_pin && <span className="text-amber-600">· PIN</span>}</span>} />}
                  <Row k="Lokasi" v={lokasi} />
                  <Row k="Pemilik" v={ownerName} />
                  <Row k="Dibuat" v={fmtDateTime(folder?.created_at ?? file?.created_at)} />
                  <Row k="Terakhir diubah" v={fmtDateTime(folder?.updated_at ?? file?.updated_at)} />
                  {canManage && (
                    <button onClick={() => onManageAccess(folder ? "folder" : "file", (folder?.id ?? file?.id)!, (folder?.name ?? file?.name)!)}
                      className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                      Kelola akses
                    </button>
                  )}
                </>
              ) : (
                <>
                  <Row k="Lokasi" v={lokasi} />
                  <Row k="Pemilik" v={ownerName} />
                  <Row k="Isi" v={`${folders.length} folder · ${files.length} file`} />
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {activity.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-8">Belum ada aktivitas.</p>
              ) : activity.map((a, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${a.icon === "up" ? "bg-emerald-50 text-emerald-600" : a.icon === "new" ? "bg-indigo-50 text-indigo-600" : "bg-amber-50 text-amber-600"}`}>
                    {a.icon === "up" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                    ) : a.icon === "new" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-700 break-words">{a.text}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{a.when}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
// ── Tabel folder/file divisi (Tanggal / Nama / Info / Status) ──────────────────
function fmtTanggal(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  const m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(d.getDate()).padStart(2, "0")}-${m[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}

function DivDateGate({ divisionName, year, month, onYear, onMonth, onBack, onPick }: {
  divisionName: string;
  year: number;
  month: number;
  onYear: (y: number) => void;
  onMonth: (m: number) => void;
  onBack: () => void;
  onPick: (date: string) => void;
}) {
  const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const dowShort = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDow = new Date(year, month - 1, 1).getDay(); // 0 = Min
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const prev = () => { if (month === 1) { onMonth(12); onYear(year - 1); } else onMonth(month - 1); };
  const next = () => { if (month === 12) { onMonth(1); onYear(year + 1); } else onMonth(month + 1); };
  const isWeekendIdx = (idx: number) => idx % 7 === 0 || idx % 7 === 6;
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <button
          onClick={onBack}
          aria-label="Kembali"
          className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl text-slate-500 transition-colors hover:bg-violet-50 hover:text-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 dark:text-slate-400 dark:hover:bg-violet-500/10 dark:hover:text-violet-300"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500 dark:text-violet-400">Pilih Tanggal</p>
          <h1 className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">Drive {divisionName}</h1>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3 py-3 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:px-4">
        <button
          onClick={prev}
          aria-label="Bulan sebelumnya"
          className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <span className="min-w-[160px] text-center text-base font-bold text-slate-800 dark:text-slate-100 sm:text-lg">{monthNames[month - 1]} {year}</span>
        <button
          onClick={next}
          aria-label="Bulan berikutnya"
          className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4">
        <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {dowShort.map((d, i) => (
            <div key={d} className={i === 0 || i === 6 ? "text-rose-400 dark:text-rose-300" : ""}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: firstDow }).map((_, i) => (
            <div key={`sp-${i}`} aria-hidden="true" />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
            const date = `${year}-${pad(month)}-${pad(d)}`;
            const cellIdx = firstDow + (d - 1);
            const isToday = today.getFullYear() === year && today.getMonth() + 1 === month && today.getDate() === d;
            const weekend = isWeekendIdx(cellIdx);
            return (
              <button
                key={d}
                onClick={() => onPick(date)}
                aria-label={`Pilih ${d} ${monthNames[month - 1]} ${year}`}
                aria-current={isToday ? "date" : undefined}
                className={`relative grid aspect-square place-items-center rounded-xl border text-base font-semibold transition-all hover:shadow-md hover:shadow-indigo-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:text-lg ${
                  isToday
                    ? "border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-400 dark:bg-indigo-500"
                    : weekend
                    ? "border-slate-200/80 bg-white text-rose-500 hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:border-indigo-400/60 dark:hover:bg-indigo-500/10"
                    : "border-slate-200/80 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-400/60 dark:hover:bg-indigo-500/10"
                }`}
              >
                {d}
                {isToday && (
                  <span className="pointer-events-none absolute bottom-1 h-1 w-1 rounded-full bg-white" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-center text-xs text-slate-400 dark:text-slate-500">Data folder dipisah per tanggal. Pilih tanggal untuk masuk ke Drive {divisionName}.</p>
    </>
  );
}

type PostItem = { id: string; name: string; sub?: string; warn?: boolean; warnTitle?: string };
type ChannelPostings = { internal: string[]; fb: string[]; ecom: string[]; sosmed: string[] };
type ChannelState = { id?: string; name: string; state: string; postings?: ChannelPostings };

function workLabel(s: string): { text: string; cls: string } {
  if (s === "selesai") return { text: "Selesai dicek", cls: "text-emerald-600 dark:text-emerald-300" };
  if (s === "dikerjakan") return { text: "Sudah dikerjakan", cls: "text-amber-600 dark:text-amber-300" };
  return { text: "Tidak dikerjakan", cls: "text-slate-400 dark:text-slate-500" };
}

function StateIcon({ state, size = 14 }: { state: string; size?: number }) {
  if (state === "selesai")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-600 dark:text-emerald-300" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>;
  if (state === "dikerjakan")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-500 dark:text-amber-300" aria-hidden="true"><path d="M5 2h14M5 22h14M7 2v5l5 5 5-5V2M7 22v-5l5-5 5 5v5" /></svg>;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-300 dark:text-slate-600" aria-hidden="true"><circle cx="12" cy="12" r="9" /></svg>;
}

function ChannelStatusDropdown({ channels }: { channels: ChannelState[] }) {
  const done = channels.filter((c) => c.state === "selesai").length;
  const allDone = channels.length > 0 && done === channels.length;
  const cls = allDone
    ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
    : done > 0
      ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800";
  return (
    <details className="group/st inline-block">
      <summary className={`inline-flex min-h-[32px] cursor-pointer select-none list-none items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors [&::-webkit-details-marker]:hidden ${cls}`}>
        <span aria-hidden="true"><StateIcon state={allDone ? "selesai" : done > 0 ? "dikerjakan" : "belum"} /></span>
        Status ({done}/{channels.length})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform group-open/st:rotate-180"><path d="M6 9l6 6 6-6" /></svg>
      </summary>
      <div className="mt-1.5 w-60 rounded-xl border border-slate-100 bg-white py-1 shadow-lg dark:border-slate-800 dark:bg-slate-900 sd-anim-pop-in">
        {channels.length === 0 ? (
          <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">Belum ada folder channel.</div>
        ) : channels.map((c, i) => {
          const l = workLabel(c.state);
          return (
            <div key={i} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="truncate text-xs text-slate-700 dark:text-slate-200">{c.name}</span>
              <span title={l.text} className="inline-flex flex-shrink-0 items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <StateIcon state={c.state} />
                {l.text}
              </span>
            </div>
          );
        })}
      </div>
    </details>
  );
}

function RowMenu({ items, open, onToggle }: {
  items: { label: string; onClick: () => void; danger?: boolean }[];
  open: boolean;
  onToggle: (next: boolean) => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onToggle(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onToggle]);

  if (items.length === 0) return null;

  const handleOpen = () => {
    const isMobile = typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches;
    setMobile(isMobile);
    if (!isMobile) {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) {
        const est = items.length * 40 + 12;
        const openUp = r.bottom + est > window.innerHeight - 8;
        setPos({
          top: openUp ? Math.max(8, r.top - est - 4) : r.bottom + 4,
          left: Math.max(8, r.right - 208),
        });
      }
    }
    onToggle(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? onToggle(false) : handleOpen())}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Aksi baris"
        className="inline-grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
      </button>
      {open && (mobile ? (
        <>
          <div className="fixed inset-0 z-[55] bg-slate-900/60 backdrop-blur-sm sd-anim-fade-in" onClick={() => onToggle(false)} aria-hidden="true" />
          <div
            role="menu"
            className="fixed inset-x-0 bottom-0 z-[60] rounded-t-3xl bg-white pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-slate-900 sd-anim-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-center pb-1 pt-2">
              <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
            <div className="py-1.5">
              {items.map((it, i) => (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  onClick={() => { onToggle(false); it.onClick(); }}
                  className={`w-full px-5 py-3.5 text-left text-[15px] font-medium transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/10"}`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : pos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onToggle(false)} aria-hidden="true" />
          <div
            role="menu"
            className="fixed z-50 w-52 overflow-hidden rounded-xl border border-slate-200/80 bg-white py-1.5 shadow-xl shadow-slate-200/50 dark:border-slate-800 dark:bg-slate-900 sd-anim-pop-in"
            style={{ top: pos.top, left: pos.left }}
          >
            {items.map((it, i) => (
              <button
                key={i}
                type="button"
                role="menuitem"
                onClick={() => { onToggle(false); it.onClick(); }}
                className={`w-full px-3.5 py-2 text-left text-sm transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/10"}`}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      ))}
    </>
  );
}

function PostingPopout({ channels, items, kind, label, allowAll, canEdit, onToggle, title, divisionId, campaignFolderId }: {
  channels: ChannelState[];
  items: PostItem[];
  kind: string;
  label: string;
  allowAll: boolean;
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
  title: string;
  divisionId?: string;
  campaignFolderId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [webCats, setWebCats] = useState<string[]>([]);
  const [webCatsLoading, setWebCatsLoading] = useState(false);

  const isWeb = target === "web";

  // Load kategori katalog (dari campaign root) saat Web dipilih
  useEffect(() => {
    if (!isWeb || !divisionId || !campaignFolderId) return;
    setWebCatsLoading(true);
    (async () => {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/folders/${campaignFolderId}/categories`, { cache: "no-store" });
        const j = await r.json();
        if (j.success) setWebCats(Array.isArray(j.categories) ? j.categories : []);
      } catch { /* abaikan */ } finally { setWebCatsLoading(false); }
    })();
  }, [isWeb, divisionId, campaignFolderId]);

  const readyAll = channels.filter((c) => c.state === "selesai" && c.id);
  const postingsOf = (c: ChannelState) => (((c.postings as any)?.[kind]) ?? []) as string[];
  // Hitung PER-AKUN (tujuan), bukan per-folder-channel.
  const total = items.length;
  const postedItemIds = new Set<string>();
  for (const c of channels) for (const id of postingsOf(c)) postedItemIds.add(id);
  const postedCount = items.filter((it) => postedItemIds.has(it.id)).length;

  // Web: folder HANYA Mentahan Bahan Posting. Target lain: semua channel ACC.
  const ready = isWeb ? readyAll.filter((c) => (c.name ?? "").toLowerCase().includes("mentahan")) : readyAll;
  const toggleCat = (slug: string) =>
    setWebCats((prev) => prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]);

  if (readyAll.length === 0) {
    return <span className="text-[11px] text-slate-300 dark:text-slate-600" title="Belum ada channel yang selesai di-ACC">—</span>;
  }

  const isAll = target === "__all__";
  // Web dikecualikan dari "Semua" (butuh folder + kategori khusus).
  const targets = isAll ? items.filter((i) => i.id !== "web").map((i) => i.id) : (target ? [target] : []);
  const isSent = (c: ChannelState) => targets.length > 0 && targets.every((id) => postingsOf(c).includes(id));
  const pilihan = ready.filter((c) => sel[c.id!] && !isSent(c)).length;
  const kirim = async () => {
    // Web: simpan kategori ke campaign root dulu (dibaca pas publish ke solit03)
    if (isWeb && divisionId && campaignFolderId) {
      try {
        await fetch(`/api/drive/divisions/${divisionId}/folders/${campaignFolderId}/categories`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ categories: webCats }),
        });
      } catch { /* abaikan — posting tetap jalan */ }
    }
    for (const c of ready) {
      if (!sel[c.id!]) continue;
      for (const id of targets) if (!postingsOf(c).includes(id)) onToggle(c.id!, id, true, kind);
    }
    setSel({});
  };
  const batalkan = (c: ChannelState) => {
    for (const id of targets) if (postingsOf(c).includes(id)) onToggle(c.id!, id, false, kind);
  };
  const close = () => { setOpen(false); setTarget(null); setSel({}); };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-[32px] cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20"
      >
        {label} ({postedCount}/{total})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <PopoutShell title={title} onClose={close}>
          <div className="grid max-h-[75vh] grid-cols-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-slate-800 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {/* 1 · Tujuan */}
            <div className="p-3 sm:p-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">1 · Pilih tujuan</p>
              <div className="space-y-1">
                {allowAll && items.length > 1 && (
                  <button type="button" onClick={() => { setTarget("__all__"); setSel({}); }}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${isAll ? "border-indigo-600 bg-indigo-600 text-white" : "border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-slate-900 dark:text-indigo-200 dark:hover:bg-indigo-500/10"}`}>
                    Semua
                  </button>
                )}
                {items.length === 0 ? (
                  <p className="px-2 py-2 text-xs text-slate-400 dark:text-slate-500">Belum ada data.</p>
                ) : items.map((it) => {
                  const active = target === it.id;
                  const posted = postedItemIds.has(it.id);
                  return (
                    <button key={it.id} type="button" onClick={() => { setTarget(it.id); setSel({}); }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${active ? "border-indigo-600 bg-indigo-600 text-white" : posted ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"}`}>
                      <span className="flex min-w-0 items-center gap-1.5 text-left">
                        {posted && (
                          <span className={`inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded ${active ? "bg-white/25 text-white" : "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-200"}`} title="Sudah diposting">
                            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                          </span>
                        )}
                        <span className="min-w-0 truncate">{it.name}
                          {it.sub && <span className={`block truncate text-[10px] ${active ? "text-indigo-100" : "text-slate-400 dark:text-slate-500"}`}>{it.sub}</span>}
                        </span>
                      </span>
                      {it.warn && <span title={it.warnTitle ?? "Belum dirawat"} aria-label={it.warnTitle ?? "Belum dirawat"} className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-amber-400" />}
                    </button>
                  );
                })}
              </div>
            </div>
            {/* 2 · Folder */}
            <div className="p-3 sm:p-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">2 · Pilih folder (ACC)</p>
              {!target ? (
                <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">Pilih tujuan dulu di atas.</p>
              ) : ready.length === 0 ? (
                <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">{isWeb ? "Channel Mentahan Bahan Posting belum di-ACC." : "Belum ada folder ACC."}</p>
              ) : (
                <div className="space-y-0.5">
                  {ready.map((c) => {
                    const ok = isSent(c);
                    return (
                      <label key={c.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                        <span className="flex min-w-0 items-center gap-2 truncate text-xs text-slate-700 dark:text-slate-200">
                          {ok ? (
                            <span className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-200" aria-hidden="true">
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                            </span>
                          ) : (
                            <input type="checkbox" className="h-4 w-4 flex-shrink-0 accent-indigo-600" disabled={!canEdit} checked={!!sel[c.id!]} onChange={(e) => setSel((s) => ({ ...s, [c.id!]: e.target.checked }))} />
                          )}
                          <span className="truncate">{c.name}</span>
                        </span>
                        {ok && canEdit && (
                          <button type="button" onClick={(e) => { e.preventDefault(); batalkan(c); }} title="Batalkan" aria-label="Batalkan posting" className="flex-shrink-0 text-xs text-slate-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-300">✕</button>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
            {/* 3 · Kategori (web) + Cara kirim */}
            <div className="p-3 sm:p-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{isWeb ? "3 · Kategori & kirim" : "3 · Cara kirim"}</p>
              {!target ? (
                <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">—</p>
              ) : canEdit ? (
                <div className="space-y-2">
                  {isWeb && (
                    <div className="mb-1 border-b border-slate-100 pb-2 dark:border-slate-800">
                      <p className="mb-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">Kategori Katalog solit03</p>
                      {webCatsLoading ? (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">Memuat…</p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {CATALOG_CATEGORIES.map((c) => {
                            const on = webCats.includes(c.slug);
                            return (
                              <button type="button" key={c.slug} onClick={() => toggleCat(c.slug)}
                                className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${on ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                                {c.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  <button type="button" onClick={kirim} disabled={pilihan === 0}
                    className="w-full rounded-lg bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-40">
                    Manual{pilihan > 0 ? ` (${pilihan})` : ""}
                  </button>
                  <button type="button" disabled title="Segera hadir"
                    className="w-full cursor-not-allowed rounded-lg bg-slate-100 py-2.5 text-sm font-semibold text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    Otomatis
                  </button>
                  <p className="text-center text-[10px] text-slate-400 dark:text-slate-500">Otomatis — segera hadir.</p>
                </div>
              ) : (
                <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">Tidak punya akses edit.</p>
              )}
            </div>
          </div>
        </PopoutShell>
      )}
    </>
  );
}

// Modal wrapper: bottom sheet HP + modal desktop. Dipakai PostingPopout, RawatPopout, PostingInternalUnified.
function PopoutShell({ title, onClose, children, maxWidth = "max-w-2xl" }: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sd-anim-fade-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-2xl sd-anim-slide-up`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-1 pt-2 sm:hidden" aria-hidden="true">
          <span className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between border-b border-slate-100 p-4 dark:border-slate-800 sm:p-5">
          <h3 className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        <div className="pb-[env(safe-area-inset-bottom)]">
          {children}
        </div>
      </div>
    </div>
  );
}

function RawatPopout({ folderId, accounts, rawat, canEdit, onToggle, title }: {
  folderId: string;
  accounts: PostItem[];
  rawat: string[];
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  if (accounts.length === 0) return <span className="text-[11px] text-slate-300 dark:text-slate-600" title="Belum ada akun Facebook">—</span>;
  const done = rawat.length;
  const total = accounts.length;
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-[32px] cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200 dark:hover:bg-violet-500/20"
      >
        Rawat ({done}/{total})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <PopoutShell title={title} onClose={close} maxWidth="max-w-md">
          <div className="max-h-[70vh] overflow-y-auto overscroll-contain p-3 sm:p-4">
            <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">Klik <b>Manual</b> untuk menandai akun sudah dirawat.</p>
            <div className="space-y-1">
              {accounts.map((a) => {
                const ok = rawat.includes(a.id);
                return (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <span className="min-w-0 truncate text-xs text-slate-700 dark:text-slate-200">{a.name}
                      {a.sub && <span className="block truncate text-[10px] text-slate-400 dark:text-slate-500">{a.sub}</span>}
                    </span>
                    {ok ? (
                      <span className="inline-flex flex-shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                        Dirawat
                        {canEdit && <button onClick={() => onToggle(folderId, a.id, false, "rawat")} title="Batalkan" aria-label="Batalkan" className="ml-1 text-slate-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-300">✕</button>}
                      </span>
                    ) : canEdit ? (
                      <button onClick={() => onToggle(folderId, a.id, true, "rawat")} className="flex-shrink-0 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-700">Manual</button>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">Belum</span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2 text-[10px] text-slate-400 dark:border-slate-800 dark:text-slate-500">Otomatis — segera hadir.</p>
          </div>
        </PopoutShell>
      )}
    </>
  );
}

function PostingInternalUnified({ folders, groups, canEdit, onToggle }: {
  folders: DriveFolder[];
  groups: { id: string; name: string }[];
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selFolders, setSelFolders] = useState<Record<string, boolean>>({});
  const [selGroups, setSelGroups] = useState<Record<string, boolean>>({});

  // Kumpulin semua channel folder yang SELESAI (ACC) dari semua campaign → label "channel - campaign"
  const targets: { channelId: string; label: string; posted: string[] }[] = [];
  // Channel yang masuk Posting Internal: Story WhatsApp + Mentahan Bahan Posting + E-Commerce
  const isInternalChannel = (name: string) => {
    const n = (name ?? "").trim().toLowerCase();
    // "whatsapp" sengaja DIPERTAHANKAN supaya folder campaign LAMA (yang channel-nya
    // terlanjur bernama "Story WhatsApp" di DB) tetap kebaca di Posting Internal.
    return n.includes("whatsapp") || n.includes("mentahan") || n.includes("story toko") || n.includes("commerce");
  };
  for (const f of folders) {
    const chs = (f as DriveFolder & { channels?: ChannelState[] | null }).channels;
    if (!Array.isArray(chs)) continue;
    for (const c of chs) {
      if (c.state === "selesai" && c.id && isInternalChannel(c.name)) {
        targets.push({ channelId: c.id, label: `${c.name} - ${f.name}`, posted: ((c.postings as any)?.internal ?? []) as string[] });
      }
    }
  }
  const totalFolders = targets.length;
  const postedFolders = targets.filter((t) => t.posted.length > 0).length;

  const chosenFolders = targets.filter((t) => selFolders[t.channelId]);
  const chosenGroups = groups.filter((g) => selGroups[g.id]);
  const toSend = chosenFolders.reduce((n, t) => n + chosenGroups.filter((g) => !t.posted.includes(g.id)).length, 0);
  const toCancel = chosenFolders.reduce((n, t) => n + chosenGroups.filter((g) => t.posted.includes(g.id)).length, 0);

  const kirim = () => {
    for (const t of chosenFolders) for (const g of chosenGroups) if (!t.posted.includes(g.id)) onToggle(t.channelId, g.id, true, "internal");
    setSelFolders({}); setSelGroups({});
  };
  const batalkan = () => {
    for (const t of chosenFolders) for (const g of chosenGroups) if (t.posted.includes(g.id)) onToggle(t.channelId, g.id, false, "internal");
    setSelFolders({}); setSelGroups({});
  };
  const close = () => { setOpen(false); setSelFolders({}); setSelGroups({}); };
  const allGroupsChosen = groups.length > 0 && groups.every((g) => selGroups[g.id]);
  const toggleAllGroups = () => {
    if (allGroupsChosen) { setSelGroups({}); return; }
    const m: Record<string, boolean> = {}; for (const g of groups) m[g.id] = true; setSelGroups(m);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-[32px] cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20"
      >
        Posting Internal ({postedFolders}/{totalFolders})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <PopoutShell title="Posting Internal" onClose={close}>
          {targets.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400 dark:text-slate-500">Belum ada folder channel yang <b>Selesai dicek</b> (ACC) di campaign mana pun.</div>
          ) : (
            <div className="grid max-h-[75vh] grid-cols-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-slate-800 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {/* 1 · Folder */}
              <div className="p-3 sm:p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">1 · Pilih folder (ACC)</p>
                <div className="max-h-72 space-y-0.5 overflow-y-auto">
                  {targets.map((t) => (
                    <label key={t.channelId} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                      <input type="checkbox" className="h-4 w-4 flex-shrink-0 accent-indigo-600" disabled={!canEdit} checked={!!selFolders[t.channelId]} onChange={(e) => setSelFolders((s) => ({ ...s, [t.channelId]: e.target.checked }))} />
                      <span className="truncate">{t.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              {/* 2 · Grup tujuan */}
              <div className="p-3 sm:p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">2 · Pilih grup tujuan</p>
                {groups.length === 0 ? (
                  <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">Belum ada grup. Kelola lewat tombol &quot;Kelola Grup&quot; di header.</p>
                ) : (
                  <div className="max-h-72 space-y-0.5 overflow-y-auto">
                    <button type="button" onClick={toggleAllGroups} className="mb-1 w-full rounded-lg border-b border-slate-100 px-2 py-2 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-500/10">
                      {allGroupsChosen ? "Hapus semua" : "Pilih semua"}
                    </button>
                    {groups.map((g) => {
                      const chosen = targets.filter((t) => selFolders[t.channelId]);
                      const postedIn = chosen.filter((t) => t.posted.includes(g.id));
                      const fullyPosted = chosen.length > 0 && postedIn.length === chosen.length;
                      if (fullyPosted) {
                        return (
                          <div key={g.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs text-slate-700 dark:text-slate-200">
                            <span className="flex min-w-0 items-center gap-2">
                              <span aria-hidden="true" className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-200">
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                              </span>
                              <span className="truncate">{g.name}</span>
                            </span>
                            {canEdit && (
                              <button type="button" title="Batalkan" aria-label="Batalkan"
                                onClick={() => {
                                  for (const t of chosen) if (t.posted.includes(g.id)) onToggle(t.channelId, g.id, false, "internal");
                                  setSelGroups((s) => ({ ...s, [g.id]: false }));
                                }}
                                className="flex-shrink-0 text-sm leading-none text-slate-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-300">✕</button>
                            )}
                          </div>
                        );
                      }
                      return (
                        <label key={g.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                          <input type="checkbox" className="h-4 w-4 flex-shrink-0 accent-indigo-600" disabled={!canEdit} checked={!!selGroups[g.id]} onChange={(e) => setSelGroups((s) => ({ ...s, [g.id]: e.target.checked }))} />
                          <span className="truncate">{g.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              {/* 3 · Kirim */}
              <div className="p-3 sm:p-4">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">3 · Cara kirim</p>
                {canEdit ? (
                  <div className="space-y-2">
                    <button type="button" onClick={kirim} disabled={toSend === 0}
                      className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-40">
                      Kirim manual{toSend > 0 ? ` (${toSend})` : ""}
                    </button>
                    {toCancel > 0 && (
                      <button type="button" onClick={batalkan}
                        className="w-full rounded-lg border border-rose-200 py-2.5 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10">
                        Batalkan ({toCancel})
                      </button>
                    )}
                    <button type="button" disabled title="Segera hadir" className="w-full cursor-not-allowed rounded-lg bg-slate-100 py-2.5 text-sm font-semibold text-slate-400 dark:bg-slate-800 dark:text-slate-500">Otomatis</button>
                    <p className="text-center text-[10px] text-slate-400 dark:text-slate-500">Pilih folder + grup (boleh banyak), lalu Kirim.</p>
                  </div>
                ) : (
                  <p className="px-1 py-2 text-xs text-slate-400 dark:text-slate-500">Tidak punya akses edit.</p>
                )}
              </div>
            </div>
          )}
        </PopoutShell>
      )}
    </>
  );
}

function PostingGroupsModal({ divisionId, groups, canManage, onClose, onChanged }: {
  divisionId: string;
  groups: { id: string; name: string }[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }),
      });
      const j = await r.json();
      if (j.success) { setName(""); onChanged(); } else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  const saveEdit = async (id: string) => {
    const n = editName.trim();
    if (!n) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }),
    });
    const j = await r.json();
    if (j.success) { setEditId(null); onChanged(); } else toast.error(j.message ?? "Gagal");
  };
  const del = async (id: string, nm: string) => {
    if (!confirm(`Hapus grup "${nm}"? Semua catatan posting ke grup ini ikut terhapus.`)) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) onChanged(); else toast.error(j.message ?? "Gagal");
  };

  return (
    <ModalShell title="Posting Internal — Kelola Grup" onClose={onClose}>
      <div className="space-y-4">
        {canManage && (
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") create(); }}
              placeholder="Nama grup baru…" maxLength={60}
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
            <button onClick={create} disabled={busy} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">Tambah</button>
          </div>
        )}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Daftar Grup ({groups.length})</p>
          {groups.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500">Belum ada grup.</p>
          ) : (
            <ul className="space-y-1.5">
              {groups.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                  {editId === g.id ? (
                    <>
                      <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveEdit(g.id); }}
                        maxLength={60} className="flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-sm outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                      <button onClick={() => saveEdit(g.id)} className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Simpan</button>
                      <button onClick={() => setEditId(null)} className="text-xs text-slate-400 hover:underline dark:text-slate-500">Batal</button>
                    </>
                  ) : (
                    <>
                      <span className="truncate text-sm text-slate-700 dark:text-slate-200">{g.name}</span>
                      {canManage && (
                        <div className="flex flex-shrink-0 items-center gap-2">
                          <button onClick={() => { setEditId(g.id); setEditName(g.name); }} className="text-xs text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300">Edit</button>
                          <button onClick={() => del(g.id, g.name)} className="text-xs text-rose-600 hover:underline dark:text-rose-300">Hapus</button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

function ColInfo({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Cara pakai kolom posting" title="Cara pakai kolom posting" className="flex-shrink-0 text-slate-400 transition-colors hover:text-indigo-600 dark:text-slate-500 dark:hover:text-indigo-300">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
    </button>
  );
}

function DivisionTable({ folders, files, loading, canEdit, canManage, groups, fbAccounts, ecomAccounts, threadsAccounts, showPosting, divisionId, webAccount, onOpenFolder, onOpenFile, onInfo, onColumnInfo, onToggleChecklist, onTogglePosting, onAcc, onDeleteFile, onRenameFolder, onDeleteFolder, onLinkFolder, onOpenLaptop, onDownloadPhotos }: {
  folders: DriveFolder[];
  files: DriveFile[];
  loading: boolean;
  canEdit: boolean;
  canManage: boolean;
  groups: { id: string; name: string }[];
  fbAccounts: { id: string; name: string; brand: string | null }[];
  ecomAccounts: { id: string; name: string; brand: string | null }[];
  threadsAccounts: { id: string; name: string; brand: string | null }[];
  showPosting: boolean;
  divisionId: string;
  webAccount: DriveAwarenessAccount | null;
  onOpenFolder: (f: DriveFolder) => void;
  onOpenFile: (f: DriveFile) => void;
  onInfo: (f: DriveFolder) => void;
  onColumnInfo: (kind: string, label: string) => void;
  onToggleChecklist: (f: DriveFolder, done: boolean) => void;
  onTogglePosting: (folderId: string, group: string, sent: boolean, kind: string) => void;
  onAcc: (id: string, approve: boolean) => void;
  onDeleteFile: (f: DriveFile) => void;
  onRenameFolder: (f: DriveFolder) => void;
  onDeleteFolder: (f: DriveFolder) => void;
  onLinkFolder: (f: DriveFolder) => void;
  onOpenLaptop: (f: DriveFolder) => void;
  onDownloadPhotos: (files: DriveFile[]) => void;
}) {
  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);
  const [selectedPhotos, setSelectedPhotos] = useState<Record<string, boolean>>({});
  if (loading) return <DriveSkeleton mode="list" />;
  if (folders.length === 0 && files.length === 0) return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-14">
      <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-100 to-violet-100 dark:from-indigo-500/15 dark:to-violet-500/15">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-500 dark:text-indigo-300" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
      </div>
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Masih kosong</p>
      {canEdit && <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">Buat folder, atau tarik / upload file ke sini.</p>}
    </div>
  );
  const campaignFolders = folders.filter((cf) => Array.isArray((cf as DriveFolder & { channels?: ChannelState[] | null }).channels));
  const campaignCount = campaignFolders.length;
  const firstCampaignId = campaignFolders[0]?.id;
  const photoFiles = files.filter((f) => f.kind !== "note" && (f.mime_type ?? "").startsWith("image/"));
  const selectedPhotoCount = photoFiles.filter((f) => selectedPhotos[f.id]).length;

  // Tombol aksi posting (dipakai desktop & kartu HP, sama perilaku & logic)
  const campaignActions = (f: DriveFolder, chs: ChannelState[], rawat: string[]) => {
    const fbItems: PostItem[] = fbAccounts.map((a) => ({ id: a.id, name: a.name, sub: a.brand ?? undefined }));
    const fbItemsWarn: PostItem[] = fbAccounts.map((a) => ({ id: a.id, name: a.name, sub: a.brand ?? undefined, warn: !rawat.includes(a.id), warnTitle: "Akun ini belum di Rawat Akun" }));
    const ecomItems: PostItem[] = ecomAccounts.map((a) => ({ id: a.id, name: a.name }));
    const sosmedItems: PostItem[] = [
      ...threadsAccounts.map((a) => ({ id: a.id, name: a.name })),
      { id: "x", name: "X" },
      { id: "web", name: webAccount ? `web - ${webAccount.name}` : "Web" },
    ];
    return { fbItems, fbItemsWarn, ecomItems, sosmedItems };
  };
  return (
    <>
      {photoFiles.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <input type="checkbox"
              className="h-4 w-4 accent-indigo-600"
              checked={selectedPhotoCount === photoFiles.length && photoFiles.length > 0}
              onChange={(e) => {
                setSelectedPhotos((prev) => {
                  const next = { ...prev };
                  for (const f of photoFiles) next[f.id] = e.target.checked;
                  return next;
                });
              }} />
            Pilih semua foto ({selectedPhotoCount}/{photoFiles.length})
          </label>
          <button type="button" disabled={selectedPhotoCount === 0}
            onClick={() => onDownloadPhotos(photoFiles.filter((f) => selectedPhotos[f.id]))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            Unduh foto ({selectedPhotoCount})
          </button>
        </div>
      )}

      {/* ─── Tampilan HP: kartu per baris ─────────────────────────────────── */}
      <div className="space-y-2 sm:hidden">
        {showPosting && campaignFolders.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-500 dark:text-indigo-300">Semua campaign</p>
              <p className="truncate text-xs font-semibold text-indigo-700 dark:text-indigo-200">Posting Internal</p>
            </div>
            <PostingInternalUnified folders={folders} groups={groups} canEdit={canEdit} onToggle={onTogglePosting} />
          </div>
        )}
        {folders.map((f) => {
          const row = f as DriveFolder & { channels?: ChannelState[] | null; checklist_done?: boolean; state?: string; postings?: string[] };
          const isCampaign = Array.isArray(row.channels);
          const st = row.state ?? "belum";
          const l = workLabel(st);
          const chs = row.channels ?? [];
          const rawat = ((row as any).rawat ?? []) as string[];
          const acts = isCampaign ? campaignActions(f, chs, rawat) : null;
          return (
            <div key={`fm-${f.id}`} className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-2.5">
                <button onClick={() => onOpenFolder(f)} className="group/mr flex min-w-0 flex-1 items-start gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-violet-50/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 dark:hover:bg-violet-500/10">
                  <span aria-hidden="true" className="mt-0.5 grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800 group-hover/mr:text-violet-700 dark:text-slate-100 dark:group-hover/mr:text-violet-300">{f.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{fmtTanggal(f.created_at)}</p>
                    {f.linked_laptop_label && (
                      <p className="mt-0.5 break-words text-[11px] text-slate-400 dark:text-slate-500">Sumber Stok : {f.linked_laptop_label}</p>
                    )}
                  </div>
                </button>
                <button onClick={() => onInfo(f)} aria-label="Info / video" title="Info / video" className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-500/10 dark:hover:text-violet-300">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                </button>
                <RowMenu
                  open={openRowMenu === f.id}
                  onToggle={(next) => setOpenRowMenu(next ? f.id : null)}
                  items={[
                    ...(isCampaign && canEdit ? [{ label: f.linked_laptop_id ? "Ubah Barang Terhubung" : "Hubungkan ke Barang", onClick: () => onLinkFolder(f) }] : []),
                    ...(canEdit ? [
                      { label: "Ganti nama", onClick: () => onRenameFolder(f) },
                      { label: "Hapus", danger: true, onClick: () => onDeleteFolder(f) },
                    ] : []),
                  ]} />
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2 pl-1">
                {isCampaign ? (
                  <ChannelStatusDropdown channels={chs} />
                ) : (
                  <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${l.cls}`}>
                    <StateIcon state={st} />
                    {l.text}
                  </span>
                )}
                {!isCampaign && canEdit && (
                  <label className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${st === "belum" ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500" : "cursor-pointer border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"}`} title={st === "belum" ? "Belum ada isi — belum bisa ditandai selesai" : "Tandai selesai (ACC)"}>
                    <input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={st === "belum"} checked={!!row.checklist_done} onChange={(e) => onToggleChecklist(f, e.target.checked)} />
                    Selesai
                  </label>
                )}
              </div>

              {showPosting && isCampaign && acts && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 pl-1 dark:border-slate-800">
                  <RawatPopout folderId={f.id} accounts={acts.fbItems} rawat={rawat} canEdit={canEdit} onToggle={onTogglePosting} title={`Rawat Akun — ${f.name}`} />
                  <PostingPopout channels={chs} items={acts.fbItemsWarn} kind="fb" label="Posting FB" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting FB — ${f.name}`} />
                  <PostingPopout channels={chs} items={acts.ecomItems} kind="ecom" label="Posting Ecom" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Ecommerce — ${f.name}`} />
                  <PostingPopout channels={chs} items={acts.sosmedItems} kind="sosmed" label="Posting Sosmed" allowAll canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Sosmed — ${f.name}`} divisionId={divisionId} campaignFolderId={f.id} />
                </div>
              )}
            </div>
          );
        })}
        {files.map((f) => {
          const af = f as DriveFile & { approval_status?: string | null; approved_by_name?: string | null };
          const isNote = f.kind === "note";
          const isPhoto = !isNote && (f.mime_type ?? "").startsWith("image/");
          const approved = af.approval_status === "approved";
          return (
            <div key={`xm-${f.id}`} className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-2.5">
                {isPhoto && (
                  <input type="checkbox" className="mt-2.5 h-4 w-4 flex-shrink-0 accent-indigo-600" title="Pilih foto"
                    checked={!!selectedPhotos[f.id]}
                    onChange={(e) => setSelectedPhotos((s) => ({ ...s, [f.id]: e.target.checked }))} />
                )}
                <button onClick={() => onOpenFile(f)} className="flex min-w-0 flex-1 items-start gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-indigo-50/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:hover:bg-indigo-500/10">
                  <span aria-hidden="true" className={`mt-0.5 grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl ${isNote ? "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300"}`}>
                    {isNote ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
                    ) : <FileIcon mime={f.mime_type} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{f.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{fmtTanggal(f.created_at)}</p>
                  </div>
                </button>
                {canEdit && (
                  <button onClick={() => onDeleteFile(f)} aria-label="Hapus" title="Hapus" className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg>
                  </button>
                )}
              </div>
              <div className="mt-2 pl-1">
                {isNote ? (
                  <span className="text-xs text-slate-400 dark:text-slate-500">Catatan</span>
                ) : approved ? (
                  <span title={`Sudah di ACC oleh ${af.approved_by_name ?? "-"}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                    ACC: {af.approved_by_name ?? "-"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2h14M5 22h14M7 2v5l5 5 5-5V2M7 22v-5l5-5 5 5v5" /></svg>
                    Pending
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ─── Tampilan desktop: tabel ──────────────────────────────────────── */}
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:block">
        <table className="w-full min-w-[1120px] border-collapse text-sm [&_td]:border-r [&_td]:border-slate-100 [&_th]:border-r [&_th]:border-slate-100 [&_tr>*:last-child]:border-r-0 dark:[&_td]:border-slate-800 dark:[&_th]:border-slate-800">
          <thead>
            <tr className="border-b-2 border-slate-200/70 bg-slate-50/80 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:border-slate-700/60 dark:bg-slate-800/60 dark:text-slate-400">
              <th className="rounded-tl-2xl px-4 py-3 whitespace-nowrap">Tanggal</th>
              <th className="sticky left-0 z-10 bg-slate-50/80 px-4 py-3 dark:bg-slate-800/60">Nama Folder</th>
              <th className="w-14 px-4 py-3 text-center">Info</th>
              <th className="px-4 py-3">Status</th>
              {showPosting && (<>
                <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Internal <ColInfo onClick={() => onColumnInfo("internal", "Posting Internal")} /></span></th>
                <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Rawat Akun <ColInfo onClick={() => onColumnInfo("rawat", "Rawat Akun")} /></span></th>
                <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting FB <ColInfo onClick={() => onColumnInfo("fb", "Posting FB")} /></span></th>
                <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Ecommerce <ColInfo onClick={() => onColumnInfo("ecom", "Posting Ecommerce")} /></span></th>
                <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Sosmed <ColInfo onClick={() => onColumnInfo("sosmed", "Posting Sosmed")} /></span></th>
              </>)}
              <th className="rounded-tr-2xl px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {folders.map((f) => {
              const row = f as DriveFolder & { channels?: ChannelState[] | null; checklist_done?: boolean; state?: string; postings?: string[] };
              const isCampaign = Array.isArray(row.channels);
              const st = row.state ?? "belum";
              const l = workLabel(st);
              const chs = row.channels ?? [];
              const rawat = ((row as any).rawat ?? []) as string[];
              const acts = isCampaign ? campaignActions(f, chs, rawat) : null;
              return (
                <tr key={`f-${f.id}`} className="align-middle transition-colors even:bg-slate-50/50 hover:bg-indigo-50/50 dark:even:bg-slate-900/40 dark:hover:bg-indigo-500/5">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500 dark:text-slate-400">{fmtTanggal(f.created_at)}</td>
                  <td className="sticky left-0 z-[1] min-w-[300px] bg-white px-4 py-3 dark:bg-slate-900">
                    <button onClick={() => onOpenFolder(f)} className="group/row block w-full text-left">
                      <span className="flex items-center gap-2 font-semibold text-slate-800 transition-colors group-hover/row:text-violet-700 dark:text-slate-100 dark:group-hover/row:text-violet-300">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 text-violet-500 dark:text-violet-300" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                        <span>{f.name}</span>
                      </span>
                      {f.linked_laptop_label && (
                        <span className="mt-0.5 block break-words pl-6 text-[11px] text-slate-400 dark:text-slate-500">Sumber Stok : {f.linked_laptop_label}</span>
                      )}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button onClick={() => onInfo(f)} title="Info / video" aria-label="Info / video" className="inline-grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-500/10 dark:hover:text-violet-300">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {isCampaign ? (
                      <ChannelStatusDropdown channels={chs} />
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${l.cls}`}>
                        <StateIcon state={st} />
                        {l.text}
                      </span>
                    )}
                  </td>
                  {showPosting && (<>
                    {isCampaign && acts ? (
                      f.id === firstCampaignId ? (
                        <td rowSpan={campaignCount} className="border-l-2 border-indigo-300 bg-indigo-50/20 px-4 py-3 text-center align-middle dark:border-indigo-500/30 dark:bg-indigo-500/5">
                          <PostingInternalUnified folders={folders} groups={groups} canEdit={canEdit} onToggle={onTogglePosting} />
                        </td>
                      ) : null
                    ) : (
                      <td className="px-4 py-3"><span className="text-[11px] text-slate-300 dark:text-slate-600">—</span></td>
                    )}
                    <td className="px-4 py-3">
                      {isCampaign && acts ? (
                        <RawatPopout folderId={f.id} accounts={acts.fbItems} rawat={rawat} canEdit={canEdit} onToggle={onTogglePosting} title={`Rawat Akun — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign && acts ? (
                        <PostingPopout channels={chs} items={acts.fbItemsWarn} kind="fb" label="Posting" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting FB — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign && acts ? (
                        <PostingPopout channels={chs} items={acts.ecomItems} kind="ecom" label="Posting" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Ecommerce — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign && acts ? (
                        <PostingPopout channels={chs} items={acts.sosmedItems} kind="sosmed" label="Posting" allowAll canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Sosmed — ${f.name}`} divisionId={divisionId} campaignFolderId={f.id} />
                      ) : (<span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>)}
                    </td>
                  </>)}
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {!isCampaign && canEdit && (
                        <label className={`inline-flex select-none items-center gap-1 text-[11px] ${st === "belum" ? "cursor-not-allowed text-slate-300 dark:text-slate-600" : "cursor-pointer text-slate-500 dark:text-slate-300"}`} title={st === "belum" ? "Belum ada isi — belum bisa ditandai selesai" : "Tandai selesai (ACC)"}>
                          <input type="checkbox" className="h-4 w-4 accent-emerald-600" disabled={st === "belum"} checked={!!row.checklist_done} onChange={(e) => onToggleChecklist(f, e.target.checked)} />
                          Selesai
                        </label>
                      )}
                      <RowMenu
                        open={openRowMenu === f.id}
                        onToggle={(next) => setOpenRowMenu(next ? f.id : null)}
                        items={[
                          ...(isCampaign && canEdit ? [{ label: f.linked_laptop_id ? "Ubah Barang Terhubung" : "Hubungkan ke Barang", onClick: () => onLinkFolder(f) }] : []),
                          ...(canEdit ? [
                            { label: "Ganti nama", onClick: () => onRenameFolder(f) },
                            { label: "Hapus", danger: true, onClick: () => onDeleteFolder(f) },
                          ] : []),
                        ]} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {files.map((f) => {
              const af = f as DriveFile & { approval_status?: string | null; approved_by_name?: string | null };
              const isNote = f.kind === "note";
              const isPhoto = !isNote && (f.mime_type ?? "").startsWith("image/");
              const approved = af.approval_status === "approved";
              return (
                <tr key={`x-${f.id}`} className="align-middle transition-colors even:bg-slate-50/50 hover:bg-indigo-50/50 dark:even:bg-slate-900/40 dark:hover:bg-indigo-500/5">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500 dark:text-slate-400">{fmtTanggal(f.created_at)}</td>
                  <td className="sticky left-0 z-[1] bg-white px-4 py-3 dark:bg-slate-900">
                    <div className="flex items-center gap-2">
                      {isPhoto && (
                        <input type="checkbox" className="h-4 w-4 flex-shrink-0 accent-indigo-600" title="Pilih foto"
                          checked={!!selectedPhotos[f.id]}
                          onChange={(e) => setSelectedPhotos((s) => ({ ...s, [f.id]: e.target.checked }))} />
                      )}
                      <button onClick={() => onOpenFile(f)} className="flex items-center gap-2 text-left font-medium text-slate-800 transition-colors hover:text-indigo-700 dark:text-slate-100 dark:hover:text-indigo-300">
                        <span className="flex-shrink-0" aria-hidden="true">
                          {isNote ? (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-amber-500 dark:text-amber-300"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
                          ) : <FileIcon mime={f.mime_type} />}
                        </span>
                        <span className="truncate">{f.name}</span>
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-slate-300 dark:text-slate-600">—</td>
                  <td className="px-4 py-3">
                    {isNote ? (
                      <span className="text-xs text-slate-400 dark:text-slate-500">Catatan</span>
                    ) : approved ? (
                      <span title={`Sudah di ACC oleh ${af.approved_by_name ?? "-"}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                        ACC: {af.approved_by_name ?? "-"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2h14M5 22h14M7 2v5l5 5 5-5V2M7 22v-5l5-5 5 5v5" /></svg>
                        Pending
                      </span>
                    )}
                  </td>
                  {showPosting && (<>
                    <td className="px-4 py-3 text-[11px] text-slate-300 dark:text-slate-600">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300 dark:text-slate-600">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300 dark:text-slate-600">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300 dark:text-slate-600">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300 dark:text-slate-600">—</td>
                  </>)}
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {canEdit && (
                        <button onClick={() => onDeleteFile(f)} aria-label="Hapus" title="Hapus" className="inline-grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Preview file di dalam POS (foto / video / PDF) — tanpa pindah ke tab Supabase ──
function FilePreviewModal({ name, url, mime, onDownload, onClose }: {
  name: string; url: string; mime: string | null; onDownload: () => void; onClose: () => void;
}) {
  const m = (mime ?? "").toLowerCase();
  const isImage = m.startsWith("image/");
  const isVideo = m.startsWith("video/");
  const isPdf = m === "application/pdf";
  const [failed, setFailed] = useState(false);

  // Tutup pakai tombol Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col" onClick={onClose}>
      {/* Header: nama file + Unduh + Tutup */}
      <div onClick={stop} className="flex items-center gap-2 px-3 sm:px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 text-white">
        <p className="flex-1 min-w-0 text-sm font-semibold truncate">{name}</p>
        <button type="button" onClick={onDownload} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-medium transition">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
          Unduh
        </button>
        <button type="button" onClick={onClose} aria-label="Tutup" className="p-2 rounded-lg hover:bg-white/10 transition">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      </div>

      {/* Isi preview */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
        {failed || !(isImage || isVideo || isPdf) ? (
          <div onClick={stop} className="text-center text-white/80 text-sm space-y-3">
            <p>File ini tidak bisa ditampilkan di browser.</p>
            <button type="button" onClick={onDownload} className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700">Unduh file</button>
          </div>
        ) : isImage ? (
          <img src={url} alt={name} onClick={stop} onError={() => setFailed(true)}
            className="max-w-full max-h-full object-contain rounded-lg select-none" />
        ) : isVideo ? (
                  <video src={url} controls autoPlay playsInline preload="metadata" onClick={stop} onError={(e) => { console.error("[Drive] video gagal diputar:", e.currentTarget.error?.code, e.currentTarget.error?.message, url); setFailed(true); }}
            className="max-w-full max-h-full rounded-lg bg-black" />
        ) : (
          <iframe src={url} title={name} className="w-full h-full max-w-5xl bg-white rounded-lg" />
        )}
      </div>
    </div>
  );
}

// ── Menu per item: bottom sheet di HP, dropdown di desktop ───────────────────
function ItemMenu({ open, onToggle, items }: {
  open: boolean; onToggle: () => void;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onToggle(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onToggle]);
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu item"
        className="absolute top-2 right-2 grid h-9 w-9 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 active:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
      </button>

      {open && (
        <>
          {/* HP: bottom sheet overlay */}
          <div className="fixed inset-0 z-[55] bg-slate-900/60 backdrop-blur-sm sm:hidden sd-anim-fade-in" onClick={onToggle} aria-hidden="true" />
          <div
            role="menu"
            className="fixed inset-x-0 bottom-0 z-[60] rounded-t-3xl bg-white shadow-2xl pb-[calc(0.5rem+env(safe-area-inset-bottom))] dark:bg-slate-900 sm:hidden sd-anim-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pt-2 pb-1 flex items-center justify-center">
              <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
            <div className="py-1.5">
              {items.map((it, i) => (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  onClick={() => { onToggle(); it.onClick(); }}
                  className={`w-full text-left px-5 py-3.5 text-[15px] font-medium transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/10"}`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop: dropdown kecil di kanan atas kartu */}
          <div className="fixed inset-0 z-10 hidden sm:block" onClick={onToggle} aria-hidden="true" />
          <div
            role="menu"
            className="absolute top-11 right-2 z-20 hidden w-52 overflow-hidden rounded-xl border border-slate-200/80 bg-white py-1.5 shadow-xl shadow-slate-200/50 dark:border-slate-800 dark:bg-slate-900 sm:block sd-anim-pop-in"
          >
            {items.map((it, i) => (
              <button
                key={i}
                type="button"
                role="menuitem"
                onClick={() => { onToggle(); it.onClick(); }}
                className={`w-full text-left px-3.5 py-2 text-sm transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/10"}`}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// ── Skeleton loader buat isi Drive Pribadi ───────────────────────────────────
function DriveSkeleton({ mode }: { mode: "grid" | "list" }) {
  if (mode === "list") {
    return (
      <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-3 sm:px-4">
            <div className="h-10 w-10 flex-shrink-0 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-2/5 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-2.5 w-1/5 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-5 p-3 sm:p-4" aria-hidden="true">
      <div>
        <div className="mb-3 h-4 w-20 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-200/70 p-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 flex-shrink-0 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-3 h-4 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-200/70 dark:border-slate-800">
              <div className="border-b border-slate-100 p-2.5 dark:border-slate-800">
                <div className="h-3 w-full animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="aspect-[4/3] animate-pulse bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Bottom sheet reusable (dipakai FAB HP) ───────────────────────────────────
function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[55] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sd-anim-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-h-[85vh] overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sd-anim-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pt-2 pb-1">
          <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 pb-2 pt-1">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto overscroll-contain pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>
  );
}

// ── Modal shell (bottom sheet di HP, dialog tengah di desktop) ───────────────
function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  // Escape untuk menutup
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4 sd-anim-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full bg-white shadow-2xl rounded-t-3xl sm:rounded-2xl sm:max-w-md sm:rounded-t-2xl dark:bg-slate-900 max-h-[90vh] flex flex-col sd-anim-slide-up sm:sd-anim-pop-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Handle grip khas bottom sheet (hanya tampil di HP) */}
        <div className="pt-2 pb-1 flex items-center justify-center sm:hidden">
          <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5">
          {children}
        </div>
      </div>
    </div>
  );
}

// ── Prompt (New Folder / Rename) ──────────────────────────────────────────────
function PromptModal({ title, label, value, onSubmit, onClose }: {
  title: string; label: string; value: string; onSubmit: (v: string) => void; onClose: () => void;
}) {
  const [v, setV] = useState(value);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (v.trim().length < 1) { toast.error("Tidak boleh kosong"); return; }
    onSubmit(v.trim()); onClose();
  };
  return (
    <ModalShell title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">{label}</label>
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} maxLength={120}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm">Simpan</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── PIN (set / verify) ────────────────────────────────────────────────────────
function PinModal({ folderId, mode, name, onClose, onDone }: {
  folderId: string; mode: "set" | "verify"; name: string; onClose: () => void; onDone: () => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) { toast.error("PIN 4–8 digit angka"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/folders/${folderId}/pin`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, pin }),
      });
      const j = await r.json();
      if (j.success) { toast.success(mode === "set" ? "Folder dikunci" : "Terbuka"); onDone(); }
      else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  return (
    <ModalShell title={mode === "set" ? `Kunci "${name}"` : `PIN untuk "${name}"`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">PIN (4–8 digit)</label>
          <input autoFocus type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, ""))} maxLength={8}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-lg tracking-[0.3em] text-center" />
          {mode === "set" && <p className="text-[11px] text-slate-400 mt-1.5">Mengunci folder akan otomatis mematikan status Publik.</p>}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : (mode === "set" ? "Kunci" : "Buka")}</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Share (tambah orang + salin link) ─────────────────────────────────────────
function ShareModal({ item, onClose }: { item: { type: "folder" | "file"; id: string; name: string }; onClose: () => void }) {
  const [shares, setShares] = useState<{ id: string; shared_with_user_id: string; permission: string; user_name: string }[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string }[]>([]);
  const [perm, setPerm] = useState<"view" | "edit">("view");

  const loadShares = useCallback(async () => {
    const r = await fetch(`/api/drive/shares?resourceType=${item.type}&resourceId=${item.id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.success) setShares(j.shares ?? []);
  }, [item]);
  useEffect(() => { loadShares(); }, [loadShares]);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!q.trim()) { setResults([]); return; }
      const r = await fetch(`/api/drive/users?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setResults(j.users ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const addPerson = async (userId: string) => {
    const r = await fetch("/api/drive/shares", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: item.type, resourceId: item.id, userId, permission: perm }),
    });
    const j = await r.json();
    if (j.success) { toast.success("Ditambahkan"); setQ(""); setResults([]); loadShares(); } else toast.error(j.message ?? "Gagal");
  };
  const removeShare = async (id: string) => {
    const r = await fetch(`/api/drive/shares/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) loadShares(); else toast.error(j.message ?? "Gagal");
  };
  const copyLink = async () => {
    const r = await fetch("/api/drive/share-links", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: item.type, resourceId: item.id, permission: perm }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal"); return; }
    const url = `${window.location.origin}${j.path}`;
    try { await navigator.clipboard.writeText(url); toast.success("Link disalin"); } catch { toast.success("Link: " + url); }
  };

  return (
    <ModalShell title={`Bagikan "${item.name}"`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <select value={perm} onChange={(e) => setPerm(e.target.value as "view" | "edit")} className="px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none">
            <option value="view">Boleh lihat</option>
            <option value="edit">Boleh edit</option>
          </select>
          <button onClick={copyLink} className="flex-1 px-3 py-2 text-sm font-semibold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200">Salin link</button>
        </div>

        <div className="relative">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama karyawan…"
            className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
          {results.length > 0 && (
            <div className="absolute z-10 mt-1 w-full bg-white border border-slate-100 rounded-lg shadow-lg max-h-48 overflow-auto">
              {results.map((u) => (
                <button key={u.id} onClick={() => addPerson(u.id)} className="w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 text-slate-700">{u.name}</button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Punya akses ({shares.length})</p>
          {shares.length === 0 ? (
            <p className="text-xs text-slate-400">Belum dibagikan ke siapa pun.</p>
          ) : (
            <ul className="space-y-1.5">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                  <span className="text-sm text-slate-700">{s.user_name} <span className="text-[10px] uppercase font-semibold text-slate-400 ml-1">{s.permission}</span></span>
                  <button onClick={() => removeShare(s.id)} className="text-xs text-rose-600 hover:underline">Hapus</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

// ── Atur Kuota (admin) ────────────────────────────────────────────────────────
function QuotaModal({ userId, name, currentGb, onClose, onSaved }: {
  userId: string; name: string; currentGb: number; onClose: () => void; onSaved: () => void;
}) {
  const [gb, setGb] = useState(String(currentGb || 10));
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(gb);
    if (!Number.isFinite(n) || n <= 0 || n > 1024) { toast.error("Maks GB 1–1024"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/quota/${userId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxGb: n }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Kuota diperbarui"); onSaved(); } else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  return (
    <ModalShell title={`Kuota — ${name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Maksimal (GB)</label>
          <input autoFocus type="number" min={1} max={1024} value={gb} onChange={(e) => setGb(e.target.value)}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Info Divisi/Folder: popup video YouTube (embed) + edit link (canManage) ───
function InfoYoutubeModal({ title, url, note, canManage, onSave, onClose }: {
  title: string; url: string | null; note: string | null; canManage: boolean;
  onSave: (d: { url: string | null; note: string | null }) => Promise<void>; onClose: () => void;
}) {
  const [val, setVal] = useState(url ?? "");
  const [noteVal, setNoteVal] = useState(note ?? "");
  const [busy, setBusy] = useState(false);
  const embed = youtubeEmbedUrl(url);
  const save = async () => {
    setBusy(true);
    try { await onSave({ url: val.trim() ? val.trim() : null, note: noteVal.trim() ? noteVal : null }); onClose(); }
    catch { } finally { setBusy(false); }
  };
  return (
    <ModalShell title={title} onClose={onClose}>
      <div className="space-y-4">
        {embed ? (
          <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ paddingTop: "56.25%" }}>
            <iframe src={embed} title="YouTube" className="absolute inset-0 h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-slate-400 dark:text-slate-500">
            {url ? "Link bukan URL YouTube yang valid." : "Belum ada video info."}
          </p>
        )}

        {canManage ? (
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Catatan / Info</label>
            <textarea value={noteVal} onChange={(e) => setNoteVal(e.target.value)} rows={4}
              placeholder="Tulis info atau catatan tambahan di sini…"
              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
          </div>
        ) : note ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Catatan / Info</p>
            <p className="whitespace-pre-wrap rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">{note}</p>
          </div>
        ) : null}

        {canManage && (
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Link YouTube <span className="font-normal normal-case text-slate-400 dark:text-slate-500">(opsional)</span></label>
            <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="https://youtube.com/watch?v=…"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
            <button type="button" onClick={save} disabled={busy} className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

// ── Atur Akses Divisi (Kepala Divisi/Admin: "kasih akses siapa saja") ─────────
function DivisionAccessModal({ division, onClose }: {
  division: { id: string; name: string }; onClose: () => void;
}) {
  const [members, setMembers] = useState<{ id: string; user_id: string; user_name: string; permission: string }[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; role?: string }[]>([]);
  const [perm, setPerm] = useState<"view" | "edit">("view");

  const loadMembers = useCallback(async () => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access`, { cache: "no-store" });
    const j = await r.json();
    if (j.success) setMembers(j.members ?? []);
  }, [division.id]);
  useEffect(() => { loadMembers(); }, [loadMembers]);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!q.trim()) { setResults([]); return; }
      // includePkl=1 → bisa cari PKL (mis. PKL Marketing). Bisa cari by nama ATAU role.
      const r = await fetch(`/api/drive/users?q=${encodeURIComponent(q.trim())}&includePkl=1`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setResults(j.users ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const grant = async (userId: string, permission: "view" | "edit") => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, permission }),
    });
    const j = await r.json();
    return !!j.success;
  };
  const addPerson = async (userId: string) => {
    if (await grant(userId, perm)) { toast.success("Ditambahkan"); setQ(""); setResults([]); loadMembers(); }
    else toast.error("Gagal menambah akses");
  };
  const addAll = async () => {
    if (results.length === 0) return;
    let ok = 0;
    for (const u of results) if (await grant(u.id, perm)) ok++;
    toast.success(`${ok} akun ditambahkan`);
    setQ(""); setResults([]); loadMembers();
  };
  const changePerm = async (userId: string, next: "view" | "edit") => {
    if (await grant(userId, next)) loadMembers();
    else toast.error("Gagal ubah akses");
  };
  const removePerson = async (userId: string) => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access/${userId}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) loadMembers(); else toast.error(j.message ?? "Gagal");
  };

  return (
    <ModalShell title={`Atur Akses — Drive ${division.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <select value={perm} onChange={(e) => setPerm(e.target.value as "view" | "edit")} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            <option value="view">Boleh lihat</option>
            <option value="edit">Boleh edit</option>
          </select>
          <div className="relative flex-1">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / role (mis. pkl marketing)…"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
            {results.length > 0 && (
              <div className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-slate-100 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
                <button type="button" onClick={addAll}
                  className="sticky top-0 w-full border-b border-slate-100 bg-indigo-50/60 px-3 py-2 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-slate-800 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20">
                  + Tambah semua ({results.length}) sebagai {perm === "edit" ? "Edit" : "Lihat"}
                </button>
                {results.map((u) => (
                  <button key={u.id} type="button" onClick={() => addPerson(u.id)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-500/10">
                    <span className="truncate">{u.name}</span>
                    {u.role && <span className="flex-shrink-0 text-[9px] font-bold uppercase text-slate-400 dark:text-slate-500">{u.role.replace(/_/g, " ")}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Punya akses ({members.length})</p>
          {members.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500">Belum ada yang diberi akses. Kepala divisi &amp; admin otomatis bisa akses.</p>
          ) : (
            <ul className="space-y-1.5">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                  <span className="min-w-0 truncate text-sm text-slate-700 dark:text-slate-200">{m.user_name}
                    <span className="ml-1 text-[10px] font-semibold uppercase text-slate-400 dark:text-slate-500">{m.permission}</span>
                  </span>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <button
                      onClick={() => changePerm(m.user_id, m.permission === "edit" ? "view" : "edit")}
                      title={m.permission === "edit" ? "Jadikan Boleh lihat" : "Jadikan Boleh edit"}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">
                      {m.permission === "edit" ? "Jadikan Lihat" : "Jadikan Edit"}
                    </button>
                    <button onClick={() => removePerson(m.user_id)} className="text-xs text-rose-600 hover:underline dark:text-rose-300">Hapus</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

// ── Note (catatan teks / caption) — buat, edit, salin ─────────────────────────
function NoteModal({ mode, id, name, content, canEdit, onSave, onClose }: {
  mode: "create" | "edit"; id?: string; name: string; content: string; canEdit: boolean;
  onSave: (d: { mode: "create" | "edit"; id?: string; name: string; content: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [nm, setNm] = useState(name);
  const [body, setBody] = useState(content);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!nm.trim()) { toast.error("Judul wajib diisi"); return; }
    setBusy(true);
    try { await onSave({ mode, id, name: nm.trim(), content: body }); onClose(); }
    catch { /* toast di handler */ } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(body); toast.success("Caption disalin"); }
    catch { toast.error("Gagal menyalin"); }
  };
  return (
    <ModalShell title={mode === "create" ? "Catatan Baru" : (canEdit ? "Edit Catatan" : nm)} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Judul</label>
          <input value={nm} onChange={(e) => setNm(e.target.value)} readOnly={!canEdit} maxLength={120}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none read-only:bg-slate-50 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:read-only:bg-slate-800 dark:placeholder:text-slate-500" />
        </div>
        <div>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Isi (caption)</label>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} readOnly={!canEdit} rows={8}
            placeholder="Tulis caption di sini…"
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none read-only:bg-slate-50 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:read-only:bg-slate-800 dark:placeholder:text-slate-500" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={copy} className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Salin</button>
          {canEdit ? (
            <button type="button" onClick={save} disabled={busy} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
          ) : (
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Tutup</button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}


// ── Pipeline: daftar item memanjang ke samping + rantai checklist/aksi ─────────
function DivisionPipeline({ items, loading, canEdit, statuses, options, accounts, onOpen, onSet }: {
  items: { type: "folder" | "file"; id: string; name: string; isNote: boolean; mime: string | null; raw: any }[];
  loading: boolean; canEdit: boolean;
  statuses: Record<string, { checked: boolean; value: string | null; value_ref: string | null }>;
  options: DrivePipelineOption[];
  accounts: DriveAwarenessAccount[];
  onOpen: (it: any) => void;
  onSet: (type: "folder" | "file", id: string, stage: DrivePipelineStage, patch: { checked?: boolean; value?: string | null; valueRef?: string | null }) => void;
}) {
  const optionsByStage = (stage: string) => options.filter((o) => o.stage === stage);
  if (loading) return <DriveSkeleton mode="list" />;
  if (items.length === 0) return (
    <div className="rounded-2xl border border-slate-100 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-14">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/10">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-500 dark:text-indigo-300" aria-hidden="true"><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
      </div>
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Belum ada item</p>
      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">Buat folder/catatan atau upload dulu di tampilan Grid.</p>
    </div>
  );
  return (
    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      {items.map((it) => (
        <PipelineRow key={`${it.type}-${it.id}`} item={it} canEdit={canEdit}
          statuses={statuses} optionsByStage={optionsByStage} accounts={accounts}
          onOpen={() => onOpen(it)} onSet={(stage, patch) => onSet(it.type, it.id, stage, patch)} />
      ))}
    </div>
  );
}

function PipelineRow({ item, canEdit, statuses, optionsByStage, accounts, onOpen, onSet }: {
  item: { type: "folder" | "file"; id: string; name: string; isNote: boolean; mime: string | null };
  canEdit: boolean;
  statuses: Record<string, { checked: boolean; value: string | null; value_ref: string | null }>;
  optionsByStage: (stage: string) => DrivePipelineOption[];
  accounts: DriveAwarenessAccount[];
  onOpen: () => void;
  onSet: (stage: DrivePipelineStage, patch: { checked?: boolean; value?: string | null; valueRef?: string | null }) => void;
}) {
  const st = (stage: string) => statuses[`${item.type}:${item.id}:${stage}`] ?? { checked: false, value: null, value_ref: null };
  const totalStages = DRIVE_PIPELINE_STAGES.length;
  const doneStages = DRIVE_PIPELINE_STAGES.filter((s) => st(s.key).checked).length;
  return (
    <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-stretch">
      <button
        onClick={onOpen}
        className="group/pi flex min-w-[170px] max-w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-indigo-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:hover:bg-indigo-500/10 sm:max-w-[200px]"
      >
        <span className={`grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl ${item.type === "folder" ? "bg-violet-50 dark:bg-violet-500/15" : item.isNote ? "bg-amber-50 dark:bg-amber-500/15" : "bg-slate-100 dark:bg-slate-800"}`}>
          {item.type === "folder" ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-violet-500 dark:text-violet-300" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
          ) : item.isNote ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-amber-500 dark:text-amber-300" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
          ) : <FileIcon mime={item.mime} />}
        </span>
        <div className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-800 group-hover/pi:text-indigo-700 dark:text-slate-100 dark:group-hover/pi:text-indigo-300">{item.name}</span>
          <span className="block text-[11px] font-medium text-slate-400 dark:text-slate-500">{doneStages}/{totalStages} tahap selesai</span>
        </div>
      </button>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch sm:overflow-x-auto">
        {DRIVE_PIPELINE_STAGES.map((stageDef, i) => {
          const prevChecked = i === 0 ? true : st(DRIVE_PIPELINE_STAGES[i - 1].key).checked;
          const cur = st(stageDef.key);
          const locked = !prevChecked;

          if (stageDef.source === "none") {
            return (
              <label
                key={stageDef.key}
                aria-disabled={locked || !canEdit}
                className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors sm:min-h-0 ${
                  locked
                    ? "cursor-not-allowed border-dashed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-500"
                    : cur.checked
                    ? "cursor-pointer border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
                    : "cursor-pointer border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 flex-shrink-0 accent-emerald-600"
                  checked={cur.checked}
                  disabled={locked || !canEdit}
                  onChange={(e) => onSet(stageDef.key, { checked: e.target.checked })}
                  aria-label={`${stageDef.label}${locked ? " (menunggu tahap sebelumnya)" : ""}`}
                />
                <span className="flex-1">{stageDef.label}</span>
                {locked && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                )}
              </label>
            );
          }

          const opts = stageDef.source === "awareness"
            ? accounts.map((a) => ({ value: a.name, ref: a.id as string | null, label: a.platform ? `${a.name} · ${a.platform}` : a.name }))
            : optionsByStage(stageDef.key).map((o) => ({ value: o.label, ref: null as string | null, label: o.label }));

          return (
            <div
              key={stageDef.key}
              aria-disabled={locked}
              className={`flex min-w-[170px] flex-col gap-1.5 rounded-xl border px-2.5 py-2 transition-colors ${
                locked
                  ? "border-dashed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-500"
                  : cur.checked
                  ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                  : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
              }`}
            >
              <span className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {stageDef.label}
                {locked && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                )}
              </span>
              <select
                value={cur.value ?? ""}
                disabled={locked || !canEdit}
                onChange={(e) => {
                  const sel = opts.find((o) => o.value === e.target.value);
                  onSet(stageDef.key, { value: e.target.value || null, valueRef: sel?.ref ?? null });
                }}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                aria-label={stageDef.label}
              >
                <option value="">{locked ? "— terkunci —" : "— pilih —"}</option>
                {opts.map((o, idx) => <option key={idx} value={o.value}>{o.label}</option>)}
              </select>
              <label className="flex min-h-[32px] cursor-pointer select-none items-center gap-1.5 text-[11px] font-semibold text-slate-600 aria-disabled:cursor-not-allowed dark:text-slate-300" aria-disabled={locked || !canEdit}>
                <input
                  type="checkbox"
                  className="h-4 w-4 flex-shrink-0 accent-emerald-600"
                  checked={cur.checked}
                  disabled={locked || !canEdit}
                  onChange={(e) => onSet(stageDef.key, { checked: e.target.checked })}
                />
                Selesai
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Kelola opsi dropdown custom (Promo WA / E-commerce / Sosmed) ──────────────
function DivisionOptionsModal({ divisionId, options, onClose, onChanged }: {
  divisionId: string; options: DrivePipelineOption[]; onClose: () => void; onChanged: () => void;
}) {
  const labelOf: Record<string, string> = { promo_wa: "Promo WA Internal", promosi_ecom: "Promosi E-commerce", promosi_sosmed: "Promosi Sosmed" };
  const [draft, setDraft] = useState<Record<string, string>>({});
  const add = async (stage: string) => {
    const label = (draft[stage] ?? "").trim();
    if (!label) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/pipeline-options`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage, label }),
    });
    const j = await r.json();
    if (j.success) { setDraft((d) => ({ ...d, [stage]: "" })); onChanged(); } else toast.error(j.message ?? "Gagal");
  };
  const remove = async (id: string) => {
    const r = await fetch(`/api/drive/divisions/${divisionId}/pipeline-options/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) onChanged(); else toast.error(j.message ?? "Gagal");
  };
  return (
    <ModalShell title="Kelola Opsi Dropdown" onClose={onClose}>
      <div className="space-y-5">
        {DRIVE_PIPELINE_CUSTOM_STAGES.map((stage) => (
          <div key={stage}>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{labelOf[stage]}</p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {options.filter((o) => o.stage === stage).map((o) => (
                <span key={o.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {o.label}
                  <button onClick={() => remove(o.id)} aria-label={`Hapus ${o.label}`} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300">×</button>
                </span>
              ))}
              {options.filter((o) => o.stage === stage).length === 0 && <span className="text-xs text-slate-400 dark:text-slate-500">Belum ada opsi.</span>}
            </div>
            <div className="flex gap-2">
              <input value={draft[stage] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [stage]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") add(stage); }} placeholder="Tambah opsi…"
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
              <button onClick={() => add(stage)} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700">Tambah</button>
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

// ── Picker Barang Siap Jual (buat link folder Marketing) ──────────────────────
function LaptopPickerField({ divisionId, selected, onChange }: {
  divisionId: string;
  selected: { id: string; label: string } | null;
  onChange: (v: { id: string; label: string } | null) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; meta: string; siap_count: number }[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/laptops?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
        const j = await r.json();
        if (j.success) setResults(j.laptops ?? []);
      } catch { /* abaikan */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q, divisionId]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
        <span className="truncate text-sm text-emerald-800 dark:text-emerald-200">{selected.label}</span>
        <button type="button" onClick={() => onChange(null)} className="flex-shrink-0 text-xs font-semibold text-rose-600 hover:underline dark:text-rose-300">Lepas</button>
      </div>
    );
  }
  return (
    <div>
      <input
        value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        placeholder="Cari model laptop siap jual…"
        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
      />
      {open && results.length > 0 && (
        <div className="mt-1.5 max-h-48 w-full divide-y divide-slate-50 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
          {results.map((l) => (
            <button key={l.id} type="button"
              onClick={() => { onChange({ id: l.id, label: l.meta ? `${l.name} · ${l.meta}` : l.name }); setOpen(false); setQ(""); }}
              className="w-full px-3 py-2.5 text-left hover:bg-indigo-50 dark:hover:bg-indigo-500/10">
              <span className="block truncate text-sm text-slate-800 dark:text-slate-100">{l.name}</span>
              <span className="block truncate text-[11px] text-slate-400 dark:text-slate-500">{l.meta}{l.meta ? " · " : ""}{l.siap_count} siap jual</span>
            </button>
          ))}
        </div>
      )}
      {open && results.length === 0 && q.trim() && (
        <div className="mt-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">Tidak ada barang siap jual yang cocok.</div>
      )}
    </div>
  );
}

// Kategori Katalog solit03 (slug HARUS sama persis dgn tabel categories di DB katalog)
const CATALOG_CATEGORIES: { slug: string; label: string }[] = [
  { slug: "design", label: "Design" },
  { slug: "gaming", label: "Gaming" },
  { slug: "Kantor", label: "Kantor" },
  { slug: "kuliah", label: "Kuliah" },
  { slug: "pelajar", label: "Pelajar" },
  { slug: "premium", label: "Premium" },
];

// ── Modal bikin folder root Marketing (nama + link barang + kategori katalog) ──
function DivFolderCreateModal({ divisionId, onClose, onSubmit }: {
  divisionId: string; onClose: () => void;
  onSubmit: (name: string, laptop: { id: string; label: string } | null, categories: string[]) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [laptop, setLaptop] = useState<{ id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) { toast.error("Nama folder wajib diisi"); return; }
    setBusy(true);
    try { await onSubmit(name.trim(), laptop, []); onClose(); } catch { } finally { setBusy(false); }
  };
  return (
    <ModalShell title="Folder Baru" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Nama folder</label>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500" />
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">Otomatis dibuatkan 6 folder channel (Mentahan Bahan Posting, WhatsApp, Instagram, dll) di dalamnya.</p>
        </div>
        <div>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Hubungkan ke Barang Siap Jual <span className="font-normal normal-case text-slate-400 dark:text-slate-500">(opsional)</span></label>
          <div className="mt-1.5"><LaptopPickerField divisionId={divisionId} selected={laptop} onChange={setLaptop} /></div>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">Cuma model yang masih ada unit <b>Siap Jual</b> yang muncul.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Batal</button>
          <button type="button" onClick={submit} disabled={busy} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">{busy ? "…" : "Buat Folder"}</button>
        </div>
      </div>
    </ModalShell>
  );
}



// ── Modal hubungkan / ubah barang pada folder yang sudah ada ───────────────────
function LaptopLinkModal({ divisionId, folderName, current, onClose, onSave }: {
  divisionId: string; folderName: string; current: { id: string; label: string } | null;
  onClose: () => void; onSave: (v: { id: string; label: string } | null) => Promise<void>;
}) {
  const [laptop, setLaptop] = useState<{ id: string; label: string } | null>(current);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await onSave(laptop); onClose(); } catch { } finally { setBusy(false); } };
  return (
    <ModalShell title={`Hubungkan Barang — ${folderName}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">Barang Siap Jual</label>
          <div className="mt-1.5"><LaptopPickerField divisionId={divisionId} selected={laptop} onChange={setLaptop} /></div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Batal</button>
          <button type="button" onClick={save} disabled={busy} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
        </div>
      </div>
    </ModalShell>
  );
}