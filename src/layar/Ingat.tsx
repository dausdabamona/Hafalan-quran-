import { useEffect, useRef, useState } from 'react';
import { ArrowCounterClockwise, Check, Eye, Question } from '@phosphor-icons/react';
import { gulirKe } from '../komponen/gulir';
import Kepala from '../komponen/Kepala';
import TeksAyat from '../komponen/TeksAyat';
import {
  ambilSetelanIngat,
  antreanHariIni,
  menitSesi,
  sesiSaatIni,
  hitungRapuh,
  KARTU_PER_SESI,
  muatIngat,
  SELA_ULANG_LUPA,
  simpanNilai,
  susunKartu,
  TINGKAT_RAPUH,
  type JenisIsyarat,
  type KartuIngat,
  type MaknaPotongan,
  type NilaiIngat,
} from '../ingat';
import { hariIni } from '../jadwal';

type Tahap = 'memanggil' | 'periksa';

const PERINTAH: Record<JenisIsyarat, { label: string; perintah: string }> = {
  makna: { label: 'Dari makna', perintah: 'Ucapkan lafaz ayat ini dari hafalan, lalu buka untuk memeriksa.' },
  lafaz: { label: 'Dari lafaz', perintah: 'Sebutkan maknanya dalam hati atau lisan, lalu buka untuk memeriksa.' },
  alamat: { label: 'Dari alamat', perintah: 'Ucapkan ayat pada alamat ini dari hafalan, lalu buka untuk memeriksa.' },
};

