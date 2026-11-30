import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { prisma } from "@/lib/db";

/**
 * PUBLIK (tanpa login): kritik & saran ANONIM dari QR meja.
 * POST { token, rating?, topic, message, website (honeypot, harus kosong) }
 * Anti-spam: maks 3 kiriman / 10 menit per perangkat (hash IP+UA; IP tak disimpan polos).
 * Disimpan di sini, ditarik aplikasi pusat (timetable) tiap ±2 menit.
 */
const TOPICS = ["Rasa", "Pelayanan", "Kebersihan", "Harga", "Suasana", "Lainnya"];
const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  if (b.website) return NextResponse.json({ ok: true }); // bot isi honeypot → pura-pura sukses
  const on = await prisma.setting.findUnique({ where: { key: "feedbackOn" } });
  const table = await prisma.diningTable.findUnique({ where: { token: String(b.token || "") } });
  if (!table || !table.active || on?.value !== "1") return NextResponse.json({ error: "QR ini belum aktif" }, { status: 404 });

  const rating = Number.isInteger(Number(b.rating)) && b.rating >= 1 && b.rating <= 5 ? Number(b.rating) : null;
  const topic = TOPICS.includes(String(b.topic)) ? String(b.topic) : "Lainnya";
  const message = String(b.message || "").trim().slice(0, 1000);
  if (!message && !rating) return NextResponse.json({ error: "Tulis masukan atau pilih rating dulu" }, { status: 400 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  const ipHash = createHash("sha256").update(`${ip}|${req.headers.get("user-agent") || ""}|${process.env.JWT_SECRET || ""}`).digest("hex").slice(0, 24);
  const now = Date.now();
  const hits = (recent.get(ipHash) || []).filter((t) => now - t < 10 * 60_000);
  if (hits.length >= 3) return NextResponse.json({ error: "Terima kasih! Kamu sudah mengirim beberapa masukan, coba lagi nanti ya." }, { status: 429 });
  recent.set(ipHash, [...hits, now]);

  await prisma.feedback.create({ data: { tableId: table.id, rating, topic, message, ipHash } });
  return NextResponse.json({ ok: true });
}
