import { prisma } from "./db";
import { PAYMENT_METHOD_OPTIONS } from "./payments";
import { buildSchedule } from "./schedule";

export type Settings = {
  storeName: string;
  logoEmoji: string;
  logoImage: string; // data URL (kosong = pakai emoji)
  openHour: number; // lama (jam bulat) — diganti openTime/closeTime
  closeHour: number;
  // JAM OPERASIONAL "HH:MM" (tutup boleh lewat tengah malam). Terisi dua-duanya → hari
  // usaha, pemisah hari & shift dihitung otomatis (lib/schedule).
  openTime: string;
  closeTime: string;
  shiftSplit: string; // "HH:MM" ganti shift; kosong = satu shift
  dayCutoffHour: number; // otomatis (boleh pecahan) kalau jam operasional terisi
  receiptHeader: string;
  receiptFooter: string;
  quickCash: string; // csv nominal, "pas" = tepat total
  paperWidth: number; // 58 | 80 (mm)
  shifts: string; // csv nama shift, mis. "Pagi,Malam"
  shiftHours: string; // csv jam per shift sejajar `shifts`, mis. "9-17,17-24"
  kasAwal: number; // modal kas awal harian (mis. 250000)
  // Metode bayar yang MUNCUL di kasir (csv): TUNAI,QRIS,TRANSFER,SPLIT. Admin bisa
  // matikan sementara (mis. QRIS gangguan → hapus QRIS). HP ikut saat sinkron.
  paymentMethods: string;
  // QRIS STATIS toko (isi QR GoPay Merchant). HP & kasir web menjadikannya QRIS
  // BERNOMINAL saat bayar. Kosong = fitur QR bernominal mati.
  qrisStatic: string;
  // QRIS CADANGAN (mis. BCA) — dipakai mode "QRIS Statis" di HP (cek bayar manual).
  // Kosong = mode statis memakai QRIS utama.
  qrisBackup: string;
  // ALAT PANGGIL (pager) yang dibawa pelanggan: nomor 1..pagerCount, dipilih di HP
  // saat cetak struk dapur. 0 = fitur mati. pagerOff = csv nomor rusak/hilang.
  pagerCount: number;
  pagerOff: string;
};

const DEFAULTS: Settings = {
  storeName: "Cafe Kita",
  logoEmoji: "☕",
  logoImage: "",
  openHour: 7,
  closeHour: 3,
  openTime: "",
  closeTime: "",
  shiftSplit: "",
  dayCutoffHour: 6,
  receiptHeader: "",
  receiptFooter: "Terima kasih!",
  quickCash: "pas,20000,50000,100000",
  paperWidth: 58,
  shifts: "Pagi,Malam",
  shiftHours: "8-16,16-24",
  kasAwal: 250000,
  paymentMethods: "TUNAI,QRIS,TRANSFER,SPLIT",
  qrisStatic: "",
  qrisBackup: "",
  pagerCount: 0,
  pagerOff: "",
};

export async function getSettings(): Promise<Settings> {
  const rows = await prisma.setting.findMany();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const sched = buildSchedule(map);
  return {
    storeName: map.storeName ?? DEFAULTS.storeName,
    logoEmoji: map.logoEmoji ?? DEFAULTS.logoEmoji,
    logoImage: map.logoImage ?? DEFAULTS.logoImage,
    openHour: numOr(map.openHour, DEFAULTS.openHour),
    closeHour: numOr(map.closeHour, DEFAULTS.closeHour),
    openTime: map.openTime ?? DEFAULTS.openTime,
    closeTime: map.closeTime ?? DEFAULTS.closeTime,
    shiftSplit: map.shiftSplit ?? DEFAULTS.shiftSplit,
    dayCutoffHour: sched ? sched.cutoff / 60 : numOr(map.dayCutoffHour, DEFAULTS.dayCutoffHour),
    receiptHeader: map.receiptHeader ?? DEFAULTS.receiptHeader,
    receiptFooter: map.receiptFooter ?? DEFAULTS.receiptFooter,
    quickCash: map.quickCash ?? DEFAULTS.quickCash,
    paperWidth: numOr(map.paperWidth, DEFAULTS.paperWidth),
    shifts: map.shifts ?? DEFAULTS.shifts,
    shiftHours: map.shiftHours ?? DEFAULTS.shiftHours,
    kasAwal: numOr(map.kasAwal, DEFAULTS.kasAwal),
    paymentMethods: map.paymentMethods || DEFAULTS.paymentMethods,
    qrisStatic: map.qrisStatic ?? DEFAULTS.qrisStatic,
    qrisBackup: map.qrisBackup ?? DEFAULTS.qrisBackup,
    pagerCount: numOr(map.pagerCount, DEFAULTS.pagerCount),
    pagerOff: map.pagerOff ?? DEFAULTS.pagerOff,
  };
}

/** "TUNAI,QRIS,SPLIT" → ["TUNAI","QRIS","SPLIT"] (cuma opsi yang dikenal, urut baku). */
export function parsePaymentMethods(csv: string): string[] {
  const set = new Set(csv.split(",").map((s) => s.trim().toUpperCase()));
  return PAYMENT_METHOD_OPTIONS.filter((m) => set.has(m));
}

/** Shift yang dipakai SEKARANG (buka satu shift → cuma itu). Riwayat tetap pakai parseShifts. */
export function activeShifts(s: Settings): string[] {
  return buildSchedule(s)?.shifts.map((x) => x.name) ?? parseShifts(s.shifts);
}

/** Parse "Sore,Malam" → ["Sore","Malam"]. */
export function parseShifts(csv: string): string[] {
  return csv.split(",").map((s) => s.trim()).filter(Boolean);
}

export async function setSettings(patch: Partial<Record<keyof Settings, string>>) {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  for (const [key, value] of entries) {
    await prisma.setting.upsert({
      where: { key },
      update: { value: String(value) },
      create: { key, value: String(value) },
    });
  }
}

/** Parse quickCash "pas,20000,50000" → [{label, value}]. value 0 = pas (total). */
export function parseQuickCash(csv: string): Array<{ label: string; value: number }> {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      if (s.toLowerCase() === "pas") return { label: "Pas", value: 0 };
      const n = Number(s.replace(/\D/g, ""));
      return { label: "Rp" + n.toLocaleString("id-ID"), value: n };
    });
}

function numOr(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
