import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { cariSurah } from './data';
import { db, simpanKoreksi, type KekuatanAyat, type Makna } from './db';
import {
  cariPasangan,
  kataPolos,
  skorMirip,
  ambilSetelanIngat,
  antreanHariIni,
  menitSesi,
  ringkasIngat,
  sesiSaatIni,
  simpanSetelanIngat,
  hitungRapuh,
  jenisIsyarat,
  maknaPotongan,
  muatIngat,
  semuaButir,
  setelahNilai,
  simpanNilai,
  sinyalRapuh,
  TINGKAT_LULUS,
  type ButirIngat,
} from './ingat';

const hafal = new Set(['112:1', '112:2', '112:3', '112:4']);
const kekuatan = (k: string, x: Partial<KekuatanAyat>): KekuatanAyat => {
  const [surah, ayat] = k.split(':').map(Number);
  return {
    kunci: k,
    surah,
    ayat,
    tingkat: 0,
    jatuhTempo: '2026-11-30',
    terakhir: '2026-11-29',
    jumlah: 0,
    lupa: 0,
    ...x,
  };
};

describe('Ingat Berlapis — sinyal rapuh dan antrean (K-99)', () => {
  it('hanya salah hafalan, sambungan tertukar, dan Perbaiki ayat yang membuat ayat rapuh', () => {
    const s = sinyalRapuh(
      hafal,
      [
        { surah: 112, ayat: 1, terakhir: '2026-11-20T10:00:00Z' },
        { surah: 112, ayat: 2, terakhir: '2026-11-21T10:00:00Z', jenis: 'panjang' },
        { surah: 113, ayat: 1, terakhir: '2026-11-21T10:00:00Z' }, // belum hafal
      ],
      [{ surah: 112, ayatAsal: 3, terakhir: '2026-11-22T08:00:00Z' }],
      [{ surah: 112, ayat: 1, terakhir: '2026-11-25' }],
    );
    expect([...s.entries()].sort()).toEqual([
      ['112:1', '2026-11-25'],
      ['112:3', '2026-11-22'],
    ]);
  });

  it('sinyal yang lebih baru dari penilaian terakhir mengembalikan ayat ke tingkat 0 hari ini', () => {
    const peta = new Map([
      ['112:1', kekuatan('112:1', { tingkat: 3, jatuhTempo: '2026-12-05', terakhir: '2026-11-20' })],
      ['112:2', kekuatan('112:2', { tingkat: TINGKAT_LULUS, jatuhTempo: '', terakhir: '2026-11-20' })],
      ['112:4', kekuatan('112:4', { tingkat: 2, jatuhTempo: '2026-11-28', terakhir: '2026-11-25' })],
    ]);
    const sinyal = new Map([
      ['112:1', '2026-11-25'],
      ['112:2', '2026-11-10'], // lebih lama dari penilaian: tetap lulus
    ]);
    const butir = semuaButir(hafal, peta, sinyal, '2026-11-29');
    expect(butir.map((b) => [b.kunci, b.tingkat, b.rapuhBaru])).toEqual([
      ['112:1', 0, true],
      ['112:4', 2, false],
    ]);
    expect(antreanHariIni(butir, '2026-11-29')).toHaveLength(2);
    expect(hitungRapuh(butir)).toBe(1);
  });
});

