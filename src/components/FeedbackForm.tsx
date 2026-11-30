"use client";

import { useState } from "react";
import { ShoppingBag } from "lucide-react";

const FACES = [
  { v: 1, e: "😞", t: "Kecewa" },
  { v: 2, e: "🙁", t: "Kurang" },
  { v: 3, e: "😐", t: "Biasa" },
  { v: 4, e: "🙂", t: "Enak" },
  { v: 5, e: "😍", t: "Mantap" },
];
const TOPICS = ["Rasa", "Pelayanan", "Kebersihan", "Harga", "Suasana", "Lainnya"];

/** Form kritik & saran anonim (halaman QR meja). */
export default function FeedbackForm({ token }: { token: string }) {
  const [rating, setRating] = useState<number | null>(null);
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  const [hp, setHp] = useState(""); // honeypot
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/public/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, rating, topic: topic || "Lainnya", message, website: hp }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error || "Gagal mengirim, coba lagi ya");
    setDone(true);
  }

  if (done)
    return (
      <div className="mt-8 rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <p className="text-5xl">🙏</p>
        <h1 className="mt-3 text-2xl font-bold">Terima kasih!</h1>
        <p className="mt-2 text-sm text-stone-600">Masukanmu sudah sampai ke pengelola. Kami pakai untuk jadi lebih baik.</p>
      </div>
    );

  return (
    <div className="mt-7 space-y-5">
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">Gimana pengalamanmu hari ini?</h1>
        <p className="mt-1 text-sm text-stone-500">Kritik & saran, anonim. Jujur aja, kami dengerin.</p>
      </div>

      <div className="rounded-3xl border border-stone-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-5 gap-1">
          {FACES.map((f) => (
            <button
              key={f.v}
              type="button"
              onClick={() => setRating(f.v)}
              className={`flex flex-col items-center rounded-2xl py-2.5 transition ${rating === f.v ? "scale-105 bg-emerald-50 ring-2 ring-emerald-700" : "opacity-80"}`}
            >
              <span className="text-3xl">{f.e}</span>
              <span className="mt-1 text-[11px] font-semibold text-stone-600">{f.t}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">Soal apa?</p>
        <div className="flex flex-wrap gap-2">
          {TOPICS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTopic(topic === t ? "" : t)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${topic === t ? "bg-emerald-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500">Ceritain dong</p>
        <textarea
          rows={5}
          maxLength={1000}
          className="w-full rounded-2xl border border-stone-200 bg-white p-3 text-base outline-none focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Misal: kopinya kemanisan, mejanya kurang bersih, atau mau request menu…"
        />
        <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} className="hidden" aria-hidden name="website" />
      </div>

      {err && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">{err}</p>}
      <button
        onClick={send}
        disabled={busy || (!rating && !message.trim())}
        className="w-full rounded-2xl bg-emerald-900 py-3.5 text-base font-semibold text-white shadow-md transition active:scale-[.98] disabled:opacity-50"
      >
        {busy ? "Mengirim…" : "Kirim masukan"}
      </button>

      <div className="flex items-center gap-3 rounded-2xl border border-dashed border-stone-300 p-4 text-sm text-stone-500">
        <ShoppingBag className="h-5 w-5 shrink-0 text-amber-700" />
        <span>
          <b className="text-stone-700">Pesan dari meja</b> — segera hadir. Nanti cukup scan QR ini untuk pesan & bayar.
        </span>
      </div>
    </div>
  );
}
