import Link from "next/link";
import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";

/** Kerangka halaman QR meja (publik): logo + nama outlet, latar krem. */
export default async function MejaShell({ children, back, footer }: { children: ReactNode; back?: string; footer?: string }) {
  const s = await getSettings();
  return (
    <main className="min-h-screen bg-[#f6f2ea] text-stone-900">
      <div className="mx-auto flex min-h-screen max-w-md flex-col px-5 pb-8 pt-6">
        <div className="flex items-center gap-3">
          {back && (
            <Link href={back} aria-label="Kembali" className="-ml-1 mr-0.5 flex h-9 w-9 items-center justify-center rounded-full text-xl text-stone-500 active:bg-stone-200">
              ‹
            </Link>
          )}
          <div className="h-11 w-11 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-stone-200">
            {s.logoImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logoImage} alt="logo" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center bg-emerald-900 text-lg font-bold text-[#f6f2ea]">Sē</span>
            )}
          </div>
          <p className="text-lg font-bold tracking-tight">{s.storeName}</p>
        </div>
        {children}
        {footer && <p className="mt-auto pt-10 text-center text-[11px] text-stone-400">{footer}</p>}
      </div>
    </main>
  );
}
