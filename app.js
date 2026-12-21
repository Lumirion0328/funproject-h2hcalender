// Hearts2Hearts Calendar — kalender jadwal publik + panel admin (Firebase Auth + Firestore)

// KONFIGURASI FIREBASE
const firebaseConfig = {
  apiKey: "AIzaSyA100hKR2DFgZOZTwnRCP0_Xvei7TzNdNg",
  authDomain: "hearts2hearts-calender.firebaseapp.com",
  projectId: "hearts2hearts-calender",
  storageBucket: "hearts2hearts-calender.firebasestorage.app",
  messagingSenderId: "773204054628",
  appId: "1:773204054628:web:68ce816c3fd971dd810571"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

// KONSTANTA & STATE APLIKASI

/** Kategori acara: kunci = disimpan di Firestore, label = teks tampilan, color = warna tema (CSS var). */
const CATS = {
  broadcast: { label: 'Siaran/Konten',   color: '#73C9B0' },
  event:     { label: 'Event',           color: '#78B7E8' },
  festival:  { label: 'Festival',        color: '#B69AE5' },
  award:     { label: 'Award',           color: '#E9BE63' },
  release:   { label: 'Comeback',        color: '#E85B83' },
  promotion: { label: 'Promotion',       color: '#F28E9B' },
  listening: { label: 'Listening Party', color: '#83B9C9' },
  birthday:  { label: 'Member Birthday', color: '#F2A8D5' },
};

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const DAY_NAMES = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];

/** Seluruh acara yang tersimpan di Firestore, disinkronkan otomatis lewat listener onSnapshot di bagian bawah file. */
let EVENTS = []; 

// FUNGSI UTILITAS

