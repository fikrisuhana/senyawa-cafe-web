"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const REASONS = ["Salah input menu", "Pembeli batal", "Salah metode bayar", "Dobel input"];

export default function VoidButton({ id, code }: { id: string; code: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ok = reason.trim().length >= 3;

  async function voidTrx() {
    if (!ok || busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/transactions/void", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, reason: reason.trim() }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Gagal membatalkan transaksi");
      }
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        onClick={() => {
          setReason("");
          setErr("");
          setOpen(true);
        }}
        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded font-semibold text-[11px] transition"
      >
        Batalkan
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 text-left" onClick={() => !busy && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={`Batalkan ${code}`} className="w-full max-w-sm whitespace-normal rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Batalkan {code}?</h3>
            <p className="mt-1 text-xs text-slate-500">Stok bahan & kuota voucher dikembalikan, dan nilainya keluar dari omzet. Pemilik akan mendapat kabar.</p>
            <p className="mb-1.5 mt-4 text-xs font-semibold text-slate-700">Alasan (wajib)</p>
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium ${reason === r ? "border-rose-600 bg-rose-600 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && voidTrx()}
              maxLength={200}
              placeholder="atau tulis alasan lain"
              className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-rose-400"
            />
            {err && <p className="mt-2 text-xs font-medium text-rose-600">{err}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} disabled={busy} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                Tidak jadi
              </button>
              <button type="button" onClick={voidTrx} disabled={!ok || busy} className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40">
                {busy ? "Membatalkan…" : "Batalkan transaksi"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
