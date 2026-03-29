/**
 * app.js – Laporan Deposit TopanBos88
 *
 * ALUR:
 * 1. User paste data W/L → parsing → hitung validasi per upline
 * 2. User upload Excel → parsing → hitung deposit/WD/aktif per upline
 * 3. Generate laporan → gabungkan keduanya → tampilkan teks & tabel
 */

/* ─────────────── Konstanta ─────────────── */
const BULAN = ['','Januari','Februari','Maret','April','Mei','Juni',
               'Juli','Agustus','September','Oktober','November','Desember'];

/* ─────────────── State ─────────────── */
let validasiMap = {};   // { upline: count }  ← dari W/L text
let xlsMap      = {};   // { upline: { aktif, depo, wd } }  ← dari Excel
let autoRefresh = false;
let refreshTimer= null;

/* ─────────────── DOM ─────────────── */
const wlInput       = document.getElementById('wlInput');
const parseWLBtn    = document.getElementById('parseWLBtn');
const clearWLBtn    = document.getElementById('clearWLBtn');
const wlStatus      = document.getElementById('wlStatus');

const dropZone      = document.getElementById('dropZone');
const fileInput     = document.getElementById('fileInput');
const fileNameEl    = document.getElementById('fileName');
const xlsStatus     = document.getElementById('xlsStatus');

const platformName  = document.getElementById('platformName');
const reportDate    = document.getElementById('reportDate');
const hourFilter    = document.getElementById('hourFilter');
const uplineFilter  = document.getElementById('uplineFilter');

const generateBtn   = document.getElementById('generateBtn');
const autoRefreshBtn= document.getElementById('autoRefreshBtn');

const summaryCard   = document.getElementById('summaryCard');
const summaryTable  = document.getElementById('summaryTable');
const reportCard    = document.getElementById('reportCard');
const reportOutput  = document.getElementById('reportOutput');
const copyBtn       = document.getElementById('copyBtn');
const liveClock     = document.getElementById('liveClock');
const toastEl       = document.getElementById('toast');
const toastIcon     = document.getElementById('toastIcon');
const toastMsg      = document.getElementById('toastMsg');

/* ─────────────── Jam Real-Time ─────────────── */
function updateClock() {
  const n  = new Date();
  const hh = pad(n.getHours()), mm = pad(n.getMinutes()), ss = pad(n.getSeconds());
  liveClock.textContent = `${hh}:${mm}:${ss} WIB`;
}
updateClock();
setInterval(updateClock, 1000);

// Set tanggal default = hari ini
(function setDefaultDate() {
  const t = new Date();
  reportDate.value = `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`;
})();

/* ─────────────── Toast ─────────────── */
let toastTimer;
function showToast(msg, type='success') {
  clearTimeout(toastTimer);
  const icons = { success:'✅', error:'❌', warn:'⚠️', info:'ℹ️' };
  toastIcon.textContent = icons[type] || '✅';
  toastMsg.textContent  = msg;
  toastEl.className     = `toast ${type}`;
  toastTimer = setTimeout(() => { toastEl.classList.add('hidden'); }, 3500);
}

/* ─────────────── Helper ─────────────── */
function pad(n) { return String(n).padStart(2,'0'); }

function fmtRp(num) {
  if (!num || num === 0) return '0';
  return Math.round(num).toLocaleString('en-US');
}

function formatReadableDate(ymd) {
  if (!ymd) return '-';
  const [y,m,d] = ymd.split('-');
  return `${parseInt(d)} ${BULAN[parseInt(m)]} ${y}`;
}

function toNum(v) {
  if (!v && v !== 0) return 0;
  const s = String(v).replace(/[,.\s]/g,'');
  // handle ribuan dengan titik: 1.000 → try both
  const n = parseFloat(String(v).replace(/\./g,'').replace(/,/g,'.'));
  return isNaN(n) ? parseFloat(s) || 0 : n;
}

/* ═══════════════════════════════════════════
   STEP 1 – PARSE DATA W/L (VALIDASI)
   ═══════════════════════════════════════════ */

parseWLBtn.addEventListener('click', () => {
  const raw = wlInput.value.trim();
  if (!raw) { showToast('Data W/L kosong, silakan paste terlebih dahulu.','warn'); return; }

  const result = parseWLText(raw);
  if (result.total === 0) {
    showToast('Tidak ada data valid ditemukan. Pastikan format W/L benar.','error');
    setStatus(wlStatus, '❌ Gagal parse', true);
    return;
  }

  validasiMap = result.map;
  setStatus(wlStatus, `✅ ${result.total} baris parsed`);
  showToast(`Berhasil: ${result.total} data W/L, ${Object.keys(validasiMap).length} upline ditemukan.`, 'success');
  refreshUplineFilter();
});

clearWLBtn.addEventListener('click', () => {
  wlInput.value = '';
  validasiMap   = {};
  setStatus(wlStatus, '', false, true);
  showToast('Data W/L dihapus.', 'warn');
});