function DaftarMakna({ makna }: { makna: MaknaPotongan[] }) {
  const bawaan = makna.some((m) => !m.sendiri);
  return (
    <div className="arti-soal">
      <p className="kicker">Makna{bawaan && <span className="redup"> · arti bawaan</span>}</p>
      <ol>
        {makna.map((m, i) => (
          <li key={i} className={m.sendiri ? '' : 'redup'}>
            {m.isi}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Alamat({ k }: { k: KartuIngat }) {
  return (
    <div className="arti-soal">
      <p className="kicker">Alamat</p>
      <p className="hasil-besar">
        {k.surah.nama} · ayat {k.ayat.ayat}
      </p>
      {k.judul && <p>{k.judul}</p>}
    </div>
  );
}

// K-99 Ingat Berlapis (Tahap 1): ayat rapuh dipanggil dari isyarat, lalu dinilai sendiri.
export default function LayarIngat() {
  const [kartu, setKartu] = useState<KartuIngat[] | null>(null);
  const [indeks, setIndeks] = useState(0);
  const [tahap, setTahap] = useState<Tahap>('memanggil');
  const [hasil, setHasil] = useState({ lancar: 0, ragu: 0, lupa: 0 });
  const [info, setInfo] = useState({ jatuhTempo: 0, rapuh: 0 });
  const [menyimpan, setMenyimpan] = useState(false);
  // K-99 Tahap 2: anggaran waktu sesi; sesi berhenti sesudah kartu yang sedang dikerjakan bila waktu habis.
  const [sesi] = useState(() => sesiSaatIni());
  const [batasMs, setBatasMs] = useState(0);
  const [mulai] = useState(() => Date.now());
  const [waktuHabis, setWaktuHabis] = useState(false);
  const [jamKini, setKiniMs] = useState(() => Date.now());
  const refJawaban = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      const hari = hariIni();
      const [d, setelan] = await Promise.all([muatIngat(hari, sesi), ambilSetelanIngat()]);
      setBatasMs(menitSesi(setelan.anggaran) * 60_000);
      const antrean = antreanHariIni(d.butir, hari);
      setInfo({ jatuhTempo: antrean.length, rapuh: hitungRapuh(d.butir) });
      setKartu(await susunKartu(antrean.slice(0, KARTU_PER_SESI), d.kekuatan));
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => setKiniMs(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (tahap === 'periksa') gulirKe(refJawaban.current);
  }, [tahap]);

  if (!kartu) return null;
  const kini = waktuHabis ? undefined : kartu[indeks];
  const sisaMenit = batasMs ? Math.max(0, Math.ceil((batasMs - (jamKini - mulai)) / 60_000)) : 0;
  const namaSesi = sesi === 'pagi' ? 'Pagi' : 'Malam';

  const nilai = async (n: NilaiIngat) => {
    setMenyimpan(true);
    const e = await simpanNilai(kini!.butir, n, hariIni(), sesi);
    setMenyimpan(false);
    setHasil((h) => ({ ...h, [n]: h[n] + 1 }));
    if (batasMs && Date.now() - mulai >= batasMs) setWaktuHabis(true);
    if (n === 'lupa') {
      // Dipanggil lagi di sesi ini sesudah beberapa kartu, dengan isyarat berikutnya.
      const ulang: KartuIngat = {
        ...kini!,
        butir: { ...kini!.butir, tingkat: e.tingkat, jatuhTempo: e.jatuhTempo, rapuhBaru: false },
        isyarat: kini!.isyarat === 'makna' ? 'alamat' : 'makna',
      };
      setKartu((k) => {
        const salin = [...k!];
        salin.splice(Math.min(indeks + 1 + SELA_ULANG_LUPA, salin.length), 0, ulang);
        return salin;
      });
    }
    setTahap('memanggil');
    setIndeks((i) => i + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const dikerjakan = new Set(kartu.slice(0, indeks).map((k) => k.butir.kunci)).size;
  const sisa = Math.max(0, info.jatuhTempo - dikerjakan);

  return (
    <>
      <Kepala
        judul="Ingat berlapis"
        sub={
          kini
            ? `Sesi ${namaSesi} · kartu ${indeks + 1} dari ${kartu.length} · sisa ±${sisaMenit} menit`
            : `Sesi ${namaSesi} · selesai`
        }
      />

      {kartu.length === 0 && (
        <p className="petunjuk">
          Belum ada ayat rapuh yang jatuh tempo hari ini. Ayat masuk ke sini bila ada tanda salah hafalan, sambungan
          tertukar, atau Perbaiki ayat.
        </p>
      )}

      {kartu.length > 0 && !kini && (
        <div className="hasil-koreksi">
          <p className="hasil-besar">{waktuHabis ? 'Waktu sesi habis' : 'Sesi selesai'}</p>
          <p>
            {hasil.lancar} lancar, {hasil.ragu} ragu, {hasil.lupa} lupa.
            {sisa > 0 && ` Masih ${sisa} ayat menunggu; dilanjutkan di sesi berikutnya.`}
            {sesi === 'pagi' && hasil.lupa > 0 && ' Ayat yang lupa pagi ini dipanggil lagi malam nanti.'}
          </p>
          <p className="redup">
            Ayat rapuh (tingkat 0–{TINGKAT_RAPUH}) sebelum sesi ini: {info.rapuh}.
          </p>
          <div className="aksi-lembar">
            <button className="tombol utama" onClick={() => history.back()}>
              Kembali
            </button>
          </div>
        </div>
      )}

      {kini && (
        <div className="isi-rekam">
          <p className="status-ayat">
            <span>
              {PERINTAH[kini.isyarat].label}
              <span className="redup">
                {' · '}
                {kini.butir.tingkat <= TINGKAT_RAPUH ? 'rapuh' : `tingkat ${kini.butir.tingkat}`}
              </span>
            </span>
          </p>

          {kini.isyarat === 'makna' && <DaftarMakna makna={kini.makna} />}
          {kini.isyarat === 'lafaz' && (
            <div className="ayat kini">
              <TeksAyat ayat={kini.ayat} />
            </div>
          )}
          {kini.isyarat === 'alamat' && <Alamat k={kini} />}

          <p className="status-ayat">{PERINTAH[kini.isyarat].perintah}</p>

          {tahap === 'periksa' ? (
            <div className="ayat kini" ref={refJawaban}>
              <p className="label-ayat kicker">
                {kini.surah.nama} · ayat {kini.ayat.ayat}
              </p>
              {kini.isyarat !== 'lafaz' && <TeksAyat ayat={kini.ayat} />}
              {kini.isyarat !== 'makna' && <DaftarMakna makna={kini.makna} />}
            </div>
          ) : (
            <div className="teks-tertutup">Tertutup — panggil dari hafalan dulu</div>
          )}
        </div>
      )}

      {kini && (
        <div className="bilah-aksi bilah-ikon-ringkas">
          {tahap === 'memanggil' && (
            <button type="button" className="tombol utama ikon-utama" onClick={() => setTahap('periksa')} title="Buka">
              <span className="bulat">
                <Eye weight="fill" />
              </span>
              <span className="keterangan">Buka</span>
            </button>
          )}
          {tahap === 'periksa' && (
            <>
              <button
                type="button"
                className="ikon-aksi"
                onClick={() => nilai('lupa')}
                disabled={menyimpan}
                aria-label="Lupa"
                title="Lupa"
              >
                <span className="bulat salah">
                  <ArrowCounterClockwise weight="bold" />
                </span>
                <span className="keterangan">Lupa</span>
              </button>
              <button
                type="button"
                className="ikon-aksi"
                onClick={() => nilai('ragu')}
                disabled={menyimpan}
                aria-label="Ragu"
                title="Ragu"
              >
                <span className="bulat">
                  <Question weight="bold" />
                </span>
                <span className="keterangan">Ragu</span>
              </button>
              <button
                type="button"
                className="tombol utama ikon-utama"
                onClick={() => nilai('lancar')}
                disabled={menyimpan}
                title="Lancar"
              >
                <span className="bulat">
                  <Check weight="bold" />
                </span>
                <span className="keterangan">Lancar</span>
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
