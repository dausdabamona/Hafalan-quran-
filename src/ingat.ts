import { cariSurah, segmenAyat, type Ayat, type Surah } from './data';
import { ambilHafalan, db, type AlamatAyat, type KekuatanAyat, type Makna, type TandaTertukar } from './db';
import { arabPolos } from './hadits';
import { ayatHafal, hariIni, tambahHari, type EntriPerbaikan } from './jadwal';

// K-99 Ingat Berlapis (Tahap 1): satuan ulang = ayat. Ayat rapuh dipanggil dari isyarat
// (makna → lafaz, lafaz → makna, alamat → lafaz) dan dinilai sendiri Lancar / Ragu / Lupa.
//
//  Tingkat 0–4 berjarak JARAK_AYAT hari; Lancar di tingkat 4 → lulus (tingkat 5): ayat keluar
//  dari antrean dan kembali dijaga murojaah rukuk. Ayat dengan tingkat 0–1 disebut rapuh.
//  Ayat masuk antrean bila punya sinyal rapuh (tanda salah hafalan, sambungan tertukar,
//  Perbaiki ayat) yang lebih baru daripada penilaian terakhirnya.

export const JARAK_AYAT = [1, 1, 3, 7, 14];
export const TINGKAT_LULUS = JARAK_AYAT.length; // 5
export const TINGKAT_RAPUH = 1;
export const BATAS_RAPUH = 15;
export const PILIHAN_BATAS_RAPUH = [10, 15, 25];
export const KARTU_PER_SESI = 40; // batas atas; sesi biasanya berhenti karena anggaran waktu
// K-99 Tahap 2: anggaran menit per hari, dibagi rata dua sesi (Pagi & Malam).
export const ANGGARAN_BAWAAN = 20;
export const PILIHAN_ANGGARAN = [10, 15, 20, 30];
export const JAM_MULAI_MALAM = 14; // sebelum pukul 14.00 = sesi Pagi
export type SesiIngat = 'pagi' | 'malam';

export function sesiSaatIni(d: Date = new Date()): SesiIngat {
  return d.getHours() < JAM_MULAI_MALAM ? 'pagi' : 'malam';
}
// Kartu yang dinilai Lupa muncul lagi di sesi yang sama sesudah sekian kartu lain.
export const SELA_ULANG_LUPA = 3;

export type NilaiIngat = 'lancar' | 'ragu' | 'lupa';
export type JenisIsyarat = 'makna' | 'lafaz' | 'alamat' | 'pembeda';
export const URUTAN_ISYARAT: JenisIsyarat[] = ['makna', 'lafaz', 'alamat'];
export const SKOR_MIRIP = 0.6;

export function kunciAyat(surah: number, ayat: number): string {
  return `${surah}:${ayat}`;
}

// ---------- Sinyal rapuh ----------

export interface TandaRingkas {
  surah: number;
  ayat: number;
  terakhir: string; // ISO atau YYYY-MM-DD
  jenis?: string;
}

export interface TertukarRingkas {
  surah: number;
  ayatAsal: number;
  terakhir: string;
}

// Hari sinyal rapuh terbaru per ayat hafal ("surah:ayat" → YYYY-MM-DD).
export function sinyalRapuh(
  hafal: Set<string>,
  tandaSalah: TandaRingkas[],
  tertukar: TertukarRingkas[],
  perbaikan: Pick<EntriPerbaikan, 'surah' | 'ayat' | 'terakhir'>[],
): Map<string, string> {
  const hasil = new Map<string, string>();
  const catat = (surah: number, ayat: number, waktu: string) => {
    const k = kunciAyat(surah, ayat);
    if (!hafal.has(k) || !waktu) return;
    const h = waktu.slice(0, 10);
    if (!hasil.has(k) || hasil.get(k)! < h) hasil.set(k, h);
  };
  // K-83: hanya salah hafalan; panjang-pendek dan salah sebut tidak membuat ayat rapuh.
  for (const t of tandaSalah) if ((t.jenis ?? 'hafalan') === 'hafalan') catat(t.surah, t.ayat, t.terakhir);
  for (const t of tertukar) catat(t.surah, t.ayatAsal, t.terakhir);
  for (const p of perbaikan) catat(p.surah, p.ayat, p.terakhir);
  return hasil;
}

// ---------- Antrean ----------

export interface ButirIngat {
  kunci: string;
  surah: number;
  ayat: number;
  tingkat: number; // tingkat yang berlaku saat ini
  jatuhTempo: string;
  rapuhBaru: boolean; // sinyal rapuh lebih baru daripada penilaian terakhir
  ulangMalam?: boolean; // ayat tingkat 0 yang sudah dipanggil pagi ini, dipanggil lagi malam
}

