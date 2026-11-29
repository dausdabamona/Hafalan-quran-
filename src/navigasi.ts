import { cariSurah, type Potongan } from './data';
import type { Rentang } from './murotal';

// Navigasi berbasis hash: tombol kembali Android ikut berfungsi lewat riwayat WebView.
export type Layar =
  | { nama: 'hari-ini' }
  | { nama: 'daftar' }
  | { nama: 'sambung' }
  | { nama: 'tebak-arti' }
  | { nama: 'ingat' }
  | { nama: 'surah'; nomor: number; ayat?: number; tandai?: boolean }
  | { nama: 'rekam'; potongan: Potongan; rukuk?: number; perbaikan?: boolean; mantap?: boolean }
  | { nama: 'hafal'; potongan: Potongan }
  | { nama: 'koreksi'; potongan: Potongan; rukuk?: number; sampai?: number; perbaikan?: boolean }
  | { nama: 'rukuk' }
  | { nama: 'tentang' }
  | { nama: 'lainnya' }
  | { nama: 'kemajuan' }
  | { nama: 'target' }
  | { nama: 'pilih-murotal'; tanpaAlih?: boolean }
  | { nama: 'pengingat' }
  | { nama: 'sinkron' }
  | { nama: 'usulan-claude' }
  | { nama: 'daftar-alamat' }
  | { nama: 'cari'; q?: string }
  | { nama: 'juz'; nomor: number }
  | { nama: 'alamat'; rukuk: number }
  | { nama: 'cadangan' }
  | { nama: 'data-hadits' }
  | { nama: 'kitab-hadits'; cari?: string; kitab?: string }
  | { nama: 'hadits-tersimpan' }
  | { nama: 'bagian-hadits'; kitab: string }
  | { nama: 'daftar-hadits'; kitab: string; bagian: number }
  | { nama: 'hadits'; kitab: string; nomor: number }
  | { nama: 'murotal'; rentang: Rentang; putar?: boolean };

function bacaPotongan(nomor: string, awal: string, akhir: string): Potongan | null {
  const surah = cariSurah(Number(nomor));
  const a = Number(awal);
  const b = Number(akhir);
  if (!surah || a < 1 || b < a || b > surah.jumlahAyat) return null;
  return { surah: surah.nomor, ayatAwal: a, ayatAkhir: b };
}

