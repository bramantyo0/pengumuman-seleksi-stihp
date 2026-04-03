import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import QRCode from "qrcode.react";

// ─── CONFIG ────────────────────────────────────────────────────────────────
const TARGET_TIME = new Date("2026-04-05T20:00:00+07:00");
const WORLDTIME_API = "https://timeapi.io/api/time/current/zone?timeZone=Asia/Jakarta";
const CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vS-K7t4ypnrZ8YTsVPm3iaZPO4VZlRDGP-YgrJ3FVyP9iELkuoeduqkS1rjztxh7Z4s1PuSmxe-7nRv/pub?gid=0&single=true&output=csv";
const PTN_NAME = "Sekolah Tinggi Ilmu Hukum Pemerintahan (STIHP)";
const MAX_ATTEMPTS = 3;
const LOCK_SECONDS = 60;

// ─── CSV PARSER ────────────────────────────────────────────────────────────
// RFC-4180 compliant: handles quoted fields with inner commas/newlines
function parseCSVLine(line) {
  const fields = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === "," && !inQ) {
      fields.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function parseCSV(rawText) {
  const lines = rawText.trim().split(/\r?\n/);
  const map = {};
  // Skip header row: if first cell of row 0 is non-numeric, treat as header
  const first = parseCSVLine(lines[0] || "");
  const startIdx = /^\d/.test(first[0]) ? 0 : 1;
  for (let i = startIdx; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    // Kolom: A(0)=NoPeserta, B(1)=Username, C(2)=Prodi, D(3)=Status
    const key = (cols[0] || "").toUpperCase().trim();
    if (!key) continue;
    
    map[key] = {
      noPeserta: cols[0] || "",
      nama:      cols[1] || "",
      prodi:     cols[2] || "",
      status:    (cols[3] || "").trim(),
      angkatan:  "",
    };
  }
  return map;
}

// ─── UTILS ─────────────────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
const toHMS = (secs) => ({
  h: Math.floor(secs / 3600),
  m: Math.floor((secs % 3600) / 60),
  s: secs % 60,
});

// ─── COUNTDOWN UNIT ────────────────────────────────────────────────────────
function CountdownUnit({ value, label }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <motion.div
        key={value}
        initial={{ y: -8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.22 }}
        style={{ fontFamily: "'DM Mono', monospace" }}
        className="w-[72px] h-[72px] flex items-center justify-center rounded-2xl bg-white/70 backdrop-blur border border-white shadow-md text-3xl font-bold text-slate-800"
      >
        {pad(value)}
      </motion.div>
      <span
        style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase"
      >
        {label}
      </span>
    </div>
  );
}

// ─── COUNTDOWN SCREEN ──────────────────────────────────────────────────────
function CountdownScreen({ secondsLeft }) {
  const { h, m, s } = toHMS(secondsLeft);
  return (
    <motion.div
      key="countdown"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.5 }}
      className="flex flex-col items-center gap-8 text-center"
    >
      <div className="inline-flex items-center gap-2 bg-white/60 backdrop-blur border border-white/80 rounded-full px-4 py-1.5">
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
        <span style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          className="text-[11px] font-semibold tracking-[0.18em] text-slate-500 uppercase">
          Pengumuman Belum Dibuka
        </span>
      </div>

      <div>
        <h1 style={{ fontFamily: "'Playfair Display', serif" }}
          className="text-3xl font-extrabold text-slate-800 leading-tight">
          Pengumuman Seleksi Mandiri
        </h1>
        <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          className="mt-1 text-sm text-slate-500">
          {PTN_NAME}
        </p>
      </div>

      <div className="flex items-end gap-3">
        <CountdownUnit value={h} label="Jam" />
        <span className="text-3xl font-bold text-slate-300 mb-6">:</span>
        <CountdownUnit value={m} label="Menit" />
        <span className="text-3xl font-bold text-slate-300 mb-6">:</span>
        <CountdownUnit value={s} label="Detik" />
      </div>

      <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        className="text-sm text-slate-500">
        Dibuka pada{" "}
        <span className="font-semibold text-slate-700">Minggu, 5 April 2026 · 20.00 WIB</span>
      </p>
    </motion.div>
  );
}