/**
 * Parse teks W/L.
 * Format tiap member: 2 baris
 *   Baris 1: nomor \t username
 *   Baris 2: W/L \t txid \t userid \t upline \t bankinfo \t amount \t datetime \t ...
 * Return: { map: { upline: count }, total }
 */
function parseWLText(raw) {
  const lines  = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  const map    = {};
  let   total  = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Baris W/L adalah baris yang dimulai dengan "W/L"
    if (line.startsWith('W/L')) {
      const parts  = line.split('\t');
      // parts: [W/L, txid, userid, upline, ...]
      if (parts.length >= 4) {
        let upline = (parts[3] || '').trim();
        if (!upline || upline === '' || upline === '-') upline = '-';
        map[upline] = (map[upline] || 0) + 1;
        total++;
      }
    }
  }
  return { map, total };
}

/* ═══════════════════════════════════════════
   STEP 2 – UPLOAD EXCEL
   ═══════════════════════════════════════════ */

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', ()  => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault(); dropZone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { if (fileInput.files[0]) handleFile(fileInput.files[0]); });

function handleFile(file) {
  fileNameEl.textContent = `📂 ${file.name}`;
  fileNameEl.classList.add('ok');

  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = new Uint8Array(e.target.result);
      const wb   = XLSX.read(data, { type:'array', cellDates:true });
      const ws   = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(ws, { defval:'' });

      if (!json.length) { showToast('File kosong atau tidak terbaca.','error'); return; }

      xlsMap = buildXlsMap(json);
      const cnt = Object.keys(xlsMap).length;
      setStatus(xlsStatus, `✅ ${json.length} baris, ${cnt} upline`);
      showToast(`Excel berhasil dibaca: ${json.length} member, ${cnt} upline.`, 'success');
      refreshUplineFilter();
    } catch(err) {
      showToast('Gagal baca Excel: ' + err.message, 'error');
      setStatus(xlsStatus, '❌ Error baca file', true);
    }
  };
  reader.readAsArrayBuffer(file);
}

/**
 * Bangun map { upline: { aktif, depo, wd } } dari baris Excel.
 * Kolom yang dibaca:
 *   "User name（upline）"
 *   "Total Deposit"          → jumlah total deposit
 *   "Total Deposit Count"    → > 0 berarti aktif
 *   "Total Withdraw"
 */
function buildXlsMap(rows) {
  const map = {};
  for (const r of rows) {
    let upline = String(r['User name（upline）'] || r['upline'] || '').trim();
    if (!upline || upline === '-') upline = '-';

    const depo  = toNum(r['Total Deposit'] || 0);
    const cnt   = toNum(r['Total Deposit Count'] || 0);
    const wd    = toNum(r['Total Withdraw'] || 0);

    if (!map[upline]) map[upline] = { aktif:0, depo:0, wd:0 };
    map[upline].depo  += depo;
    map[upline].wd    += wd;
    if (cnt > 0) map[upline].aktif++;
  }
  return map;
}

/* ─────────────── Refresh filter upline ─────────────── */
function refreshUplineFilter() {
  const all = new Set([
    ...Object.keys(validasiMap),
    ...Object.keys(xlsMap)
  ]);
  // Hapus '-' dari set utama (non reff selalu ada)
  all.delete('-');
  const sorted = [...all].sort();

  const prev = uplineFilter.value;
  uplineFilter.innerHTML = '<option value="all">Semua Upline</option>' +
    sorted.map(u => `<option value="${u}">${u}</option>`).join('');
  // Kembalikan pilihan sebelumnya jika masih ada
  if ([...sorted, 'all'].includes(prev)) uplineFilter.value = prev;
}

/* ═══════════════════════════════════════════
   STEP 3 – GENERATE LAPORAN
   ═══════════════════════════════════════════ */

generateBtn.addEventListener('click', generateReport);

