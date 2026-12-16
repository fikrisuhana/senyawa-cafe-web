import { NextResponse } from "next/server";
import { setSettings, parsePaymentMethods } from "@/lib/settings";
import { validateQris } from "@/lib/qris";

const ALLOWED = [
  "storeName",
  "logoEmoji",
  "logoImage",
  "openHour",
  "closeHour",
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
  await setSettings(patch as any);
  return NextResponse.json({ ok: true });
}