// Tingkat dan jatuh tempo yang berlaku untuk satu ayat; null bila ayat tidak sedang dilatih.
export function keadaanAyat(
  k: string,
  e: KekuatanAyat | undefined,
  sinyal: string | undefined,
  hari: string,
  sesi?: SesiIngat,
): ButirIngat | null {
  const [surah, ayat] = k.split(':').map(Number);
  if (sinyal && (!e || sinyal > e.terakhir))
    return { kunci: k, surah, ayat, tingkat: 0, jatuhTempo: hari, rapuhBaru: true };
  if (!e || e.tingkat >= TINGKAT_LULUS) return null;
  // K-99 (3): ayat tingkat 0 dipanggil di kedua sesi — yang dinilai pagi ini muncul lagi malam.
  if (sesi === 'malam' && e.tingkat === 0 && e.terakhir === hari && e.sesiTerakhir === 'pagi')
    return { kunci: k, surah, ayat, tingkat: 0, jatuhTempo: hari, rapuhBaru: false, ulangMalam: true };
  return { kunci: k, surah, ayat, tingkat: e.tingkat, jatuhTempo: e.jatuhTempo, rapuhBaru: false };
}

// Semua ayat yang sedang dilatih (jatuh tempo atau belum).
export function semuaButir(
  hafal: Set<string>,
  kekuatan: Map<string, KekuatanAyat>,
  sinyal: Map<string, string>,
  hari: string,
  sesi?: SesiIngat,
): ButirIngat[] {
  const kunci = new Set([...kekuatan.keys(), ...sinyal.keys()]);
  const hasil: ButirIngat[] = [];
  for (const k of kunci) {
    if (!hafal.has(k)) continue;
    const b = keadaanAyat(k, kekuatan.get(k), sinyal.get(k), hari, sesi);
    if (b) hasil.push(b);
  }
  return hasil.sort(
    (a, b) =>
      a.tingkat - b.tingkat ||
      (a.jatuhTempo < b.jatuhTempo ? -1 : a.jatuhTempo > b.jatuhTempo ? 1 : 0) ||
      a.surah - b.surah ||
      a.ayat - b.ayat,
  );
}

// Antrean hari ini: yang paling rapuh dan paling lama tertunda di depan.
export function antreanHariIni(butir: ButirIngat[], hari: string): ButirIngat[] {
  return butir.filter((b) => b.jatuhTempo <= hari);
}

export function hitungRapuh(butir: ButirIngat[]): number {
  return butir.filter((b) => b.tingkat <= TINGKAT_RAPUH).length;
}

// ---------- Penilaian ----------

// Kekuatan ayat sesudah dinilai. Penilaian Lancar dihitung paling banyak sekali sehari;
// Ragu dan Lupa selalu berlaku.
export function setelahNilai(
  b: ButirIngat,
  e: KekuatanAyat | undefined,
  nilai: NilaiIngat,
  hari: string,
  sesi?: SesiIngat,
): KekuatanAyat {
  const hasil = hitungNilai(b, e, nilai, hari);
  return sesi ? { ...hasil, sesiTerakhir: sesi } : hasil;
}

function hitungNilai(b: ButirIngat, e: KekuatanAyat | undefined, nilai: NilaiIngat, hari: string): KekuatanAyat {
  const dasar: KekuatanAyat = e ?? {
    kunci: b.kunci,
    surah: b.surah,
    ayat: b.ayat,
    tingkat: b.tingkat,
    jatuhTempo: b.jatuhTempo,
    terakhir: hari,
    jumlah: 0,
    lupa: 0,
  };
  const jumlah = (dasar.jumlah ?? 0) + 1;
  if (nilai === 'lupa')
    return {
      ...dasar,
      tingkat: 0,
      jatuhTempo: tambahHari(hari, JARAK_AYAT[0]),
      terakhir: hari,
      jumlah,
      lupa: (dasar.lupa ?? 0) + 1,
    };
  if (nilai === 'ragu') {
    const tingkat = Math.min(b.tingkat, TINGKAT_LULUS - 1);
    return { ...dasar, tingkat, jatuhTempo: tambahHari(hari, 1), terakhir: hari, jumlah };
  }
  // Lancar: sudah dinilai hari ini dan bukan rapuh baru → tidak naik lagi.
  if (e && e.terakhir === hari && !b.rapuhBaru) return { ...dasar, jumlah };
  const tingkat = Math.min(b.tingkat + 1, TINGKAT_LULUS);
  return {
    ...dasar,
    tingkat,
    jatuhTempo: tingkat >= TINGKAT_LULUS ? '' : tambahHari(hari, JARAK_AYAT[tingkat]),
    terakhir: hari,
    jumlah,
  };
}