describe('Ingat Berlapis — penilaian (K-99)', () => {
  const butir = (x: Partial<ButirIngat> = {}): ButirIngat => ({
    kunci: '112:1',
    surah: 112,
    ayat: 1,
    tingkat: 0,
    jatuhTempo: '2026-11-29',
    rapuhBaru: true,
    ...x,
  });

  it('Lancar naik bertahap 1–3–7–14 hari lalu lulus', () => {
    let e = setelahNilai(butir(), undefined, 'lancar', '2026-11-29');
    expect(e).toMatchObject({ tingkat: 1, jatuhTempo: '2026-11-30', jumlah: 1 });
    const jadwal: [string, number, string][] = [
      ['2026-11-30', 2, '2026-12-03'],
      ['2026-12-03', 3, '2026-12-10'],
      ['2026-12-10', 4, '2026-12-24'],
      ['2026-12-24', 5, ''],
    ];
    for (const [hari, tingkat, tempo] of jadwal) {
      e = setelahNilai(butir({ tingkat: e.tingkat, jatuhTempo: e.jatuhTempo, rapuhBaru: false }), e, 'lancar', hari);
      expect([e.tingkat, e.jatuhTempo]).toEqual([tingkat, tempo]);
    }
  });

  it('Lancar kedua di hari yang sama tidak menaikkan lagi; Ragu tetap; Lupa ke 0', () => {
    const e = setelahNilai(butir(), undefined, 'lancar', '2026-11-29');
    const lagi = setelahNilai(butir({ tingkat: 1, rapuhBaru: false }), e, 'lancar', '2026-11-29');
    expect([lagi.tingkat, lagi.jatuhTempo, lagi.jumlah]).toEqual([1, '2026-11-30', 2]);
    const ragu = setelahNilai(
      butir({ tingkat: 3, rapuhBaru: false }),
      kekuatan('112:1', { tingkat: 3 }),
      'ragu',
      '2026-11-29',
    );
    expect([ragu.tingkat, ragu.jatuhTempo]).toEqual([3, '2026-11-30']);
    const lupa = setelahNilai(
      butir({ tingkat: 3, rapuhBaru: false }),
      kekuatan('112:1', { tingkat: 3 }),
      'lupa',
      '2026-11-29',
    );
    expect([lupa.tingkat, lupa.jatuhTempo, lupa.lupa]).toEqual([0, '2026-11-30', 1]);
  });

  it('isyarat bergilir makna → lafaz → alamat', () => {
    expect(jenisIsyarat(undefined)).toBe('makna');
    expect(jenisIsyarat(kekuatan('112:1', { jumlah: 1 }))).toBe('lafaz');
    expect(jenisIsyarat(kekuatan('112:1', { jumlah: 2 }))).toBe('alamat');
    expect(jenisIsyarat(kekuatan('112:1', { jumlah: 3 }))).toBe('makna');
  });

  it('makna sendiri didahulukan; potongan tanpa makna sendiri memakai arti bawaan', () => {
    const ayat = cariSurah(112)!.ayat[0];
    const sendiri: Makna = {
      kunci: '112:1:0',
      surah: 112,
      ayat: 1,
      segmen: 0,
      isi: 'Katakanlah: Dialah Allah Yang Esa',
      diubah: '',
    };
    const m = maknaPotongan(112, ayat, new Map([[sendiri.kunci, sendiri]]));
    expect(m[0]).toEqual({ isi: 'Katakanlah: Dialah Allah Yang Esa', sendiri: true });
    const bawaan = maknaPotongan(112, ayat, new Map());
    expect(bawaan.every((x) => !x.sendiri && x.isi.length > 0)).toBe(true);
  });
});

describe('Ingat Berlapis — database (K-99)', () => {
  it('tanda salah dari murojaah memasukkan ayat ke antrean; penilaian tersimpan', async () => {
    const hari = '2026-11-29';
    await simpanKoreksi({ surah: 112, ayatAwal: 1, ayatAkhir: 4, tertukar: [], kataSalah: [], hari: '2026-11-27' });
    await simpanKoreksi({
      surah: 112,
      ayatAwal: 1,
      ayatAkhir: 4,
      tertukar: [],
      kataSalah: [{ ayat: 3, urutan: 1 }],
      hari: '2026-11-28',
    });
    const d = await muatIngat(hari);
    const antre = antreanHariIni(d.butir, hari);
    expect(antre.map((b) => b.kunci)).toContain('112:3');
    const b = antre.find((x) => x.kunci === '112:3')!;
    await simpanNilai(b, 'lancar', hari);
    expect(await db.kekuatanAyat.get('112:3')).toMatchObject({ tingkat: 1, jatuhTempo: '2026-11-30', terakhir: hari });
    const lagi = await muatIngat(hari);
    expect(antreanHariIni(lagi.butir, hari).map((x) => x.kunci)).not.toContain('112:3');
  });
});