function generateReport() {
  const valHasData = Object.keys(validasiMap).length > 0;
  const xlsHasData = Object.keys(xlsMap).length > 0;

  if (!valHasData && !xlsHasData) {
    showToast('Belum ada data! Paste data W/L dan/atau upload Excel terlebih dahulu.', 'warn');
    return;
  }

  // Kumpulkan semua upline
  const allUplines = new Set([
    ...Object.keys(validasiMap),
    ...Object.keys(xlsMap)
  ]);

  const selUpline = uplineFilter.value;
  if (selUpline !== 'all') {
    // Filter: tampilkan non-reff + upline yg dipilih
    [...allUplines].forEach(u => {
      if (u !== '-' && u !== selUpline) allUplines.delete(u);
    });
  }

  // Urutan: non-reff dulu → lalu alfabet
  const keys = [...allUplines].sort((a,b) => {
    if (a === '-') return -1;
    if (b === '-') return  1;
    return a.localeCompare(b);
  });

  const platform  = platformName.value.trim() || 'TopanBos88';
  const dateLabel = formatReadableDate(reportDate.value);
  const jamLabel  = getJamLabel();

  const lines   = [];
  const tblRows = [];

  lines.push(`Info : ${platform}`);
  lines.push(dateLabel);
  lines.push(`Pukul : ${jamLabel}`);

  // Grand total
  let gVal=0, gAktif=0, gDepo=0, gWD=0;

  for (const key of keys) {
    const isNonReff  = key === '-';
    const uplineName = isNonReff ? 'non reff' : key;

    const validasi   = validasiMap[key] || 0;
    const xlsData    = xlsMap[key]      || { aktif:0, depo:0, wd:0 };
    const aktif      = xlsData.aktif;
    const depo       = xlsData.depo;
    const wd         = xlsData.wd;

    gVal   += validasi;
    gAktif += aktif;
    gDepo  += depo;
    gWD    += wd;

    lines.push('');
    lines.push(`Refferal : ${uplineName} `);
    lines.push(`Total Validasi : ${validasi}`);
    lines.push(`Member Aktif : ${aktif > 0 ? aktif : 0}`);
    lines.push(`Total Depo : ${depo > 0 ? 'Rp. ' + fmtRp(depo) + ',-' : 'Rp. 0,-'}`);
    lines.push(`Total WD : ${wd > 0 ? 'Rp. ' + fmtRp(wd) + ',-' : 'Rp. 0,-'}`);

    tblRows.push({ uplineName, isNonReff, validasi, aktif, depo, wd });
  }

  // Total keseluruhan dihapus sesuai permintaan

  reportOutput.textContent = lines.join('\n');
  renderTable(tblRows, { gVal, gAktif, gDepo, gWD });

  summaryCard.classList.remove('hidden');
  reportCard.classList.remove('hidden');

  reportCard.scrollIntoView({ behavior:'smooth', block:'start' });
  showToast('Laporan berhasil di-generate! 🎉', 'success');
}

/* ─────────────── Jam Header ─────────────── */
function getJamLabel() {
  const sel = hourFilter.value;
  if (sel === 'realtime') {
    return `${pad(new Date().getHours())}:00 Wib`;
  }
  return `${sel}:00 Wib`;
}

/* ─────────────── Render Tabel ─────────────── */
function renderTable(rows, grand) {
  const body = rows.map((r,i) => `
    <tr>
      <td class="td-num">${i+1}</td>
      <td class="td-upline ${r.isNonReff?'td-nonreff':''}">${r.uplineName}</td>
      <td class="td-num">${r.validasi}</td>
      <td class="td-num">${r.aktif > 0 ? r.aktif : '<span class="td-zero">0</span>'}</td>
      <td class="td-depo td-num">${r.depo > 0 ? 'Rp '+fmtRp(r.depo) : '<span class="td-zero">Rp 0</span>'}</td>
      <td class="td-wd td-num">${r.wd > 0 ? 'Rp '+fmtRp(r.wd) : '<span class="td-zero">Rp 0</span>'}</td>
    </tr>`).join('');

  summaryTable.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Upline / Referral</th>
          <th>Total Validasi</th>
          <th>Member Aktif</th>
          <th>Total Deposit</th>
          <th>Total WD</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
      <tfoot>
        <tr>
          <td colspan="2">TOTAL</td>
          <td>${grand.gVal}</td>
          <td>${grand.gAktif}</td>
          <td class="td-depo">Rp ${fmtRp(grand.gDepo)}</td>
          <td class="td-wd">Rp ${fmtRp(grand.gWD)}</td>
        </tr>
      </tfoot>
    </table>`;
}

/* ─────────────── Auto Refresh ─────────────── */
autoRefreshBtn.addEventListener('click', () => {
  autoRefresh = !autoRefresh;
  autoRefreshBtn.textContent = `⏱ Auto Refresh: ${autoRefresh ? 'ON' : 'OFF'}`;
  autoRefreshBtn.classList.toggle('active', autoRefresh);
  if (autoRefresh) {
    refreshTimer = setInterval(() => {
      if (Object.keys(validasiMap).length || Object.keys(xlsMap).length) generateReport();
    }, 60_000);
    showToast('Auto Refresh aktif (60 detik).', 'info');
  } else {
    clearInterval(refreshTimer);
    showToast('Auto Refresh dimatikan.', 'warn');
  }
});

/* ─────────────── Salin Laporan ─────────────── */
copyBtn.addEventListener('click', () => {
  const text = reportOutput.textContent;
  if (!text.trim()) { showToast('Laporan kosong, tidak ada yang disalin.', 'warn'); return; }

  if (navigator.clipboard) {
    navigator.clipboard.writeText(text)
      .then(() => showToast('Laporan berhasil disalin ke clipboard! 📋', 'success'))
      .catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
});

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  showToast('Laporan berhasil disalin! 📋', 'success');
}

/* ─────────────── Status badge helper ─────────────── */
function setStatus(el, msg, isErr=false, hide=false) {
  if (hide) { el.classList.add('hidden'); return; }
  el.textContent = msg;
  el.classList.remove('hidden');
  el.classList.toggle('err', isErr);
}

/* ─────────────── Regenerate saat filter berubah ─────────────── */
[hourFilter, uplineFilter, platformName, reportDate].forEach(el => {
  el.addEventListener('change', () => {
    if (Object.keys(validasiMap).length || Object.keys(xlsMap).length) generateReport();
  });
});
