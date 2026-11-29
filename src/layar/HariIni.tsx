import { useEffect, useMemo, useState } from 'react';
import {
  ArrowsClockwise,
  BellRinging,
  Brain,
  BookOpen,
  CheckCircle,
  Flame,
  Headphones,
  Link,
  ListChecks,
  Microphone,
  MoonStars,
  NotePencil,
  SunHorizon,
  Translate,
  Wrench,
  MapTrifold,
  MagnifyingGlass,
} from '@phosphor-icons/react';
import {
  angkaArab,
  cariAyat,
  cariRukuk,
  cariSurah,
  daftarSurah,
  juzAyat,
  JUMLAH_AYAT,
  labelPotongan,
  rukukSurah,
  segmenAyat,
  susunToken,
  type Ayat,
  type Potongan,
  type Rukuk,
  type Segmen,
} from '../data';
import {
  ambilHafalan,
  ambilJadwal,
  ratakanJadwal,
  ambilMaknaSurah,
  ambilSyaratMantap,
  batalkanHafalanBaru,
  db,
  type Makna,
  type Sesi,
  type TandaSalah,
  type TandaTertukar,
} from '../db';
import KartuTarget from '../komponen/KartuTarget';
import PerluPerhatian from '../komponen/PerluPerhatian';
import { ambilCatatanHari, ambilTarget, potonganDalamTarget, simpanTarget, warnaHariIni, type Target } from '../target';
import { hariLokal, rentetanHari } from '../kemajuan';
import {
  ayatHafal,
  BATAS_ULANG_MALAM,
  daftarPemantapan,
  daftarUlangHafalan,
  hafalanBaruTerakhir,
  hariIni,
  KALI_PERBAIKAN,
  kelompok,
  labelAyatHafal,
  pilihHafalanBaru,
  potonganBerikut,
  rukukBerjalan,
  rentangMurojaah,
  selesaiHariIni,
  selisihHari,
  type EntriHafalan,
  type EntriJadwal,
  type EntriPerbaikan,
  type Pemantapan,
} from '../jadwal';
import { hashHafal, hashPotongan, pergi } from '../navigasi';
import { pengingatTersedia } from '../pengingat';
import { peranSinkron } from '../sinkron/peran';
import Plat from '../komponen/Plat';
import { menitSesi, ringkasIngat, type RingkasIngat } from '../ingat';
import { kelasJenis, LABEL_JENIS } from '../komponen/PilihJenisSalah';
import { ayatPerluPerbaikan, type AyatPerluPerbaikan } from '../perluPerbaikan';
import LembarMakna from '../komponen/LembarMakna';
import KartuUsulanClaude from '../komponen/KartuUsulanClaude';

export function namaPotongan(p: Potongan): string {
  return `${cariSurah(p.surah)?.nama ?? p.surah} · ${labelPotongan(p)}`;
}

export function namaRukuk(r: Rukuk): string {
  const nama = cariSurah(r.surah)?.nama ?? String(r.surah);
  const semua = rukukSurah(r.surah);
  return semua.length > 1 ? `${nama} · rukuk ${semua.findIndex((x) => x.nomor === r.nomor) + 1}` : nama;
}

function baca(kunci: string): string | null {
  try {
    return localStorage.getItem(kunci);
  } catch {
    return null;
  }
}

function tulis(kunci: string, nilai: string | null) {
  try {
    if (nilai === null) localStorage.removeItem(kunci);
    else localStorage.setItem(kunci, nilai);
  } catch {
    // abaikan
  }
}

const LABEL_KELOMPOK = { berjalan: 'Berjalan', dekat: 'Dekat', lama: 'Lama' } as const;
const KELAS_TAG = { berjalan: 'tag tag-accent', dekat: 'tag tag-neutral', lama: 'tag tag-outline' } as const;
const JARAK = [1, 3, 7, 14, 30];

// Jumlah ayat per juz (untuk strip 30 juz), dihitung sekali.
let ayatPerJuz: number[] | null = null;
function totalAyatJuz(): number[] {
  if (!ayatPerJuz) {
    ayatPerJuz = Array(31).fill(0);
    for (const s of daftarSurah) for (let a = 1; a <= s.jumlahAyat; a++) ayatPerJuz[juzAyat(s.nomor, a)]++;
  }
  return ayatPerJuz;
}

