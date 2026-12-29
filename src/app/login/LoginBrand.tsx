// src/app/login/LoginBrand.tsx
// Elemen brand halaman login Solit Drive (murni tampilan, tanpa logic)

// Ilustrasi folder berisi file — dipakai di header HP dan panel kiri laptop
export function FolderArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 270" fill="none" className={className} aria-hidden="true">
      {/* Folder bagian belakang */}
      <path
        d="M20 84a18 18 0 0 1 18-18h84a18 18 0 0 1 13 5.6L149 86h173a18 18 0 0 1 18 18v138a18 18 0 0 1-18 18H38a18 18 0 0 1-18-18z"
        className="fill-indigo-400 dark:fill-indigo-700"
      />
      {/* Dokumen */}
      <g transform="rotate(-9 96 110)">
        <rect x="46" y="44" width="100" height="140" rx="8" className="fill-indigo-50 dark:fill-slate-300" />
        <path
          d="M62 68h44M62 86h68M62 102h68M62 118h52"
          strokeWidth="6"
          strokeLinecap="round"
          className="stroke-indigo-200 dark:stroke-slate-400"
        />
      </g>
      {/* Tabel */}
      <g transform="rotate(8 268 110)">
        <rect x="216" y="40" width="102" height="140" rx="8" className="fill-indigo-50 dark:fill-slate-300" />
        <rect x="230" y="56" width="74" height="14" rx="3" className="fill-emerald-400 dark:fill-emerald-600" />
        <path
          d="M230 86h74M230 102h74M230 118h74M255 76v50M280 76v50"
          strokeWidth="3"
          className="stroke-indigo-200 dark:stroke-slate-400"
        />
      </g>
      {/* Foto laptop */}
      <rect x="112" y="14" width="136" height="150" rx="10" className="fill-white dark:fill-slate-200" />
      <rect x="122" y="24" width="116" height="92" rx="5" className="fill-amber-200 dark:fill-amber-300" />
      <rect x="146" y="44" width="68" height="44" rx="4" className="fill-slate-800" />
      <rect x="151" y="49" width="58" height="34" rx="1.5" className="fill-indigo-400" />
      <path d="M136 91h88l-4 7a4 4 0 0 1-3.5 2h-73a4 4 0 0 1-3.5-2z" className="fill-slate-600" />
      {/* Folder bagian depan */}
      <path
        d="M10 140a16 16 0 0 1 16-16h308a16 16 0 0 1 16 17.3l-9 103A18 18 0 0 1 323 261H37a18 18 0 0 1-18-16.7z"
        className="fill-indigo-300 dark:fill-indigo-500"
      />
    </svg>
  );
}

// Logo + nama aplikasi
export function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-indigo-600 dark:bg-indigo-500 dark:text-white">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      </span>
      <span className="text-xl font-bold tracking-tight text-white">Solit Drive</span>
    </div>
  );
}