describe('Ingat Berlapis Tahap 2 — dua sesi, anggaran, penahan (K-99)', () => {
  const b0: ButirIngat = { kunci: '112:1', surah: 112, ayat: 1, tingkat: 0, jatuhTempo: '2026-11-29', rapuhBaru: true };

  it('sesi dibagi pukul 14.00', () => {
    expect(sesiSaatIni(new Date(2026, 10, 29, 5, 30))).toBe('pagi');
    expect(sesiSaatIni(new Date(2026, 10, 29, 13, 59))).toBe('pagi');
    expect(sesiSaatIni(new Date(2026, 10, 29, 21, 0))).toBe('malam');
  });

  it('ayat tingkat 0 yang dinilai pagi dipanggil lagi malam, tidak lagi sesudahnya', () => {
    const pagi = setelahNilai(b0, undefined, 'lupa', '2026-11-29', 'pagi');
    expect(pagi).toMatchObject({ tingkat: 0, sesiTerakhir: 'pagi', jatuhTempo: '2026-11-30' });
    const peta = new Map([['112:1', pagi]]);
    expect(semuaButir(hafal, peta, new Map(), '2026-11-29', 'pagi')[0].jatuhTempo).toBe('2026-11-30');
    const malam = semuaButir(hafal, peta, new Map(), '2026-11-29', 'malam')[0];
    expect(malam).toMatchObject({ jatuhTempo: '2026-11-29', ulangMalam: true });
    const sesudah = setelahNilai(malam, pagi, 'lancar', '2026-11-29', 'malam');
    // Lancar di hari yang sama tidak menaikkan tingkat; malam ini sudah tidak muncul lagi.
    expect(sesudah).toMatchObject({ tingkat: 0, sesiTerakhir: 'malam' });
    expect(
      antreanHariIni(semuaButir(hafal, new Map([['112:1', sesudah]]), new Map(), '2026-11-29', 'malam'), '2026-11-29'),
    ).toHaveLength(0);
  });

  it('ayat yang naik ke tingkat 1 pagi tidak dipanggil lagi malam', () => {
    const pagi = setelahNilai(b0, undefined, 'lancar', '2026-11-29', 'pagi');
    expect(
      antreanHariIni(semuaButir(hafal, new Map([['112:1', pagi]]), new Map(), '2026-11-29', 'malam'), '2026-11-29'),
    ).toHaveLength(0);
  });

  it('setelan bawaan 20 menit & batas 15; tersimpan di setelan', async () => {
    expect(await ambilSetelanIngat()).toEqual({ anggaran: 20, batasRapuh: 15 });
    expect(menitSesi(20)).toBe(10);
    await simpanSetelanIngat({ anggaran: 30, batasRapuh: 10 });
    expect(await ambilSetelanIngat()).toEqual({ anggaran: 30, batasRapuh: 10 });
    await simpanSetelanIngat({ anggaran: 20, batasRapuh: 15 });
  });

  it('hafalan baru ditahan bila ayat rapuh melebihi batas', async () => {
    await simpanSetelanIngat({ batasRapuh: 1 });
    await simpanKoreksi({ surah: 113, ayatAwal: 1, ayatAkhir: 5, tertukar: [], kataSalah: [], hari: '2026-11-27' });
    await simpanKoreksi({
      surah: 113,
      ayatAwal: 1,
      ayatAkhir: 5,
      tertukar: [],
      kataSalah: [
        { ayat: 2, urutan: 1 },
        { ayat: 4, urutan: 1 },
      ],
      hari: '2026-11-28',
    });
    const r = await ringkasIngat('2026-11-29', 'pagi');
    expect(r.rapuh).toBeGreaterThan(1);
    expect(r.tahanBaru).toBe(true);
    await simpanSetelanIngat({ batasRapuh: 15 });
    expect((await ringkasIngat('2026-11-29', 'pagi')).tahanBaru).toBe(false);
  });
});

describe('Ingat Berlapis Tahap 3 — pasangan ayat mirip (K-99)', () => {
  const teks = (s: number, a: number) =>
    kataPolos(
      cariSurah(s)!
        .ayat[a - 1].kata.map((k) => k.teks)
        .join(' '),
    );

  it('pasangan dari kemiripan teks: lautan sujjirat ↔ fujjirat, Ash-Sharh 5 ↔ 6', () => {
    const hafal = new Set(['81:6', '82:3', '94:5', '94:6', '112:1', '114:1']);
    expect(cariPasangan(81, 6, hafal, [], teks)).toMatchObject({ surah: 82, ayat: 3, sumber: 'mirip' });
    expect(cariPasangan(94, 6, hafal, [], teks)).toMatchObject({ surah: 94, ayat: 5 });
    expect(cariPasangan(112, 1, hafal, [], teks)).toBeNull();
  });

  it('sambungan tertukar milik sendiri didahulukan', () => {
    const hafal = new Set(['78:4', '78:5', '78:7', '78:8']);
    // Sesudah ayat 4 terbaca ayat 7, padahal seharusnya ayat 5.
    const t = [{ surah: 78, ayatAsal: 4, ayatKeliru: 7 }];
    expect(cariPasangan(78, 5, hafal, t, teks)).toEqual({ surah: 78, ayat: 7, sumber: 'tertukar' });
    expect(cariPasangan(78, 7, hafal, t, teks)).toEqual({ surah: 78, ayat: 5, sumber: 'tertukar' });
  });

  it('giliran alamat menjadi pembeda bila ada pasangan', () => {
    expect(jenisIsyarat(kekuatan('81:6', { jumlah: 2 }), true)).toBe('pembeda');
    expect(jenisIsyarat(kekuatan('81:6', { jumlah: 0 }), true)).toBe('makna');
    expect(skorMirip(['a', 'b'], ['a', 'b'])).toBeCloseTo(1.5);
  });
});