// ─── SEARCH SCREEN ─────────────────────────────────────────────────────────
function SearchScreen({ csvData, csvLoading, onResult }) {
  const [input, setInput]       = useState("");
  const [notFound, setNotFound] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [locked, setLocked]     = useState(false);
  const [lockSecs, setLockSecs] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  // Lock countdown ticker
  useEffect(() => {
    if (!locked) return;
    const id = setInterval(() => {
      setLockSecs((prev) => {
        if (prev <= 1) { clearInterval(id); setLocked(false); setAttempts(0); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [locked]);

  function handleCheck() {
    if (locked || csvLoading) return;
    const key = input.trim().toUpperCase();
    if (!key) return;

    const record = csvData[key];
    if (!record) {
      const next = attempts + 1;
      setAttempts(next);
      setNotFound(true);
      if (next >= MAX_ATTEMPTS) {
        setLocked(true);
        setLockSecs(LOCK_SECONDS);
      }
    } else {
      setNotFound(false);
      onResult(record);
    }
  }

  return (
    <motion.div
      key="search"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.5 }}
      className="w-full max-w-md"
    >
      <div className="text-center mb-8">
        <h1 style={{ fontFamily: "'Playfair Display', serif" }}
          className="text-3xl font-extrabold text-slate-800">
          Cek Hasil Seleksi
        </h1>
        <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          className="mt-1 text-sm text-slate-500">
          {PTN_NAME}
        </p>
      </div>

      <div className="bg-white/70 backdrop-blur-sm border border-white/90 rounded-3xl shadow-xl p-8 flex flex-col gap-5">
        {/* Input group */}
        <div className="flex flex-col gap-1">
          <label
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase mb-1"
          >
            Nomor Peserta
          </label>

          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setNotFound(false); }}
            onKeyDown={(e) => e.key === "Enter" && handleCheck()}
            placeholder="Masukkan nomor peserta Anda"
            disabled={locked || csvLoading}
            style={{ fontFamily: "'DM Mono', monospace" }}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-slate-800 placeholder-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-300 transition disabled:opacity-50 disabled:bg-slate-50"
          />

          {/* ── Strict not-found error: exactly below the input field ── */}
          <AnimatePresence>
            {notFound && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="text-xs text-red-600 mt-1.5"
              >
                Nomor Pendaftaran tidak ditemukan.
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Lock notice */}
        <AnimatePresence>
          {locked && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3"
            >
              <span className="text-amber-500">⚠</span>
              <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="text-xs text-amber-700 font-semibold">
                Terlalu banyak percobaan. Coba lagi dalam{" "}
                <span className="font-bold tabular-nums">{lockSecs}s</span>.
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          onClick={handleCheck}
          disabled={locked || csvLoading || !input.trim()}
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          className="w-full py-3 rounded-xl bg-slate-800 text-white text-sm font-bold tracking-wide hover:bg-slate-700 active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {csvLoading ? "Memuat Data…" : locked ? `Terkunci (${lockSecs}s)` : "Cek Hasil →"}
        </button>

        {attempts > 0 && !locked && (
          <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="text-center text-xs text-slate-400">
            {MAX_ATTEMPTS - attempts} percobaan tersisa sebelum dikunci
          </p>
        )}
      </div>
    </motion.div>
  );
}

// ─── RESULT SCREEN ─────────────────────────────────────────────────────────
function ResultScreen({ record, onBack }) {
const isLulus = record.status.toLowerCase().includes("lulus") && !record.status.toLowerCase().includes("tidak");

  const qrPayload = [
    `No Peserta: ${record.noPeserta}`,
    `Nama: ${record.nama}`,
    `Prodi: ${record.prodi}`,
    `Angkatan: ${record.angkatan}`,
    `Status: ${record.status}`,
    `PTN: ${PTN_NAME}`,
  ].join("\n");

  return (
    <motion.div
      key="result"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.45 }}
      className="w-full max-w-md"
    >
      <div className="bg-white/70 backdrop-blur-sm border border-white/90 rounded-3xl shadow-xl overflow-hidden">
        {/* Accent band */}
        <div className={`h-1.5 w-full ${isLulus
          ? "bg-gradient-to-r from-blue-300 to-blue-500"
          : "bg-gradient-to-r from-rose-300 to-rose-500"}`}
        />

        <div className="p-8 flex flex-col gap-6">
          {/* Status badge */}
          <div className="flex justify-center">
            <span
              style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full border text-xs font-bold tracking-widest uppercase ${
                isLulus
                  ? "bg-blue-50 border-blue-200 text-blue-700"
                  : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${isLulus ? "bg-blue-400" : "bg-rose-400"}`} />
              {isLulus ? "Dinyatakan Lulus" : "Tidak Lulus"}
            </span>
          </div>

          {/* Headline */}
          <div className="text-center">
            <h2 style={{ fontFamily: "'Playfair Display', serif" }}
              className="text-xl font-extrabold text-slate-800 leading-snug">
              {isLulus
                ? "Selamat! Anda dinyatakan lulus Seleksi Mandiri!"
                : "Anda tidak dinyatakan lulus Seleksi Mandiri."}
            </h2>
            {isLulus && (
              <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="mt-1 text-sm text-slate-500">
                Selamat bergabung di {PTN_NAME}.
              </p>
            )}
          </div>

          {/* Detail card (LULUS only) */}
          {isLulus && (
            <div className="bg-blue-50/60 border border-blue-100 rounded-2xl p-5 flex flex-col divide-y divide-blue-100">
              <DetailRow label="Nama" value={record.nama} />
              <DetailRow label="No. Peserta" value={record.noPeserta} mono />
              <DetailRow label="Diterima di Prodi" value={record.prodi} />
              <DetailRow label="PTN" value={PTN_NAME} />
              <DetailRow label="Angkatan" value={record.angkatan} />
            </div>
          )}

          {/* QR Code (LULUS only) */}
          {isLulus && (
            <div className="flex flex-col items-center gap-3">
              <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                Kode Verifikasi
              </p>
              <div className="p-3 bg-white rounded-2xl shadow-sm border border-slate-100">
                <QRCode value={qrPayload} size={144} level="H" includeMargin={false} />
              </div>
              <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="text-xs text-slate-400 text-center max-w-[240px]">
                Tunjukkan QR ini kepada panitia saat registrasi ulang.
              </p>
            </div>
          )}

          {/* Back */}
          <button
            onClick={onBack}
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="w-full py-3 rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold hover:bg-slate-50 active:scale-[0.98] transition-all"
          >
            ← Cek Nomor Lain
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function DetailRow({ label, value, mono }) {
  return (
    <div className="flex justify-between items-start gap-4 py-2.5 first:pt-0 last:pb-0">
      <span
        style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        className="text-[10px] font-bold tracking-[0.15em] text-slate-400 uppercase shrink-0 pt-0.5"
      >
        {label}
      </span>
      <span
        style={{ fontFamily: mono ? "'DM Mono', monospace" : "'Plus Jakarta Sans', sans-serif" }}
        className="text-sm font-semibold text-slate-800 text-right"
      >
        {value}
      </span>
    </div>
  );
}

// ─── ROOT APP ──────────────────────────────────────────────────────────────
export default function App() {
  const [phase, setPhase]       = useState("loading"); // loading | countdown | search | result
  const [secondsLeft, setSecs]  = useState(0);
  const [csvData, setCsvData]   = useState({});
  const [csvLoading, setCsvLd]  = useState(false);
  const [record, setRecord]     = useState(null);

  // ── Fetch server time once on mount ──
  useEffect(() => {
    (async () => {
      try {
        const res  = await fetch(WORLDTIME_API);
        const data = await res.json();
        const now  = new Date(data.dateTime);
        const diff = Math.floor((TARGET_TIME - now) / 1000);
        if (diff > 0) { setSecs(diff); setPhase("countdown"); }
        else openSearch();
      } catch { openSearch(); }
    })();
  }, []);

  function openSearch() {
    setPhase("search");
    loadCSV();
  }

  // ── Countdown tick ──
  useEffect(() => {
    if (phase !== "countdown") return;
    const id = setInterval(() => {
      setSecs((prev) => {
        if (prev <= 1) { clearInterval(id); openSearch(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  // ── Load CSV data ──
  async function loadCSV() {
    setCsvLd(true);
    try {
      const cacheBypass = `${CSV_URL}&t=${new Date().getTime()}`;
      const res  = await fetch(cacheBypass);
      const text = await res.text();
      setCsvData(parseCSV(text));
    } catch { setCsvData({}); }
    finally  { setCsvLd(false); }
  }

  // ── Dynamic BG ──
  const bg =
    phase === "result" && record
      ? record.status.toLowerCase() === "lulus"
        ? "from-blue-50 to-blue-200"
        : "from-red-50 to-rose-100"
      : "from-gray-50 to-gray-200";

  return (
    <>
      <link
        href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Mono:wght@400;500&display=swap"
        rel="stylesheet"
      />

      <div className={`min-h-screen w-full bg-gradient-to-br ${bg} transition-colors duration-700 flex flex-col items-center justify-center px-4 py-14 relative overflow-hidden`}>
        {/* Ambient blobs */}
        <div className="absolute -top-40 -left-40 w-[480px] h-[480px] rounded-full bg-white/25 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-40 -right-40 w-[480px] h-[480px] rounded-full bg-white/20 blur-3xl pointer-events-none" />

        {/* Wordmark */}
        <motion.header
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="mb-10 flex items-center gap-3 z-10"
        >
          <div className="w-9 h-9 rounded-xl bg-slate-800 flex items-center justify-center shadow">
            <span style={{ fontFamily: "'Playfair Display', serif" }} className="text-white text-sm font-extrabold">S</span>
          </div>
          <span style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="text-xs font-bold tracking-[0.15em] text-slate-500 uppercase">
            {PTN_NAME}
          </span>
        </motion.header>

        {/* Routed content */}
        <main className="z-10 w-full flex justify-center">
          <AnimatePresence mode="wait">
            {phase === "loading" && (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 rounded-full border-[3px] border-slate-200 border-t-slate-700 animate-spin" />
                <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }} className="text-sm text-slate-400">
                  Memeriksa waktu server…
                </p>
              </motion.div>
            )}

            {phase === "countdown" && (
              <CountdownScreen key="countdown" secondsLeft={secondsLeft} />
            )}

            {phase === "search" && (
              <SearchScreen
                key="search"
                csvData={csvData}
                csvLoading={csvLoading}
                onResult={(rec) => { setRecord(rec); setPhase("result"); }}
              />
            )}

            {phase === "result" && record && (
              <ResultScreen
                key="result"
                record={record}
                onBack={() => { setRecord(null); setPhase("search"); }}
              />
            )}
          </AnimatePresence>
        </main>

        {/* Footer */}
        <motion.footer
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9 }}
          className="mt-14 z-10 text-center"
        >
          <p style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
            className="text-[11px] text-slate-400">
            © 2026 {PTN_NAME} · Sistem Pengumuman Seleksi Mandiri
          </p>
        </motion.footer>
      </div>
    </>
  );
}