// Isyarat bergilir: makna → lafaz → alamat menurut jumlah penilaian ayat itu.
// K-99 Tahap 3: ayat yang punya pasangan mirip memakai giliran alamat untuk latihan pembeda.
export function jenisIsyarat(e: KekuatanAyat | undefined, punyaPasangan = false): JenisIsyarat {
  const j = URUTAN_ISYARAT[(e?.jumlah ?? 0) % URUTAN_ISYARAT.length];
  return j === 'alamat' && punyaPasangan ? 'pembeda' : j;
}

// ---------- Pasangan ayat mirip (K-99 Tahap 3, K-97 butir 3) ----------

export function kataPolos(teks: string): string[] {
  return arabPolos(teks)
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// Skor kemiripan dua ayat: Jaccard kata + 0,25 per kata awal yang sama (paling banyak 3).
export function skorMirip(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let sama = 0;
  for (const k of sa) if (sb.has(k)) sama++;
  const jaccard = sama / (sa.size + sb.size - sama);
  let awal = 0;
  while (awal < 3 && awal < a.length && awal < b.length && a[awal] === b[awal]) awal++;
  return jaccard + 0.25 * awal;
}

export interface Pasangan {
  surah: number;
  ayat: number;
  sumber: 'tertukar' | 'mirip';
}

// Pasangan ayat untuk latihan pembeda. Sambungan tertukar milik Firdaus didahulukan:
// di sambungan sesudah ayatAsal terbaca ayatKeliru, padahal seharusnya ayatAsal+1.
export function cariPasangan(
  surah: number,
  ayat: number,
  hafal: Set<string>,
  tertukar: Pick<TandaTertukar, 'surah' | 'ayatAsal' | 'ayatKeliru'>[],
  teks: (s: number, a: number) => string[] | undefined,
): Pasangan | null {
  for (const t of tertukar) {
    if (t.surah !== surah || !t.ayatKeliru) continue;
    const benar = t.ayatAsal + 1;
    const lain = ayat === benar ? t.ayatKeliru : ayat === t.ayatKeliru ? benar : 0;
    if (lain && lain !== ayat && hafal.has(kunciAyat(surah, lain))) return { surah, ayat: lain, sumber: 'tertukar' };
  }
  const sendiri = teks(surah, ayat);
  if (!sendiri || sendiri.length < 2) return null;
  let terbaik: Pasangan | null = null;
  let skor = SKOR_MIRIP - 1e-9; // skor sama dengan ambang sudah dihitung mirip
  for (const k of hafal) {
    const [s, a] = k.split(':').map(Number);
    if (s === surah && a === ayat) continue;
    const lain = teks(s, a);
    if (!lain || lain.length < 2) continue;
    const n = skorMirip(sendiri, lain);
    if (n > skor) {
      skor = n;
      terbaik = { surah: s, ayat: a, sumber: 'mirip' };
    }
  }
  return terbaik;
}

const cacheKata = new Map<string, string[]>();
function kataAyat(s: number, a: number): string[] | undefined {
  const k = kunciAyat(s, a);
  if (!cacheKata.has(k)) {
    const ay = cariSurah(s)?.ayat[a - 1];
    if (!ay) return undefined;
    // Kata ayat saja (tanpa basmalah di ayat pertama surah).
    cacheKata.set(k, kataPolos(ay.kata.map((x) => x.teks).join(' ')));
  }
  return cacheKata.get(k);
}

// ---------- Makna potongan ----------

export interface MaknaPotongan {
  isi: string;
  sendiri: boolean; // false = gabungan arti per kata ("arti bawaan")
}

// K-99 (6): makna susunan sendiri didahulukan; bila belum ada, arti bawaan berlabel.
export function maknaPotongan(surah: number, ayat: Ayat, makna: Map<string, Makna>): MaknaPotongan[] {
  return segmenAyat(ayat)
    .filter(Boolean)
    .map((s) => {
      const m = makna.get(`${surah}:${ayat.ayat}:${s.indeks}`)?.isi?.trim();
      return m ? { isi: m, sendiri: true } : { isi: s.maknaBawaan, sendiri: false };
    })
    .filter((p) => p.isi.trim() !== '');
}

// ---------- Akses database ----------

export interface DataIngat {
  hafal: Set<string>;
  kekuatan: Map<string, KekuatanAyat>;
  sinyal: Map<string, string>;
  butir: ButirIngat[];
}

export async function muatIngat(hari = hariIni(), sesi: SesiIngat = sesiSaatIni()): Promise<DataIngat> {
  const [hafalan, kekuatan, tanda, tertukar, perbaikan] = await Promise.all([
    ambilHafalan(),
    db.kekuatanAyat.toArray(),
    db.tandaSalah.toArray(),
    db.tandaTertukar.toArray(),
    db.perbaikan.toArray(),
  ]);
  const hafal = ayatHafal(hafalan);
  const peta = new Map(kekuatan.map((e) => [e.kunci, e]));
  const sinyal = sinyalRapuh(hafal, tanda, tertukar, perbaikan);
  return { hafal, kekuatan: peta, sinyal, butir: semuaButir(hafal, peta, sinyal, hari, sesi) };
}

export async function simpanNilai(
  b: ButirIngat,
  nilai: NilaiIngat,
  hari = hariIni(),
  sesi: SesiIngat = sesiSaatIni(),
): Promise<KekuatanAyat> {
  return db.transaction('rw', db.kekuatanAyat, async () => {
    const e = await db.kekuatanAyat.get(b.kunci);
    const baru = setelahNilai(b, e, nilai, hari, sesi);
    await db.kekuatanAyat.put(baru);
    return baru;
  });
}

export interface KartuIngat {
  butir: ButirIngat;
  surah: Surah;
  ayat: Ayat;
  isyarat: JenisIsyarat;
  pasangan?: { surah: Surah; ayat: Ayat; sumber: Pasangan['sumber']; dulu: boolean };
  makna: MaknaPotongan[];
  judul?: string; // judul ayat Tata Alamat (K-97)
}

export async function susunKartu(
  butir: ButirIngat[],
  kekuatan: Map<string, KekuatanAyat>,
  hafal: Set<string> = new Set(),
  acak: () => number = Math.random,
): Promise<KartuIngat[]> {
  const tertukar = await db.tandaTertukar.toArray();
  const hasil: KartuIngat[] = [];
  for (const b of butir) {
    const surah = cariSurah(b.surah);
    const ayat = surah?.ayat[b.ayat - 1];
    if (!surah || !ayat) continue;
    const [makna, judul] = await Promise.all([
      db.makna.where('[surah+ayat]').equals([b.surah, b.ayat]).toArray(),
      db.alamatAyat.get(`${b.surah}:${b.ayat}:judul`) as Promise<AlamatAyat | undefined>,
    ]);
    const p = cariPasangan(b.surah, b.ayat, hafal, tertukar, kataAyat);
    const sp = p ? cariSurah(p.surah) : undefined;
    const ap = p ? sp?.ayat[p.ayat - 1] : undefined;
    const pasangan = p && sp && ap ? { surah: sp, ayat: ap, sumber: p.sumber, dulu: acak() < 0.5 } : undefined;
    hasil.push({
      butir: b,
      surah,
      ayat,
      isyarat: jenisIsyarat(kekuatan.get(b.kunci), !!pasangan),
      pasangan,
      makna: maknaPotongan(b.surah, ayat, new Map(makna.map((m) => [m.kunci, m]))),
      judul: judul?.isi,
    });
  }
  return hasil;
}

// ---------- Setelan Ingat Berlapis (K-99 Tahap 2), ikut sinkron lewat tabel setelan ----------

export interface SetelanIngat {
  anggaran: number; // menit per hari, dibagi dua sesi
  batasRapuh: number; // hafalan baru ditahan bila ayat rapuh melebihi angka ini
}

export async function ambilSetelanIngat(): Promise<SetelanIngat> {
  const [a, b] = await Promise.all([db.setelan.get('anggaranIngat'), db.setelan.get('batasRapuh')]);
  const anggaran = Number(a?.nilai);
  const batas = Number(b?.nilai);
  return {
    anggaran: Number.isInteger(anggaran) && anggaran >= 4 && anggaran <= 120 ? anggaran : ANGGARAN_BAWAAN,
    batasRapuh: Number.isInteger(batas) && batas >= 1 && batas <= 200 ? batas : BATAS_RAPUH,
  };
}

export async function simpanSetelanIngat(x: Partial<SetelanIngat>): Promise<void> {
  if (x.anggaran !== undefined) await db.setelan.put({ kunci: 'anggaranIngat', nilai: x.anggaran });
  if (x.batasRapuh !== undefined) await db.setelan.put({ kunci: 'batasRapuh', nilai: x.batasRapuh });
}

// Menit untuk satu sesi (anggaran harian dibagi dua sesi).
export function menitSesi(anggaran: number): number {
  return Math.max(2, Math.round(anggaran / 2));
}

export interface RingkasIngat {
  sesi: SesiIngat;
  jatuhTempo: number; // ayat dipanggil di sesi ini
  rapuh: number;
  setelan: SetelanIngat;
  tahanBaru: boolean; // K-99 (4): hafalan baru ditahan
}

export async function ringkasIngat(hari = hariIni(), sesi: SesiIngat = sesiSaatIni()): Promise<RingkasIngat> {
  const [d, setelan] = await Promise.all([muatIngat(hari, sesi), ambilSetelanIngat()]);
  const rapuh = hitungRapuh(d.butir);
  return {
    sesi,
    jatuhTempo: antreanHariIni(d.butir, hari).length,
    rapuh,
    setelan,
    tahanBaru: rapuh > setelan.batasRapuh,
  };
}
