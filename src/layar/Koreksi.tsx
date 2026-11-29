import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsDownUp, Check, CheckCircle, FloppyDisk, Play, Stop, X } from '@phosphor-icons/react';
import { gulirKe } from '../komponen/gulir';
import { cariSurah, labelPotongan, type Kata, type Potongan } from '../data';
import { labelDaftarAyat, useAyatMurojaah } from '../komponen/useAyatMurojaah';
import {
  ambilRekamanSurah,
  ambilSyaratMantap,
  ambilTandaSurah,
  BATAS_BENAR_OTOMATIS,
  KALI_PERBAIKAN_TAMPIL,
  kunciAyat,
  kunciKata,
  simpanKoreksi,
  type HasilSimpan,
  type JenisSalah,
  type Rekaman,
  type TandaSurah,
} from '../db';
import PilihJenisSalah, { kelasJenis } from '../komponen/PilihJenisSalah';
import { ganti, hashPotongan } from '../navigasi';
import Kepala from '../komponen/Kepala';
import TeksAyat from '../komponen/TeksAyat';
import { ambilTandaMurojaah, kunciSesiRekam } from '../tandaMurojaah';
import TombolPutar from '../komponen/TombolPutar';

// Koreksi mandiri (F-03, F-06): dengarkan rekaman sambil melihat ayat, ketuk
// kata yang salah, tandai sambungan yang tertukar, lalu simpan sebagai satu sesi.
export default function LayarKoreksi({
  potongan,
  rukuk,
  sampai,
  perbaikan,
}: {
  potongan: Potongan;
  rukuk?: number;
  sampai?: number;
  perbaikan?: boolean;
}) {
  const surah = cariSurah(potongan.surah)!;
  const daftarSemua = useAyatMurojaah(potongan, rukuk);
  // K-53: murojaah yang dihentikan hanya mengoreksi ayat sampai titik berhenti.
  const daftarMuat = useMemo(
    () => (daftarSemua && sampai ? daftarSemua.filter((a) => a.ayat <= sampai) : daftarSemua),
    [daftarSemua, sampai],
  );
  const daftarAyat = daftarMuat ?? [];
  const [rekaman, setRekaman] = useState<Map<string, Rekaman>>(new Map());
  const [tanda, setTanda] = useState<TandaSurah>({ salah: new Map(), tertukar: new Map() });
  // K-72: tanda yang dibuat langsung saat murojaah ikut terisi di sini.
  const [salahSesi, setSalahSesi] = useState<Map<string, JenisSalah>>(() =>
    ambilTandaMurojaah(kunciSesiRekam(potongan, rukuk)),
  ); // "ayat:urutan" → jenis (K-83)
  const [pilihKata, setPilihKata] = useState<{ ayat: number; urutan: number; teks: string } | null>(null);
  const [sudahBenar, setSudahBenar] = useState<Set<string>>(new Set()); // tanda lama yang kini benar (K-57)
  const [tertukarSesi, setTertukarSesi] = useState<Map<number, number>>(new Map()); // ayatAsal → ayatKeliru
  const [hasil, setHasil] = useState<HasilSimpan | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const [diputar, setDiputar] = useState<number | null>(null); // nomor ayat yang sedang diputar
  const [syaratMantap, setSyaratMantap] = useState(3); // K-88

  useEffect(() => {
    ambilSyaratMantap().then(setSyaratMantap);
  }, []);

  useEffect(() => {
    ambilRekamanSurah(surah.nomor).then(setRekaman);
    ambilTandaSurah(surah.nomor).then(setTanda);
  }, [surah.nomor]);

  // K-83: ketuk kata → pilih jenis kesalahan (atau hapus).
  const ketukKata = (ayat: number, urutan: number, teks: string) => setPilihKata({ ayat, urutan, teks });
  const aturJenis = (ayat: number, urutan: number, j: JenisSalah | null) =>
    setSalahSesi((lama) => {
      const baru = new Map(lama);
      const k = `${ayat}:${urutan}`;
      if (j) baru.set(k, j);
      else baru.delete(k);
      return baru;
    });

  const aturTertukar = (ayatAsal: number, ayatKeliru: number | null) => {
    setTertukarSesi((lama) => {
      const baru = new Map(lama);
      if (ayatKeliru === null) baru.delete(ayatAsal);
      else baru.set(ayatAsal, ayatKeliru);
      return baru;
    });
  };

  const audioSemua = useMemo(
    () => daftarAyat.map((a) => rekaman.get(kunciAyat(surah.nomor, a.ayat))?.audio),
    // daftarAyat ditentukan oleh potongan dan ayat hafal yang dimuat
    [rekaman, daftarMuat],
  );

  const simpan = async () => {
    setMenyimpan(true);
    const isi = {
      surah: surah.nomor,
      ayatAwal: potongan.ayatAwal,
      ayatAkhir: potongan.ayatAkhir,
      kataSalah: [...salahSesi]
        .map(([k, jenis]) => {
          const [ayat, urutan] = k.split(':').map(Number);
          return { ayat, urutan, jenis };
        })
        // Hanya ayat yang dikoreksi (mis. murojaah dihentikan di tengah, K-53).
        .filter((k) => daftarAyat.some((a) => a.ayat === k.ayat)),
      tertukar: [...tertukarSesi].map(([ayatAsal, ayatKeliru]) => ({ ayatAsal, ayatKeliru })),
      // Ayat tidak berurutan (hafalan lama per ayat): catat ayat yang benar-benar dikoreksi.
      ...(daftarAyat.length !== potongan.ayatAkhir - potongan.ayatAwal + 1
        ? { ayat: daftarAyat.map((a) => a.ayat) }
        : {}),
      ...(sampai ? { sebagian: true } : {}),
      ...(perbaikan ? { perbaikan: true } : {}),
      sudahBenar: [...sudahBenar]
        .filter((k) => !salahSesi.has(k))
        .map((k) => {
          const [ayat, urutan] = k.split(':').map(Number);
          return { ayat, urutan };
        }),
    };
    // Murojaah rukuk memperbarui jadwal rukuk, bukan jadwal potongan (K-23).
    const sesi = await simpanKoreksi({ ...isi, rukuk });
    setMenyimpan(false);
    setHasil(sesi);
    window.scrollTo(0, 0);
  };

  if (hasil) {
    return (
      <>
        <Kepala
          judul={`Koreksi · ${surah.nama}`}
          sub={
            perbaikan
              ? `Perbaiki ${labelPotongan(potongan)}`
              : `${rukuk ? 'Murojaah rukuk' : 'Potongan'} ${rukuk && daftarAyat.length ? labelDaftarAyat(daftarAyat) : labelPotongan(potongan)}`
          }
        />
        <div className="hasil-koreksi">
          {!!hasil.tandaDihapus && (
            <p className="pesan-tanda-dihapus">
              {hasil.tandaDihapus} tanda kata yang sudah benar dihapus. Alhamdulillah.
            </p>
          )}
          <PesanMantap hasil={hasil} syarat={syaratMantap} />
          <PesanAturan hasil={hasil} />
          {hasil.lancar ? (
            <>
              <p className="hasil-besar">Lancar, alhamdulillah</p>
              <p>
                Tidak ada kesalahan baru pada sesi ini.
                {rukuk && sampai
                  ? ' Murojaah baru sampai ayat ' +
                    sampai +
                    ', jadi rukuk ini tetap di daftar Ulang hafalan sampai dibaca utuh.'
                  : ''}
              </p>
            </>
          ) : (
            <>
              <p className="hasil-besar">Koreksi tersimpan</p>
              <p>
                {hasil.kataSalah} kata dan {hasil.sambunganTertukar} sambungan ditandai
                {hasil.kataTajwid
                  ? `, ditambah ${hasil.kataTajwid} tanda tajwid (panjang-pendek/penyebutan) yang tidak mengubah jadwal`
                  : ''}
                . Tandanya akan tetap tersorot sebagai pengingat di sesi berikutnya
                {rukuk && !perbaikan && hasil.mutu !== 'kecil' ? ', dan rukuk ini diulang lagi besok.' : '.'}
              </p>
            </>
          )}
          <div className="aksi-lembar">
            <button
              className="tombol sekunder"
              onClick={() =>
                ganti(
                  hashPotongan(
                    'rekam',
                    potongan,
                    rukuk,
                    undefined,
                    perbaikan,
                    // K-88: pemantapan yang belum lancar diulang tetap dalam mode pemantapan.
                    !!hasil.mantap &&
                      hasil.mantap.ke <= syaratMantap &&
                      (hasil.mantap.ke > 1 || !hasil.mantap.naik) &&
                      !(hasil.mantap.ke === syaratMantap && hasil.mantap.naik),
                  ),
                )
              }
            >
              Rekam ulang
            </button>
            <button className="tombol utama" onClick={() => history.back()}>
              Kembali
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!daftarMuat) return null;

  return (
    <>
      {pilihKata && (
        <PilihJenisSalah
          kata={pilihKata.teks}
          jenisKini={salahSesi.get(`${pilihKata.ayat}:${pilihKata.urutan}`)}
          pilih={(j) => {
            aturJenis(pilihKata.ayat, pilihKata.urutan, j);
            setPilihKata(null);
          }}
          tutup={() => setPilihKata(null)}
        />
      )}
      <Kepala
        judul={`Koreksi · ${surah.nama}`}
        sub={
          perbaikan
            ? `Perbaiki ${labelPotongan(potongan)}`
            : `${rukuk ? 'Murojaah rukuk' : 'Potongan'} ${rukuk && daftarAyat.length ? labelDaftarAyat(daftarAyat) : labelPotongan(potongan)}`
        }
      />
      <p className="petunjuk">
        Putar rekaman sambil melihat ayat. Ketuk kata yang salah; ketuk lagi untuk membatalkan. Bila urutan ayat
        tertukar, ketuk ikon ⇅ di bawah ayatnya. Kata merah di bawah ayat pernah salah; ketuk bila kini sudah benar.
      </p>

      <ol className="daftar-ayat koreksi">
        {daftarAyat.map((a, i) => {
          const rek = rekaman.get(kunciAyat(surah.nomor, a.ayat));
          const berikut = daftarAyat[i + 1];
          return (
            <li key={a.ayat} id={`koreksi-${a.ayat}`}>
              <div className={'ayat' + (diputar === a.ayat ? ' diputar' : '')}>
                <div className="kepala-ayat">
                  <span>Ayat {a.ayat}</span>
                  {rek ? <TombolPutar audio={rek.audio} /> : <span className="redup">Belum ada rekaman</span>}
                </div>
                <TeksAyat
                  ayat={a}
                  ketukKata={(k) => ketukKata(a.ayat, k.urutan, k.teks)}
                  kelasKata={(k) => {
                    const kelas: string[] = [];
                    const lama = tanda.salah.get(kunciKata(surah.nomor, a.ayat, k.urutan));
                    const sesi = salahSesi.get(`${a.ayat}:${k.urutan}`);
                    if (lama) kelas.push('tanda-lama');
                    if (sesi) kelas.push('salah-sesi');
                    if (sesi || lama) kelas.push(kelasJenis(sesi ?? lama!.jenis));
                    return kelas.join(' ');
                  }}
                />
                <TandaLamaAyat
                  kata={a.kata.filter((k) => tanda.salah.has(kunciKata(surah.nomor, a.ayat, k.urutan)))}
                  jumlah={(k) => tanda.salah.get(kunciKata(surah.nomor, a.ayat, k.urutan))?.benarBeruntun ?? 0}
                  jenis={(k) => tanda.salah.get(kunciKata(surah.nomor, a.ayat, k.urutan))?.jenis}
                  salahLagi={(k) => salahSesi.has(`${a.ayat}:${k.urutan}`)}
                  benar={(k) => sudahBenar.has(`${a.ayat}:${k.urutan}`)}
                  ubah={(k) =>
                    setSudahBenar((lama) => {
                      const baru = new Set(lama);
                      const kunci = `${a.ayat}:${k.urutan}`;
                      if (baru.has(kunci)) baru.delete(kunci);
                      else baru.add(kunci);
                      return baru;
                    })
                  }
                />
              </div>
              {berikut && berikut.ayat === a.ayat + 1 && (
                <Sambungan
                  ayatAsal={a.ayat}
                  jumlahAyatSurah={surah.jumlahAyat}
                  pernah={tanda.tertukar.get(kunciAyat(surah.nomor, a.ayat))?.jumlah ?? 0}
                  keliru={tertukarSesi.get(a.ayat) ?? null}
                  atur={(n) => aturTertukar(a.ayat, n)}
                />
              )}
            </li>
          );
        })}
      </ol>

      {/* K-64: bilah bawah berupa ikon. */}
      <div className="bilah-aksi bilah-ikon-ringkas">
        <PutarSemua
          daftar={audioSemua}
          ayat={daftarAyat.map((a) => a.ayat)}
          saatPutar={(n) => {
            setDiputar(n);
            if (n !== null) gulirKe(document.getElementById(`koreksi-${n}`));
          }}
        />
        <button
          type="button"
          className="tombol utama ikon-utama"
          onClick={simpan}
          disabled={menyimpan}
          aria-label="Simpan koreksi"
          title="Simpan koreksi"
        >
          <span className="bulat">
            <FloppyDisk weight="fill" />
          </span>
          <span className="keterangan">{menyimpan ? 'Menyimpan…' : 'Simpan'}</span>
        </button>
      </div>
    </>
  );
}

// Penanda sambungan antar-ayat (K-15): lancar, atau tertukar dengan ayat tertentu.
function Sambungan({
  ayatAsal,
  jumlahAyatSurah,
  pernah,
  keliru,
  atur,
}: {
  ayatAsal: number;
  jumlahAyatSurah: number;
  pernah: number;
  keliru: number | null;
  atur: (n: number | null) => void;
}) {
  const seharusnya = ayatAsal + 1;
  const pilihan = Array.from({ length: jumlahAyatSurah }, (_, i) => i + 1).filter(
    (n) => n !== seharusnya && n !== ayatAsal,
  );
  // K-60: tampil sebagai ikon saja; keterangan lengkap lewat title/aria-label.
  const ket = `Sambungan ${ayatAsal} → ${seharusnya}${pernah > 0 ? `, pernah tertukar ${pernah}×` : ''}`;
  return (
    <div className={'sambungan ikon-saja' + (keliru !== null ? ' tertukar' : '')}>
      {keliru === null ? (
        <button
          type="button"
          className="ikon-sambungan"
          onClick={() => atur(pilihan[0] ?? null)}
          title={`${ket}. Ketuk bila tertukar.`}
          aria-label={`${ket}. Tandai tertukar`}
        >
          <ArrowsDownUp size={20} weight="bold" />
          {pernah > 0 && <span className="lencana">{pernah}×</span>}
        </button>
      ) : (
        <span className="pilih-keliru">
          <ArrowsDownUp size={20} weight="bold" aria-hidden="true" />
          <select
            value={keliru}
            onChange={(e) => atur(Number(e.target.value))}
            aria-label={`Sesudah ayat ${ayatAsal} terbaca ayat`}
            title={`Sesudah ayat ${ayatAsal} terbaca ayat`}
          >
            {pilihan.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <button type="button" className="ikon-sambungan" onClick={() => atur(null)} aria-label="Batal" title="Batal">
            <X size={18} weight="bold" />
          </button>
        </span>
      )}
    </div>
  );
}

// Memutar rekaman semua ayat potongan secara berurutan (F-02).
function PutarSemua({
  daftar,
  ayat,
  saatPutar,
}: {
  daftar: (Blob | undefined)[];
  ayat: number[];
  saatPutar: (ayat: number | null) => void;
}) {
  const el = useRef<HTMLAudioElement>(null);
  const urutan = useRef<string[]>([]);
  const nomor = useRef<number[]>([]); // nomor ayat untuk tiap rekaman di urutan
  const [main, setMain] = useState(false);

  useEffect(() => {
    urutan.current = daftar.filter((b): b is Blob => !!b).map((b) => URL.createObjectURL(b));
    nomor.current = ayat.filter((_, i) => !!daftar[i]);
    return () => urutan.current.forEach((u) => URL.revokeObjectURL(u));
  }, [daftar]); // eslint-disable-line react-hooks/exhaustive-deps

  const putarDari = (i: number) => {
    const a = el.current;
    if (!a || i >= urutan.current.length) {
      setMain(false);
      saatPutar(null);
      return;
    }
    saatPutar(nomor.current[i]);
    a.src = urutan.current[i];
    a.onended = () => putarDari(i + 1);
    a.play().catch(() => setMain(false));
  };

  const tekan = () => {
    if (main) {
      el.current?.pause();
      setMain(false);
      saatPutar(null);
    } else {
      setMain(true);
      putarDari(0);
    }
  };

  if (daftar.filter(Boolean).length < 2) return null;
  return (
    <>
      <audio ref={el} />
      <button
        type="button"
        className={'ikon-aksi' + (main ? ' nyala' : '')}
        onClick={tekan}
        aria-label={main ? 'Hentikan putar semua' : 'Putar semua rekaman'}
        title={main ? 'Hentikan putar semua' : 'Putar semua rekaman'}
      >
        <span className="bulat">{main ? <Stop weight="duotone" /> : <Play weight="duotone" />}</span>
      </button>
    </>
  );
}

// K-57: tanda kata lama di bawah ayat — ketuk "Sekarang sudah benar" untuk menghapusnya
// saat koreksi disimpan. Tanpa itu, tanda terhapus sendiri setelah 3 koreksi benar berturut-turut.
function TandaLamaAyat({
  kata,
  jumlah,
  salahLagi,
  benar,
  ubah,
  jenis,
}: {
  kata: Kata[];
  jumlah: (k: Kata) => number;
  jenis: (k: Kata) => JenisSalah | undefined;
  salahLagi: (k: Kata) => boolean;
  benar: (k: Kata) => boolean;
  ubah: (k: Kata) => void;
}) {
  if (kata.length === 0) return null;
  // K-60: ringkas — kata + ikon centang + hitungan, tanpa judul.
  return (
    <div className="tanda-lama-ayat" title="Pernah salah. Ketuk kata yang kini sudah benar.">
      {kata.map((k) => {
        const lagi = salahLagi(k);
        const ok = benar(k) && !lagi;
        const ket = lagi
          ? 'salah lagi'
          : ok
            ? 'ditandai sudah benar'
            : `pernah salah, benar ${jumlah(k)} dari ${BATAS_BENAR_OTOMATIS} kali berturut-turut`;
        return (
          <button
            key={k.urutan}
            type="button"
            className={'chip-tanda-lama ' + kelasJenis(jenis(k)) + (ok ? ' benar' : '')}
            onClick={() => ubah(k)}
            disabled={lagi}
            aria-pressed={benar(k)}
            aria-label={`${k.teks}: ${ket}. Ketuk bila sekarang sudah benar.`}
            title={ket}
          >
            {ok ? <CheckCircle size={18} weight="fill" /> : <Check size={16} weight="bold" />}
            <span className="arab" lang="ar" dir="rtl">
              {k.teks}
            </span>
            {!ok && !lagi && (
              <span className="ket">
                {jumlah(k)}/{BATAS_BENAR_OTOMATIS}
              </span>
            )}
            {lagi && <X size={14} weight="bold" />}
          </button>
        );
      })}
    </div>
  );
}

// K-88: hitungan pemantapan potongan hafalan baru sesudah koreksi.
function PesanMantap({ hasil, syarat }: { hasil: HasilSimpan; syarat: number }) {
  if (!hasil.mantap) return null;
  const { ke, naik } = hasil.mantap;
  if (ke > syarat) return null; // sudah mantap sebelumnya: pengulangan biasa
  if (ke === syarat)
    return naik ? (
      <p className="pesan-aturan selesai">Lancar pada {ke} hari berbeda: potongan ini sudah mantap, alhamdulillah.</p>
    ) : null;
  if (naik)
    return (
      <p className="pesan-aturan selesai">
        {ke === 1
          ? `Hari pertama lancar. Pemantapan dengan isyarat makna mulai besok, ${syarat - 1} hari lagi.`
          : `Pemantapan ke-${ke} dari ${syarat} lancar. ${syarat - ke} hari lagi sampai mantap.`}
      </p>
    );
  return (
    <p className="pesan-aturan">
      {hasil.lancar
        ? `Hari ini sudah terhitung (${ke} dari ${syarat}). Pemantapan berikutnya besok.`
        : `Masih ada salah hafalan: hitungan tetap ${ke} dari ${syarat}. Ulangi sampai lancar; potongan baru menunggu pemantapan ini lancar.`}
    </p>
  );
}

// K-62: penjelasan aturan jadwal yang berlaku sesudah koreksi disimpan.
function PesanAturan({ hasil }: { hasil: HasilSimpan }) {
  if (hasil.perbaikan) {
    if (hasil.perbaikanSelesai?.length)
      return <p className="pesan-aturan selesai">Perbaikan ayat {hasil.perbaikanSelesai.join(', ')} tuntas.</p>;
    return (
      <p className="pesan-aturan">
        {hasil.lancar
          ? 'Perbaikan tercatat. Ulangi sekali lagi besok.'
          : `Masih ada yang salah: ayat ini diperbaiki lagi besok dan lusa (${KALI_PERBAIKAN_TAMPIL}×).`}
      </p>
    );
  }
  if (!hasil.mutu || hasil.mutu === 'lancar' || !hasil.jumlahKata) return null;
  const bobot = hasil.kataSalah + hasil.sambunganTertukar;
  const persen = ((bobot / hasil.jumlahKata) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 });
  // K-99 (1): rukuk berjarak paling jauh turun satu tingkat; ayat yang salah masuk Ingat berlapis.
  const ayat = hasil.ayatDiperbaiki ?? [];
  return (
    <p className={'pesan-aturan' + (hasil.mutu === 'besar' ? ' besar' : '')}>
      {hasil.mutu === 'kecil' ? 'Kesalahan kecil' : 'Kesalahan'}: {bobot} dari {hasil.jumlahKata} kata ({persen}%).{' '}
      {ayat.length
        ? `Rukuk turun satu tingkat; ayat ${ayat.join(', ')} masuk Ingat berlapis untuk dipanggil sendiri.`
        : 'Rukuk yang sedang dihafal tetap diulang besok.'}
    </p>
  );
}
