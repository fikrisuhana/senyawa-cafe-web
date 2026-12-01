import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { businessDateKey } from "@/lib/bizday";
import { syncOpsToSheet, uploadNotaToDrive } from "@/lib/gsheet";
import { autoBuyFactor } from "@/lib/units";
import { BAHAN_LOCKED_MSG, bahanManaged } from "@/lib/menu-sync";
import { refreshAvgCost } from "@/lib/cost";

const NOTA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];
const NOTA_MAX = 8 * 1024 * 1024; // 8MB

// Catat BIAYA OWNER: { itemName, qty, unitPrice, unit?, note?, category? }.
// category: BELANJA (belanja bulanan/bahan) | GAJI (gaji karyawan) | LAIN.
// Uang OWNER — TIDAK menyentuh kas laci kasir (bukan CashEntry).
// Bisa dikirim sebagai JSON ATAU multipart/form-data (dengan file foto NOTA —
// disimpan di Google Drive service account, BUKAN di server ini).
export async function POST(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });

  const ct = req.headers.get("content-type") || "";
  let b: any = {};
  let notaFile: { name: string; type: string; buf: Buffer } | null = null;
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    for (const k of ["itemName", "qty", "unitPrice", "unit", "note", "category", "restockPackagingId", "restockQty", "restockMode", "notaName", "reuseNotaUrl", "reuseNotaName"]) {
      const v = fd.get(k);
      if (v != null) b[k] = v;
    }
    const nbRaw = fd.get("newBahan");
    if (typeof nbRaw === "string" && nbRaw) {
      try { b.newBahan = JSON.parse(nbRaw); } catch { /* ignore */ }
    }
    const f = fd.get("nota");
    if (f && typeof f !== "string" && f.size > 0) {
      if (f.size > NOTA_MAX) return NextResponse.json({ error: "File nota maksimal 8MB" }, { status: 400 });
      if (!NOTA_TYPES.includes(f.type)) return NextResponse.json({ error: "Format nota: JPG/PNG/WebP/PDF" }, { status: 400 });
      notaFile = { name: f.name || "nota", type: f.type, buf: Buffer.from(await f.arrayBuffer()) };
    }
  } else {
    b = await req.json().catch(() => ({}));
  }

  const itemName = String(b.itemName || "").trim();
  const qty = Math.max(1, Math.round(Number(b.qty) || 1));
  const unitPrice = Math.round(Number(b.unitPrice) || 0);
  const category = ["BELANJA", "GAJI", "LAIN"].includes(b.category) ? b.category : "BELANJA";
  // Staf belanja gak boleh nyatet GAJI (urusan owner).
  if (user.role === "BELANJA" && category === "GAJI")
    return NextResponse.json({ error: "Akun staf belanja tidak bisa mencatat gaji" }, { status: 403 });
  if (!itemName) return NextResponse.json({ error: "Nama/deskripsi wajib" }, { status: 400 });
  if (unitPrice <= 0) return NextResponse.json({ error: "Nominal harus > 0" }, { status: 400 });

  // Nota: (a) upload file baru, ATAU (b) PAKAI ULANG nota terakhir (mis. 1 struk
  // buat beberapa bahan → gak upload dobel). Upload gagal → catatan tetap tersimpan.
  let notaUrl: string | null = null;
  let notaName: string | null = null;
  let notaWarning = "";
  if (notaFile) {
    try {
      const customName = b.notaName ? String(b.notaName) : undefined;
      const up = await uploadNotaToDrive(notaFile.name, notaFile.type, notaFile.buf, customName);
      notaUrl = up.url;
      notaName = up.name;
    } catch (e) {
      console.error("Upload nota gagal:", (e as Error).message);
      notaWarning = " Catatan tersimpan TAPI upload nota gagal (cek Drive API / service account).";
    }
  } else if (b.reuseNotaUrl) {
    // Pakai ulang nota yang sudah di-upload sebelumnya (tanpa upload lagi).
    notaUrl = String(b.reuseNotaUrl).slice(0, 500);
    notaName = b.reuseNotaName ? String(b.reuseNotaName).slice(0, 150) : "nota";
  }

  // Bahan BARU cuma boleh dibuat di pusat kalau data bahan diatur timetable.
  if (b.newBahan && (await bahanManaged())) return NextResponse.json({ error: BAHAN_LOCKED_MSG }, { status: 423 });

  const settings = await getSettings();
  const businessDate = businessDateKey(new Date(), settings.dayCutoffHour);
  const total = qty * unitPrice;

  const p = await prisma.purchase.create({
    data: {
      businessDate,
      category,
      itemName,
      qty,
      unit: b.unit ? String(b.unit).slice(0, 20) : null,
      unitPrice,
      total,
      note: b.note ? String(b.note).slice(0, 200) : null,
      notaUrl,
      notaName,
      userName: user.name,
    },
  });

  // Opsional: sekalian TAMBAH STOK bahan (mis. beli susu 2 liter → stok +2000 ml).
  // `newBahan` = barang BARU (belum ada di daftar) → dibuat dulu, lalu di-restok.
  let pack = null;
  let factorOverride = 1;
  if (b.newBahan) {
    const nbName = String(b.newBahan.name || itemName).trim().slice(0, 60);
    if (nbName) {
      const nbUnit = String(b.newBahan.unit || "pcs").slice(0, 20);
      const nbBuyUnit = b.newBahan.buyUnit ? String(b.newBahan.buyUnit).slice(0, 20) : null;
      // Auto Liter→ml / Kg→gram (×1000); pasangan tak dikenal → input manual.
      const nbFactor = autoBuyFactor(nbUnit, nbBuyUnit) ?? Math.max(1, Math.round(Number(b.newBahan.buyFactor) || 1));
      pack =
        (await prisma.packaging.findUnique({ where: { name: nbName } })) ??
        (await prisma.packaging.create({
          data: { name: nbName, unit: nbUnit, buyUnit: nbBuyUnit, buyFactor: nbFactor, stock: 0 },
        }));
      factorOverride = nbFactor;
    }
  } else if (b.restockPackagingId) {
    pack = await prisma.packaging.findUnique({ where: { id: String(b.restockPackagingId) } });
  }
  {
    const rQty = Math.round(Number(b.restockQty) || 0);
    if (pack && rQty > 0) {
      const factor = b.newBahan
        ? (b.restockMode === "buy" ? factorOverride : 1)
        : b.restockMode === "buy"
          ? Math.max(1, pack.buyFactor || 1)
          : 1;
      const delta = rQty * factor;
      const after = Math.max(0, pack.stock + delta);
      await prisma.$transaction([
        prisma.packaging.update({ where: { id: pack.id }, data: { stock: after } }),
        prisma.stockMovement.create({
          data: {
            packagingId: pack.id,
            type: "RESTOCK",
            delta,
            before: pack.stock,
            after,
            note: `Belanja: ${itemName}`,
            transactionId: p.id,
            userName: user.name,
          },
        }),
      ]);
    }
  }

  void syncOpsToSheet(); // mirror ke Google Sheet (tab Belanja + Restok_Log + Rekap_Harian)
  void refreshAvgCost().catch(() => null); // harga rata-rata bahan ikut berubah
  return NextResponse.json({ ok: true, id: p.id, total, notaUrl, notaName, notaWarning });
}

