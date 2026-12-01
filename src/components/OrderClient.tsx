"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import type { PublicMenu } from "@/lib/table-order";

type Line = { key: string; menuId: string; name: string; optionIds: string[]; variants: string[]; unitPrice: number; qty: number; note: string };
type Status = { code: string; status: string; reason: string; total: number; items: { name: string; variants: string[]; qty: number; unitPrice: number; note: string }[]; name: string };

const rp = (n: number) => "Rp" + (n || 0).toLocaleString("id-ID");
const STORE = (t: string) => `senyawa-order-${t}`;
const CART = (t: string) => `senyawa-cart-${t}`;
const TTL = 3 * 3600_000; // keranjang & status pesanan di HP pelanggan kedaluwarsa 3 jam

/** Pesan dari meja (publik, HP pelanggan): menu → keranjang → kirim → pantau status. */
export default function OrderClient({ token, needName, menu, viewOnly = false }: { token: string; needName: boolean; menu: PublicMenu[]; viewOnly?: boolean }) {
  const [cart, setCart] = useState<Line[]>([]);
  const [pick, setPick] = useState<PublicMenu | null>(null);
  const [showCart, setShowCart] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [cat, setCat] = useState("");

  const cats = useMemo(() => [...new Set(menu.map((m) => m.category))], [menu]);
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const total = cart.reduce((s, l) => s + l.qty * l.unitPrice, 0);

  // Keranjang & pesanan terakhir disimpan di BROWSER HP ini saja (2 orang scan meja yang sama =
  // tampilan sendiri-sendiri), kedaluwarsa 3 jam.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(STORE(token)) || "null");
      if (last?.id && Date.now() - last.at < TTL) setOrderId(last.id);
      else localStorage.removeItem(STORE(token));
      const c = JSON.parse(localStorage.getItem(CART(token)) || "null");
      const ids = new Set(menu.map((m) => m.id));
      if (c?.at && Date.now() - c.at < TTL && Array.isArray(c.lines)) setCart(c.lines.filter((l: Line) => ids.has(l.menuId)));
      else localStorage.removeItem(CART(token));
      const n = JSON.parse(localStorage.getItem("senyawa-name") || "null");
      if (n?.v && Date.now() - n.at < TTL) setName(n.v);
    } catch {}
    setLoaded(true);
  }, [token, menu]);
  useEffect(() => {
    if (!loaded || viewOnly) return;
    try {
      if (cart.length) localStorage.setItem(CART(token), JSON.stringify({ at: Date.now(), lines: cart }));
      else localStorage.removeItem(CART(token));
    } catch {}
  }, [cart, loaded, token, viewOnly]);

  function add(m: PublicMenu, optionIds: string[], qty: number, lineNote: string) {
    const opts = m.groups.flatMap((g) => g.options).filter((o) => optionIds.includes(o.id));
    const key = `${m.id}|${[...optionIds].sort().join(",")}|${lineNote}`;
    const unitPrice = m.price + opts.reduce((s, o) => s + o.priceDelta, 0);
    setCart((c) => {
      const i = c.findIndex((l) => l.key === key);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: Math.min(20, l.qty + qty) } : l));
      return [...c, { key, menuId: m.id, name: m.name, optionIds, variants: opts.map((o) => o.name), unitPrice, qty, note: lineNote }];
    });
  }
  const setQty = (key: string, d: number) => setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: Math.min(20, l.qty + d) } : l)).filter((l) => l.qty > 0));
  const inCart = (id: string) => cart.filter((l) => l.menuId === id).reduce((s, l) => s + l.qty, 0);

  async function submit() {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/public/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, name, note, website: hp, items: cart.map((l) => ({ menuId: l.menuId, optionIds: l.optionIds, qty: l.qty, note: l.note })) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) return setErr(j.error || "Gagal mengirim, cek sinyal lalu coba lagi");
    try {
      localStorage.setItem(STORE(token), JSON.stringify({ id: j.id, at: Date.now() }));
      if (name.trim()) localStorage.setItem("senyawa-name", JSON.stringify({ v: name.trim(), at: Date.now() }));
    } catch {}
    setCart([]);
    setNote("");
    setShowCart(false);
    setOrderId(j.id);
    window.scrollTo({ top: 0 });
  }

  if (orderId && !viewOnly)
    return (
      <OrderStatus
        id={orderId}
        onNew={() => {
          try {
            localStorage.removeItem(STORE(token));
          } catch {}
          setOrderId(null);
        }}
      />
    );

  return (
    <div className="mt-5 pb-28">
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">{viewOnly ? "Menu kami" : "Mau pesan apa?"}</h1>
      <p className="mt-0.5 text-sm text-stone-500">{viewOnly ? "Sudah nemu yang cocok? Pesan & bayar langsung di kasir ya." : "Pilih menu, kirim, lalu bayar QRIS atau di kasir."}</p>

      {cats.length > 1 && (
        <div className="no-scrollbar sticky top-0 z-10 -mx-5 mt-4 flex gap-2 overflow-x-auto bg-[#f6f2ea]/95 px-5 py-2 backdrop-blur">
          {cats.map((c) => (
            <a
              key={c}
              href={`#cat-${c}`}
              onClick={() => setCat(c)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize ${cat === c ? "bg-emerald-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"}`}
            >
              {c.toLowerCase()}
            </a>
          ))}
        </div>
      )}

      {menu.length === 0 && <p className="mt-8 rounded-2xl bg-white p-6 text-center text-sm text-stone-500">Menu belum tersedia.</p>}
      {cats.map((c) => (
        <section key={c} id={`cat-${c}`} className="scroll-mt-16 pt-4">
          <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-500">{c}</h2>
          <div className="divide-y divide-stone-100 overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
            {menu
              .filter((m) => m.category === c)
              .map((m) => {
                const n = inCart(m.id);
                if (viewOnly)
                  return (
                    <div key={m.id} className="px-4 py-3.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-semibold leading-snug">{m.name}</span>
                        <span className="shrink-0 font-semibold text-stone-700">{rp(m.price)}</span>
                      </div>
                      {m.groups.map((g) => (
                        <p key={g.id} className="mt-0.5 text-xs text-stone-500">
                          {g.name}: {g.options.map((o) => (o.priceDelta > 0 ? `${o.name} (+${(o.priceDelta / 1000).toLocaleString("id-ID")}rb)` : o.name)).join(" · ")}
                        </p>
                      ))}
                    </div>
                  );
                return (
                  <button
                    key={m.id}
                    onClick={() => (m.groups.length ? setPick(m) : add(m, [], 1, ""))}
                    className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-stone-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-snug">{m.name}</span>
                      <span className="block text-sm text-stone-500">
                        {rp(m.price)}
                        {m.groups.length ? <span className="text-stone-400"> · ada pilihan</span> : null}
                      </span>
                    </span>
                    {n > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">{n}×</span>}
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-900 text-xl font-semibold leading-none text-white">+</span>
                  </button>
                );
              })}
          </div>
        </section>
      ))}

      {count > 0 && !showCart && (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md p-4">
          <button onClick={() => setShowCart(true)} className="flex w-full items-center justify-between rounded-2xl bg-emerald-900 px-5 py-4 text-white shadow-xl shadow-emerald-900/30 active:scale-[.98]">
            <span className="font-semibold">Lihat pesanan · {count} item</span>
            <span className="font-bold">{rp(total)}</span>
          </button>
        </div>
      )}

      {pick && <PickSheet m={pick} onClose={() => setPick(null)} onAdd={(ids, q, n) => (add(pick, ids, q, n), setPick(null))} />}

      {showCart && (
        <Sheet onClose={() => setShowCart(false)} title="Pesananmu">
          <div className="divide-y divide-stone-100">
            {cart.map((l) => (
              <div key={l.key} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug">{l.name}</p>
                  {l.variants.length > 0 && <p className="text-xs text-stone-500">{l.variants.join(", ")}</p>}
                  {l.note && <p className="text-xs italic text-stone-500">“{l.note}”</p>}
                  <p className="mt-0.5 text-sm font-semibold text-stone-700">{rp(l.unitPrice * l.qty)}</p>
                </div>
                <div className="flex items-center gap-1 rounded-full bg-stone-100 p-1">
                  <button onClick={() => setQty(l.key, -1)} className="h-8 w-8 rounded-full bg-white text-lg font-bold shadow-sm">−</button>
                  <span className="w-6 text-center font-bold">{l.qty}</span>
                  <button onClick={() => setQty(l.key, 1)} className="h-8 w-8 rounded-full bg-white text-lg font-bold shadow-sm">+</button>
                </div>
              </div>
            ))}
          </div>
          {cart.length === 0 && <p className="py-6 text-center text-sm text-stone-500">Keranjang kosong.</p>}
          <div className="mt-3 space-y-3">
            <input
              className="w-full rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-emerald-700"
              value={name}
              maxLength={30}
              onChange={(e) => setName(e.target.value)}
              placeholder={needName ? "Nama panggilan (wajib, buat dipanggil)" : "Nama panggilan (opsional)"}
            />
            <textarea
              rows={2}
              maxLength={200}
              className="w-full rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-emerald-700"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Catatan untuk kasir (opsional)"
            />
            <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} className="hidden" aria-hidden name="website" />
          </div>
          <div className="mt-4 flex items-center justify-between text-lg font-bold">
            <span>Total</span>
            <span>{rp(total)}</span>
          </div>
          <p className="text-xs text-stone-500">Setelah kirim, pilih bayar QRIS sekarang atau bayar di kasir.</p>
          {err && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">{err}</p>}
          <button
            onClick={submit}
            disabled={busy || !cart.length || (needName && !name.trim())}
            className="mt-4 w-full rounded-2xl bg-emerald-900 py-4 text-base font-semibold text-white shadow-md active:scale-[.98] disabled:opacity-50"
          >
            {busy ? "Mengirim…" : `Kirim pesanan · ${rp(total)}`}
          </button>
        </Sheet>
      )}
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-[#fbf8f2] px-5 pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-stone-300" />
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xl font-bold">{title}</h3>
          <button onClick={onClose} className="h-8 w-8 rounded-full bg-stone-200 text-stone-600">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PickSheet({ m, onClose, onAdd }: { m: PublicMenu; onClose: () => void; onAdd: (ids: string[], qty: number, note: string) => void }) {
  // Grup pilih-satu → otomatis opsi pertama (sama seperti kasir: Hot / Normal), pelanggan tinggal ganti.
  const [sel, setSel] = useState<string[]>(() => m.groups.filter((g) => g.type !== "MULTI").map((g) => g.options[0].id));
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const price = m.price + m.groups.flatMap((g) => g.options).filter((o) => sel.includes(o.id)).reduce((s, o) => s + o.priceDelta, 0);
  const missing = m.groups.filter((g) => g.required && !g.options.some((o) => sel.includes(o.id)));

  function toggle(g: PublicMenu["groups"][number], id: string) {
    setSel((s) => {
      if (g.type === "MULTI") return s.includes(id) ? s.filter((x) => x !== id) : [...s, id];
      const others = s.filter((x) => !g.options.some((o) => o.id === x));
      return s.includes(id) && !g.required ? others : [...others, id];
    });
  }

  return (
    <Sheet title={m.name} onClose={onClose}>
      <p className="-mt-1 text-sm text-stone-500">{rp(m.price)}</p>
      {m.groups.map((g) => (
        <div key={g.id} className="mt-4">
          <p className="mb-2 text-sm font-bold">
            {g.name} {g.required ? <span className="text-xs font-semibold text-amber-700">· wajib</span> : <span className="text-xs font-normal text-stone-400">· {g.type === "MULTI" ? "boleh lebih dari satu" : "opsional"}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            {g.options.map((o) => {
              const on = sel.includes(o.id);
              return (
                <button
                  key={o.id}
                  onClick={() => toggle(g, o.id)}
                  className={`rounded-2xl px-3.5 py-2 text-sm font-semibold transition ${on ? "bg-emerald-900 text-white" : "bg-white text-stone-700 ring-1 ring-stone-200"}`}
                >
                  {o.name}
                  {o.priceDelta > 0 && <span className={on ? "text-emerald-100" : "text-stone-400"}> +{(o.priceDelta / 1000).toLocaleString("id-ID")}rb</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <input
        className="mt-4 w-full rounded-2xl border border-stone-200 bg-white px-4 py-3 text-base outline-none focus:border-emerald-700"
        value={note}
        maxLength={120}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Catatan, mis. less sugar"
      />
      <div className="mt-5 flex items-center gap-3">
        <div className="flex items-center gap-1 rounded-full bg-stone-100 p-1">
          <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-10 w-10 rounded-full bg-white text-xl font-bold shadow-sm">−</button>
          <span className="w-8 text-center text-lg font-bold">{qty}</span>
          <button onClick={() => setQty((q) => Math.min(20, q + 1))} className="h-10 w-10 rounded-full bg-white text-xl font-bold shadow-sm">+</button>
        </div>
        <button
          onClick={() => onAdd(sel, qty, note.trim())}
          disabled={missing.length > 0}
          className="flex-1 rounded-2xl bg-emerald-900 py-3.5 font-semibold text-white active:scale-[.98] disabled:opacity-50"
        >
          Tambah · {rp(price * qty)}
        </button>
      </div>
    </Sheet>
  );
}

type Pay = Status & {
  payMethod: string;
  paid: boolean;
  paidAmount: number | null;
  qris: { payload: string | null; amount: number; status: string; expiresAt: string } | null;
};

/**
 * Setelah kirim: langsung "Terkirim" (tak perlu nunggu kasir), lalu pilih bayar:
 * QRIS sekarang (tagihan bernominal, lunas terdeteksi otomatis) atau datang ke kasir.
 */
function OrderStatus({ id, onNew }: { id: string; onNew: () => void }) {
  const [s, setS] = useState<Pay | null>(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [img, setImg] = useState("");
  const [now, setNow] = useState(Date.now());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const done = !!s && (s.paid || ["SELESAI", "DITOLAK", "BATAL"].includes(s.status));

  useEffect(() => {
    let stop = false;
    async function load() {
      const r = await fetch(`/api/public/order/${id}`, { cache: "no-store" }).catch(() => null);
      if (stop || !r) return;
      if (r.status === 404) return setGone(true);
      const j = await r.json().catch(() => null);
      if (j?.ok) setS(j);
    }
    load();
    timer.current = setInterval(load, 4000);
    return () => {
      stop = true;
      if (timer.current) clearInterval(timer.current);
    };
  }, [id]);
  useEffect(() => {
    if (done && timer.current) clearInterval(timer.current);
  }, [done]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const payload = s?.qris?.payload || "";
  useEffect(() => {
    if (!payload) return setImg("");
    QRCode.toDataURL(payload, { width: 560, margin: 2, errorCorrectionLevel: "M" }).then(setImg).catch(() => setImg(""));
  }, [payload]);

  async function act(action: "pay_qris" | "pay_kasir") {
    setBusy(action);
    setErr("");
    const r = await fetch(`/api/public/order/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r || !r.ok) return setErr(j.error || "Gagal, coba lagi");
    setS(j);
  }

  if (gone)
    return (
      <div className="mt-8 rounded-3xl bg-white p-6 text-center">
        <p className="text-sm text-stone-600">Pesanan tidak ditemukan.</p>
        <button onClick={onNew} className="mt-4 rounded-2xl bg-emerald-900 px-5 py-3 font-semibold text-white">Pesan lagi</button>
      </div>
    );
  if (!s) return <p className="mt-10 text-center text-sm text-stone-500">Memuat…</p>;

  const failed = s.status === "DITOLAK" || s.status === "BATAL";
  const paid = s.paid || s.status === "SELESAI";
  const q = s.qris;
  const left = q ? Math.max(0, Math.floor((new Date(q.expiresAt).getTime() - now) / 1000)) : 0;
  const qrLive = !!(q && q.status === "PENDING" && q.payload && left > 0);

  return (
    <div className="mt-6 space-y-4">
      <div className={`rounded-3xl p-6 text-center text-white shadow-lg ${failed ? "bg-stone-500" : "bg-emerald-900 shadow-emerald-900/20"}`}>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">Nomor pesanan</p>
        <p className="mt-1 text-6xl font-bold tracking-tight">#{s.code}</p>
        {s.name && <p className="mt-1 text-sm text-emerald-100">a.n. {s.name}</p>}
        {!failed && <p className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">✓ Pesanan terkirim ke kasir</p>}
      </div>

      {failed ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-center">
          <p className="text-lg font-bold text-amber-900">{s.status === "BATAL" ? "Pesanan dibatalkan" : "Pesanan tidak bisa diproses"}</p>
          {s.reason && <p className="mt-1 text-sm text-amber-800">{s.reason}</p>}
        </div>
      ) : paid ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <p className="text-4xl">✅</p>
          <p className="mt-1 text-xl font-bold text-emerald-900">Lunas{s.paidAmount ? ` · ${rp(s.paidAmount)}` : ""}</p>
          <p className="mt-1 text-sm text-emerald-800">Pesananmu sedang dibuat. Tunggu di meja ya, nanti diantar / dipanggil ☕</p>
        </div>
      ) : s.payMethod === "QRIS" && q ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-5 text-center">
          <p className="text-sm font-semibold text-stone-500">Bayar pakai QRIS</p>
          <p className="mt-0.5 text-3xl font-bold">{rp(q.amount)}</p>
          {q.amount !== s.total && <p className="text-xs text-stone-500">sudah termasuk kode unik {rp(q.amount - s.total)} — bayar PAS nominal ini</p>}
          {qrLive && img ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt="QRIS" className="mx-auto mt-3 w-64 rounded-2xl ring-1 ring-stone-200" />
              <p className="mt-2 text-xs text-stone-500">
                Berlaku {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} · GoPay, OVO, Dana, ShopeePay, m-banking
              </p>
              <a href={img} download={`QRIS-pesanan-${s.code}.png`} className="mt-3 inline-block w-full rounded-2xl bg-emerald-900 py-3 font-semibold text-white active:scale-[.98]">
                Simpan gambar QR
              </a>
              <p className="mt-2 text-left text-xs text-stone-500">
                Bayar dari HP ini: simpan QR → buka aplikasi pembayaran → <b>Scan</b> → pilih gambar dari galeri. Layar ini berubah <b>Lunas</b> sendiri setelah pembayaran masuk.
              </p>
            </>
          ) : (
            <div className="mt-3 rounded-2xl bg-stone-50 p-4 text-sm text-stone-600">
              QR sudah kedaluwarsa.
              <button onClick={() => act("pay_qris")} disabled={!!busy} className="mt-2 block w-full rounded-2xl bg-emerald-900 py-3 font-semibold text-white">
                {busy === "pay_qris" ? "Membuat…" : "Buat QR baru"}
              </button>
            </div>
          )}
          <button onClick={() => act("pay_kasir")} disabled={!!busy} className="mt-3 text-sm font-semibold text-stone-500">
            Ganti: bayar di kasir aja
          </button>
          <p className="mt-1 text-[11px] text-stone-400">Sudah bayar tapi belum berubah? Tunjukkan bukti bayar & nomor #{s.code} ke kasir.</p>
        </div>
      ) : s.payMethod === "KASIR" ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-5 text-center">
          <p className="text-3xl">🧾</p>
          <p className="mt-1 text-lg font-bold">Bayar di kasir</p>
          <p className="mt-1 text-sm text-stone-600">
            Datang ke kasir, sebut nomor <b>#{s.code}</b> · <b>{rp(s.total)}</b>. Bisa tunai atau QRIS.
          </p>
          <button onClick={() => act("pay_qris")} disabled={!!busy} className="mt-3 text-sm font-semibold text-emerald-800">
            {busy === "pay_qris" ? "Membuat QR…" : "Ganti: bayar QRIS sekarang"}
          </button>
        </div>
      ) : (
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-center text-lg font-bold">Mau bayar gimana?</p>
          <p className="text-center text-sm text-stone-500">Total {rp(s.total)}</p>
          <div className="mt-4 grid gap-2">
            <button onClick={() => act("pay_qris")} disabled={!!busy} className="flex items-center gap-3 rounded-2xl bg-emerald-900 p-4 text-left text-white active:scale-[.98] disabled:opacity-60">
              <span className="text-2xl">📱</span>
              <span className="flex-1">
                <span className="block font-bold">{busy === "pay_qris" ? "Membuat QR…" : "Bayar sekarang · QRIS"}</span>
                <span className="block text-xs text-emerald-100/80">GoPay, OVO, Dana, m-banking — langsung lunas</span>
              </span>
            </button>
            <button onClick={() => act("pay_kasir")} disabled={!!busy} className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left active:scale-[.98] disabled:opacity-60">
              <span className="text-2xl">🧾</span>
              <span className="flex-1">
                <span className="block font-bold">Bayar di kasir</span>
                <span className="block text-xs text-stone-500">Tunai / QRIS, sebut nomor pesanan</span>
              </span>
            </button>
          </div>
        </div>
      )}
      {err && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">{err}</p>}

      <div className="rounded-3xl border border-stone-200 bg-white p-5">
        {s.items.map((it, i) => (
          <div key={i} className="flex justify-between gap-3 py-1 text-sm">
            <span>
              <b>{it.qty}×</b> {it.name}
              {it.variants?.length ? <span className="text-stone-500"> · {it.variants.join(", ")}</span> : null}
              {it.note ? <span className="block text-xs italic text-stone-500">“{it.note}”</span> : null}
            </span>
            <span className="shrink-0 font-semibold">{rp(it.unitPrice * it.qty)}</span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-stone-100 pt-2 font-bold">
          <span>Total</span>
          <span>{rp(s.total)}</span>
        </div>
      </div>

      <button onClick={onNew} className="w-full rounded-2xl border border-emerald-900 py-3.5 font-semibold text-emerald-900 active:scale-[.98]">
        Pesan lagi
      </button>
      <p className="text-center text-[11px] text-stone-400">Mau ubah / batal? Bilang langsung ke kasir ya.</p>
    </div>
  );
}