function tanggalHijriah(d: Date): string {
  try {
    return new Intl.DateTimeFormat('id-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' })
      .format(d)
      .replace(/\s*(AH|H)$/, '');
  } catch {
    return '';
  }
}

// Tahap jarak murojaah: 0..4 untuk 1·3·7·14·30 hari; rukuk berjalan = tahap 0.
function tahapJarak(j: EntriJadwal): number {
  if (!j.lengkap && !j.sebagian) return 0;
  return Math.min(Math.max(j.tingkat, 0), JARAK.length - 1);
}

export default function LayarHariIni() {
  const hari = hariIni();
  const [hafalan, setHafalan] = useState<Map<string, EntriHafalan> | null>(null);
  const [jadwal, setJadwal] = useState<Map<number, EntriJadwal>>(new Map());
  const [lihatSemua, setLihatSemua] = useState(false);

  const [sesi, setSesi] = useState<Sesi[]>([]);
  const [tanda, setTanda] = useState<{ salah: TandaSalah[]; tertukar: TandaTertukar[] }>({ salah: [], tertukar: [] });
  const [target, setTarget] = useState<Target | null | undefined>(undefined);
  const [catatan, setCatatan] = useState<Record<string, 'hijau' | 'kuning'>>({});
  const [rekamanSalah, setRekamanSalah] = useState<AyatPerluPerbaikan[]>([]);
  const [syarat, setSyarat] = useState<number | null>(null); // K-88, dimuat dari setelan
  const [ingat, setIngat] = useState<RingkasIngat | null>(null); // K-99
  const [versi, setVersi] = useState(0); // naik → data dimuat ulang (mis. sesudah kembalikan ke belum hafal)

  useEffect(() => {
    ambilSyaratMantap().then(setSyarat);
    ambilHafalan().then(setHafalan);
    // K-99 (5): tumpukan jatuh tempo rukuk lama diratakan dulu (paling banyak 5 per hari).
    ratakanJadwal(hari)
      .catch(() => 0)
      .then(() => ambilJadwal())
      .then(setJadwal);
    db.sesi.toArray().then(setSesi);
    Promise.all([db.tandaSalah.toArray(), db.tandaTertukar.toArray()]).then(([salah, tertukar]) =>
      setTanda({ salah, tertukar }),
    );
    ambilTarget().then((t) => setTarget(t ?? null));
    ambilCatatanHari().then(setCatatan);
    ayatPerluPerbaikan(hari).then(setRekamanSalah);
    ringkasIngat(hari).then(setIngat);
  }, [versi]); // eslint-disable-line react-hooks/exhaustive-deps
  const rentetan = useMemo(
    () =>
      rentetanHari(
        sesi.map((s) => hariLokal(s.tanggal)),
        hari,
      ),
    [sesi, hari],
  );

  const hafal = useMemo(() => ayatHafal(hafalan ?? new Map()), [hafalan]);

  if (!hafalan || syarat === null) return null;

  // K-99 (5): satu front — potongan di rukuk berjalan didahulukan.
  const berjalan = rukukBerjalan(jadwal);
  const baru = pilihHafalanBaru(hafalan, hari, target ? potonganDalamTarget(target) : undefined, syarat, berjalan);
  // K-99 (4): hafalan baru ditahan selama ayat rapuh melebihi batas.
  const tahanBaru = !!ingat?.tahanBaru;
  // K-88: potongan yang sedang dimantapkan; tambah potongan dari target hanya bila semuanya lancar hari ini.
  const pemantapan = daftarPemantapan(hafalan, hari, syarat);
  const mantapBeres = pemantapan.every((x) => x.sudahHariIni && !x.goyah);
  const ulang = daftarUlangHafalan(jadwal, hari);
  const selesai = selesaiHariIni(jadwal, hari);
  const tampil = lihatSemua ? ulang : ulang.slice(0, BATAS_ULANG_MALAM);
  const jumlahHafal = hafal.size;
  const sekarang = new Date();
  const hijriah = tanggalHijriah(sekarang);

  // Strip 30 juz: persen ayat hafal per juz.
  const total = totalAyatJuz();
  const hafalJuz = Array(31).fill(0);
  for (const k of hafal) {
    const [s, a] = k.split(':').map(Number);
    hafalJuz[juzAyat(s, a)]++;
  }
  const juzBerjalan = baru.status === 'tamat' ? 0 : juzAyat(baru.potongan.surah, baru.potongan.ayatAwal);
  const persen = ((jumlahHafal / JUMLAH_AYAT) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 });

  const menu = [
    {
      judul: 'Latihan sambung ayat',
      pendek: 'Sambung ayat',
      isi: 'Satu ayat tampil, Anda melanjutkan ayat sesudahnya. Sambungan yang pernah tertukar didahulukan.',
      ikon: <Link size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/sambung'),
      mati: jumlahHafal < 2,
    },
    {
      judul: 'Tebak ayat dari arti',
      pendek: 'Tebak arti',
      isi: 'Arti satu ayat tampil, Anda menebak ayatnya dan membacanya dari hafalan, lalu periksa sendiri.',
      ikon: <Translate size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/tebak-arti'),
      mati: jumlahHafal < 1,
    },
    {
      judul: 'Tata Alamat',
      pendek: 'Tata alamat',
      isi: 'Judul makna untuk tiap ayat dan jembatan antar-ayat, agar lanjutan ayat dan nomornya jelas.',
      ikon: <MapTrifold size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/alamat'),
    },
    {
      judul: 'Murotal',
      pendek: 'Murotal',
      isi: 'Dengarkan rekaman murojaah Anda sendiri yang sudah dikoreksi dan bersih dari kesalahan.',
      ikon: <Headphones size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/murotal'),
    },
    ...(pengingatTersedia()
      ? [
          {
            judul: 'Pengingat ayat',
            pendek: 'Pengingat',
            isi: 'Ayat hafalan tampil sebagai kartu kecil saat Anda membuka media sosial.',
            ikon: <BellRinging size={30} weight="duotone" className="ikon" />,
            buka: () => pergi('#/pengingat'),
          },
        ]
      : []),
    ...(peranSinkron()
      ? [
          {
            judul: 'Sinkron HP ↔ Laptop',
            pendek: 'Sinkron',
            isi:
              peranSinkron() === 'pusat'
                ? 'Pasangkan Saku Hati di laptop lewat kode QR; data saling sinkron di Wi-Fi yang sama.'
                : 'Pasangkan dengan Saku Hati di HP lewat kode QR; data saling sinkron di Wi-Fi yang sama.',
            ikon: <ArrowsClockwise size={30} weight="duotone" className="ikon" />,
            buka: () => pergi('#/sinkron'),
          },
        ]
      : []),
    {
      judul: 'Jelajah mushaf',
      pendek: 'Mushaf',
      isi: 'Semua surah, 30 juz, Al-Fatihah sampai An-Nas. Tandai ayat yang sudah hafal.',
      ikon: <BookOpen size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/semua'),
    },
    {
      judul: 'Rukuk yang dihafal',
      pendek: 'Rukuk hafal',
      isi: 'Semua rukuk yang sudah masuk hafalan, untuk murojaah di luar jadwal.',
      ikon: <ListChecks size={30} weight="duotone" className="ikon" />,
      buka: () => pergi('#/rukuk'),
    },
  ];

  const barisUlang = (j: EntriJadwal, sudah: boolean) => {
    const r = cariRukuk(j.nomor)!;
    const rentang = rentangMurojaah(j, hafalan);
    const telat = selisihHari(j.jatuhTempo, hari);
    const k = kelompok(j);
    const tahap = tahapJarak(j);
    return (
      <li key={j.nomor}>
        <button
          className={'baris-koran' + (sudah ? ' sudah' : '')}
          disabled={!rentang || sudah}
          onClick={() => rentang && pergi(hashPotongan('rekam', rentang, j.nomor))}
        >
          <span className="isi">
            <span className="judul">
              <span className="nama">{namaRukuk(r)}</span>
              <span className={KELAS_TAG[k]}>{LABEL_KELOMPOK[k]}</span>
            </span>
            <span className="detail">
              {sudah
                ? 'sudah diulang hari ini'
                : `${rentang && !j.lengkap ? `hafal ${labelAyatHafal(j.nomor, hafalan)} dari ` : ''}ayat ${r.ayatAwal}–${r.ayatAkhir} · Juz ${juzAyat(r.surah, r.ayatAwal)}${k !== 'berjalan' ? ` · jarak ${JARAK[tahap]} hari` : ''}`}
            </span>
            <span className="tangga-jarak">
              <span className="anak" aria-label={`Tahap jarak ${JARAK[tahap]} hari`}>
                {JARAK.map((h, i) => (
                  <span key={h}>
                    <i className={i < tahap ? 'lewat' : i === tahap ? 'kini' : ''} />
                    {h}
                  </span>
                ))}
              </span>
              {!sudah && telat > 0 && <span className="telat">terlambat {telat} hari</span>}
            </span>
          </span>
          <span className="bulat-ikon">
            {sudah ? <CheckCircle weight="duotone" /> : <Microphone weight="duotone" />}
          </span>
        </button>
      </li>
    );
  };

  return (
    <>
      {/* K-48: kepala Kartu Modern — salam, tanggal, rentetan hari, cincin persentase hafalan. */}
      <header className="pahlawan">
        <div className="pahlawan-atas">
          <div className="pahlawan-salam">
            <span className="pahlawan-tanggal">
              {sekarang.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}
              {hijriah && ` · ${hijriah}`}
            </span>
            <h1>Assalamu'alaikum</h1>
          </div>
          {/* K-98 (B): pencarian umum. */}
          <button
            className="tombol-ikon pahlawan-cari"
            onClick={() => pergi('#/cari')}
            aria-label="Cari di Al-Qur'an dan Hadits"
          >
            <MagnifyingGlass size={20} weight="bold" />
          </button>
          <span className="pil-rentetan" title="Hari berturut-turut ada murojaah atau koreksi">
            <Flame size={18} weight="fill" /> {rentetan} hari
          </span>
        </div>
        <div className="pahlawan-kemajuan">
          <div
            className="cincin"
            style={{ ['--persen' as string]: `${Math.min(100, (jumlahHafal / JUMLAH_AYAT) * 100)}%` }}
            role="img"
            aria-label={`${persen} persen Al-Qur'an sudah dihafal`}
          >
            <span>{persen}%</span>
          </div>
          <div className="pahlawan-angka">
            <span className="jumlah">{jumlahHafal.toLocaleString('id-ID')} ayat</span>
            <span>
              sudah dihafal dari {JUMLAH_AYAT.toLocaleString('id-ID')}
              {juzBerjalan ? ` · Juz ${juzBerjalan} berjalan` : ''}
            </span>
          </div>
        </div>
        <div className="strip-juz" aria-hidden="true">
          {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
            <div
              key={n}
              className={n === juzBerjalan ? 'berjalan' : ''}
              title={`Juz ${n}: ${hafalJuz[n]} dari ${total[n]} ayat`}
            >
              <div style={{ height: `${total[n] ? (hafalJuz[n] / total[n]) * 100 : 0}%` }} />
            </div>
          ))}
        </div>
      </header>

      <main className="koran-isi">
        {target !== undefined && (
          <KartuTarget
            target={target}
            hafal={hafal}
            hari={hari}
            sesi={sesi}
            catatan={catatan}
            warnaKini={warnaHariIni(baru.status === 'selesai' || baru.status === 'tamat', ulang.length, selesai.length)}
            tambahPotongan={
              baru.status === 'selesai' && target && mantapBeres && !tahanBaru
                ? potonganBerikut(hafalan, potonganDalamTarget(target), berjalan)
                : undefined
            }
            hafalan={hafalan}
            sesuaikan={async (t) => {
              await simpanTarget(t);
              setTarget(t);
            }}
          />
        )}
        <KartuUsulanClaude />
        <HafalanBaru
          key={baru.status === 'tamat' ? 'tamat' : `${baru.status}:${baru.potongan.surah}:${baru.potongan.ayatAwal}`}
          baru={baru}
          hari={hari}
          pemantapan={pemantapan}
          syarat={syarat}
          tahan={tahanBaru ? ingat : null}
          terakhir={hafalanBaruTerakhir(hafalan)}
          ubah={() => setVersi((v) => v + 1)}
        />

        <section className="bagian kartu-ulang">
          <p className="kicker">
            <MoonStars size={18} weight="duotone" className="ikon" /> Ulang hafalan
            <span className="istilah">Sabqi &amp; Manzil · sebelum tidur</span>
          </p>
          <div className="ulang-angka">
            <Plat teks={String(ulang.length)} />
            <h2>
              {ulang.length
                ? 'rukuk jatuh tempo malam ini'
                : selesai.length
                  ? 'Alhamdulillah, semua rukuk sudah diulang'
                  : 'belum ada rukuk yang jatuh tempo'}
            </h2>
          </div>
          {(tampil.length > 0 || selesai.length > 0) && (
            <ul className="daftar-koran">
              {tampil.map((j) => barisUlang(j, false))}
              {selesai.slice(0, BATAS_ULANG_MALAM).map((j) => barisUlang(j, true))}
            </ul>
          )}
          {ulang.length > BATAS_ULANG_MALAM && (
            <button className="tautan" onClick={() => setLihatSemua((v) => !v)}>
              {lihatSemua ? `Tampilkan ${BATAS_ULANG_MALAM} saja` : `Tampilkan semua (${ulang.length})`}
            </button>
          )}
        </section>

        <KartuIngat ingat={ingat} />

        {/* K-99 (1): jadwal "Perbaiki ayat" K-62 dilebur ke Ingat berlapis; yang tampil di sini hanya
            rekaman terakhir yang masih salah (K-86). */}
        <KartuPerbaikan daftar={[]} rekamanSalah={rekamanSalah} hari={hari} />

        <PerluPerhatian hafal={hafal} tandaSalah={tanda.salah} tertukar={tanda.tertukar} />

        <section className="bagian kartu-menu" style={{ gap: 'var(--space-4)' }}>
          <p className="kicker">Juga di Saku Hati</p>
          {/* K-47: menu berupa ikon dengan label pendek; penjelasan tampil saat ditekan lama / disorot. */}
          <div className="menu-ikon">
            {menu.map((m) => (
              <button
                key={m.judul}
                onClick={m.buka}
                disabled={'mati' in m && m.mati}
                title={`${m.judul} — ${m.isi}`}
                aria-label={m.judul}
              >
                <span className="bulat">{m.ikon}</span>
              </button>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}

function HafalanBaru({
  baru,
  hari,
  pemantapan,
  syarat,
  tahan,
  terakhir,
  ubah,
}: {
  baru: ReturnType<typeof pilihHafalanBaru>;
  hari: string;
  pemantapan: Pemantapan[];
  syarat: number;
  tahan: RingkasIngat | null;
  terakhir?: EntriHafalan;
  ubah: () => void;
}) {
  const kunciSimai = baru.status === 'tamat' ? '' : `simai:${hari}:${baru.potongan.surah}:${baru.potongan.ayatAwal}`;
  const [simai, setSimai] = useState(() => (kunciSimai ? baca(kunciSimai) === '1' : false));
  const [makna, setMakna] = useState<Map<string, Makna>>(new Map());
  const [sunting, setSunting] = useState<{ ayat: Ayat; segmen: Segmen } | null>(null);
  const surahPotongan = baru.status === 'tamat' ? 0 : baru.potongan.surah;

  useEffect(() => {
    if (surahPotongan) ambilMaknaSurah(surahPotongan).then(setMakna);
  }, [surahPotongan]);

  const kepala = (
    <p className="kicker">
      <SunHorizon size={18} weight="duotone" className="ikon" /> Hafalan baru
      <span className="istilah">Sabaq · setelah Subuh</span>
    </p>
  );

  // K-88 (C): potongan yang sedang dimantapkan, direkam dengan isyarat makna.
  const blokMantap = pemantapan.length > 0 && (
    <div className="blok-mantap">
      <p className="sub-kicker">
        Pemantapan dulu <span className="istilah">isyarat makna · lancar {syarat} hari berbeda</span>
      </p>
      <ul className="daftar-koran">
        {pemantapan.map((x) => (
          <li key={x.entri.kunci}>
            <button
              className={'baris-koran' + (x.sudahHariIni ? ' sudah' : '')}
              disabled={x.sudahHariIni}
              onClick={() => pergi(hashPotongan('rekam', x.entri, undefined, undefined, undefined, true))}
            >
              <span className="isi">
                <span className="judul">
                  <span className="nama">{namaPotongan(x.entri)}</span>
                </span>
                <span className="detail">
                  {x.tuntas
                    ? 'mantap hari ini, alhamdulillah'
                    : x.sudahHariIni
                      ? `lancar hari ini · ${x.ke} dari ${syarat}`
                      : `pemantapan ke-${x.ke} dari ${syarat}`}
                  {!x.sudahHariIni && x.goyah && <span className="telat"> · terakhir masih ada salah hafalan</span>}
                </span>
              </span>
              <span className="bulat-ikon">
                {x.sudahHariIni ? <CheckCircle weight="duotone" /> : <Microphone weight="duotone" />}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  // K-88 (A): potongan hafalan baru terakhir bisa dikembalikan ke belum hafal.
  const kembalikan = terakhir && (
    <button
      className="tautan kecil tautan-kembalikan"
      onClick={async () => {
        const nama = namaPotongan(terakhir);
        if (
          !window.confirm(
            `Kembalikan ${nama} ke belum hafal?\n\nRekaman dan tanda kata tetap tersimpan. Potongan ini akan menjadi hafalan baru lagi.`,
          )
        )
          return;
        await batalkanHafalanBaru(terakhir.kunci, hari);
        ubah();
      }}
    >
      Kembalikan {namaPotongan(terakhir)} ke belum hafal
    </button>
  );

  if (baru.status === 'tamat') {
    return (
      <section className="bagian kartu-baru">
        {kepala}
        {blokMantap}
        <p className="selesai-hari-ini">Masya Allah, seluruh Al-Qur'an sudah masuk hafalan.</p>
        {kembalikan}
      </section>
    );
  }

  // K-88 (D1): potongan baru menunggu pemantapan hari ini lancar.
  if (baru.status === 'mantapkan') {
    const q = baru.potongan;
    return (
      <section className="bagian kartu-baru">
        {kepala}
        {blokMantap}
        <p className="menunggu-mantap">
          {pemantapan.some((x) => x.entri.kunci === `${q.surah}:${q.ayatAwal}-${q.ayatAkhir}`) ? (
            'Selesaikan pemantapan di atas hari ini.'
          ) : (
            <>
              Potongan baru berikutnya, <strong>{namaPotongan(q)}</strong>, terbuka setelah pemantapan di atas lancar
              hari ini. Hafalan yang sudah melekat lebih dulu, baru ditambah.
            </>
          )}
        </p>
        {kembalikan}
      </section>
    );
  }

  // K-99 (4): potongan baru ditahan selama ayat rapuh melebihi batas; ulang potongan kemarin tetap jalan.
  if (tahan && baru.status === 'baru') {
    return (
      <section className="bagian kartu-baru">
        {kepala}
        {blokMantap}
        <p className="menunggu-mantap">
          Hafalan baru berikutnya, <strong>{namaPotongan(baru.potongan)}</strong>, ditahan dulu: ada{' '}
          <strong>{tahan.rapuh} ayat rapuh</strong> (batas {tahan.setelan.batasRapuh}). Kuatkan lewat Ingat berlapis
          sampai di bawah batas, lalu hafalan baru terbuka lagi.
        </p>
        <button className="tombol utama" onClick={() => pergi('#/ingat')}>
          Ingat berlapis
        </button>
        {kembalikan}
      </section>
    );
  }

  const p = baru.potongan;
  const daftarAyat = Array.from({ length: p.ayatAkhir - p.ayatAwal + 1 }, (_, i) =>
    cariAyat(p.surah, p.ayatAwal + i),
  ).filter((a) => !!a);
  const jumlahAyat = p.ayatAkhir - p.ayatAwal + 1;

  return (
    <section className="bagian kartu-baru">
      {kepala}
      {blokMantap}
      <h2 className="judul-sabaq">
        {cariSurah(p.surah)?.nama}, {labelPotongan(p)}
      </h2>
      <p style={{ margin: 0, fontSize: 15 }}>
        Juz {juzAyat(p.surah, p.ayatAwal)} · {jumlahAyat === 1 ? 'satu ayat' : `${jumlahAyat} ayat`}
        {baru.status === 'ulang' && ' · diulang sampai lancar sebelum menambah yang baru'}
      </p>
      {/* K-59: semua ayat potongan, per potongan waqaf dengan artinya tepat di bawahnya. */}
      {daftarAyat.length > 0 && (
        <div className="pita-ayat">
          {daftarAyat.map((ayat) => {
            const token = susunToken(ayat);
            return (
              <div key={ayat.ayat} className="ayat-pita">
                {segmenAyat(ayat).map((g, n, semua) => (
                  <div key={g.indeks} className="segmen-pita">
                    <p className="arab" dir="rtl" lang="ar">
                      {token
                        .filter((t) => t.segmen === g.indeks)
                        .map((t) => t.teks)
                        .join(' ')}
                      {n === semua.length - 1 && <span> ﴿{angkaArab(ayat.ayat)}﴾</span>}
                    </p>
                    {/* K-84: ketuk arti → sunting makna potongan ini. */}
                    <button
                      type="button"
                      className="makna-pita bisa-sunting"
                      onClick={() => setSunting({ ayat, segmen: g })}
                      title="Sunting arti"
                    >
                      {makna.get(`${p.surah}:${ayat.ayat}:${g.indeks}`)?.isi ?? g.maknaBawaan}
                      {makna.has(`${p.surah}:${ayat.ayat}:${g.indeks}`) && (
                        <NotePencil size={14} weight="duotone" className="tanda-sunting" aria-label="arti disunting" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {sunting && (
        <LembarMakna
          surah={cariSurah(p.surah)!}
          ayat={sunting.ayat}
          segmen={sunting.segmen}
          awal={makna.get(`${p.surah}:${sunting.ayat.ayat}:${sunting.segmen.indeks}`)?.isi ?? ''}
          tutup={() => setSunting(null)}
          sesudahSimpan={async () => setMakna(await ambilMaknaSurah(p.surah))}
        />
      )}
      {baru.status === 'selesai' ? (
        <p className="selesai-hari-ini">
          <CheckCircle size={24} weight="duotone" className="ikon" /> Sudah dihafal hari ini.
          {syarat > 1
            ? ' Besok dimantapkan dulu, lalu potongan berikutnya, insya Allah.'
            : ' Potongan berikutnya besok pagi, insya Allah.'}
        </p>
      ) : (
        <>
          {/* K-88 (B): hafalan baru "makna dulu" — Pahami, Ikat, lalu Rekam. */}
          <ol className="langkah-koran">
            <li>
              <span className="no">1</span>
              <span>
                <strong>Pahami</strong> alur maknanya sampai bisa diceritakan tanpa melihat.
              </span>
            </li>
            <li>
              <span className="no">2</span>
              <span>
                <strong>Ikat</strong> lafaz per waqaf: baca, tutup, baca dari hafalan dengan isyarat arti.
              </span>
            </li>
            <li>
              <span className={'no' + (simai ? ' aktif' : '')}>✓</span>
              <label>
                <input
                  type="checkbox"
                  checked={simai}
                  onChange={(e) => {
                    setSimai(e.target.checked);
                    tulis(kunciSimai, e.target.checked ? '1' : null);
                  }}
                />
                <span>Sudah mendengar bacaan guru/qari (sima'i)</span>
              </label>
            </li>
            <li>
              <span className="no">3</span>
              <span>
                <strong>Rekam</strong> &amp; koreksi.
              </span>
            </li>
          </ol>
          <button className="tombol utama aksi-utama" onClick={() => pergi(hashHafal(p))}>
            <Translate weight="duotone" /> Mulai: pahami makna
          </button>
          <button className="tautan" onClick={() => pergi(hashPotongan('rekam', p))}>
            <Microphone weight="duotone" /> Langsung rekam &amp; koreksi
          </button>
        </>
      )}
      {kembalikan}
    </section>
  );
}

// K-62: ayat yang salah kecil saat murojaah rukuk, diulang sendiri besok dan lusa.
// K-99 Ingat Berlapis: ringkasan ayat yang dipanggil di sesi ini (Pagi / Malam).
function KartuIngat({ ingat }: { ingat: RingkasIngat | null }) {
  if (!ingat || (ingat.jatuhTempo === 0 && ingat.rapuh === 0)) return null;
  const namaSesi = ingat.sesi === 'pagi' ? 'Pagi' : 'Malam';
  return (
    <section className="bagian kartu-ulang">
      <p className="kicker">
        <Brain size={18} weight="duotone" className="ikon" /> Ingat berlapis
        <span className="istilah">
          sesi {namaSesi} · ±{menitSesi(ingat.setelan.anggaran)} menit
        </span>
      </p>
      <div className="ulang-angka">
        <Plat teks={String(ingat.jatuhTempo)} />
        <h2>
          {ingat.jatuhTempo ? `ayat dipanggil sesi ${namaSesi.toLowerCase()} ini` : 'Alhamdulillah, sesi ini tuntas'}
        </h2>
      </div>
      <p className={ingat.tahanBaru ? 'telat' : 'redup'}>
        {ingat.rapuh} ayat rapuh
        {ingat.tahanBaru && ` — di atas batas ${ingat.setelan.batasRapuh}, hafalan baru ditahan dulu`}
      </p>
      {ingat.jatuhTempo > 0 && (
        <button className="tombol utama" onClick={() => pergi('#/ingat')}>
          Mulai sesi
        </button>
      )}
    </section>
  );
}

function KartuPerbaikan({
  daftar,
  rekamanSalah,
  hari,
}: {
  daftar: EntriPerbaikan[];
  rekamanSalah: AyatPerluPerbaikan[];
  hari: string;
}) {
  const [semua, setSemua] = useState(false);
  if (daftar.length === 0 && rekamanSalah.length === 0) return null;
  // K-86: jadwal perbaikan K-62 lebih dulu, lalu ayat yang rekamannya masih salah (5 pertama).
  const batas = Math.max(0, 5 - daftar.length);
  const tampil = semua ? rekamanSalah : rekamanSalah.slice(0, batas);
  return (
    <section className="bagian kartu-perbaikan">
      <p className="kicker">
        <Wrench size={18} weight="duotone" className="ikon" /> Perbaiki ayat
        <span className="istilah">rekam ulang lalu koreksi</span>
      </p>
      <ul className="daftar-koran">
        {daftar.map((e) => {
          const telat = selisihHari(e.jatuhTempo, hari);
          const p = { surah: e.surah, ayatAwal: e.ayat, ayatAkhir: e.ayat };
          return (
            <li key={e.kunci}>
              <button className="baris-koran" onClick={() => pergi(hashPotongan('rekam', p, e.rukuk, undefined, true))}>
                <span className="isi">
                  <span className="judul">
                    <span className="nama">
                      {cariSurah(e.surah)?.nama} · ayat {e.ayat}
                    </span>
                  </span>
                  <span className="detail">
                    perbaikan ke-{KALI_PERBAIKAN - e.sisa + 1} dari {KALI_PERBAIKAN} · Juz {juzAyat(e.surah, e.ayat)}
                    {telat > 0 && <span className="telat"> · terlambat {telat} hari</span>}
                  </span>
                </span>
                <span className="bulat-ikon">
                  <Microphone weight="duotone" />
                </span>
              </button>
            </li>
          );
        })}
        {tampil.map((x) => {
          const p = { surah: x.surah, ayatAwal: x.ayat, ayatAkhir: x.ayat };
          return (
            <li key={`r${x.surah}:${x.ayat}`}>
              <button className="baris-koran" onClick={() => pergi(hashPotongan('rekam', p, x.rukuk, undefined, true))}>
                <span className="isi">
                  <span className="judul">
                    <span className="nama">
                      {cariSurah(x.surah)?.nama} · ayat {x.ayat}
                    </span>
                    {x.target && <span className="lencana-target">target</span>}
                  </span>
                  <span className="detail jumlah-jenis">
                    rekaman masih salah ·
                    {(['hafalan', 'panjang', 'sebut'] as const).map(
                      (j) =>
                        x.jenis[j] > 0 && (
                          <span key={j} className={'jumlah-jenis-butir ' + kelasJenis(j)} title={LABEL_JENIS[j]}>
                            <span className="titik-jenis" /> {x.jenis[j]}
                          </span>
                        ),
                    )}
                    {x.tertukar && <span className="jumlah-jenis-butir">⇅ tertukar</span>}
                  </span>
                </span>
                <span className="bulat-ikon">
                  <Microphone weight="duotone" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!semua && rekamanSalah.length > tampil.length && (
        <button className="tautan" onClick={() => setSemua(true)}>
          Lihat semua ({rekamanSalah.length})
        </button>
      )}
    </section>
  );
}