export function bacaHash(): Layar {
  const h = window.location.hash;
  // #/surah/N/tandai membuka layar surah langsung dalam mode tandai hafal per ayat (K-36).
  let m = /^#\/surah\/(\d+)\/tandai$/.exec(h);
  if (m && cariSurah(Number(m[1]))) return { nama: 'surah', nomor: Number(m[1]), tandai: true };
  m = /^#\/surah\/(\d+)(?:\/(\d+))?$/.exec(h);
  if (m && cariSurah(Number(m[1])))
    return { nama: 'surah', nomor: Number(m[1]), ayat: m[2] ? Number(m[2]) : undefined };
  // Akhiran /r<nomor> menandai murojaah per rukuk (K-23).
  // Akhiran /s<ayat> (K-53): murojaah dihentikan, koreksi hanya sampai ayat itu.
  // Akhiran /p (K-62): sesi "Perbaiki ayat". Akhiran /m (K-88): rekam pemantapan hafalan baru.
  m = /^#\/(rekam|koreksi)\/(\d+)\/(\d+)-(\d+)(?:\/r(\d+))?(?:\/s(\d+))?(\/p)?(\/m)?$/.exec(h);
  if (m) {
    const p = bacaPotongan(m[2], m[3], m[4]);
    const rukuk = m[5] ? Number(m[5]) : undefined;
    const perbaikan = m[7] ? true : undefined;
    if (p && m[1] === 'koreksi')
      return { nama: 'koreksi', potongan: p, rukuk, sampai: m[6] ? Number(m[6]) : undefined, perbaikan };
    if (p) return { nama: 'rekam', potongan: p, rukuk, perbaikan, ...(m[8] ? { mantap: true } : {}) };
  }
  // K-88 (B): hafalan baru "makna dulu" — Pahami, Ikat, lalu Rekam.
  m = /^#\/hafal\/(\d+)\/(\d+)-(\d+)$/.exec(h);
  if (m) {
    const p = bacaPotongan(m[1], m[2], m[3]);
    if (p) return { nama: 'hafal', potongan: p };
  }
  // Murotal (K-28): #/murotal, #/murotal/hafalan, #/murotal/juz/N, #/murotal/S/A-B
  if (h === '#/murotal') return { nama: 'pilih-murotal' };
  // K-82: #/murotal/pilih menampilkan pilihan tanpa otomatis masuk ke target.
  if (h === '#/murotal/pilih') return { nama: 'pilih-murotal', tanpaAlih: true };
  if (h === '#/murotal/target') return { nama: 'murotal', rentang: { jenis: 'target' } };
  if (h === '#/murotal/target/putar') return { nama: 'murotal', rentang: { jenis: 'target' }, putar: true };
  if (h === '#/murotal/selain-target') return { nama: 'murotal', rentang: { jenis: 'selain-target' } };
  if (h === '#/pengingat') return { nama: 'pengingat' };
  if (h === '#/sinkron') return { nama: 'sinkron' };
  if (h === '#/usulan-claude') return { nama: 'usulan-claude' };
  // K-98: Baca per juz — #/juz/N
  m = /^#\/juz\/(\d+)$/.exec(h);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 30) return { nama: 'juz', nomor: Number(m[1]) };
  // K-98 (B): pencarian umum — #/cari, #/cari?q=...
  if (h === '#/cari') return { nama: 'cari' };
  if (h.startsWith('#/cari?'))
    return { nama: 'cari', q: new URLSearchParams(h.slice('#/cari?'.length)).get('q') ?? '' };
  // K-97: Tata Alamat — #/alamat (daftar rukuk Juz 30), #/alamat/r<n> (satu rukuk).
  if (h === '#/alamat') return { nama: 'daftar-alamat' };
  m = /^#\/alamat\/r(\d+)$/.exec(h);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 556) return { nama: 'alamat', rukuk: n };
  }
  if (h === '#/cadangan') return { nama: 'cadangan' };
  if (h === '#/data-hadits') return { nama: 'data-hadits' };
  // K-76: hadits lengkap — #/hadits, #/hadits/bukhari, #/hadits/bukhari/g2, #/hadits/bukhari/740
  if (h === '#/hadits') return { nama: 'kitab-hadits' };
  if (h === '#/hadits/tersimpan') return { nama: 'hadits-tersimpan' };
  // K-78: kata kunci pencarian disimpan di alamat, mis. #/hadits?q=puasa&k=bukhari
  if (h.startsWith('#/hadits?')) {
    const p = new URLSearchParams(h.slice('#/hadits?'.length));
    return { nama: 'kitab-hadits', cari: p.get('q') ?? '', kitab: p.get('k') ?? undefined };
  }
  m = /^#\/hadits\/([a-z]+)(?:\/(g?)(\d+))?$/.exec(h);
  if (m) {
    if (!m[3]) return { nama: 'bagian-hadits', kitab: m[1] };
    if (m[2]) return { nama: 'daftar-hadits', kitab: m[1], bagian: Number(m[3]) };
    return { nama: 'hadits', kitab: m[1], nomor: Number(m[3]) };
  }
  if (h === '#/murotal/hafalan') return { nama: 'murotal', rentang: { jenis: 'hafalan' } };
  // Dari shortcut layar utama (K-42): langsung diputar.
  if (h === '#/murotal/hafalan/putar') return { nama: 'murotal', rentang: { jenis: 'hafalan' }, putar: true };
  m = /^#\/murotal\/juz\/(\d+)$/.exec(h);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 30)
    return { nama: 'murotal', rentang: { jenis: 'juz', nomor: Number(m[1]) } };
  m = /^#\/murotal\/(\d+)\/(\d+)-(\d+)$/.exec(h);
  if (m) {
    const p = bacaPotongan(m[1], m[2], m[3]);
    if (p) return { nama: 'murotal', rentang: { jenis: 'ayat', ...p } };
  }
  if (h === '#/rukuk') return { nama: 'rukuk' };
  if (h === '#/tentang') return { nama: 'tentang' };
  if (h === '#/lainnya') return { nama: 'lainnya' };
  if (h === '#/kemajuan') return { nama: 'kemajuan' };
  if (h === '#/target') return { nama: 'target' };
  if (h === '#/semua') return { nama: 'daftar' };
  if (h === '#/sambung') return { nama: 'sambung' };
  if (h === '#/tebak-arti') return { nama: 'tebak-arti' };
  if (h === '#/ingat') return { nama: 'ingat' };
  return { nama: 'hari-ini' };
}

export function hashPotongan(
  jenis: 'rekam' | 'koreksi',
  p: Potongan,
  rukuk?: number,
  sampai?: number,
  perbaikan?: boolean,
  mantap?: boolean,
): string {
  return `#/${jenis}/${p.surah}/${p.ayatAwal}-${p.ayatAkhir}${rukuk ? `/r${rukuk}` : ''}${sampai ? `/s${sampai}` : ''}${perbaikan ? '/p' : ''}${mantap ? '/m' : ''}`;
}

// K-88 (B): layar hafalan baru tiga langkah.
export function hashHafal(p: Potongan): string {
  return `#/hafal/${p.surah}/${p.ayatAwal}-${p.ayatAkhir}`;
}

export function pergi(hash: string) {
  window.location.hash = hash;
}

// Mengganti layar tanpa menambah riwayat (mis. dari Rekam langsung ke Koreksi).
export function ganti(hash: string) {
  window.location.replace(hash);
}
