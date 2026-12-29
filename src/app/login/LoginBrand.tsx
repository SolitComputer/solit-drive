// src/app/login/LoginBrand.tsx
// Elemen brand halaman login Solit Drive (murni tampilan, tanpa logic)

// Bentuk folder dari logo Solit Drive, dipakai di logo dan ilustrasi
const FOLDER_BACK =
  "M7 22v-6.5A4.5 4.5 0 0 1 11.5 11h7.3a4.5 4.5 0 0 1 3.3 1.45l2.5 2.75h11.9a4.5 4.5 0 0 1 4.5 4.5V26l-6 5z";
const FOLDER_FRONT =
  "M7 22c6-4.5 12-1 17 3s11 6.5 17 1v7a4.5 4.5 0 0 1-4.5 4.5h-25A4.5 4.5 0 0 1 7 33z";
const FOLDER_FULL =
  "M7 33V15.5A4.5 4.5 0 0 1 11.5 11h7.3a4.5 4.5 0 0 1 3.3 1.45l2.5 2.75h11.9a4.5 4.5 0 0 1 4.5 4.5V33a4.5 4.5 0 0 1-4.5 4.5h-25A4.5 4.5 0 0 1 7 33z";

// Animasi sekali jalan: file muncul dari dalam folder
const ART_CSS = `
.sd-file { animation: sd-rise .8s cubic-bezier(.2,.9,.3,1.15) both; }
.sd-file-2 { animation-delay: .1s; }
.sd-file-3 { animation-delay: .2s; }
@keyframes sd-rise { from { transform: translateY(150px); } to { transform: none; } }
@media (prefers-reduced-motion: reduce) { .sd-file { animation: none; } }
`;

// Logo + nama aplikasi
function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white dark:bg-indigo-500">
        <svg width="36" height="36" viewBox="0 0 48 48" aria-hidden="true">
          <path d={FOLDER_BACK} className="fill-cyan-400" />
          <path d={FOLDER_FRONT} className="fill-indigo-600 dark:fill-white" />
        </svg>
      </span>
      <span className="text-xl font-bold tracking-tight text-white">Solit Drive</span>
    </div>
  );
}

// Ilustrasi folder berisi video, foto laptop, dan tabel
function FolderArt({ className }: { className?: string }) {
  return (
    <svg viewBox="26 0 348 348" fill="none" className={className} aria-hidden="true">
      <style>{ART_CSS}</style>
      <path
        d={FOLDER_FULL}
        transform="translate(-40 -30) scale(10)"
        className="fill-cyan-400 dark:fill-cyan-600"
      />

      {/* Video */}
      <g className="sd-file">
        <g transform="rotate(-10 108 130)">
          <rect x="58" y="48" width="100" height="230" rx="14" className="fill-slate-900" />
          <circle cx="108" cy="106" r="22" className="fill-white" />
          <path d="M102 96.5v19l15-9.5z" className="fill-slate-900" />
          <path d="M72 150h72" strokeWidth="5" strokeLinecap="round" className="stroke-slate-600" />
          <path d="M72 150h30" strokeWidth="5" strokeLinecap="round" className="stroke-cyan-400" />
        </g>
      </g>

      {/* Tabel */}
      <g className="sd-file sd-file-2">
        <g transform="rotate(9 300 130)">
          <rect x="244" y="52" width="112" height="250" rx="12" className="fill-white dark:fill-slate-200" />
          <rect x="258" y="68" width="84" height="18" rx="4" className="fill-emerald-400 dark:fill-emerald-500" />
          <path
            d="M258 104h84M258 124h84M258 144h84M258 164h84M258 184h84M286 94v110M314 94v110"
            strokeWidth="3"
            className="stroke-slate-200 dark:stroke-slate-400"
          />
        </g>
      </g>

      {/* Foto laptop */}
      <g className="sd-file sd-file-3">
        <rect x="131" y="14" width="144" height="300" rx="14" className="fill-white dark:fill-slate-200" />
        <rect x="142" y="25" width="122" height="122" rx="8" className="fill-amber-300" />
        <circle cx="240" cy="49" r="11" className="fill-amber-100" />
        <rect x="166" y="66" width="74" height="48" rx="5" className="fill-slate-900" />
        <rect x="171" y="71" width="64" height="38" rx="2" className="fill-indigo-400" />
        <path d="M155 117h96l-5 8a5 5 0 0 1-4.3 2.5h-77.4a5 5 0 0 1-4.3-2.5z" className="fill-slate-700" />
      </g>

      {/* Sisi depan folder — di HP perannya diganti lengkungan halaman */}
      <path
        d={FOLDER_FRONT}
        transform="translate(-44.8 -36.5) scale(10.2)"
        className="hidden fill-indigo-200 dark:fill-indigo-400 lg:block"
      />
    </svg>
  );
}

// Lengkungan pemisah brand dan form — mendatar di HP, tegak di laptop
function WaveDivider() {
  return (
    <>
      <svg
        viewBox="0 0 400 72"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-px h-[72px] w-full lg:hidden"
      >
        <path d="M0 22C70-10 140 8 200 30S330 58 400 14V72H0z" className="fill-cyan-400 dark:fill-cyan-600" />
        <path d="M0 34C70 2 140 20 200 42S330 70 400 26V72H0z" className="fill-white dark:fill-slate-900" />
      </svg>
      <svg
        viewBox="0 0 140 800"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute -right-px -top-px hidden h-[calc(100%+2px)] w-36 lg:block"
      >
        <path
          d="M84 0C10 170 20 290 66 410S120 660 40 800H140V0z"
          className="fill-cyan-400 dark:fill-cyan-600"
        />
        <path d="M104 0C30 170 40 290 86 410S140 660 60 800H140V0z" className="fill-white dark:fill-slate-900" />
      </svg>
    </>
  );
}

// Header di HP, panel kiri di laptop
export function BrandPanel() {
  return (
    <div
      className="relative h-[38svh] max-h-[340px] min-h-[224px] overflow-hidden px-6 lg:flex lg:h-auto lg:max-h-none lg:flex-col lg:justify-between lg:px-12 lg:pb-12 xl:px-16 xl:pb-14"
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 1.75rem)" }}
    >
      <div className="relative z-10">
        <BrandMark />
      </div>
      <FolderArt className="absolute inset-x-0 -bottom-16 mx-auto h-[85%] lg:static lg:mx-0 lg:my-6 lg:h-[48vh] lg:max-h-[460px] lg:w-auto lg:self-start" />
      <div className="hidden pr-32 lg:block">
        <p className="max-w-md text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl">
          Semua file kerja Solit ada di satu tempat
        </p>
        <p className="mt-3 max-w-sm text-base leading-relaxed text-indigo-100 dark:text-slate-300">
          Simpan, cari, dan bagikan file ke tim pakai akun yang sama dengan Solit POS.
        </p>
      </div>
      <WaveDivider />
    </div>
  );
}

// Layar tunggu saat sesi dicek, warnanya sama dengan panel brand
export function LoginSplash({ label }: { label: string }) {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-gradient-to-br from-indigo-600 to-violet-700 dark:from-indigo-950 dark:to-slate-950">
      <span
        role="status"
        aria-label={label}
        className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/25 border-t-white"
      />
    </main>
  );
}