// Edit catatan belanja: nama / qty / harga / unit / keterangan / kategori.
// CATATAN: ini koreksi CATATAN (akuntansi) — stok yang sudah masuk saat belanja
// TIDAK ikut diubah (barang fisik sudah terlanjur masuk).
export async function PUT(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const id = b.id ? String(b.id) : "";
  if (!id) return NextResponse.json({ error: "id wajib" }, { status: 400 });

  const existing = await prisma.purchase.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Catatan tak ditemukan" }, { status: 404 });
  // Staf belanja cuma boleh koreksi catatannya SENDIRI (salah ketik), dan gak bisa jadiin GAJI.
  if (user.role === "BELANJA") {
    if (existing.userName !== user.name)
      return NextResponse.json({ error: "Hanya bisa mengedit catatan belanja sendiri" }, { status: 403 });
    if (b.category === "GAJI")
      return NextResponse.json({ error: "Akun staf belanja tidak bisa mencatat gaji" }, { status: 403 });
  }

  const data: {
    itemName?: string; category?: string; unit?: string | null;
    note?: string | null; qty?: number; unitPrice?: number; total?: number;
  } = {};
  if (b.itemName !== undefined) {
    const n = String(b.itemName || "").trim();
    if (!n) return NextResponse.json({ error: "Nama/deskripsi wajib" }, { status: 400 });
    data.itemName = n;
  }
  if (b.category !== undefined && ["BELANJA", "GAJI", "LAIN"].includes(b.category)) data.category = b.category;
  if (b.unit !== undefined) data.unit = b.unit ? String(b.unit).slice(0, 20) : null;
  if (b.note !== undefined) data.note = b.note ? String(b.note).slice(0, 200) : null;
  if (b.qty !== undefined || b.unitPrice !== undefined) {
    const qty = b.qty !== undefined ? Math.max(1, Math.round(Number(b.qty) || 1)) : existing.qty;
    const unitPrice = b.unitPrice !== undefined ? Math.round(Number(b.unitPrice) || 0) : existing.unitPrice;
    if (unitPrice <= 0) return NextResponse.json({ error: "Nominal harus > 0" }, { status: 400 });
    data.qty = qty;
    data.unitPrice = unitPrice;
    data.total = qty * unitPrice;
  }
  if (Object.keys(data).length === 0)
    return NextResponse.json({ error: "Tidak ada perubahan" }, { status: 400 });

  const p = await prisma.purchase.update({ where: { id }, data });
  void syncOpsToSheet();
  void refreshAvgCost().catch(() => null); // harga rata-rata bahan ikut berubah
  return NextResponse.json({ ok: true, id: p.id, total: p.total });
}