/** Format objek Date menjadi string "YYYY-MM-DD" (format tanggal internal aplikasi). */
function fmtDate(d){
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Ambil "MM-DD" dari "YYYY-MM-DD" (untuk cocokkan Birthday, abaikan tahun). */
function monthDayOf(dateStr){ return dateStr.slice(5); }

/** Tanggal kemunculan Birthday berikutnya (tahun ini/depan) dari tanggal acuan. */
function birthdayNextOccurrence(dateStr, fromDate){
  const [, m, d] = dateStr.split('-').map(Number);
  const from = fromDate || new Date();
  const fromStr = fmtDate(from);
  let candidate = new Date(from.getFullYear(), m - 1, d);
  if(fmtDate(candidate) < fromStr){
    candidate = new Date(from.getFullYear() + 1, m - 1, d);
  }
  return fmtDate(candidate);
}

/** Escape karakter HTML berbahaya, cegah XSS dari input admin. */
function escapeHTML(str){
  if(str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let current = new Date();
let activeCats = new Set(Object.keys(CATS));
let searchTerm = '';
let view = (window.matchMedia && window.matchMedia('(max-width: 700px)').matches) ? 'list' : 'month';

let isAdmin = false;
let editingIndex = null; 
let editingId = null;

const adminBtn = document.getElementById('adminBtn');
const addBtn = document.getElementById('addBtn');
const trafficBtn = document.getElementById('trafficBtn');
const loginOverlay = document.getElementById('loginOverlay');
const lEmail = document.getElementById('lEmail');
const lPass = document.getElementById('lPass');
const loginError = document.getElementById('loginError');

// ZONA WAKTU
const TIMEZONES = {
  WIB:  { offset: 420, name: 'WIB — Jakarta (UTC+7)' },
  WITA: { offset: 480, name: 'WITA — Makassar (UTC+8)' },
  WIT:  { offset: 540, name: 'WIT — Jayapura (UTC+9)' },
  JST:  { offset: 540, name: 'JST — Tokyo (UTC+9)' },
  KST:  { offset: 540, name: 'KST — Seoul (UTC+9)' },
  UTC:  { offset: 0,   name: 'UTC (UTC+0)' },
};

/** Waktu mulai acara dalam milidetik UTC (null kalau tidak ada jam). Jadwal lama tanpa zona dianggap WIB. */
function eventInstant(e, dateStr){
  if(!e.time || e.time === '-') return null;
  const [y, m, d] = (dateStr || e.date).split('-').map(Number);
  const [H, M] = e.time.split(':').map(Number);
  const off = (TIMEZONES[e.tz] || TIMEZONES.WIB).offset;
  return Date.UTC(y, m - 1, d, H, M) - off * 60000;
}

/** Format jam 24-jam, contoh "19:00". */
function fmtClock(H, M){
  return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`;
}

/** Info jam acara: teks di zona acara + teks di zona perangkat (null kalau zonanya sama). */
function timeInfo(e, dateStr){
  const ms = eventInstant(e, dateStr);
  if(ms === null) return null;
  const date = dateStr || e.date;
  const zone = TIMEZONES[e.tz] ? e.tz : 'WIB';
  const [H, M] = e.time.split(':').map(Number);
  const local = new Date(ms);
  let localText = null;
  if(-local.getTimezoneOffset() !== TIMEZONES[zone].offset){
    localText = fmtClock(local.getHours(), local.getMinutes());
    if(fmtDate(local) !== date){
      localText += `, ${DAY_NAMES[local.getDay()]} ${local.getDate()} ${MONTH_NAMES[local.getMonth()].slice(0, 3)}`;
    }
  }
  return { ms, eventText: `${fmtClock(H, M)} ${zone}`, localText };
}

// DARK MODE
const themeBtn = document.getElementById('themeBtn');

/** Sinkronkan ikon tombol (🌙/☀️) dengan tema yang sedang aktif di <html data-theme="...">. */
function applyThemeIcon(){
  const theme = document.documentElement.getAttribute('data-theme');
  themeBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
}
applyThemeIcon(); // sinkronkan ikon dengan tema yang sudah di-set inline script di <head>

themeBtn.onclick = () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('h2h-theme', next);
  applyThemeIcon();
};

// AUTENTIKASI ADMIN

let visitTracked = false;

/** Catat kunjungan ke Firestore (koleksi analytics): 1x per sesi (views) dan 1x per hari per browser (unique). */
function trackVisit(){
  try{
    const today = fmtDate(new Date());
    const newSession = !sessionStorage.getItem('h2h-session');
    const newUnique = localStorage.getItem('h2h-last-visit') !== today;
    if(!newSession && !newUnique) return;
    sessionStorage.setItem('h2h-session', '1');
    localStorage.setItem('h2h-last-visit', today);
    const inc = firebase.firestore.FieldValue.increment;
    db.collection('analytics').doc(today)
      .set({ date: today, views: inc(newSession ? 1 : 0), unique: inc(newUnique ? 1 : 0) }, { merge: true })
      .catch(() => {});
  }catch(e){}
}

/** Terpicu tiap kali status login Firebase Auth berubah (login/logout/reload halaman). */
auth.onAuthStateChanged((user) => {
  isAdmin = !!user;
  adminBtn.classList.toggle('on', isAdmin);
  adminBtn.innerHTML = isAdmin ? '<span class="pip"></span> Logout' : '<span class="pip"></span> Admin';
  addBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  trafficBtn.style.display = isAdmin ? 'flex' : 'none';
  if(!visitTracked){ visitTracked = true; if(!user) trackVisit(); }
  renderAll();
});

// Tombol Admin ditekan
adminBtn.onclick = () => {
  if(isAdmin){
    auth.signOut();
  } else {
    lEmail.value = '';
    lPass.value = '';
    loginError.style.display = 'none';
    loginOverlay.classList.add('show');
  }
};

document.getElementById('loginCancel').onclick = () => {
  loginOverlay.classList.remove('show');
};

// Enter di field Email pindah fokus ke Password, bukan langsung submit
lEmail.addEventListener('keydown', (e) => {
  if(e.key === 'Enter'){
    e.preventDefault();
    lPass.focus();
  }
});

document.getElementById('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = lEmail.value.trim();
  const pass = lPass.value;
  if(!email || !pass) return;

  auth.signInWithEmailAndPassword(email, pass)
    .then(() => {
      loginOverlay.classList.remove('show');
      lEmail.value = '';
      lPass.value = '';
    })
    .catch((error) => {
      loginError.textContent = 'Kredensial tidak valid.';
      loginError.style.display = 'block';
    });
});

// MODAL TAMBAH/EDIT JADWAL
const modalOverlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const fTitle = document.getElementById('fTitle');
const fDate = document.getElementById('fDate');
const fTime = document.getElementById('fTime');
const fCat = document.getElementById('fCat');
const fMeta = document.getElementById('fMeta');
const fSource = document.getElementById('fSource');
const fTempat = document.getElementById('fTempat');
const fTz = document.getElementById('fTz');
const tzWrap = document.getElementById('tzWrap');
const fRepeat = document.getElementById('fRepeat');
const fRepeatUntil = document.getElementById('fRepeatUntil');
const repeatGroup = document.getElementById('repeatGroup');
const repeatUntilWrap = document.getElementById('repeatUntilWrap');
const repeatNote = document.getElementById('repeatNote');
const formError = document.getElementById('formError');

/** Isi ulang dropdown kategori di form, berdasarkan objek CATS. */
function populateCatSelect(){
  fCat.innerHTML = Object.entries(CATS).map(([key,c]) => `<option value="${key}">${c.label}</option>`).join('');
}

fTz.innerHTML = Object.entries(TIMEZONES).map(([key, z]) => `<option value="${key}">${z.name}</option>`).join('');
function updateTzUI(){ tzWrap.style.display = fTime.value ? '' : 'none'; }
fTime.addEventListener('input', updateTzUI);
function lastTz(){ try{ return localStorage.getItem('h2h-last-tz'); }catch(e){ return null; } }

const MAX_REPEAT = 60;

/** Daftar tanggal pengulangan (termasuk tanggal mulai) sampai tanggal akhir; maks MAX_REPEAT+1 item. */
function buildOccurrences(startStr, mode, untilStr){
  const [y, m, d] = startStr.split('-').map(Number);
  const out = [];
  for(let i = 0; i <= MAX_REPEAT; i++){
    let dt;
    if(mode === 'daily') dt = new Date(y, m - 1, d + i);
    else if(mode === 'weekly') dt = new Date(y, m - 1, d + 7 * i);
    else if(mode === 'biweekly') dt = new Date(y, m - 1, d + 14 * i);
    else {
      dt = new Date(y, m - 1 + i, d);
      if(dt.getDate() !== d) dt = new Date(y, m + i, 0); // bulan lebih pendek: pakai hari terakhir
    }
    const str = fmtDate(dt);
    if(str > untilStr) break;
    out.push(str);
  }
  return out;
}

/** Tampilkan/sembunyikan opsi ulangi + hitung preview jumlah jadwal (hanya saat Tambah baru, bukan Birthday). */
function updateRepeatUI(){
  const available = editingId === null && fCat.value !== 'birthday';
  repeatGroup.style.display = available ? '' : 'none';
  const mode = fRepeat.value;
  repeatUntilWrap.style.display = available && mode !== 'none' ? '' : 'none';
  if(!available || mode === 'none'){ repeatNote.style.display = 'none'; return; }
  repeatNote.style.display = 'block';
  if(!fDate.value || !fRepeatUntil.value){ repeatNote.textContent = 'Pilih tanggal akhir pengulangan.'; return; }
  if(fRepeatUntil.value < fDate.value){ repeatNote.textContent = 'Tanggal akhir harus sama/setelah tanggal mulai.'; return; }
  const n = buildOccurrences(fDate.value, mode, fRepeatUntil.value).length;
  repeatNote.textContent = n > MAX_REPEAT ? `Terlalu banyak (maks ${MAX_REPEAT} jadwal sekali buat).` : `Akan dibuat ${n} jadwal.`;
}
[fRepeat, fRepeatUntil, fDate, fCat].forEach(el => el.addEventListener('change', updateRepeatUI));

/** Buka modal Tambah/Edit Jadwal (index null = mode Tambah baru). */
function openModal(index = null){
  if(!isAdmin) return;
  editingIndex = index;
  formError.style.display = 'none';
  populateCatSelect();
  if(index === null){
    modalTitle.textContent = 'Tambah Jadwal';
    fTitle.value = '';
    fDate.value = fmtDate(new Date());
    fTime.value = '';
    fCat.value = Object.keys(CATS)[0];
    fTempat.value = '';
    fMeta.value = '';
    fSource.value = '';
    editingId = null;
  } else {
    const e = EVENTS[index];
    modalTitle.textContent = 'Edit Jadwal';
    fTitle.value = e.title;
    fDate.value = e.date;
    fTime.value = e.time === '-' ? '' : e.time;
    fCat.value = e.cat;
    fTempat.value = e.tempat || '';
    fMeta.value = e.meta;
    fSource.value = e.source || '';
    editingId = e.id;
  }
  fTz.value = index !== null
    ? (TIMEZONES[EVENTS[index].tz] ? EVENTS[index].tz : 'WIB')
    : (TIMEZONES[lastTz()] ? lastTz() : 'WIB');
  updateTzUI();
  fRepeat.value = 'none';
  fRepeatUntil.value = '';
  updateRepeatUI();
  modalOverlay.classList.add('show');
}

// MODAL DETAIL ACARA (+ embed Twitter/Instagram)

/** Deteksi apakah URL adalah link post Twitter/X atau Instagram yang bisa di-embed. */
function detectEmbed(url){
  if(!url) return null;
  if(/(?:twitter\.com|x\.com)\/[^\/]+\/status\/\d+/i.test(url)) return 'twitter';
  if(/instagram\.com\/(p|reel|tv)\//i.test(url)) return 'instagram';
  return null;
}

/** Muat script eksternal sekali saja (tidak dobel-load kalau elemen dengan id yang sama sudah ada). */
function loadScriptOnce(src, id){
  return new Promise((resolve) => {
    if(document.getElementById(id)){ resolve(); return; }
    const s = document.createElement('script');
    s.src = src; s.id = id; s.async = true;
    s.onload = () => resolve();
    document.body.appendChild(s);
  });
}

/** Render embed Twitter/Instagram di pop-up detail kalau URL cocok, atau sembunyikan wadahnya. */
function renderEmbed(url){
  const container = document.getElementById('detailEmbed');
  const type = detectEmbed(url);
  if(!type){
    container.innerHTML = '';
    container.style.display = 'none';
    return;
  }
  container.style.display = '';
  if(type === 'twitter'){
    container.innerHTML = `<blockquote class="twitter-tweet"><a href="${url}"></a></blockquote>`;
    loadScriptOnce('https://platform.twitter.com/widgets.js', 'twitter-wjs').then(() => {
      if(window.twttr && window.twttr.widgets) window.twttr.widgets.load(container);
    });
  } else if(type === 'instagram'){
    container.innerHTML = `<blockquote class="instagram-media" data-instgrm-captioned><a href="${url}"></a></blockquote>`;
    loadScriptOnce('https://www.instagram.com/embed.js', 'instagram-wjs').then(() => {
      if(window.instgrm) window.instgrm.Embeds.process();
    });
  }
}

/** Tutup modal Tambah/Edit Jadwal (bagian dari #6, ditaruh di sini karena dipakai bareng renderEmbed). */
function closeModal(){
  modalOverlay.classList.remove('show');
  editingIndex = null;
  editingId = null;
}

const detailOverlay = document.getElementById('detailOverlay');

let detailTimer = null;

function stopCountdown(){
  if(detailTimer){ clearInterval(detailTimer); detailTimer = null; }
}

/** Hitung mundur di pop-up detail (disembunyikan kalau tidak ada jam atau acara sudah lewat). */
function startCountdown(ms){
  stopCountdown();
  const wrap = document.getElementById('detailCountdown');
  if(ms === null || ms <= Date.now()){ wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  const tick = () => {
    const diff = ms - Date.now();
    if(diff <= 0){ wrap.style.display = 'none'; stopCountdown(); return; }
    const sec = Math.floor(diff / 1000);
    const pad = (n) => String(n).padStart(2, '0');
    document.getElementById('cdD').textContent = pad(Math.floor(sec / 86400));
    document.getElementById('cdH').textContent = pad(Math.floor(sec % 86400 / 3600));
    document.getElementById('cdM').textContent = pad(Math.floor(sec % 3600 / 60));
    document.getElementById('cdS').textContent = pad(sec % 60);
  };
  tick();
  detailTimer = setInterval(tick, 1000);
}

let detailId = null;

/** Buka pop-up Detail Acara (tanggal, jam, tempat, keterangan, sumber, embed sosmed). */
function openDetail(index){
  const e = EVENTS[index];
  if(!e) return;
  const c = CATS[e.cat];
  const displayDate = e.cat === 'birthday' ? birthdayNextOccurrence(e.date, new Date()) : e.date;
  const [y, m, d] = displayDate.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  document.getElementById('detailTitle').textContent = e.title;
  const catEl = document.getElementById('detailCat');
  catEl.textContent = c.label;
  catEl.style.background = c.color;
  document.getElementById('detailDate').textContent =
    `${DAY_NAMES[dateObj.getDay()]}, ${d} ${MONTH_NAMES[m-1]} ${y}`;
  const ti = timeInfo(e, displayDate);
  document.getElementById('detailTime').textContent = ti ? ti.eventText : 'TBA';
  const pill = document.getElementById('detailTimeLocal');
  pill.style.display = ti && ti.localText ? '' : 'none';
  pill.textContent = ti && ti.localText ? `${ti.localText} (waktumu)` : '';
  startCountdown(ti ? ti.ms : null);

  document.getElementById('detailModalBox').style.borderTop = `5px solid ${c.color}`;

  const tempatRow = document.getElementById('detailTempatRow');
  if(e.tempat){
    tempatRow.style.display = '';
    document.getElementById('detailTempat').textContent = e.tempat;
  } else {
    tempatRow.style.display = 'none';
  }

  const metaRow = document.getElementById('detailMetaRow');
  if(e.meta){
    metaRow.style.display = '';
    document.getElementById('detailMeta').textContent = e.meta;
  } else {
    metaRow.style.display = 'none';
  }

  const sourceRow = document.getElementById('detailSourceRow');
  const isSafeUrl = e.source && /^https?:\/\//i.test(e.source);
  if(isSafeUrl){
    sourceRow.style.display = '';
    document.getElementById('detailSourceLink').href = e.source;
  } else {
    sourceRow.style.display = 'none';
  }
  renderEmbed(isSafeUrl ? e.source : null);

  detailId = e.id;
  document.getElementById('detailAdmin').style.display = isAdmin ? '' : 'none';
  document.getElementById('detailConfirmText').textContent =
    e.cat === 'birthday' ? 'Hapus jadwal ini? (hilang di semua tahun)' : 'Hapus jadwal ini?';
  resetDetailConfirm();

  detailOverlay.classList.add('show');
}

/** Tutup pop-up Detail Acara. */
function closeDetail(){
  stopCountdown();
  detailOverlay.classList.remove('show');
}
document.getElementById('detailClose').onclick = closeDetail;
detailOverlay.addEventListener('click', (e) => { if(e.target === detailOverlay) closeDetail(); });

/** Tombol Edit/Hapus di pop-up detail (khusus admin); hapus memakai konfirmasi inline, bukan dialog browser. */
function resetDetailConfirm(){
  document.getElementById('detailAdminActions').style.display = '';
  document.getElementById('detailConfirm').style.display = 'none';
}
document.getElementById('detailEdit').onclick = () => {
  if(!isAdmin) return;
  const idx = EVENTS.findIndex(x => x.id === detailId);
  if(idx < 0) return;
  closeDetail();
  openModal(idx);
};
document.getElementById('detailDelete').onclick = () => {
  document.getElementById('detailAdminActions').style.display = 'none';
  document.getElementById('detailConfirm').style.display = 'flex';
};
document.getElementById('detailConfirmNo').onclick = resetDetailConfirm;
document.getElementById('detailConfirmYes').onclick = () => {
  if(!isAdmin || !detailId) return;
  db.collection("events").doc(detailId).delete()
    .then(closeDetail)
    .catch((err) => { document.getElementById('detailConfirmText').textContent = 'Gagal menghapus: ' + err.message; });
};

document.getElementById('addBtn').onclick = () => openModal(null);
document.getElementById('modalCancel').onclick = closeModal;
modalOverlay.addEventListener('click', (e) => { if(e.target === modalOverlay) closeModal(); });

/** Simpan jadwal: validasi judul/tanggal/link, lalu tulis ke Firestore. */
document.getElementById('modalSave').onclick = () => {
  if(!isAdmin) return;
  if(!fTitle.value.trim() || !fDate.value){
    formError.textContent = 'Judul dan tanggal wajib diisi.';
    formError.style.display = 'block';
    return;
  }
  const sourceVal = fSource.value.trim();
  if(sourceVal && !/^https?:\/\//i.test(sourceVal)){
    formError.textContent = 'Link Sumber harus diawali http:// atau https://';
    formError.style.display = 'block';
    return;
  }
  const repeatMode = (editingId === null && fCat.value !== 'birthday') ? fRepeat.value : 'none';
  let dates = [fDate.value];
  if(repeatMode !== 'none'){
    if(!fRepeatUntil.value || fRepeatUntil.value < fDate.value){
      formError.textContent = 'Isi tanggal akhir pengulangan (sama/setelah tanggal mulai).';
      formError.style.display = 'block';
      return;
    }
    dates = buildOccurrences(fDate.value, repeatMode, fRepeatUntil.value);
    if(dates.length > MAX_REPEAT){
      formError.textContent = `Terlalu banyak jadwal (maks ${MAX_REPEAT} sekali buat). Perpendek rentang tanggalnya.`;
      formError.style.display = 'block';
      return;
    }
  }
  if(fTime.value){ try{ localStorage.setItem('h2h-last-tz', fTz.value); }catch(e){} }
  const data = {
    date: fDate.value,
    time: fTime.value || '-',
    tz: fTime.value ? fTz.value : '',
    cat: fCat.value,
    title: fTitle.value.trim(),
    tempat: fTempat.value.trim(),
    meta: fMeta.value.trim(),
    source: sourceVal,
  };
  
  if(editingId === null){
    data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
    data.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
    if(dates.length > 1){
      const batch = db.batch();
      dates.forEach(date => batch.set(db.collection("events").doc(), { ...data, date }));
      batch.commit().catch((err) => alert('Gagal menyimpan: ' + err.message));
    } else {
      db.collection("events").add(data);
    }
  } else {
    data.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
    db.collection("events").doc(editingId).update(data);
  }
  closeModal();
};

/** Hapus jadwal (dengan konfirmasi browser terlebih dulu). Hanya bisa dipanggil admin. */
function deleteEvent(index){
  if(!isAdmin) return;
  if(!confirm('Hapus jadwal ini?')) return;
  const id = EVENTS[index].id;
  db.collection("events").doc(id).delete();
}

// MONITOR TRAFFIC (khusus admin)
const trafficOverlay = document.getElementById('trafficOverlay');

/** Buka panel traffic: ambil data 30 hari terakhir dari Firestore lalu tampilkan ringkasan + grafik 14 hari. */
function openTraffic(){
  if(!isAdmin) return;
  const note = document.getElementById('trafficNote');
  const summary = document.getElementById('trafficSummary');
  const chart = document.getElementById('trafficChart');
  note.textContent = 'Memuat data...';
  summary.innerHTML = '';
  chart.innerHTML = '';
  trafficOverlay.classList.add('show');

  const start = new Date();
  start.setDate(start.getDate() - 29);
  db.collection('analytics').where('date', '>=', fmtDate(start)).orderBy('date').get()
    .then((snap) => {
      const byDate = {};
      snap.forEach(doc => { byDate[doc.id] = doc.data(); });
      const days = [];
      for(let i = 29; i >= 0; i--){
        const d = new Date(); d.setDate(d.getDate() - i);
        const key = fmtDate(d);
        const v = byDate[key] || {};
        days.push({ key, date: d, views: v.views || 0, unique: v.unique || 0 });
      }
      const sum = (arr, f) => arr.reduce((t, x) => t + x[f], 0);
      const last7 = days.slice(-7);
      const cards = [
        ['Hari ini', days[days.length - 1]],
        ['7 hari', { views: sum(last7, 'views'), unique: sum(last7, 'unique') }],
        ['30 hari', { views: sum(days, 'views'), unique: sum(days, 'unique') }],
      ];
      summary.innerHTML = cards.map(([label, v]) => `
        <div class="traffic-card">
          <div class="traffic-card-label">${label}</div>
          <div class="traffic-card-num">${v.views}</div>
          <div class="traffic-card-sub">${v.unique} pengunjung unik</div>
        </div>`).join('');

      const last14 = days.slice(-14);
      const max = Math.max(1, ...last14.map(x => x.views));
      chart.innerHTML = last14.map(x => `
        <div class="traffic-bar-wrap" title="${x.key}: ${x.views} kunjungan, ${x.unique} unik">
          <div class="traffic-bar-area"><div class="traffic-bar" style="height:${(x.views / max) * 100}%"></div></div>
          <div class="traffic-bar-label">${x.date.getDate()}/${x.date.getMonth() + 1}</div>
        </div>`).join('');
      note.textContent = 'Kunjungan = jumlah sesi, unik = browser berbeda per hari. Kunjungan admin tidak dihitung.';
    })
    .catch((err) => {
      note.textContent = 'Gagal memuat data traffic (cek Firestore Rules untuk koleksi analytics): ' + err.message;
    });
}
trafficBtn.onclick = openTraffic;
document.getElementById('trafficClose').onclick = () => trafficOverlay.classList.remove('show');
trafficOverlay.addEventListener('click', (e) => { if(e.target === trafficOverlay) trafficOverlay.classList.remove('show'); });

// FILTER DATA & CHIP KATEGORI
const filterRow = document.getElementById('filterRow');

// Legenda kategori (sidebar) dibuat dari CATS supaya selalu sama dengan chip & form
document.getElementById('legendList').innerHTML = Object.values(CATS)
  .map(c => `<div class="legend-item"><i style="background:${c.color}"></i> ${c.label}</div>`).join('');

/** Render ulang chip filter kategori (Semua + tiap kategori) sesuai state activeCats. */
function renderChips(){
  filterRow.innerHTML = '';
  const allChip = document.createElement('div');
  allChip.className = 'chip' + (activeCats.size === Object.keys(CATS).length ? ' active' : '');
  allChip.innerHTML = `<span class="dot" style="background:linear-gradient(100deg,var(--accent-a),var(--accent-b))"></span> Semua`;
  allChip.onclick = () => { activeCats = new Set(Object.keys(CATS)); renderChips(); renderAll(); };
  filterRow.appendChild(allChip);

  Object.entries(CATS).forEach(([key, c]) => {
    const chip = document.createElement('div');
    chip.className = 'chip' + (activeCats.has(key) ? ' active' : '');
    chip.style.setProperty('--dotcolor', c.color);
    chip.innerHTML = `<span class="dot" style="background:${c.color}"></span> ${c.label}`;
    chip.onclick = () => {
      if(activeCats.has(key) && activeCats.size === 1){ activeCats = new Set(Object.keys(CATS)); }
      else if(activeCats.size === Object.keys(CATS).length){ activeCats = new Set([key]); }
      else if(activeCats.has(key)){ activeCats.delete(key); }
      else{ activeCats.add(key); }
      renderChips(); renderAll();
    };
    filterRow.appendChild(chip);
  });
}

/** Acara untuk panel Upcoming: sembunyikan yang sudah lewat, kecuali Birthday (berulang tiap tahun). */
function filteredEvents(){
  const todayStr = fmtDate(new Date());
  return EVENTS
    .map((e, idx) => e.cat === 'birthday'
      ? { ...e, _idx: idx, date: birthdayNextOccurrence(e.date, new Date()) }
      : { ...e, _idx: idx })
    .filter(e => {
      if(e.cat !== 'birthday' && e.date < todayStr) return false;
      return activeCats.has(e.cat) &&
      (searchTerm === '' || e.title.toLowerCase().includes(searchTerm) || e.meta.toLowerCase().includes(searchTerm));
    });
}
/** Acara pada tanggal tertentu (untuk pill kalender); Birthday dicocokkan per bulan+tanggal saja. */
function eventsOn(dateStr){
  return EVENTS
    .map((e, idx) => ({ ...e, _idx: idx }))
    .filter(e => {
      const match = e.cat === 'birthday' ? monthDayOf(e.date) === monthDayOf(dateStr) : e.date === dateStr;
      if(!match) return false;
      return activeCats.has(e.cat) &&
      (searchTerm === '' || e.title.toLowerCase().includes(searchTerm) || e.meta.toLowerCase().includes(searchTerm));
    })
    .map(e => e.cat === 'birthday' ? { ...e, date: dateStr } : e);
}

// RENDER: TAMPILAN KALENDER (BULAN)
const gridDays = document.getElementById('gridDays');
const monthLabel = document.getElementById('monthLabel');

/** Label badge "new"/"upd" untuk acara yang baru dibuat/diedit dalam 2 hari terakhir. */
function badgeFor(e){
  const now = Date.now();
  const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;
  const created = e.createdAt && e.createdAt.toMillis ? e.createdAt.toMillis() : null;
  const updated = e.updatedAt && e.updatedAt.toMillis ? e.updatedAt.toMillis() : null;
  if(created && (now - created) <= TWO_DAYS) return 'new';
  if(updated && created && updated > created && (now - updated) <= TWO_DAYS) return 'upd';
  return null;
}

/** Render grid kalender bulan berjalan (`current`): nama bulan, sel tanggal, dan pill acara per hari. */
function renderMonth(){
  monthLabel.textContent = `${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}`;
  gridDays.innerHTML = '';
  const year = current.getFullYear(), month = current.getMonth();
  const firstDay = new Date(year, month, 1);
  let startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const todayStr = fmtDate(new Date());

  const cells = [];
  for(let i=startOffset; i>0; i--){
    cells.push({ day: daysInPrevMonth - i + 1, other:true, date: new Date(year, month-1, daysInPrevMonth - i + 1) });
  }
  for(let d=1; d<=daysInMonth; d++){
    cells.push({ day:d, other:false, date: new Date(year, month, d) });
  }
  while(cells.length % 7 !== 0){
    const d = cells.length - (startOffset + daysInMonth) + 1;
    cells.push({ day:d, other:true, date: new Date(year, month+1, d) });
  }

  const MAX_PILLS = 3;
  cells.forEach(c => {
    const dateStr = fmtDate(c.date);
    const dayEvents = eventsOn(dateStr);
    const cell = document.createElement('div');
    cell.className = 'day-cell' + (c.other ? ' other':'') + (dateStr===todayStr?' today':'');
    const shown = dayEvents.slice(0, MAX_PILLS);
    const extra = dayEvents.length - shown.length;
    const pillsHTML = shown.map(e => {
      const cat = CATS[e.cat];
      const idx = e._idx;
      const badge = badgeFor(e);
      const badgeHTML = badge ? `<span class="day-pill-badge">${badge}</span>` : '';
      return `<div class="day-pill" style="background:color-mix(in srgb, ${cat.color} var(--pill-mix), var(--mix-base))" onclick="event.stopPropagation(); openDetail(${idx})" title="${escapeHTML(e.title)}">${badgeHTML}<span class="day-pill-text">${escapeHTML(e.title)}</span></div>`;
    }).join('');
    const extraHTML = extra > 0 ? `<div class="day-pill-more">+${extra} lainnya</div>` : '';
    cell.innerHTML = `<span class="day-num">${c.day}</span>
      <div class="day-pills">${pillsHTML}${extraHTML}</div>`;
    gridDays.appendChild(cell);
  });
}

// RENDER: TAMPILAN DAFTAR

/** Acara pada bulan `current` untuk tab Daftar; Birthday berulang tiap tahun sama seperti eventsOn. */
function monthFilteredEvents(){
  const y = current.getFullYear(), m = current.getMonth();
  return EVENTS
    .map((e, idx) => ({ ...e, _idx: idx }))
    .filter(e => {
      if(e.cat === 'birthday'){
        const em = parseInt(e.date.split('-')[1], 10);
        return (em - 1) === m;
      }
      const [ey, em] = e.date.split('-').map(Number);
      return ey === y && (em - 1) === m;
    })
    .map(e => {
      if(e.cat === 'birthday'){
        const [, em, ed] = e.date.split('-');
        return { ...e, date: `${y}-${em}-${ed}` };
      }
      return e;
    })
    .filter(e => activeCats.has(e.cat) &&
      (searchTerm === '' || e.title.toLowerCase().includes(searchTerm) || e.meta.toLowerCase().includes(searchTerm)));
}

/** Render tab Daftar: acara bulan berjalan, dikelompokkan per tanggal dengan header hari. */
function renderList(){
  const container = document.getElementById('listView');
  const navBar = `
    <div class="month-nav">
      <h2 id="listMonthLabel" class="display">${MONTH_NAMES[current.getMonth()]} ${current.getFullYear()}</h2>
      <div class="btns">
        <button onclick="changeMonth(-1)">‹</button>
        <button onclick="goToToday()" class="today-btn">Hari ini</button>
        <button onclick="changeMonth(1)">›</button>
      </div>
    </div>`;
  const evs = monthFilteredEvents().slice().sort((a,b)=> a.date.localeCompare(b.date) || ((eventInstant(a) ?? -1e18) - (eventInstant(b) ?? -1e18)));
  const groups = {};
  evs.forEach(e=>{
    groups[e.date] = groups[e.date] || [];
    groups[e.date].push(e);
  });
  const dateKeys = Object.keys(groups).sort();
  if(dateKeys.length === 0){
    container.innerHTML = navBar + '<div class="empty-msg">Tidak ada acara pada bulan ini.</div>';
    return;
  }
  container.innerHTML = navBar + dateKeys.map(dateStr => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const headerLabel = `${DAY_NAMES[dateObj.getDay()]}, ${d} ${MONTH_NAMES[m-1]} ${y}`;
    const rows = groups[dateStr].map(e => {
      const c = CATS[e.cat];
      const idx = e._idx;
      const ti = timeInfo(e);
      const timeLabel = ti ? ti.eventText + (ti.localText ? ` · ${ti.localText} (waktumu)` : '') : '';
      const adminActions = isAdmin ? `
        <div class="event-actions list-row-actions">
          <button onclick="event.stopPropagation(); openModal(${idx})" title="Edit">✎</button>
          <button class="danger" onclick="event.stopPropagation(); deleteEvent(${idx})" title="Hapus">✕</button>
        </div>` : '';
      return `
      <div class="list-row" style="background:color-mix(in srgb, ${c.color} var(--pill-mix), var(--mix-base)); cursor:pointer;" onclick="openDetail(${idx})">
        <div class="list-row-body">
          ${timeLabel ? `<div class="list-row-time">${timeLabel}</div>` : ''}
          <div class="list-row-title">${escapeHTML(e.title)}</div>
        </div>
        ${adminActions}
      </div>`;
    }).join('');
    return `
    <div class="list-date-group">
      <div class="list-date-header">${headerLabel}</div>
      ${rows}
    </div>`;
  }).join('');
}

// RENDER: PANEL UPCOMING SCHEDULE

/** Render panel sidebar "Upcoming Schedule" — daftar acara mendatang, diurutkan tanggal terdekat. */
function renderUpcoming(){
  const el = document.getElementById('upcomingList');
  const todayStr = fmtDate(new Date());
  const evs = filteredEvents().filter(e=>e.date >= todayStr).sort((a,b)=>a.date.localeCompare(b.date));
  el.innerHTML = evs.length ? evs.map(e => {
    const dParts = e.date.split('-');
    const c = CATS[e.cat];
    const idx = e._idx;
    const isToday = e.date === todayStr;
    const todayStyle = isToday ? ` background:color-mix(in srgb, ${c.color} 20%, transparent);` : '';
    const todayBadge = isToday ? `<span class="upcoming-today-badge" style="background:${c.color};">Hari ini</span>` : '';
    return `
    <div class="upcoming-item${isToday ? ' is-today' : ''}" onclick="openDetail(${idx})" style="border-left-color:${c.color};${todayStyle}">
      <div class="upcoming-date">${dParts[2]} ${MONTH_NAMES[parseInt(dParts[1])-1].slice(0,3)}${todayBadge}</div>
      <div class="upcoming-title">${escapeHTML(e.title)}</div>
    </div>
  `}).join('') : '<div class="empty-msg">Tidak ada.</div>';
}

// NAVIGASI (tab Bulan/Daftar, bulan, pencarian)

// Sinkronkan tampilan awal dengan 'view' (otomatis 'list' di HP)
document.querySelectorAll('.view-toggle button').forEach(b=>b.classList.toggle('active', b.dataset.view===view));
document.getElementById('monthView').style.display = view==='month' ? '' : 'none';
document.getElementById('listView').style.display = view==='list' ? '' : 'none';

document.getElementById('viewToggle').addEventListener('click', (e)=>{
  const btn = e.target.closest('button');
  if(!btn) return;
  view = btn.dataset.view;
  document.querySelectorAll('.view-toggle button').forEach(b=>b.classList.toggle('active', b===btn));
  document.getElementById('monthView').style.display = view==='month' ? '' : 'none';
  document.getElementById('listView').style.display = view==='list' ? '' : 'none';
  renderAll();
});

document.getElementById('searchInput').addEventListener('input', (e)=>{
  searchTerm = e.target.value.toLowerCase().trim();
  renderAll();
});

/** Geser bulan yang sedang ditampilkan (kalender & daftar) mundur/maju `delta` bulan. */
function changeMonth(delta){
  current = new Date(current.getFullYear(), current.getMonth() + delta, 1);
  renderAll();
}
/** Lompat ke bulan berjalan (tombol "Hari ini"). */
function goToToday(){
  current = new Date();
  renderAll();
}
document.getElementById('prevMonth').onclick = () => changeMonth(-1);
document.getElementById('nextMonth').onclick = () => changeMonth(1);
document.getElementById('todayBtn').onclick = goToToday;

// SINKRONISASI TINGGI PANEL UPCOMING

/** Batasi tinggi panel Upcoming supaya sejajar dengan kalender (hanya di layar lebar). */
function syncUpcomingHeight(){
  const sidePanel = document.querySelector('.side-panel');
  const mainPanelEl = document.getElementById('mainPanel');
  const upcomingList = document.getElementById('upcomingList');
  if(!sidePanel || !mainPanelEl || !upcomingList) return;

  // Di layar sempit (sidebar pindah ke bawah), tampilkan semua tanpa batas tinggi
  if(window.innerWidth <= 800){
    upcomingList.style.maxHeight = 'none';
    upcomingList.style.overflow = 'visible';
    return;
  }

  const prevScroll = upcomingList.scrollTop;
  upcomingList.style.maxHeight = 'none';
  upcomingList.style.overflow = 'visible';

  // Ukur posisi tepi elemen secara langsung di layar supaya presisi (tidak ada celah sisa)
  const mainRect = mainPanelEl.getBoundingClientRect();
  const listRect = upcomingList.getBoundingClientRect();
  const sidePanelStyle = getComputedStyle(sidePanel);
  const sidePanelPaddingBottom = parseFloat(sidePanelStyle.paddingBottom) || 0;
  const sidePanelBorderBottom = parseFloat(sidePanelStyle.borderBottomWidth) || 0;

  const targetHeight = mainRect.bottom - listRect.top - sidePanelPaddingBottom - sidePanelBorderBottom;
  upcomingList.style.maxHeight = Math.max(targetHeight, 0) + 'px';
  upcomingList.style.overflowY = 'auto';
  upcomingList.style.overflowX = 'hidden';
  upcomingList.scrollTop = prevScroll;
}

/** Render ulang semua tampilan yang relevan (kalender/daftar + upcoming), lalu sinkronkan tinggi panel. */
function renderAll(){
  if(view==='month'){ renderMonth(); }
  else{ renderList(); }
  renderUpcoming();
  syncUpcomingHeight();
}
window.addEventListener('resize', syncUpcomingHeight);

// Ukur ulang otomatis kalau ukuran kalender berubah (misal karena font Google Fonts
// baru selesai dimuat setelah pengukuran pertama, atau perubahan konten lain)
if(window.ResizeObserver){
  const mainPanelEl = document.getElementById('mainPanel');
  if(mainPanelEl){
    new ResizeObserver(() => syncUpcomingHeight()).observe(mainPanelEl);
  }
}
if(document.fonts && document.fonts.ready){
  document.fonts.ready.then(() => syncUpcomingHeight());
}

// LISTENER REAL-TIME FIRESTORE & REFRESH MANUAL

/** Listener realtime: EVENTS otomatis ter-update tiap ada perubahan data di Firestore. */
db.collection("events").onSnapshot((querySnapshot) => {
  EVENTS = [];
  querySnapshot.forEach((doc) => {
    EVENTS.push({ id: doc.id, ...doc.data() });
  });
  renderChips();
  renderAll();
});

/** Tombol refresh manual: ambil data langsung dari server (bukan cache), jaga-jaga listener lag. */
document.getElementById('refreshBtn').onclick = () => {
  const btn = document.getElementById('refreshBtn');
  btn.classList.add('spinning');
  db.collection("events").get({ source: 'server' })
    .then((querySnapshot) => {
      EVENTS = [];
      querySnapshot.forEach((doc) => {
        EVENTS.push({ id: doc.id, ...doc.data() });
      });
      renderChips();
      renderAll();
    })
    .catch((err) => {
      console.error('Gagal refresh jadwal:', err);
    })
    .finally(() => {
      setTimeout(() => btn.classList.remove('spinning'), 300);
    });
};
