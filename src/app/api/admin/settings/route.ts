import { NextResponse } from "next/server";
import { getSettings, setSettings, parsePaymentMethods } from "@/lib/settings";
import { buildSchedule, parseTime } from "@/lib/schedule";
import { validateQris } from "@/lib/qris";

const ALLOWED = [
  "storeName",
  "logoEmoji",
  "logoImage",
  "openHour",
  "closeHour",
  "openTime", // jam operasional HH:MM → hari usaha & shift otomatis
  "closeTime",
  "shiftSplit",
  "dayCutoffHour",
  "receiptHeader",
  "receiptFooter",
  "quickCash",
  "paperWidth",
  "shifts",
  "shiftHours", // BUG FIX: dulu kelewat → rentang jam shift gak pernah kesimpen
  "kasAwal",
  "paymentMethods", // metode bayar yang tampil di kasir (WAJIB di sini, lihat bug shiftHours)
  "qrisStatic", // QRIS statis toko (GoPay Merchant) → QR bernominal di kasir
  "qrisBackup", // QRIS cadangan (mis. BCA) → mode QRIS Statis di HP
  "pagerCount", // jumlah alat panggil (0 = mati)
  "pagerOff", // csv nomor alat yang rusak/hilang
] as const;

export async function PUT(req: Request) {
  const b = await req.json().catch(() => ({}));
  const patch: Record<string, string> = {};
  for (const k of ALLOWED) {
    if (b[k] === undefined) continue;
    const val = String(b[k]);
    // Batas ukuran: logo (data URL) ≤ 800KB, teks lain ≤ 5KB.
    const limit = k === "logoImage" ? 800_000 : 5_000;
    if (val.length > limit)
      return NextResponse.json(
        { error: `Nilai ${k} terlalu besar` },
        { status: 413 }
      );
    patch[k] = val;
  }
  if (patch.paymentMethods !== undefined) {
    // Minimal 1 metode biasa aktif — SPLIT sendiri gak bisa dipakai bayar.
    const list = parsePaymentMethods(patch.paymentMethods);
    if (!list.some((m) => m !== "SPLIT"))
      return NextResponse.json({ error: "Aktifkan minimal 1 metode bayar (Tunai/QRIS/Transfer)" }, { status: 400 });
    patch.paymentMethods = list.join(",");
  }
  if (patch.qrisStatic !== undefined) {
    patch.qrisStatic = patch.qrisStatic.trim();
    const err = patch.qrisStatic ? validateQris(patch.qrisStatic) : null;
    if (err) return NextResponse.json({ error: `QRIS tidak valid: ${err}` }, { status: 400 });
  }
  if (patch.qrisBackup !== undefined) {
    patch.qrisBackup = patch.qrisBackup.trim();
    const err = patch.qrisBackup ? validateQris(patch.qrisBackup) : null;
    if (err) return NextResponse.json({ error: `QRIS cadangan tidak valid: ${err}` }, { status: 400 });
  }
  if (patch.pagerCount !== undefined) {
    const n = Number(patch.pagerCount);
    if (!patch.pagerCount.trim() || !Number.isInteger(n) || n < 0 || n > 99)
      return NextResponse.json({ error: "Jumlah alat panggil harus 0–99" }, { status: 400 });
    patch.pagerCount = String(n);
  }
  if (patch.pagerOff !== undefined) {
    const off = patch.pagerOff.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 99);
    patch.pagerOff = [...new Set(off)].sort((a, b) => a - b).join(",");
  }
  if (["openTime", "closeTime", "shiftSplit"].some((k) => patch[k] !== undefined)) {
    for (const [k, label] of [["openTime", "Jam buka"], ["closeTime", "Jam tutup"], ["shiftSplit", "Jam ganti shift"]]) {
      if (patch[k] === undefined) continue;
      patch[k] = patch[k].trim();
      if (patch[k] && parseTime(patch[k]) === null) return NextResponse.json({ error: `${label} harus format JJ:MM, mis. 23:30` }, { status: 400 });
    }
  }
  const eff = { ...(await getSettings()), ...patch };
  if (!!eff.openTime !== !!eff.closeTime) return NextResponse.json({ error: "Isi jam buka dan jam tutup" }, { status: 400 });
  const sched = buildSchedule(eff);
  if (sched) {
    if (eff.shiftSplit && sched.shifts.length < 2)
      return NextResponse.json({ error: "Jam ganti shift harus di antara jam buka dan jam tutup" }, { status: 400 });
    // Turunan jam bulat untuk aplikasi HP versi lama (≤1.7.0).
    const h = (m: number) => Math.floor(m / 60);
    patch.openHour = String(h(sched.open));
    patch.closeHour = String(h(sched.close) % 24);
    patch.dayCutoffHour = String(h(sched.cutoff));
    const split = sched.shifts.length > 1 ? h(sched.shifts[0].end) % 24 : 0;
    patch.shiftHours = split ? `${h(sched.open)}-${split},${split}-24` : "0-0,0-24";
  }
  await setSettings(patch as any);
  return NextResponse.json({ ok: true });
}