// Hapus catatan belanja: hanya admin atau user pemilik catatan
export async function DELETE(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id wajib" }, { status: 400 });

  const existing = await prisma.purchase.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Catatan tidak ditemukan" }, { status: 404 });

  // Selain admin, cuma pemilik catatan (KASIR akun HP bersama juga gak boleh hapus punya orang).
  // CATATAN: stok yang dulu ikut ditambah TIDAK dikurangi (movement gak tertaut ke purchase).
  if (user.role !== "ADMIN" && existing.userName !== user.name) {
    return NextResponse.json({ error: "Hanya bisa menghapus catatan belanja milik sendiri" }, { status: 403 });
  }

  // 1. Cari mutasi penambahan stok terkait belanja ini
  const move = await prisma.stockMovement.findFirst({
    where: {
      OR: [
        { transactionId: id },
        { note: `Belanja: ${existing.itemName}`, type: "RESTOCK" },
      ],
    },
    orderBy: { createdAt: "desc" },
  });

  // 2. Jika ada mutasi stok terkait, kurangi kembali stok fisik bahan & hapus log mutasi barang
  if (move && move.delta > 0) {
    const pack = await prisma.packaging.findUnique({ where: { id: move.packagingId } });
    if (pack) {
      const rollbackStock = Math.max(0, pack.stock - move.delta);
      await prisma.packaging.update({
        where: { id: pack.id },
        data: { stock: rollbackStock },
      });
    }
    await prisma.stockMovement.delete({ where: { id: move.id } });
  }

  // 3. Hapus catatan belanja
  await prisma.purchase.delete({ where: { id } });
  void syncOpsToSheet();
  void refreshAvgCost().catch(() => null);
  return NextResponse.json({ ok: true });
}

