import { businessDateKey } from "./bizday";

/**
 * JAM OPERASIONAL → hari usaha & shift dihitung OTOMATIS (menit, boleh lewat tengah malam).
 * Semua menit dihitung dari 00:00 tanggal hari usaha, jadi tutup 04:30 besoknya = 1710.
 * Aturan yang SAMA ada di aplikasi HP (lib/services/schedule.dart) — ubah dua-duanya.
 */
export type SchedShift = { name: string; start: number; end: number };
export type Schedule = { open: number; close: number; cutoff: number; shifts: SchedShift[] };

const DAY = 1440;
/** Lupa Tutup Kasir: paling lama segini setelah jam tutup, hari usaha ganti sendiri. */
const MAX_LATE = 240;
/** Tutup Kasir dianggap penutup hari kalau dibuat paling cepat segini sebelum jam tutup (bukan serah-terima shift). */
export const FINAL_CLOSING_EARLY = 60;

export function parseTime(v: string | undefined | null): number | null {
  const m = /^([01]?\d|2[0-4]):([0-5]\d)$/.exec((v || "").trim());
  if (!m) return null;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return n <= DAY ? n : null;
}

export type ScheduleInput = { openTime?: string; closeTime?: string; shiftSplit?: string; shifts?: string };

/** null = jam operasional belum diatur (pakai setelan lama). */
export function buildSchedule(s: ScheduleInput): Schedule | null {
  const o = parseTime(s.openTime);
  const c = parseTime(s.closeTime);
  if (o === null || c === null) return null;
  const open = o % DAY;
  const close = c <= open ? c + DAY : c;
  // Hari ganti di tengah jam tutup, paling lama 4 jam setelah tutup.
  const cutoff = Math.max(0, close + Math.min(Math.floor((open + DAY - close) / 2), MAX_LATE) - DAY);

  const names = (s.shifts || "Pagi,Malam").split(",").map((x) => x.trim()).filter(Boolean);
  const last = names[names.length - 1] || "Malam";
  let split = parseTime(s.shiftSplit);
  if (split !== null && split <= open) split += DAY;
  const shifts =
    split !== null && split < close && names.length > 1
      ? [{ name: names[0], start: open, end: split }, { name: last, start: split, end: close }]
      : [{ name: last, start: open, end: close }];
  return { open, close, cutoff, shifts };
}

const midnight = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};
export function nextKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return businessDateKey(new Date(y, m - 1, d + 1), 0);
}

/** Tanggal hari usaha dari jam saja (belum melihat Tutup Kasir). */
export const naturalKey = (t: Date, s: Schedule) => businessDateKey(t, s.cutoff / 60);

/** Waktu paling awal sebuah Tutup Kasir dihitung sebagai penutup hari [key]. */
export const finalClosingFrom = (key: string, s: Schedule) => new Date(midnight(key) + (s.close - FINAL_CLOSING_EARLY) * 60000);

export const isPastClose = (t: Date, s: Schedule) => t.getTime() >= midnight(naturalKey(t, s)) + s.close * 60000;

/** Shift untuk waktu [t] pada hari usaha [key]. Dihitung ke hari berikutnya → shift pertama. */
export function shiftAt(t: Date, key: string, s: Schedule): string {
  const min = (t.getTime() - midnight(key)) / 60000;
  return (s.shifts.find((x) => min < x.end) || s.shifts[s.shifts.length - 1]).name;
}

/**
 * Transaksi masuk hari mana? Normalnya hari usaha berjalan. Sudah lewat jam tutup DAN
 * kasir sudah Tutup Kasir → dihitung ke hari berikutnya (uang laci malam itu sudah dihitung).
 */
export function saleKey(t: Date, s: Schedule, closings: { businessDate: string; createdAt: Date }[]): string {
  const key = naturalKey(t, s);
  if (!isPastClose(t, s)) return key;
  const from = finalClosingFrom(key, s);
  return closings.some((c) => c.businessDate === key && c.createdAt >= from && c.createdAt <= t) ? nextKey(key) : key;
}
