/* App clienti per la prenotazione (stampo). Impostazioni dell'app in config.js */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithPopup, signInWithCredential, GoogleAuthProvider, OAuthProvider, signOut, deleteUser } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, deleteDoc, collection, onSnapshot, query, where, getDocs, writeBatch, serverTimestamp, runTransaction, deleteField } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

/* i file di Firebase sono arrivati: l'app parte (vedi avvioKo in index.html) */
window.appAvviata = true;
const avvioKoEl = document.getElementById('avvioKo'); if (avvioKoEl) avvioKoEl.hidden = true;
const VERSIONE = '1.0';
const SALONE = window.APP.salone;
/* Notifiche push: si accendono e si spengono dal gestionale → Notifiche push → "Invio notifiche attivo"
   (campo notifiche.attive del negozio, letto da Firebase). Finché è spento l'app non chiede "Vuoi un promemoria?"
   e nel Profilo non compare il tasto Notifiche. Così non serve aggiornare l'app per attivarle. */
const fbApp = initializeApp(window.APP.firebase);
const auth = getAuth(fbApp);
/* i dati letti restano salvati sul telefono: riaprendo l'app Firebase rimanda solo quello che è cambiato */
let db; try { db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = getFirestore(fbApp); }
const colP = collection(db, 'saloni', SALONE, 'prenotazioni'), colB = collection(db, 'saloni', SALONE, 'busy'), colA = collection(db, 'saloni', SALONE, 'avvisi'), colG = collection(db, 'saloni', SALONE, 'galleria'), colF = collection(db, 'saloni', SALONE, 'punti'), colK = collection(db, 'saloni', SALONE, 'pacchetti'), colKC = collection(db, 'saloni', SALONE, 'pacchettiConti');
/* riepilogo per giorno degli orari occupati e giorni completi (vedi window.RIEP in seed.js) */
const colGi = collection(db, 'saloni', SALONE, 'giorni'), refPieni = doc(db, 'saloni', SALONE, 'calendario', 'pieni');

/* ---------- utilità ---------- */
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const hm = m => p2(Math.floor(m / 60)) + ':' + p2(m % 60);
const fd = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : '');
const oggi = () => iso(new Date());
const oraMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dataLunga = k => new Date(k + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const ORD = [1, 2, 3, 4, 5, 6, 0];
const cp = o => JSON.parse(JSON.stringify(o));
function toast(t) { document.querySelectorAll('.toast').forEach(x => x.remove()); const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2600); }
function dialogo(t, p, ok, no) { return new Promise(r => { $('dlgT').textContent = t; $('dlgP').textContent = p || ''; $('dlgOk').textContent = ok; $('dlgNo').textContent = no || ''; $('dlgNo').hidden = !no; $('dlg').hidden = false; const f = v => { $('dlg').hidden = true; r(v); }; $('dlgOk').onclick = () => f(true); $('dlgNo').onclick = () => f(false); }); }
const avvisa = t => dialogo('Attenzione', t, 'Ok');
const iniziali = n => String(n || '?').trim().split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const avatar = st => `<span class="av">${st && st.foto ? `<img src="${esc(st.foto)}" alt="">` : esc(iniziali(st && st.nome))}</span>`;

/* ---------- dati del salone ---------- */
let C = cp(window.APP_SEED);
let BUSY = [], busyOk = false, utente = null, PROF = null, profOk = false, MIE = [], mieOk = false;
let sel = [], staffSel = 'any', giorno = null, ora = null, mese = null;
/* pacchetti di servizi del cliente (vedi più sotto) */
const PAC = window.PAC;
let MPK = [], pkOk = false, unsubPk = null;
const qtaPac = {};
const pacCfg = () => C.pacchetti || {};
const catVis = () => (pacCfg().catalogo || []).filter(k => k.visibile !== false && (k.voci || []).length);
const pacVivi = () => MPK.filter(pk => PAC.vivo(pk, oggi()));
let prCfg = false, prAuth = false;
const prova = () => { if (prCfg && prAuth && window.splashPronto) window.splashPronto(); };
onSnapshot(doc(db, 'saloni', SALONE), s => { if (s.exists()) { C = Object.assign(cp(window.APP_SEED), window.fasceDaDb(s.data())); window.splashDati && window.splashDati(C); sel = sel.filter(id => serv(id)); ridisegna(); if (window.aggiornaPush) window.aggiornaPush(); } prCfg = true; prova(); }, () => { prCfg = true; prova(); });
/* orari occupati: si scaricano solo per il giorno che il cliente tocca (il calendario usa solo gli orari del salone) */
/* Se gli orari occupati non arrivano dal server (errore o connessione lenta) NON si mostrano orari liberi:
   compare "Connessione lenta" con "Riprova" e l'app riprova da sola (subito al ritorno di internet).
   Gli orari salvati sul telefono non bastano: potrebbero essere vecchi e far vedere libero un orario già preso. */
/* Gli orari occupati si leggono dal riepilogo del giorno (giorni/<data>): un solo documento, quindi 1 lettura anche a giorno pieno.
   Le regole accettano solo prenotazioni che aggiornano anche il riepilogo. Se un giorno servisse ancora leggere gli orari occupati
   uno per uno (raccolta "busy", scritta solo dalle app vecchie), si mette soloRiepilogo = false nel documento del salone. */
let unsubBusy = [], busyChiave = '', busyErr = false, busyTimer = null, busyLento = null, busyTent = 0;
const giorniTra = (da, a) => { const l = []; for (let d = new Date(da + 'T12:00'); iso(d) <= a; d.setDate(d.getDate() + 1)) l.push(iso(d)); return l; };
function seguiBusy(da, a, forza) {
  if (giorno && giorno < da) da = giorno; if (giorno && giorno > a) a = giorno;
  const solo = C.soloRiepilogo !== false, k = da + '|' + a + '|' + (solo ? 'r' : 'rb'); if (k === busyChiave && !forza) return; busyChiave = k;
  unsubBusy.forEach(f => f()); unsubBusy = []; clearTimeout(busyTimer); clearTimeout(busyLento); busyOk = false; busyErr = false; BUSY = [];
  const aggiorna = () => { if (PAG === 'p3') renderSlots(); };
  busyLento = setTimeout(() => { if (!busyOk && busyChiave === k) { busyErr = true; aggiorna(); } }, 10000);
  const gg = giorniTra(da, a), rie = {}, fonte = { b: solo ? [] : null };
  /* arrivati tutti i dati dal server: riepilogo (e orari delle app vecchie), uniti senza doppioni */
  const arrivato = () => {
    if (busyChiave !== k || !fonte.b || gg.some(d => !rie[d])) return;
    const m = new Map(); fonte.b.forEach(x => m.set(x.id, x)); gg.forEach(d => rie[d].forEach(x => m.set(x.id, x)));
    clearTimeout(busyLento); BUSY = [...m.values()]; busyOk = true; busyErr = false; busyTent = 0; aggiorna();
  };
  const errore = () => {
    if (busyChiave !== k) return;
    clearTimeout(busyLento); unsubBusy.forEach(f => f()); unsubBusy = []; busyOk = false; busyErr = true; BUSY = [];
    busyTimer = setTimeout(riprovaBusy, Math.min(30000, 3000 * 2 ** busyTent++)); aggiorna();
  };
  gg.forEach(d => unsubBusy.push(onSnapshot(doc(colGi, d), { includeMetadataChanges: true }, s => {
    if (busyChiave !== k || s.metadata.fromCache) return;
    rie[d] = window.RIEP.daVoci(d, s.exists() ? s.data().o : {}); arrivato();
  }, errore)));
  if (!solo) unsubBusy.push(onSnapshot(query(colB, where('data', '>=', da), where('data', '<=', a)), { includeMetadataChanges: true }, s => {
    if (busyChiave !== k || s.metadata.fromCache) return;
    fonte.b = s.docs.map(d => Object.assign({ id: d.id }, d.data())); arrivato();
  }, errore));
}
function riprovaBusy() { clearTimeout(busyTimer); const [da, a] = busyChiave.split('|'); if (da) seguiBusy(da, a, true); if (PAG === 'p3') renderSlots(); }
/* giorni completi per il calendario: un solo documento per tutti i giorni (1 lettura). Se non arriva, il calendario funziona come prima. */
let PIENI = {}, unsubPieni = null;
function seguiPieni() { if (unsubPieni) return; unsubPieni = onSnapshot(refPieni, s => { PIENI = (s.exists() && s.data().g) || {}; if (PAG === 'p3') renderGiorni(); }, () => { unsubPieni = null; }); }
const candidati = () => (staffSel === 'any' ? staffPer(sel) : C.staff.filter(s => s.id === staffSel)).map(s => s.id);
const completo = k => window.RIEP.completo(C, k, PIENI, candidati());
window.addEventListener('online', () => { if (busyErr) riprovaBusy(); });

const serv = id => C.servizi.find(s => s.id === id);
const cat = id => C.categorie.find(c => c.id === id);
const tipo = s => (s && cat(s.cat) && cat(s.cat).tipo) || 'base';
const visibili = () => C.servizi.filter(s => s.visibile !== false);
const scelti = () => sel.map(serv).filter(Boolean);
const durTot = () => { const d = scelti().map(s => +s.durata || 0); return d.length ? (C.regole.tempiDinamici ? d.reduce((a, b) => a + b, 0) : Math.max(...d)) : 0; };
function prezzoDi(l) {
  let tot = 0, da = false;
  l.forEach(s => { const m = String(s.prezzo).replace(',', '.').match(/\d+(\.\d+)?/); if (m) tot += +m[0]; if (/partire|da |ad |\bS\b|-/i.test(s.prezzo) || !m) da = true; });
  return (da ? 'da ' : '') + (Number.isInteger(tot) ? tot : tot.toFixed(2)) + ' €';
}
/* i servizi compresi in un pacchetto attivo del cliente non si pagano */
const daPagare = () => { const cop = copertura(); return scelti().filter(s => !cop[s.id]); };
function prezzoTot() { const l = daPagare(); return !l.length && sel.length ? 'compreso nel pacchetto' : prezzoDi(l); }
const staffPer = ids => C.staff.filter(st => !(st.servizi && st.servizi.length) || ids.every(id => st.servizi.includes(id)));
const chiusura = k => C.chiusure.find(c => k >= c.da && k <= c.a);
function fasce(k) { if (chiusura(k)) return []; const e = C.eccezioni.find(x => x.data === k); if (e) return e.fasce || []; return C.orari[new Date(k + 'T12:00').getDay()] || []; }
const libero = (st, k, a, b) => !BUSY.some(x => x.data === k && x.staff === st && a < x.fine && x.ini < b);

/* ---------- navigazione: una schermata per passo, il tasto Indietro torna alla precedente ---------- */
let PAG = 'ph', STORIA = ['ph'];
function mostraP(p) {
  if (['p2', 'p3', 'p4'].includes(p) && !sel.length) p = 'p1';
  if (p === 'p4' && ora == null) p = 'p3';
  document.querySelectorAll('#pagine>.p').forEach(e => e.hidden = e.id !== p);
  PAG = p;
  ({ ph: renderHome, pi: renderInfo, pl: renderListino, p1: renderServizi, p2: renderOperatori, p3: renderGiorni, p4: renderConferma, pm: renderMie, pp: renderProfilo, pv: aggLegali, pa: renderAvvisi, pt: aggLegali, pf: renderFid, pr: renderReg, pk: renderPac, pkr: renderRegPac })[p]?.();
  aggBarra(); scrollTo(0, 0);
}
function vai(p) { if (p === 'ph') STORIA = ['ph']; else if (STORIA[STORIA.length - 1] !== p) { STORIA.push(p); try { history.pushState({ r: STORIA.length }, ''); } catch (e) {} } mostraP(p); }
function indietro() { if (STORIA.length > 1) history.back(); else mostraP('ph'); }
addEventListener('popstate', () => { if (!$('viewer').hidden) { chiudiFoto(); return; } for (const id of ['calq', 'login', 'dlg', 'prof']) if (!$(id).hidden) { $(id).hidden = true; return; } if (STORIA.length > 1) { STORIA.pop(); mostraP(STORIA[STORIA.length - 1]); } });
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { const p = g.dataset.go; if ((p === 'pv' || p === 'pt') && apriLegale(p)) return; if (p === 'pm' && !utente) { apriLogin(); return; } if (p === 'ph' || p === 'p1' && PAG === 'p5') STORIA = ['ph']; vai(p); return; }
  if (e.target.closest('[data-back]')) indietro();
});
function ridisegna() { mostraP(PAG); }

function aggBarra() {
  let t = '', fn = null;
  if (PAG === 'p1' && sel.length) { t = sel.length + (sel.length === 1 ? ' servizio' : ' servizi') + `<small>${fd(durTot())} · ${prezzoTot()}</small>`; fn = () => vai('p2'); }
  else if (PAG === 'p3' && ora != null) { t = dataLunga(giorno) + `<small>ore ${hm(ora)} · ${fd(durTot())}</small>`; fn = () => vai('p4'); }
  $('barra').hidden = !fn; $('btxt').innerHTML = t; $('bNext').onclick = fn;
}


/* ---------- avvisi del salone: visibili a tutti, pallino finché non si leggono ---------- */
const numWa = t => { const d = String(t).replace(/\D/g, ''); return String(t).trim().startsWith('+') || (d.startsWith('39') && d.length > 10) ? d : '39' + d; };
let AV = [];
const avAttivi = () => AV.filter(a => a.scade > Date.now()).sort((a, b) => b.creato - a.creato);
const letti = () => { try { return +localStorage.getItem('radiciAvvisiLetti') || 0; } catch (e) { return 0; } };
const nonLetti = () => avAttivi().filter(a => a.creato > letti()).length;
function aggAvvisi() { const n = nonLetti(); $('nAvv').textContent = n || ''; $('pAvvN').textContent = n || ''; }
function renderAvvisi() {
  const l = avAttivi();
  $('aList').innerHTML = l.length ? l.map(a => `<div class="row avv${a.creato > letti() ? ' nuovo' : ''}"><b>${esc(a.titolo)}</b><small>${new Date(a.creato).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}${a.tipo === 'promo' ? ' · Promozione' : ''}</small><p>${esc(a.testo)}</p></div>`).join('') : '<p class="vuoto">Nessun avviso dal salone.</p>';
  try { localStorage.setItem('radiciAvvisiLetti', String(Date.now())); } catch (e) {}
  aggAvvisi();
}
/* solo le comunicazioni non ancora scadute (quelle scadute non si vedono e non si scaricano) */
onSnapshot(query(colA, where('scade', '>', Date.now())), s => { AV = s.docs.map(d => d.data()); aggAvvisi(); if (PAG === 'pa') renderAvvisi(); }, () => {});

/* ---------- galleria: miniature scorrevoli, foto grande a schermo intero ---------- */
let GA = [], galAl = null, galL = [], galI = 0;
let unsubGal = null; /* la galleria (foto) si scarica solo quando si apre Informazioni negozio */
function seguiGalleria() { if (unsubGal) return; unsubGal = onSnapshot(colG, s => { GA = s.docs.map(d => d.data()); if (PAG === 'pi') renderGalleria(); }, () => {}); }
function renderGalleria() {
  const A = (C.album || []).filter(a => GA.some(f => f.album === a.id));
  if (!A.length) { $('iGal').innerHTML = ''; return; }
  if (!galAl || !A.some(a => a.id === galAl)) galAl = A[0].id;
  galL = GA.filter(f => f.album === galAl).sort((a, b) => (a.ordine || 0) - (b.ordine || 0));
  $('iGal').innerHTML = (A.length > 1 ? `<div class="galt">${A.map(a => `<button data-ga="${esc(a.id)}" aria-pressed="${a.id === galAl}">${esc(a.nome)}</button>`).join('')}</div>` : '') +
    `<div class="gals">${galL.map((f, i) => `<button data-gi="${i}" aria-label="Apri foto ${i + 1}"${i ? '' : ' class="on"'}><img src="${f.mini}" alt="" loading="lazy"></button>`).join('')}</div>` +
    (galL.length > 1 ? `<div class="gdot">${galL.map((f, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : '');
  $('iGal').querySelectorAll('[data-ga]').forEach(b => b.onclick = () => { galAl = b.dataset.ga; renderGalleria(); });
  $('iGal').querySelectorAll('[data-gi]').forEach(b => b.onclick = () => apriFoto(+b.dataset.gi));
  avviaCarosello();
}
/* Carosello: la foto al centro è in primo piano, le altre scorrono da sole ogni 3,5 secondi.
   Si ferma mentre il cliente tocca le foto, quando la pagina non è visibile o se il telefono chiede meno animazioni. */
let carT = null, carFermo = 0;
function avviaCarosello() {
  clearInterval(carT); carT = null;
  const box = $('iGal').querySelector('.gals'); if (!box) return;
  const sl = [...box.children], pt = [...$('iGal').querySelectorAll('.gdot i')];
  const attuale = () => { const c = box.scrollLeft + box.clientWidth / 2; let m = 0, d = 1e9; sl.forEach((b, i) => { const x = Math.abs(b.offsetLeft + b.offsetWidth / 2 - c); if (x < d) { d = x; m = i; } }); return m; };
  const segna = () => { const i = attuale(); sl.forEach((b, j) => b.classList.toggle('on', j === i)); pt.forEach((p, j) => p.classList.toggle('on', j === i)); };
  const vai = i => { const b = sl[i]; if (b) box.scrollTo({ left: b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); };
  let rq = 0; box.addEventListener('scroll', () => { cancelAnimationFrame(rq); rq = requestAnimationFrame(segna); }, { passive: true });
  const pausa = () => { carFermo = Date.now() + 6000; };
  ['touchstart', 'pointerdown', 'wheel'].forEach(ev => box.addEventListener(ev, pausa, { passive: true }));
  if (sl.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  carT = setInterval(() => {
    if (PAG !== 'pi' || document.hidden || !$('viewer').hidden || Date.now() < carFermo || !box.isConnected) return;
    const i = attuale(); vai(i >= sl.length - 1 ? 0 : i + 1);
  }, 3500);
}
const grandi = {};
async function mostraFoto() {
  const f = galL[galI]; if (!f) return;
  $('vImg').src = f.mini; $('vC').textContent = (galI + 1) + ' / ' + galL.length;
  $('vP').hidden = galI === 0; $('vS').hidden = galI === galL.length - 1;
  try { if (!grandi[f.id]) { const d = await getDoc(doc(db, 'saloni', SALONE, 'galleriaFoto', f.id)); if (d.exists()) grandi[f.id] = d.data().img; } if (grandi[f.id] && galL[galI] === f) $('vImg').src = grandi[f.id]; } catch (e) {}
}
function apriFoto(i) { galI = i; $('viewer').hidden = false; try { history.pushState({ v: 1 }, ''); } catch (e) {} mostraFoto(); }
function chiudiFoto() { if ($('viewer').hidden) return; $('viewer').hidden = true; }
$('vX').onclick = () => history.back();
$('vP').onclick = () => { if (galI > 0) { galI--; mostraFoto(); } };
$('vS').onclick = () => { if (galI < galL.length - 1) { galI++; mostraFoto(); } };
(() => { let x0 = null; $('viewer').addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  $('viewer').addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) (dx < 0 ? $('vS') : $('vP')).click(); }); })();
document.addEventListener('keydown', e => { if ($('viewer').hidden) return; if (e.key === 'ArrowRight') $('vS').click(); else if (e.key === 'ArrowLeft') $('vP').click(); else if (e.key === 'Escape') history.back(); });
/* ---------- home e informazioni ---------- */
function renderTesta() {
  $('bNome').textContent = C.nome; $('bSub').textContent = C.sottotitolo || '';
  $('logo').innerHTML = C.logo ? `<img src="${esc(C.logo)}" alt="">` : esc(iniziali(C.nome)[0]);
  $('cBtn').textContent = utente ? 'Esci' : 'Accedi';
  document.title = C.nome + ' – Prenota';
}
/* Adatta le scritte dei riquadri: se una parola non entra, rimpicciolisce il testo finché ci sta */
function adattaTesti() {
  document.querySelectorAll('#ph .mt b').forEach(b => {
    b.style.fontSize = ''; let f = parseFloat(getComputedStyle(b).fontSize), giri = 0;
    const largo = () => { const r = b.getBoundingClientRect(), q = b.parentNode.getBoundingClientRect(), pad = parseFloat(getComputedStyle(b.parentNode).paddingRight) || 0; return b.scrollWidth > b.clientWidth + 1 || r.right > q.right - pad + 1; };
    while (largo() && f > 9 && giri++ < 30) { f -= 0.5; b.style.fontSize = f + 'px'; }
  });
  /* stessa grandezza per tutte le scritte dello stesso tipo di riquadro, la più piccola che serve */
  ['big', 'sm'].forEach(t => { const l = [...document.querySelectorAll('#ph .mt.' + t + ' b')], m = Math.min(...l.map(b => parseFloat(getComputedStyle(b).fontSize))); l.forEach(b => { b.style.fontSize = m + 'px'; }); });
}
addEventListener('resize', () => { if (PAG === 'ph') { adattaTesti(); disegnaAlbero(); } });
/* ---------- il marchio "Radici" nello spazio libero sotto il menu: le radici crescono la prima volta, poi restano vive ---------- */
let alberoFatto = false, alberoMis = '';
function disegnaAlbero() {
  const el = $('albero'), cov = $('cover'); if (!el || PAG !== 'ph') return;
  const spazio = () => Math.min(460, Math.round(innerHeight - (el.getBoundingClientRect().top + scrollY) - 14));
  /* il marchio si adatta allo spazio del telefono, senza far scorrere la pagina: se lo spazio è poco
     abbasso prima un po' la copertina in alto (fino a 120 px), poi il marchio si rimpicciolisce */
  if (cov) cov.style.height = '';
  let H = spazio();
  if (cov && H < 200) { const h0 = cov.offsetHeight; cov.style.height = Math.max(120, h0 - (200 - H)) + 'px'; H = spazio(); }
  const W = Math.round(el.clientWidth), sotto = C.sottotitolo || '', mis = W + 'x' + H + sotto;
  if (mis === alberoMis) { nonSporgere(el); return; } alberoMis = mis;
  if (H < 70 || W < 160) { el.innerHTML = ''; el.style.height = '0'; return; }
  el.style.height = H + 'px';
  if (!nonSporgere(el)) return;
  el.innerHTML = '<div class="marchio"></div>';
  window.radiciMarchio(el.firstChild, sotto, !alberoFatto && !document.getElementById('splash')); alberoFatto = true;
  el.firstChild.onclick = () => ricresci();
}
/* se la pagina è più alta dello schermo (barre di sistema, margini) accorcio lo spazio della scritta, così la home non scorre */
function nonSporgere(el) {
  const extra = document.documentElement.scrollHeight - innerHeight; if (extra <= 0) return true;
  const h2 = el.offsetHeight - extra - 2; if (h2 < 70) { el.innerHTML = ''; el.style.height = '0'; alberoMis = ''; return false; }
  el.style.height = h2 + 'px'; return true;
}
/* ogni tanto le radici ricrescono da sole (ogni 40 secondi circa, solo con la home in vista); toccando la scritta ricrescono subito */
let ultimaCrescita = Date.now();
function ricresci() { const m = $('albero') && $('albero').firstChild; if (!m || matchMedia('(prefers-reduced-motion: reduce)').matches) return; window.ricresciRadici(m); ultimaCrescita = Date.now(); }
setInterval(() => { if (PAG === 'ph' && !document.hidden && $('viewer').hidden && !document.getElementById('splash') && Date.now() - ultimaCrescita > 40000) ricresci(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && PAG === 'ph' && Date.now() - ultimaCrescita > 20000) setTimeout(ricresci, 400); });
function renderHome() {
  renderTesta();
  $('cover').querySelector('img')?.remove();
  if (C.cover) $('cover').insertAdjacentHTML('afterbegin', `<img src="${esc(C.cover)}" alt="">`);
  $('hTit').textContent = utente && PROF && PROF.nome ? 'Ciao ' + PROF.nome : C.nome;
  $('hSub').textContent = C.sottotitolo || 'Prenota in pochi tocchi';
  const fut = MIE.filter(attiva).length; $('nMie').textContent = fut || ''; aggAvvisi();
  const ch = C.chiusure.find(c => c.a >= oggi()); $('nChiuso').textContent = ch ? '!' : '';
  /* riquadro Pacchetti: solo se il salone ne propone o se il cliente ne ha uno in corso */
  if (utente && (pacCfg().catalogo || []).length) seguiPac();
  const vivi = utente ? pacVivi() : [], promoOggi = catVis().some(k => PAC.prezzo(k, pacCfg().promo || [], oggi()).promo);
  const senzaPac = !catVis().length && !vivi.length; if ($('mPac').hidden !== senzaPac) { $('mPac').hidden = senzaPac; alberoMis = ''; } /* lo spazio del marchio cambia */
  $('mPacS').textContent = vivi.some(pk => pk.stato === 'richiesto') ? 'Da pagare in salone' : vivi.length ? (vivi.length === 1 ? 'Il tuo pacchetto è attivo' : 'I tuoi pacchetti sono attivi') : promoOggi ? 'In promozione' : 'Servizi a prezzo speciale';
  requestAnimationFrame(() => { adattaTesti(); disegnaAlbero(); }); if (document.fonts) document.fonts.ready.then(() => { adattaTesti(); disegnaAlbero(); });
}
function renderInfo() {
  $('iNome').textContent = C.nome;
  const q = [];
  if (C.telefono) q.push(`<a class="qt" href="tel:${esc(C.telefono.replace(/[^\d+]/g, ''))}">${ico('tel')}<span>Chiama</span></a>`);
  if (C.whatsapp) q.push(`<a class="qw" href="https://wa.me/${esc(numWa(C.whatsapp))}" target="_blank" rel="noopener">${ico('chat')}<span>WhatsApp</span></a>`);
  if (C.instagram) q.push(`<a class="qi" href="https://instagram.com/${esc(C.instagram.replace(/^@/, ''))}" target="_blank" rel="noopener">${ico('insta')}<span>Instagram</span></a>`);
  if (C.indirizzo) q.push(`<a class="qm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(C.indirizzo)}" target="_blank" rel="noopener">${ico('mappa')}<span>Indicazioni</span></a>`);
  $('iQa').innerHTML = q.join(''); $('iQa').hidden = !q.length;
  const ch = C.chiusure.filter(c => c.a >= oggi()).sort((a, b) => a.da.localeCompare(b.da))[0];
  $('iChiuso').innerHTML = ch ? `<div class="row" style="margin-top:14px"><b>Chiuso ${ch.da === ch.a ? dataLunga(ch.da) : 'dal ' + dataLunga(ch.da) + ' al ' + dataLunga(ch.a)}</b>${ch.msg ? `<small>${esc(ch.msg)}</small>` : ''}</div>` : '';
  $('iAddr').innerHTML = C.indirizzo ? `<h3>Indirizzo</h3><p style="margin:0">${esc(C.indirizzo)}</p>` : '';
  $('iDesc').textContent = C.descrizione || '';
  seguiGalleria(); renderGalleria();
  $('iStaff').innerHTML = C.staff.map(st => `<div class="op">${avatar(st)}<b>${esc(st.nome)}</b></div>`).join('');
  const d = new Date().getDay();
  $('iOrari').innerHTML = ORD.map(g => { const f = C.orari[g] || []; return `<div class="orw${g === d ? ' oggi' : ''}"><b>${GIORNI[g].slice(0, 3).toUpperCase()}</b><span>${f.length ? f.map(x => hm(x[0]) + ' – ' + hm(x[1])).join('&nbsp;&nbsp; ') : 'Chiuso'}</span></div>`; }).join('');
}
function renderListino() {
  $('lAcc').innerHTML = C.categorie.map(c => { const l = visibili().filter(s => s.cat === c.id); if (!l.length) return '';
    return `<div class="acc"><button>${ico(c.icona)}<b>${esc(c.nome)}</b><i>⌄</i></button><div class="ls" hidden>${l.map(s => `<div class="lr"><div class="t"><b>${esc(s.nome)}</b>${s.descr ? `<small>${esc(s.descr)}</small>` : ''}</div><div class="p"><b>${esc(s.prezzo)}</b><span>${fd(s.durata)}</span></div></div>`).join('')}</div></div>`; }).join('');
  $('lAcc').querySelectorAll('.acc>button').forEach(b => b.onclick = () => { const a = b.parentNode, ls = a.querySelector('.ls'); ls.hidden = !ls.hidden; a.toggleAttribute('open', !ls.hidden); });
}

/* ---------- 1. servizi, con le regole: max servizi, una sola combo, aggiuntivi solo con un servizio base ---------- */
function puoi(s) {
  if (sel.includes(s.id)) return '';
  if (sel.length >= C.regole.maxServizi) return 'Puoi scegliere al massimo ' + C.regole.maxServizi + ' servizi per prenotazione.';
  const t = tipo(s);
  if (t === 'combo' && scelti().some(x => tipo(x) === 'combo')) return 'Puoi scegliere una sola combo per prenotazione.';
  if (t === 'aggiuntivo' && !scelti().some(x => tipo(x) !== 'aggiuntivo')) return 'Questo servizio si aggiunge a un taglio, a uno styling o a una combo: scegli prima quello.';
  if (!staffPer(sel.concat(s.id)).length) return 'Nessun operatore esegue questo servizio insieme a quelli già scelti.';
  return '';
}
function renderServizi() {
  if (utente) seguiPac();
  $('h1').textContent = 'Puoi sceglierne fino a ' + C.regole.maxServizi + '. La durata si calcola da sola.';
  const inPac = s => utente && PAC.copre(MPK, s.id, giorno || oggi(), MIE, null);
  $('sGrid').innerHTML = C.categorie.map(c => { const l = visibili().filter(s => s.cat === c.id); if (!l.length) return '';
    return `<div class="gl">${ico(c.icona)}${esc(c.nome)}</div><div class="grid">${l.map(s => `<button class="sv${puoi(s) ? ' off' : ''}" data-s="${s.id}" aria-pressed="${sel.includes(s.id)}">${s.descr ? `<span class="inf" data-info="${s.id}">i</span>` : ''}${ico(s.icona)}<b>${esc(s.nome)}</b><small>${inPac(s) ? '<em class="inpac">📦 nel tuo pacchetto</em> · ' : esc(s.prezzo) + ' · '}${fd(s.durata)}</small></button>`).join('')}</div>`; }).join('');
  $('sGrid').querySelectorAll('.sv').forEach(b => b.onclick = e => {
    const s = serv(b.dataset.s);
    if (e.target.closest('[data-info]')) { dialogo(s.nome, s.descr + '\n' + s.prezzo + ' · ' + fd(s.durata), 'Ok'); return; }
    if (sel.includes(s.id)) { sel = sel.filter(x => x !== s.id); if (!scelti().some(x => tipo(x) !== 'aggiuntivo')) sel = []; }
    else { const no = puoi(s); if (no) { toast(no); return; } sel.push(s.id); }
    staffSel = 'any'; ora = null; renderServizi(); aggBarra();
  });
}

/* ---------- 2. operatore ---------- */
function renderOperatori() {
  const l = staffPer(sel);
  $('oList').innerHTML = `<button class="op" data-o="any" aria-pressed="${staffSel === 'any'}"><span class="av">★</span><b>Indifferente<br><small style="color:var(--mute);font-weight:500">il primo libero</small></b></button>` +
    l.map(st => `<button class="op" data-o="${st.id}" aria-pressed="${staffSel === st.id}">${avatar(st)}<b>${esc(st.nome)}</b></button>`).join('');
  $('oList').querySelectorAll('.op').forEach(b => b.onclick = () => { staffSel = b.dataset.o; ora = null; vai('p3'); });
}

/* ---------- 3. giorno e ora ---------- */
function giornoOk(k) { const t = oggi(), max = new Date(); max.setDate(max.getDate() + C.regole.giorniMax); return k >= t && k <= iso(max) && fasce(k).length > 0 && !completo(k); }
function renderGiorni() {
  seguiPieni();
  const t = new Date(); if (!mese) mese = { y: t.getFullYear(), m: t.getMonth() };
  const max = new Date(); max.setDate(max.getDate() + C.regole.giorniMax);
  const f = new Date(mese.y, mese.m, 1), off = (f.getDay() + 6) % 7, n = new Date(mese.y, mese.m + 1, 0).getDate();
  let g = ['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span class="wd">${x}</span>`).join('') + '<span></span>'.repeat(off);
  let pieni = 0;
  for (let d = 1; d <= n; d++) { const k = iso(new Date(mese.y, mese.m, d)), ok = giornoOk(k), full = !ok && k >= oggi() && k <= iso(max) && fasce(k).length > 0 && completo(k); if (full) pieni++; g += `<button data-k="${k}" ${ok ? '' : 'disabled'}${full ? ' class="full" aria-label="' + d + ' completo"' : ''} aria-pressed="${giorno === k}">${d}</button>`; }
  const prevOff = mese.y * 12 + mese.m <= t.getFullYear() * 12 + t.getMonth(), nextOff = mese.y * 12 + mese.m >= max.getFullYear() * 12 + max.getMonth();
  $('dCal').innerHTML = `<div class="cal"><div class="calh"><button data-n="-1" ${prevOff ? 'disabled' : ''} aria-label="Mese precedente">‹</button><b>${f.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b><button data-n="1" ${nextOff ? 'disabled' : ''} aria-label="Mese successivo">›</button></div><div class="cg">${g}</div>${pieni ? '<p class="calNota">I giorni barrati sono al completo.</p>' : ''}</div>`;
  $('dCal').querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const x = new Date(mese.y, mese.m + +b.dataset.n, 1); mese = { y: x.getFullYear(), m: x.getMonth() }; renderGiorni(); });
  $('dCal').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { giorno = b.dataset.k; ora = null; renderGiorni(); aggBarra(); $('dSlots').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  renderSlots();
}
function liberiA(k, m, dur) { const c = staffSel === 'any' ? staffPer(sel) : C.staff.filter(s => s.id === staffSel); return c.filter(st => libero(st.id, k, m, m + dur)); }
function orariLiberi(k) {
  const dur = durTot(), out = [], lim = k === oggi() ? oraMin() + C.regole.anticipoMin : -1;
  fasce(k).forEach(([a, b]) => { for (let m = a; m + dur <= b; m += C.regole.passo) if (m >= lim && liberiA(k, m, dur).length) out.push(m); });
  return out;
}
function renderSlots() {
  if (!giorno) { $('dSlots').innerHTML = ''; $('dMsg').textContent = 'Scegli un giorno.'; return; }
  seguiBusy(giorno, giorno); /* orari occupati solo del giorno scelto */
  if (!busyOk) {
    $('dMsg').textContent = '';
    $('dSlots').innerHTML = busyErr ? '<div class="slotErr" role="alert"><b>Connessione lenta</b><span>Non riesco a leggere gli orari liberi. Riprovo da solo appena la connessione torna.</span><button class="cta sec" id="busyRiprova" type="button">Riprova</button></div>' : '<div class="spin"></div>';
    if (busyErr) $('busyRiprova').onclick = riprovaBusy;
    return;
  }
  const l = orariLiberi(giorno);
  $('dSlots').innerHTML = l.map(m => `<button class="slot" data-m="${m}" aria-pressed="${ora === m}">${hm(m)}</button>`).join('');
  $('dMsg').textContent = l.length ? '' : 'Nessun orario libero in questo giorno: provane un altro.';
  $('dSlots').querySelectorAll('.slot').forEach(b => b.onclick = () => { ora = +b.dataset.m; renderSlots(); aggBarra(); });
}

/* ---------- 4. conferma ---------- */
function renderConferma() {
  if (utente) seguiPac();
  const st = staffSel === 'any' ? null : C.staff.find(s => s.id === staffSel), cop = copertura();
  /* servizi compresi nel pacchetto, oppure perché non lo sono (già tutti prenotati, pacchetto che scade prima) */
  const nota = s => { const pk = cop[s.id]; if (pk) { const r = PAC.resta(pk, s.id, MIE, null) - 1; return `<p class="kok">📦 <b>${esc(s.nome)}</b> è compreso nel tuo pacchetto “${esc(pk.titolo)}”: dopo questo ${r === 1 ? 'ne resta 1' : 'ne restano ' + r}.</p>`; }
    const mio = utente && MPK.find(k => k.stato === 'attivo' && (k.voci || []).some(v => v.serv === s.id) && !PAC.finito(k)); if (!mio) return '';
    return `<p class="kno">${esc(s.nome)} non è compreso nel pacchetto: ${mio.scade && giorno > mio.scade ? 'il pacchetto scade il ' + new Date(mio.scade + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : 'i servizi del pacchetto sono già tutti prenotati'}. Si paga a prezzo normale.</p>`; };
  $('riep').innerHTML = `<b>${esc(dataLunga(giorno))}, ore ${hm(ora)}</b><small>${st ? 'con ' + esc(st.nome) : 'Operatore: il primo libero'} · ${fd(durTot())} · ${prezzoTot()}</small><div>${scelti().map(s => `<span class="chip">${esc(s.nome)}${cop[s.id] ? ' 📦' : ''}</span>`).join('')}</div>${scelti().map(nota).join('')}`;
  $('cLogin').hidden = !!utente; $('cDati').hidden = !utente; $('err').textContent = '';
  if (utente) { const p = PROF || {}; if (!$('fNome').value) $('fNome').value = p.nome || ''; if (!$('fCogn').value) $('fCogn').value = p.cogn || ''; if (!$('fTel').value) $('fTel').value = p.tel || ''; }
}
$('cAccedi').onclick = () => apriLogin();
$('bConf').onclick = async () => {
  const b = $('bConf'), E = t => { $('err').textContent = t; };
  const n = $('fNome').value.trim(), c = $('fCogn').value.trim(), t = $('fTel').value.trim(), note = $('fNote').value.trim();
  if (!n || !c) return E('Inserisci nome e cognome.');
  if (t.replace(/\D/g, '').length < 6) return E('Inserisci un numero di telefono valido.');
  b.classList.add('load');
  try {
    const s = await leggiMie(utente.uid);
    const att = s.docs.map(d => d.data()).filter(attiva).length;
    if (att >= C.regole.maxAttive) { b.classList.remove('load'); return E('Hai già ' + att + ' prenotazioni in programma: il massimo è ' + C.regole.maxAttive + '. Annullane una o contatta il salone.'); }
  } catch (x) { b.classList.remove('load'); return E('Non riesco a controllare le tue prenotazioni. Controlla la connessione e riprova.'); }
  await pacPronti(); /* i pacchetti del cliente: servono a sapere quali servizi sono compresi */
  if (!busyOk) { b.classList.remove('load'); renderSlots(); return E('Non riesco a controllare gli orari liberi. Controlla la connessione e riprova.'); }
  const dur = durTot(), lib = liberiA(giorno, ora, dur);
  if (!lib.length || (giorno === oggi() && ora < oraMin() + C.regole.anticipoMin)) { b.classList.remove('load'); ora = null; await avvisa('Questo orario non è più disponibile: scegline un altro.'); indietro(); return; }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), k = giorno;
  /* servizi compresi in un pacchetto: l'appuntamento resta collegato, il salone li scala con "Servizio eseguito" */
  const cop = copertura(), pac = scelti().filter(s => cop[s.id]).map(s => ({ serv: s.id, id: cop[s.id].id }));
  const base = { id, uid: utente.uid, nome: n, cogn: c, tel: t, mail: utente.email || '', note, data: k, ini: ora, fine: ora + dur, dur,
    servizi: scelti().map(s => ({ id: s.id, nome: s.nome, prezzo: s.prezzo, durata: s.durata })), prezzo: prezzoDi(daPagare()), stato: 'ok', orig: (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) ? 'app' : 'web', creata: Date.now(), riep: 1 };
  if (pac.length) base.pac = pac;
  /* Prenotazione e riepilogo del giorno insieme, in una transazione: si rilegge il riepilogo dal server e,
     se un altro cliente ha appena preso lo stesso orario, la prenotazione non parte (niente doppioni).
     L'orario occupato si scrive anche nella vecchia raccolta "busy", che le app vecchie leggono ancora. */
  let rec = null, preso = false;
  try {
    await runTransaction(db, async tx => {
      const g = await tx.get(doc(colGi, k)), o = (g.exists() && g.data().o) || {};
      const m = new Map(); BUSY.filter(x => x.data === k).forEach(x => m.set(x.id, x)); window.RIEP.daVoci(k, o).forEach(x => m.set(x.id, x));
      const occ = [...m.values()], liberi = lib.filter(st => !occ.some(x => x.staff === st.id && ora < x.fine && x.ini < ora + dur));
      if (!liberi.length) { preso = true; throw new Error('orario preso'); }
      const conta = sid => occ.filter(x => x.staff === sid).length, st = liberi.sort((a, z) => conta(a.id) - conta(z.id))[0];
      rec = Object.assign({}, base, { staff: st.id, staffNome: st.nome });
      const v = window.RIEP.voce(rec), o2 = Object.assign({}, o, { [id]: v });
      tx.set(doc(colP, id), rec);
      tx.set(doc(colB, id), { data: k, ini: ora, fine: ora + dur, staff: st.id });
      tx.set(doc(colGi, k), { o: { [id]: v }, ult: id }, { merge: true });
      tx.set(refPieni, { g: { [k]: window.RIEP.valorePieni(C, k, o2) || deleteField() }, ult: id }, { merge: true });
      tx.set(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, { nome: n, cogn: c, tel: t, mail: utente.email || '' }), { merge: true });
    });
  } catch (x) {
    b.classList.remove('load');
    if (preso) { ora = null; await avvisa('Questo orario è appena stato prenotato da un altro cliente: scegline un altro.'); indietro(); return; }
    return E('Prenotazione non riuscita. Controlla la connessione e riprova.');
  }
  const st = { id: rec.staff, nome: rec.staffNome };
  b.classList.remove('load'); PROF = Object.assign(PROF || {}, { nome: n, cogn: c, tel: t });
  $('okTxt').textContent = `Ti aspettiamo ${dataLunga(giorno)} alle ${hm(ora)} con ${st.nome}.`;
  ULTIMA = rec;
  sel = []; ora = null; giorno = null; staffSel = 'any'; $('fNote').value = '';
  STORIA = ['ph']; vai('p5'); setTimeout(async () => { await chiediCalendario(rec); proponiNotifiche(true); }, 600);
};
function gcal(b) {
  const dt = (k, m) => k.replace(/-/g, '') + 'T' + p2(Math.floor(m / 60)) + p2(m % 60) + '00';
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(C.nome + ' – ' + b.servizi.map(s => s.nome).join(', ')) + '&dates=' + dt(b.data, b.ini) + '/' + dt(b.data, b.fine) + '&ctz=Europe%2FRome&details=' + encodeURIComponent('Con ' + b.staffNome) + (C.indirizzo ? '&location=' + encodeURIComponent(C.indirizzo) : '');
}

/* ---------- le mie prenotazioni ---------- */
/* annullare: prenotazione, orario occupato (anche nella vecchia raccolta "busy") e riepilogo del giorno insieme */
async function annullaMia(b) {
  await runTransaction(db, async tx => {
    const g = await tx.get(doc(colGi, b.data)), o = Object.assign({}, (g.exists() && g.data().o) || {}); delete o[b.id];
    tx.update(doc(colP, b.id), { stato: 'annullata', annullataIl: Date.now(), annullataDa: 'cliente' });
    tx.delete(doc(colB, b.id));
    tx.set(doc(colGi, b.data), { o: { [b.id]: deleteField() }, ult: b.id }, { merge: true });
    tx.set(refPieni, { g: { [b.data]: window.RIEP.valorePieni(C, b.data, o) || deleteField() }, ult: b.id }, { merge: true });
  });
}
const attiva = b => b.stato !== 'annullata' && (b.data > oggi() || (b.data === oggi() && b.ini > oraMin()));
const minutiA = b => (new Date(b.data + 'T00:00').getTime() + b.ini * 60000 - Date.now()) / 60000;
function renderMie() {
  if (!mieOk) { $('mList').innerHTML = '<div class="spin"></div>'; return; }
  const l = MIE.filter(attiva).sort((a, b) => (a.data + p2(a.ini)).localeCompare(b.data + p2(b.ini)));
  if (!l.length) { $('mList').innerHTML = '<p class="vuoto">Non hai prenotazioni in programma.</p><button class="cta" data-go="p1">Prenota ora</button>'; return; }
  $('mList').innerHTML = l.map(b => { const d = new Date(b.data + 'T12:00'), st = C.staff.find(s => s.id === b.staff) || { nome: b.staffNome };
    return `<div class="bk${b.stato === 'annullata' ? ' ann' : ''}"><div class="dt"><i>${d.toLocaleDateString('it-IT', { month: 'short' })}</i><span>${d.toLocaleDateString('it-IT', { weekday: 'short' })}</span><b>${d.getDate()}</b><em>${hm(b.ini)}</em></div>
     <div class="bd"><div class="who">${avatar(st)}${esc(st.nome)}</div>${b.servizi.map(s => `<span class="chip">${esc(s.nome)}${(b.pac || []).some(x => x.serv === s.id) ? ' 📦' : ''}</span>`).join('')}${b.stato === 'annullata' ? '<small style="display:block;margin-top:6px;color:var(--wait)">Annullata</small>' : ''}
     <button class="calx" data-cal="${b.id}">📅 Aggiungi al calendario</button><button class="x" data-x="${b.id}" aria-label="Annulla">✕</button></div></div>`; }).join('');
  $('mList').querySelectorAll('[data-cal]').forEach(k => k.onclick = () => { const b = MIE.find(z => z.id === k.dataset.cal); if (b) chiediCalendario(b); });
  $('mList').querySelectorAll('[data-x]').forEach(k => k.onclick = async () => {
    const b = MIE.find(z => z.id === k.dataset.x); if (!b) return;
    if (minutiA(b) < C.regole.annulloMin) { avvisa('Si può annullare dall’app fino a ' + fd(C.regole.annulloMin) + ' prima dell’appuntamento. Contatta il salone.'); return; }
    if (!await dialogo('Annullare la prenotazione?', dataLunga(b.data) + ' alle ' + hm(b.ini), 'Sì, annulla', 'No')) return;
    try { await annullaMia(b); toast('Prenotazione annullata'); }
    catch (x) { avvisa('Non riesco ad annullare. Controlla la connessione e riprova.'); }
  });
}

/* ---------- profilo ---------- */
/* Testi legali: segnaposto riempiti con i dati del negozio, righe '## ' come titoli, '- ' come elenchi */
function testoLegale(t) {
  return window.compilaLegale(t, C).split('\n').map(r => r.trim()).filter(Boolean).map(r =>
    r.startsWith('## ') ? `<h3>${esc(r.slice(3))}</h3>` : r.startsWith('- ') ? `<p class="li">${esc(r.slice(2))}</p>` : `<p>${esc(r)}</p>`).join('');
}
/* ---------- Fidelity Card: saldo punti, premio successivo, catalogo, movimenti ---------- */
const fidCfg = () => Object.assign(cp(window.APP_SEED.fidelity), C.fidelity || {});
const TIPIF = { visita: 'Visita', bonus: 'Bonus', premio: 'Premio ritirato', rettifica: 'Correzione' };
function renderFid() {
  const f = fidCfg(), el = $('fCard');
  if (!f.attiva) { el.innerHTML = '<div class="row"><b>In arrivo</b><small>Presto potrai raccogliere punti a ogni visita e ottenere premi.</small></div>'; return; }
  const regBtn = '<button class="cta sec" data-go="pr">Leggi il regolamento</button>';
  if (!utente) { el.innerHTML = `<div class="row"><b>Raccogli punti a ogni visita</b><small>La Fidelity Card è riservata ai clienti registrati nell’app: accedi per vedere i tuoi punti e i premi.</small></div><button class="cta" id="fAcc">Accedi</button>${regBtn}`; $('fAcc').onclick = apriLogin; return; }
  seguiFid();
  if (!fidOk) { el.innerHTML = '<div class="spin"></div>'; return; }
  const s = window.FID.saldo(FMIE, f, oggi()), premi = (f.premi || []).slice().sort((a, b) => a.punti - b.punti);
  const prossimo = premi.find(p => p.punti > s.saldo), pronti = premi.filter(p => p.punti <= s.saldo);
  const nome = PROF && (PROF.nome || PROF.cogn) ? (PROF.nome + ' ' + (PROF.cogn || '')).trim() : (utente.displayName || '');
  const M = FMIE.slice().sort((a, b) => (b.data + (b.ts || 0)).localeCompare(a.data + (a.ts || 0))).slice(0, 30);
  el.innerHTML = `<div class="fcard"><svg viewBox="0 0 200 120" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><path d="M150 0c2 30-6 50-24 66s-26 34-24 54"/><path d="M150 0c4 28 18 44 34 56s16 40 12 64" stroke-width=".8"/><path d="M126 66c-14 4-28 14-34 30" stroke-width=".8"/><path d="M168 30c10 8 20 10 32 8" stroke-width=".6"/><path d="M110 92c8 6 12 16 12 28" stroke-width=".6"/></g></svg>
     <div class="fc-top"><span>Fidelity Card</span><b>${esc(C.nome)}</b></div><div class="fc-pt"><b>${s.saldo}</b><span>${s.saldo === 1 ? 'punto' : 'punti'}</span></div><div class="fc-nome">${esc(nome)}</div></div>
   ${prossimo ? `<div class="row fprog"><small>Ti mancano <b>${prossimo.punti - s.saldo} punti</b> per</small><b>${esc(prossimo.nome)}</b><div class="fbar"><i style="width:${Math.min(100, s.saldo / prossimo.punti * 100)}%"></i></div></div>` : ''}
   ${pronti.length ? `<div class="row fok"><b>🎁 Puoi già richiedere in salone</b><small>${pronti.map(p => esc(p.nome)).join(' · ')}</small></div>` : ''}
   ${s.scadenza.punti ? `<p class="hint">${s.scadenza.punti} punti scadono il ${new Date(s.scadenza.data + 'T12:00').toLocaleDateString('it-IT')}: usali prima!</p>` : ''}
   <h3 class="fh">Catalogo premi</h3><div class="row">${premi.map(p => `<div class="fpr${p.punti <= s.saldo ? ' ok' : ''}"><span>${p.punti}</span><b>${esc(p.nome)}</b>${p.punti <= s.saldo ? '<i>✓</i>' : ''}</div>`).join('')}</div>
   ${regBtn}
   <h3 class="fh">I tuoi movimenti</h3>${M.length ? `<div class="row">${M.map(m => `<div class="fmv"><div><b>${TIPIF[m.tipo] || ''}</b><small>${new Date(m.data + 'T12:00').toLocaleDateString('it-IT')}${m.nota ? ' · ' + esc(m.nota) : ''}</small></div><span class="${m.punti < 0 ? 'meno' : ''}">${m.punti > 0 ? '+' : ''}${m.punti}</span></div>`).join('')}</div>` : '<p class="vuoto">Ancora nessun punto: li ricevi dopo ogni appuntamento in salone.</p>'}`;
}
const renderReg = () => { $('tReg').innerHTML = window.FID.html(fidCfg(), C, esc); };

/* ---------- Pacchetti di servizi: il cliente li richiede qui e li paga in salone; i servizi si scalano quando sono eseguiti ---------- */
const dataCorta = k => new Date(k + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
/* i pacchetti del cliente si scaricano solo quando servono (pagina Pacchetti, prenotazione): di solito 0 o 1 lettura */
const pacQ = (uid, tutte) => tutte ? query(colK, where('uid', '==', uid)) : query(colK, where('uid', '==', uid), where('stato', 'in', ['richiesto', 'attivo']));
function seguiPac(tutte) {
  if ((unsubPk && !tutte) || !utente) return;
  const u = utente;
  const fine = onSnapshot(pacQ(u.uid, tutte), s => { if (utente !== u) return; MPK = s.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' }))).filter(pk => ['richiesto', 'attivo'].includes(pk.stato)); pkOk = true; aggPac(); },
    e => { if (!tutte && senzaIndice(e) && utente === u && unsubPk === fine) { unsubPk = null; seguiPac(true); return; } pkOk = true; aggPac(); });
  unsubPk = fine;
}
function aggPac() {
  if (PAG === 'pk') renderPac(); else if (PAG === 'p1') renderServizi(); else if (PAG === 'p4') renderConferma(); else if (PAG === 'ph') renderHome();
  aggBarra();
}
/* aspetta (al massimo 4 secondi) di sapere quali pacchetti ha il cliente */
function pacPronti() {
  if (!utente || pkOk) return Promise.resolve(); seguiPac();
  return new Promise(r => { const t0 = Date.now(), iv = setInterval(() => { if (pkOk || !utente || Date.now() - t0 > 4000) { clearInterval(iv); r(); } }, 100); });
}
/* servizi scelti compresi in un pacchetto attivo, nel giorno scelto: { idServizio: pacchetto } */
function copertura() {
  const out = {}; if (!utente || !MPK.length) return out;
  scelti().forEach(s => { const pk = PAC.copre(MPK, s.id, giorno || oggi(), MIE, null); if (pk) out[s.id] = pk; });
  return out;
}
function renderPac() {
  if (utente) seguiPac();
  const cat = catVis(), promo = pacCfg().promo || [], oggiK = oggi(), miei = utente ? pacVivi().sort((a, b) => (a.stato === 'richiesto' ? 0 : 1) - (b.stato === 'richiesto' ? 0 : 1) || (a.scade || '9999').localeCompare(b.scade || '9999')) : [];
  let h = '';
  if (utente && !pkOk) h += '<div class="spin"></div>';
  if (miei.length) h += '<h3 class="fh">I tuoi pacchetti</h3>' + miei.map(mioPac).join('');
  if (cat.length) h += `<h3 class="fh">${miei.length ? 'Pacchetti del salone' : 'Scegli il tuo pacchetto'}</h3><p class="hint">Richiedilo qui e pagalo in salone entro ${PAC.GIORNI_PAGA} giorni: da quel momento è attivo e i servizi si scalano quando li fai.</p>` + cat.map(k => catPac(k, promo, oggiK, miei)).join('');
  else if (!miei.length && (!utente || pkOk)) h += '<p class="vuoto">Al momento il salone non propone pacchetti.</p>';
  h += '<button class="cta sec" data-go="pkr">Leggi il regolamento dei pacchetti</button>';
  $('kList').innerHTML = h;
  $('kList').querySelectorAll('[data-kq]').forEach(b => b.onclick = () => { const [id, d] = b.dataset.kq.split('|'); qtaPac[id] = Math.max(1, (qtaPac[id] || 1) + +d); renderPac(); });
  $('kList').querySelectorAll('[data-kr]').forEach(b => b.onclick = () => richiediPac(catVis().find(k => k.id === b.dataset.kr)));
  $('kList').querySelectorAll('[data-kann]').forEach(b => b.onclick = () => annullaRichiesta(MPK.find(pk => pk.id === b.dataset.kann)));
  $('kList').querySelectorAll('[data-kpren]').forEach(b => b.onclick = () => { const s = serv(b.dataset.kpren); sel = s && s.visibile !== false && !puoi(s) ? [s.id] : []; staffSel = 'any'; ora = null; vai('p1'); });
}
function mioPac(pk) {
  const att = pk.stato === 'attivo', usi = (pk.usi || []).slice().sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5), nome = id => ((pk.voci || []).find(v => v.serv === id) || {}).nome || '';
  const prossimo = att && (pk.voci || []).find(v => PAC.resta(pk, v.serv, MIE, null) > 0);
  return `<div class="row kpk${att ? ' on' : ''}"><div class="kpk-top"><b>${esc(pk.titolo || 'Pacchetto')}${pk.qta > 1 ? ' ×' + pk.qta : ''}</b><span class="kst">${att ? 'Attivo' : 'Da pagare'}</span></div>
    ${att ? (pk.voci || []).map(v => { const u = PAC.usati(pk, v.serv), pr = PAC.prenotati(pk, v.serv, MIE), r = Math.max(0, v.tot - u); return `<div class="kvr"><span>${esc(v.nome)}</span><b>${r} su ${v.tot}</b></div><div class="fbar"><i style="width:${v.tot ? r / v.tot * 100 : 0}%"></i></div>${pr ? `<small>${pr === 1 ? '1 già prenotato' : pr + ' già prenotati'}</small>` : ''}`; }).join('')
      + `<small class="kfine">${pk.scade ? 'Valido fino al ' + dataCorta(pk.scade) : 'Valido fino a esaurimento'}</small>`
      + (usi.length ? `<div class="kusi">${usi.map(u => `<small>✓ ${esc(nome(u.serv))} · ${dataCorta(u.data)}</small>`).join('')}</div>` : '')
      + (prossimo ? `<button class="cta" data-kpren="${esc(prossimo.serv)}" style="margin-top:12px">Prenota</button>` : '')
    : `<small>Richiesto${pk.richiesto ? ' il ' + dataCorta(oggiDi(pk.richiesto)) : ''}. Passa in salone a pagarlo entro il <b>${dataCorta(oggiDi(PAC.entro(pk)))}</b>: da quel momento è attivo.</small>
       <div class="kchips">${(pk.voci || []).map(v => `<span class="chip">${esc(v.nome)} ×${v.tot}</span>`).join('')}</div>
       <div class="kfoot"><div class="kprz"><b>${PAC.euro(pk.prezzo)}</b></div><button class="ghost" data-kann="${esc(pk.id)}" style="width:auto;margin:0;padding:9px 16px">Annulla richiesta</button></div>`}</div>`;
}
const oggiDi = v => iso(new Date(PAC.ms(v) || Date.now()));
function catPac(k, promo, oggiK, miei) {
  const p = PAC.prezzo(k, promo, oggiK), max = k.maxCliente || 0, gia = miei.filter(x => x.pac === k.id).reduce((a, x) => a + (x.qta || 1), 0);
  const posso = max ? max - gia : 20, n = Math.min(Math.max(1, qtaPac[k.id] || 1), Math.max(1, posso)); qtaPac[k.id] = n;
  const voci = PAC.vociDi(k, n, C.servizi), fid = fidCfg().attiva && k.punti;
  return `<div class="row kcard">${p.promo ? `<span class="kpromo">${esc(p.promo.nome)} · fino al ${dataCorta(p.promo.a)}</span>` : ''}
    <b class="kt">${esc(k.nome)}</b>${k.descr ? `<small>${esc(k.descr)}</small>` : ''}
    <div class="kchips">${voci.map(v => `<span class="chip">${esc(v.nome)} ×${v.tot}</span>`).join('')}</div>
    <small>${esc(PAC.durataTxt(k.giorni, n))}${fid ? ' · con punti Fidelity' : ''}${max ? ' · massimo ' + max + ' per cliente' : ''}</small>
    <div class="kfoot"><div class="kprz">${p.promo ? `<s>${PAC.euro(p.pieno * n)}</s> ` : ''}<b>${PAC.euro(PAC.tondo(p.prezzo * n))}</b></div>
     ${posso > 1 ? `<div class="kqta"><button data-kq="${esc(k.id)}|-1" aria-label="Meno" ${n <= 1 ? 'disabled' : ''}>−</button><span>${n}</span><button data-kq="${esc(k.id)}|1" aria-label="Più" ${n >= posso ? 'disabled' : ''}>+</button></div>` : ''}
     <button class="kreq" data-kr="${esc(k.id)}" ${posso < 1 ? 'disabled' : ''}>${posso < 1 ? 'Hai già il massimo' : 'Richiedi'}</button></div></div>`;
}
async function richiediPac(k) {
  if (!k) return;
  if (!utente) { apriLogin(); return; }
  if (!pkOk) { await pacPronti(); }
  const P0 = PROF || {};
  if (!String(P0.nome || '').trim() || String(P0.tel || '').replace(/\D/g, '').length < 6) { await avvisa('Prima completa nome e telefono nel tuo profilo: servono al salone per riconoscerti.'); $('pMod').click(); return; }
  const oggiK = oggi(), p = PAC.prezzo(k, pacCfg().promo || [], oggiK), max = k.maxCliente || 0, gia = pacVivi().filter(x => x.pac === k.id).reduce((a, x) => a + (x.qta || 1), 0);
  const n = Math.max(1, qtaPac[k.id] || 1), tot = PAC.tondo(p.prezzo * n), voci = PAC.vociDi(k, n, C.servizi);
  if (max && gia + n > max) { avvisa('Puoi avere al massimo ' + max + ' pacchetti “' + k.nome + '” tra richiesti e attivi.'); return; }
  if (!await dialogo('Richiedere “' + k.nome + '”' + (n > 1 ? ' ×' + n : '') + '?', 'Totale ' + PAC.euro(tot) + (p.promo ? ' (' + p.promo.nome + ')' : '') + '\n' + voci.map(v => v.nome + ' ×' + v.tot).join(', ') + ' · ' + PAC.durataTxt(k.giorni, n).toLowerCase() + '\n\nLo paghi in salone entro ' + PAC.GIORNI_PAGA + ' giorni: da quel momento il pacchetto è attivo.', 'Richiedi', 'Annulla')) return;
  const cref = doc(colKC, utente.uid); let c = {};
  try { const s = await getDoc(cref); if (s.exists()) c = s.data(); } catch (x) { avvisa('Non riesco a inviare la richiesta. Controlla la connessione e riprova.'); return; }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rec = { id, uid: utente.uid, nome: P0.nome || '', cogn: P0.cogn || '', tel: P0.tel || '', mail: utente.email || '', pac: k.id, titolo: k.nome, qta: n, voci, giorni: (k.giorni || 0) * n, punti: !!k.punti, prezzo: tot, promo: p.promo ? p.promo.nome : '', stato: 'richiesto', richiesto: serverTimestamp(), orig: APP ? 'app' : 'web' };
  try {
    const w = writeBatch(db); w.set(doc(colK, id), rec); w.set(cref, { [k.id]: (c[k.id] || 0) + n, ultimo: k.id, ultimoPac: id }, { merge: true }); await w.commit();
    qtaPac[k.id] = 1;
    await dialogo('Richiesta inviata', 'Passa in salone entro il ' + dataCorta(iso(new Date(Date.now() + PAC.GIORNI_PAGA * 864e5))) + ' per pagare ' + PAC.euro(tot) + ': da quel momento il pacchetto è attivo e lo trovi qui.', 'Ok');
  } catch (x) { avvisa(x && x.code === 'permission-denied' ? 'In questo momento non puoi richiedere questo pacchetto: forse hai già il numero massimo, oppure il salone l’ha appena cambiato. Riprova più tardi o chiedi in salone.' : 'Richiesta non riuscita. Controlla la connessione e riprova.'); }
}
async function annullaRichiesta(pk) {
  if (!pk || pk.stato !== 'richiesto') return;
  if (!await dialogo('Annullare la richiesta?', (pk.titolo || 'Pacchetto') + (pk.qta > 1 ? ' ×' + pk.qta : ''), 'Sì, annulla', 'No')) return;
  const cref = doc(colKC, utente.uid); let c = {};
  try { const s = await getDoc(cref); if (s.exists()) c = s.data(); } catch (x) { avvisa('Controlla la connessione e riprova.'); return; }
  try { const w = writeBatch(db); w.update(doc(colK, pk.id), { stato: 'annullato', annullatoIl: serverTimestamp(), annullatoDa: 'cliente' }); w.set(cref, { [pk.pac]: (c[pk.pac] || 0) - (pk.qta || 1), ultimo: pk.pac, ultimoPac: pk.id }, { merge: true }); await w.commit(); toast('Richiesta annullata'); }
  catch (x) { avvisa(x && x.code === 'permission-denied' ? 'Questa richiesta non si può più annullare dall’app (forse è già stata pagata): chiedi in salone.' : 'Non riuscito. Controlla la connessione e riprova.'); }
}
const renderRegPac = () => { $('tRegK').innerHTML = PAC.html(pacCfg().regolamento, C, esc); };
// Privacy e Termini si aprono direttamente sulla pagina web (se c'è internet); senza rete si legge il testo nell'app
const apriLegale = p => {
  if (navigator.onLine === false) return false;
  const a = document.createElement('a'); a.href = (window.APP.sitoStore || window.APP.sito) + (p === 'pv' ? 'privacy.html' : 'termini.html');
  a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); return true;
};
const aggLegali = () => { $('tPriv').innerHTML = testoLegale(C.privacy || window.APP_SEED.privacy); $('tTerm').innerHTML = testoLegale(C.termini || window.APP_SEED.termini); };
function renderProfilo() {
  ['pMod', 'pDel', 'pOut'].forEach(id => $(id).hidden = !utente); $('pIn').hidden = !!utente; $('pBenv').hidden = !!utente; document.querySelector('.pfoto').style.pointerEvents = utente ? '' : 'none'; document.querySelector('.pfoto .cam').hidden = !utente;
  const n = PROF && (PROF.nome || PROF.cogn) ? (PROF.nome + ' ' + PROF.cogn).trim() : (utente && utente.displayName) || (utente ? 'Cliente' : 'Benvenuto');
  const foto = (PROF && PROF.foto) || (utente && utente.photoURL) || '';
  $('pAv').innerHTML = foto ? `<img src="${esc(foto)}" alt="" referrerpolicy="no-referrer">` : esc(iniziali(n)); $('pNome').textContent = n; $('pMail').textContent = utente ? utente.email || '' : ''; $('pVer').textContent = VERSIONE;
  if (!utente) $('pAv').innerHTML = C.logo ? `<img src="${esc(C.logo)}" alt="">` : esc(iniziali(C.nome)[0]);
  $('tPriv').innerHTML = testoLegale(C.privacy || window.APP_SEED.privacy); $('tTerm').innerHTML = testoLegale(C.termini || window.APP_SEED.termini);
  aggNotifiche();
}
/* foto del profilo: rimpicciolita sul telefono e salvata con i dati del cliente */
function riduci(file, lato) { return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = Math.min(1, lato / Math.min(im.width, im.height)), c = document.createElement('canvas'), w = Math.round(im.width * s), h = Math.round(im.height * s), q = Math.min(w, h); c.width = c.height = q; c.getContext('2d').drawImage(im, (q - w) / 2, (q - h) / 2, w, h); ok(c.toDataURL('image/jpeg', .82)); }; im.onerror = ko; im.src = r.result; }; r.onerror = ko; r.readAsDataURL(file); }); }
$('pFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !utente) return;
  if (PROF && PROF.foto && !await dialogo('Foto del profilo', 'Vuoi sostituire la foto attuale?', 'Sostituisci', 'Togli la foto')) {
    try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, { foto: '' }), { merge: true }); PROF.foto = ''; renderProfilo(); toast('Foto tolta'); } catch (x) { avvisa('Non riuscito. Riprova.'); } return;
  }
  try { const foto = await riduci(f, 256); await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, { foto }), { merge: true }); PROF = Object.assign(PROF || {}, { foto }); renderProfilo(); toast('Foto aggiornata'); }
  catch (x) { avvisa('Non riesco a caricare la foto. Prova con un’altra immagine.'); }
};
$('pMod').onclick = () => { const p = PROF || {}; $('eNome').value = p.nome || ''; $('eCogn').value = p.cogn || ''; $('eTel').value = p.tel || ''; $('eErr').textContent = ''; $('prof').hidden = false; };
$('eNo').onclick = () => { $('prof').hidden = true; };
$('eOk').onclick = async () => {
  const d = { nome: $('eNome').value.trim(), cogn: $('eCogn').value.trim(), tel: $('eTel').value.trim(), mail: utente.email || '' };
  if (!d.nome || !d.cogn) { $('eErr').textContent = 'Inserisci nome e cognome.'; return; }
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, d), { merge: true }); PROF = Object.assign(PROF || {}, d); $('prof').hidden = true; renderProfilo(); toast('Dati salvati'); }
  catch (x) { $('eErr').textContent = 'Salvataggio non riuscito. Riprova.'; }
};
$('pIn').onclick = () => apriLogin();
$('pOut').onclick = () => togliDispositivo().then(() => signOut(auth)).then(() => { STORIA = ['ph']; mostraP('ph'); });
$('pDel').onclick = async () => {
  if (!await dialogo('Cancellare il profilo?', 'Le prenotazioni in programma verranno annullate e i tuoi dati cancellati. Non si può tornare indietro.', 'Sì, cancella', 'No')) return;
  try {
    for (const b of MIE.filter(attiva)) await annullaMia(b); /* una alla volta: ognuna aggiorna anche il riepilogo del suo giorno */
    await deleteDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid));
    await deleteUser(auth.currentUser); toast('Profilo cancellato'); STORIA = ['ph']; mostraP('ph');
  } catch (x) { avvisa(x && x.code === 'auth/requires-recent-login' ? 'Per sicurezza esci, accedi di nuovo e riprova a cancellare il profilo.' : 'Cancellazione non riuscita. Riprova.'); }
};

/* ---------- accesso ---------- */
function apriLogin() { $('lErr').textContent = ''; $('login').hidden = false; }
/* Termini e privacy: vanno accettati prima di accedere o registrarsi; l'accettazione si salva con data e ora */
try { $('lOk').checked = localStorage.getItem('radiciConsenso') === '1'; } catch (e) {}
$('lOk').onchange = () => { try { localStorage.setItem('radiciConsenso', $('lOk').checked ? '1' : '0'); } catch (e) {} };
let consensoDaSalvare = false;
async function consenso() {
  if ($('lOk').checked) { consensoDaSalvare = true; return true; }
  const c = document.querySelector('.consenso'); c.classList.remove('scuoti'); void c.offsetWidth; c.classList.add('scuoti');
  await dialogo('Attenzione', 'Prima di poter proseguire devi dichiarare di aver preso visione dei termini del servizio e della privacy policy.', 'Ok');
  return false;
}
document.querySelectorAll('[data-leggi]').forEach(a => a.onclick = e => { e.preventDefault(); if (apriLegale(a.dataset.leggi)) return; $('login').hidden = true; vai(a.dataset.leggi); });
$('lX').onclick = () => { $('login').hidden = true; };
$('cBtn').onclick = () => utente ? signOut(auth) : apriLogin();
const errAuth = e => ({ 'auth/invalid-credential': 'Email o password non corretti.', 'auth/wrong-password': 'Email o password non corretti.', 'auth/user-not-found': 'Email o password non corretti.', 'auth/invalid-email': 'Controlla l’indirizzo email.', 'auth/email-already-in-use': 'Esiste già un account con questa email: accedi.', 'auth/weak-password': 'La password deve avere almeno 6 caratteri.', 'auth/too-many-requests': 'Troppi tentativi: riprova tra qualche minuto.', 'auth/network-request-failed': 'Controlla la connessione e riprova.' })[e && e.code] || 'Operazione non riuscita. Riprova.';
/* Google: nell'app (Android e iPhone) con la scelta dell'account del telefono, sul sito con la finestra di Google */
const FA = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins ? window.Capacitor.Plugins.FirebaseAuthentication : null;
const PIATTAFORMA = window.Capacitor && window.Capacitor.getPlatform ? window.Capacitor.getPlatform() : 'web';
/* Accedi con Apple: solo nell'app per iPhone (Apple lo chiede quando c'è anche l'accesso con Google) */
if (FA && PIATTAFORMA === 'ios' && $('lApple')) {
  $('lApple').hidden = false;
  $('lApple').onclick = async () => { if (!await consenso()) return; try { const r = await FA.signInWithApple(); await signInWithCredential(auth, new OAuthProvider('apple.com').credential({ idToken: r.credential && r.credential.idToken, rawNonce: r.credential && r.credential.nonce })); } catch (e) { if (/cancel|1001/i.test(String(e && (e.code || e.message)))) return; $('lErr').textContent = 'Accesso con Apple non riuscito (' + (e.code || e.message || 'errore') + ').'; } };
}
$('lGoogle').onclick = async () => { if (!await consenso()) return; try { if (FA) { const r = await FA.signInWithGoogle(); await signInWithCredential(auth, GoogleAuthProvider.credential(r.credential && r.credential.idToken)); } else await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { if (/popup-closed|cancelled-popup/.test(e.code) || /cancel/i.test(String(e && e.message))) return; $('lErr').textContent = FA ? 'Accesso con Google non riuscito (' + (e.code || e.message || 'errore') + ').' : errAuth(e); } };
$('lIn').onclick = async () => { if (!await consenso()) return; const m = $('lMail').value.trim(), p = $('lPass').value; if (!m || !p) { $('lErr').textContent = 'Inserisci email e password.'; return; } try { await signInWithEmailAndPassword(auth, m, p); } catch (e) { $('lErr').textContent = errAuth(e); } };
$('lReg').onclick = async () => { if (!await consenso()) return; const m = $('lMail').value.trim(), p = $('lPass').value; if (!/^\S+@\S+\.\S+$/.test(m)) { $('lErr').textContent = 'Inserisci un’email valida.'; return; } if (p.length < 6) { $('lErr').textContent = 'Scegli una password di almeno 6 caratteri.'; return; } try { const c = await createUserWithEmailAndPassword(auth, m, p); sendEmailVerification(c.user).catch(() => {}); } catch (e) { $('lErr').textContent = errAuth(e); } };
$('lRes').onclick = async () => { const m = $('lMail').value.trim(); if (!/^\S+@\S+\.\S+$/.test(m)) { $('lErr').textContent = 'Scrivi la tua email, poi tocca “Password dimenticata?”.'; return; } try { await sendPasswordResetEmail(auth, m); } catch (e) {} $('lErr').textContent = 'Se l’email è registrata, ti abbiamo inviato un link per scegliere una nuova password.'; };

let unsubMie = null, unsubFid = null, FMIE = [], fidOk = false;
/* punti Fidelity: si scaricano solo quando il cliente apre la Fidelity Card */
function seguiFid() {
  if (unsubFid || !utente) return;
  const u = utente;
  unsubFid = onSnapshot(query(colF, where('uid', '==', u.uid)), s => { if (utente !== u) return; FMIE = s.docs.map(d => d.data()).filter(m => !m.annullato); fidOk = true; if (PAG === 'pf') renderFid(); }, () => { fidOk = true; if (PAG === 'pf') renderFid(); });
}
/* prenotazioni del cliente: solo quelle valide (stato 'ok', le annullate non si scaricano) da oggi in avanti.
   Livello 0 = uid + stato + data (indice uid, stato, data); se l'indice manca si scende a
   livello 1 = uid + data (indice uid, data) e poi a livello 2 = tutte le prenotazioni del cliente.
   Se un giorno si aggiunge un altro stato valido oltre a 'ok', va aggiunto anche qui. */
const mieQ = (uid, liv = 0) => liv >= 2 ? query(colP, where('uid', '==', uid))
  : liv === 1 ? query(colP, where('uid', '==', uid), where('data', '>=', oggi()))
  : query(colP, where('uid', '==', uid), where('stato', '==', 'ok'), where('data', '>=', oggi()));
const senzaIndice = e => e && e.code === 'failed-precondition';
async function leggiMie(uid, liv = 0) { try { return await getDocs(mieQ(uid, liv)); } catch (e) { if (senzaIndice(e) && liv < 2) return leggiMie(uid, liv + 1); throw e; } }
function seguiMie(u, liv = 0) {
  const fine = onSnapshot(mieQ(u.uid, liv), s => { MIE = s.docs.map(d => d.data()); mieOk = true; sincLocali(); if (PAG === 'pm' || PAG === 'ph') mostraP(PAG); },
    e => { if (liv < 2 && senzaIndice(e) && utente === u && unsubMie === fine) { unsubMie = seguiMie(u, liv + 1); return; } mieOk = true; });
  return fine;
}
onAuthStateChanged(auth, async u => {
  utente = u; PROF = null; MIE = []; mieOk = false; profOk = false;
  if (unsubMie) { unsubMie(); unsubMie = null; }
  if (unsubFid) { unsubFid(); unsubFid = null; } FMIE = []; fidOk = false;
  if (unsubPk) { unsubPk(); unsubPk = null; } MPK = []; pkOk = false;
  if (u) {
    $('login').hidden = true;
    try { const d = await getDoc(doc(db, 'saloni', SALONE, 'clienti', u.uid)); if (d.exists()) PROF = d.data(); profOk = utente === u; } catch (e) {}
    if (!PROF && u.displayName) { const p = u.displayName.split(' '); PROF = { nome: p[0], cogn: p.slice(1).join(' '), tel: '' }; }
    setTimeout(() => { if (PUSH && PROF && PROF.notifiche) attivaPush(false).then(novitaNotifiche); }, 1500);
    proponiAllAvvio();
    unsubMie = seguiMie(u);
  } else if (PAG === 'pm') { STORIA = ['ph']; }
  if (u && consensoDaSalvare) { consensoDaSalvare = false; setDoc(doc(db, 'saloni', SALONE, 'clienti', u.uid), Object.assign({ agg: Date.now() }, { consenso: { termini: true, privacy: true, data: Date.now() } }), { merge: true }).catch(() => {}); }
  renderTesta(); mostraP(PAG === 'pm' ? (u ? PAG : 'ph') : PAG);
  prAuth = true; prova();
});

/* ---------- solo nell'app (Android / iPhone): tasto Indietro, Google non disponibile, avviso di nuova versione (solo APK di GitHub) ---------- */
const APP = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
if (APP) {
  document.documentElement.classList.add('in-app');
  if (!FA) { $('lGoogle').hidden = true; $('lOpp').hidden = true; } // l'accesso con Google dentro l'app richiede la configurazione del nuovo progetto Firebase
  const N = window.Capacitor.Plugins || {};
  if (N.App) N.App.addListener('backButton', () => {
    if (!$('viewer').hidden) { history.back(); return; }
    if (!$('calq').hidden) { $('calqNo').click(); return; }
    for (const id of ['dlg', 'prof', 'login']) if (!$(id).hidden) { if (id === 'dlg') ($('dlgNo').hidden ? $('dlgOk') : $('dlgNo')).click(); else $(id).hidden = true; return; }
    if (PAG !== 'ph') { indietro(); return; }
    N.App.exitApp();
  });
  /* Aggiornamento "fatto in casa" solo nella versione APK scaricata da GitHub, che ha il plugin Aggiorna.
     La versione di Google Play e quella per iPhone non lo hanno: si aggiornano dallo store. */
  const conAggiorna = !!(window.Capacitor.isPluginAvailable && window.Capacitor.isPluginAvailable('Aggiorna'));
  if (conAggiorna) (async () => {
    const REPO = window.APP.repository, AGG = N.Aggiorna;
    let mia = 0; try { mia = (await (await fetch('versione.json', { cache: 'no-store' })).json()).v || 0; } catch (e) { return; }
    if (!mia) return;
    let aperto = false;
    const controlla = async () => {
      if (aperto) return;
      try {
        const r = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { cache: 'no-store' }); if (!r.ok) return;
        const n = Number((String((await r.json()).tag_name).match(/^app-v1\.(\d+)$/) || [])[1] || 0);
        let no = ''; try { no = sessionStorage.getItem('aggNo') || ''; } catch (e) {}
        if (!(n > mia) || no === String(n)) return;
        aperto = true;
        const url = 'https://github.com/' + REPO + '/releases/download/app-v1.' + n + '/' + window.APP.apk;
        if (!await dialogo('Nuova versione disponibile', 'È uscita la versione 1.' + n + ' dell’app (tu hai la 1.' + mia + '). Tocca “Aggiorna”: l’app la scarica da sola, poi conferma nella schermata di Android. I tuoi dati restano.', 'Aggiorna', 'Più tardi')) { try { sessionStorage.setItem('aggNo', String(n)); } catch (e) {} aperto = false; return; }
        if (!(await AGG.puoInstallare()).ok) {
          if (!await dialogo('Un permesso, una volta sola', 'Android chiede di consentire a questa app di installare gli aggiornamenti. Nella schermata che si apre attiva “Consenti da questa fonte”, poi torna indietro.', 'Apri impostazioni', 'Annulla')) { aperto = false; return; }
          await AGG.apriPermesso();
          await new Promise(ok => { const f = () => { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); ok(); } }; document.addEventListener('visibilitychange', f); });
          if (!(await AGG.puoInstallare()).ok) { await avvisa('Senza quel permesso l’aggiornamento non si può installare. Riprova la prossima volta che apri l’app.'); aperto = false; return; }
        }
        $('dlgT').textContent = 'Scarico l’aggiornamento…'; $('dlgP').textContent = '0%'; $('dlgOk').hidden = true; $('dlgNo').hidden = true; $('dlg').hidden = false;
        const h = await AGG.addListener('progresso', e => { $('dlgP').textContent = e.p + '%'; });
        try { await AGG.installa({ url }); } catch (e) { $('dlg').hidden = true; $('dlgOk').hidden = false; await avvisa('Aggiornamento non riuscito (' + (e && e.message || e) + '). Riprova.'); }
        finally { h.remove(); $('dlg').hidden = true; $('dlgOk').hidden = false; aperto = false; }
      } catch (e) { aperto = false; }
    };
    setTimeout(controlla, 3500);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') controlla(); });
  })();
}
window.riempiIcone(); try { history.replaceState({ r: 1 }, ''); } catch (e) {}
mostraP('ph');
if (!APP && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));

/* ---------- notifiche push (app Android e iPhone): promemoria degli appuntamenti e messaggi del salone.
   Le invia il server (programma Cloudflare, notifiche-cloudflare/) secondo quanto deciso nella dashboard → Notifiche push.
   Qui l'app chiede il permesso, registra il telefono del cliente e apre la pagina giusta quando si tocca la notifica. ---------- */
var PLUG = APP && window.Capacitor.Plugins ? window.Capacitor.Plugins.FirebaseMessaging || null : null;
var PUSH = null, pushPronto = false;
/* Promemoria GRATIS (senza server): finché le notifiche push del server sono spente, l'app programma da sola i promemoria sul telefono */
var LOC = APP && window.Capacitor.Plugins ? window.Capacitor.Plugins.LocalNotifications || null : null;
const locAttive = () => !!LOC && !PUSH;
/* acceso/spento dal gestionale (C.notifiche.attive): si aggiorna da solo quando il titolare cambia l'interruttore */
window.aggiornaPush = function () {
  sincLocali(); proponiAllAvvio();
  const on = !!(PLUG && C.notifiche && C.notifiche.attive === true);
  if (on === !!PUSH) return;
  PUSH = on ? PLUG : null;
  if (PUSH && !pushPronto) { pushPronto = true; preparaPush(); }
  aggNotifiche();
  if (PUSH && utente && PROF && PROF.notifiche) attivaPush(false).then(novitaNotifiche);
};
var pushToken = '';
async function salvaDispositivo(t) {
  if (!utente || !t) return; pushToken = t;
  const l = ((PROF && PROF.dispositivi) || []).filter(d => d.token !== t).slice(-4).concat({ token: t, os: PIATTAFORMA, agg: Date.now() });
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, { dispositivi: l, notifiche: true }), { merge: true }); PROF = Object.assign(PROF || {}, { dispositivi: l, notifiche: true }); } catch (e) {}
}
async function togliDispositivo(spegni) {
  if (!PUSH || !utente || (!pushToken && !spegni)) return;
  const l = ((PROF && PROF.dispositivi) || []).filter(d => d.token !== pushToken), d = { dispositivi: l }; if (spegni) d.notifiche = false;
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, d), { merge: true }); PROF = Object.assign(PROF || {}, d); } catch (e) {}
}
/* chiedi=true mostra la richiesta di Android; false aggiorna solo il codice del telefono se il permesso c'è già */
async function attivaPush(chiedi) {
  if (!PUSH || !utente) return 'nd';
  try {
    let p = (await PUSH.checkPermissions()).receive;
    if (p !== 'granted' && chiedi) p = (await PUSH.requestPermissions()).receive;
    if (p !== 'granted') return p === 'denied' ? 'negato' : 'no';
    const r = await PUSH.getToken(); await salvaDispositivo(r.token); return 'si';
  } catch (e) { return 'errore'; }
}
function aggNotifiche() {
  const b = $('pNot'); if (!b) return; b.hidden = !(PUSH || locAttive()) || !utente;
  const on = !!(PROF && PROF.notifiche), bp = $('pPromo');
  if (bp) { bp.hidden = !PUSH || !utente || !on; $('pPromoT').textContent = 'Promozioni e offerte: ' + (PROF && PROF.promo === true ? 'attive' : 'disattivate'); }
  if (b.hidden) return;
  $('pNotT').textContent = PUSH ? 'Promemoria e avvisi: ' + (on ? 'attivi' : 'disattivati') : 'Notifiche: ' + (on ? 'attive' : 'disattivate');
}
/* ---------- due scelte separate: "promemoria e avvisi" (notifiche) e "promozioni e offerte" (promo, facoltativa, spenta finché non la accetta) ----------
   notVer 2 = il cliente ha letto che le notifiche comprendono anche gli avvisi del salone; promoIl = quando ha scelto sulle promozioni */
async function salvaPromo(v) {
  if (!utente) return false;
  const d = { promo: v === true, promoIl: Date.now(), notVer: 2 };
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, d), { merge: true }); PROF = Object.assign(PROF || {}, d); return true; } catch (e) { return false; }
}
async function chiediPromo() {
  if (!PUSH || !utente) return;
  const ok = await dialogo('Promozioni e offerte', 'Vuoi ricevere anche notifiche con promozioni, sconti e inviti a tornare da ' + C.nome + '? È facoltativo: puoi cambiare idea quando vuoi dal Profilo.', 'Sì, voglio riceverle', 'No, grazie');
  if (!await salvaPromo(ok) && ok) avvisa('Non è stato possibile salvare la scelta. Riprova dal Profilo.');
  aggNotifiche();
}
/* chi aveva già attivato i promemoria: una volta sola, dalla pagina iniziale e senza altre finestre aperte */
let novitaVista = false;
async function novitaNotifiche() {
  if (novitaVista || !PUSH || !utente || !PROF || PROF.notifiche !== true || PROF.notVer >= 2) return;
  if (PAG !== 'ph' || ['dlg', 'calq', 'prof', 'login'].some(id => $(id) && !$(id).hidden)) return;
  novitaVista = true;
  if (!await dialogo('Novità nelle notifiche', 'Oltre ai promemoria, ora ti avvisiamo anche di chiusure, cambi di orario, informazioni di ' + C.nome + ' e punti della Fidelity Card. Puoi disattivarle quando vuoi dal Profilo.', 'Va bene', 'Disattiva le notifiche')) { await togliDispositivo(true); aggNotifiche(); toast('Notifiche disattivate'); return; }
  await chiediPromo();
}
if ($('pPromo')) $('pPromo').onclick = async () => {
  if (PROF && PROF.promo === true) { if (await salvaPromo(false)) toast('Promozioni disattivate'); else avvisa('Non riuscito. Riprova.'); aggNotifiche(); }
  else await chiediPromo();
};
if ($('pNot')) $('pNot').onclick = async () => {
  if (locAttive()) return commutaLocali();
  if (PROF && PROF.notifiche) { await togliDispositivo(true); aggNotifiche(); toast('Notifiche disattivate'); return; }
  const r = await attivaPush(true); aggNotifiche();
  if (r === 'si') { await chiediPromo(); toast('Notifiche attive'); }
  else if (r === 'negato') avvisa('Le notifiche sono bloccate nelle impostazioni del telefono. Per attivarle: ' + (PIATTAFORMA === 'ios' ? 'Impostazioni → Notifiche → ' + C.nome : 'Impostazioni → App → ' + C.nome + ' → Notifiche') + '.');
  else if (r === 'errore') avvisa('Non è stato possibile attivare le notifiche. Riprova più tardi.');
};
/* ---------- domanda sulle notifiche ----------
   Prima volta: subito dopo l'accesso, o alla prima apertura dell'app di chi non ha mai risposto (non durante una prenotazione).
   Se risponde "Non ora", la domanda torna una sola volta dopo la sua prossima prenotazione. Il Profilo resta sempre disponibile.
   notRich = quante volte ha risposto "Non ora" (2 = non chiedere più); chi spegne dal Profilo non viene più richiesto. */
let domandaAperta = false;
/* profOk = il profilo del cliente è stato letto (anche se non esiste ancora): senza, non si sa se ha già risposto */
const puoChiedere = dopoPren => { const p = PROF || {};
  return !!(PUSH || locAttive()) && !!utente && (profOk || !!PROF)
    && (p.notifiche === undefined || (dopoPren === true && p.notifiche === false && p.notRich === 1)); };
async function salvaNonOra(n) {
  const d = { notifiche: false, notRich: Math.min(2, n) };
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), Object.assign({ agg: Date.now() }, d), { merge: true }); PROF = Object.assign(PROF || {}, d); } catch (e) {}
}
async function proponiNotifiche(dopoPren) {
  if (domandaAperta || !puoChiedere(dopoPren)) return;
  domandaAperta = true;
  try {
    const ok = PUSH ? await dialogo('Vuoi ricevere le notifiche?', 'Ti ricordiamo gli appuntamenti e ti avvisiamo se cambiano, oltre a chiusure, cambi di orario, informazioni di ' + C.nome + ' e punti della Fidelity Card. Puoi cambiare idea quando vuoi dal Profilo.', 'Sì, avvisami', 'Non ora')
      : await dialogo('Vuoi un promemoria?', 'Ti avvisiamo con una notifica prima dei tuoi appuntamenti. Puoi cambiare idea quando vuoi dal Profilo.', 'Sì, avvisami', 'Non ora');
    const nr = ((PROF && PROF.notRich) || 0) + 1;
    if (!ok) { await salvaNonOra(nr); return; }
    const r = PUSH ? await attivaPush(true) : await permessoLocali(true);
    if (r === 'si') { if (PUSH) await chiediPromo(); else await salvaPref(true); toast('Perfetto, ti avviseremo'); }
    else if (r === 'negato') { await salvaNonOra(2); avvisa('Le notifiche sono bloccate nelle impostazioni del telefono. Se cambi idea: ' + (PIATTAFORMA === 'ios' ? 'Impostazioni → Notifiche → ' + C.nome : 'Impostazioni → App → ' + C.nome + ' → Notifiche') + ', poi attivale dal Profilo.'); }
    else if (r === 'no') await salvaNonOra(nr);
    else if (r === 'errore') avvisa('Non è stato possibile attivare le notifiche. Puoi riprovare dal Profilo.');
  } finally { domandaAperta = false; aggNotifiche(); sincLocali(); }
}
/* all'apertura o dopo l'accesso: solo se non c'è altro aperto e non si sta prenotando */
let avvioDeb = 0;
function proponiAllAvvio() {
  clearTimeout(avvioDeb);
  avvioDeb = setTimeout(() => {
    if (!prCfg || /^p[1-5]$/.test(PAG) || ['dlg', 'calq', 'prof', 'login', 'viewer'].some(id => $(id) && !$(id).hidden)) return;
    proponiNotifiche(false);
  }, 2500);
}
function preparaPush() {
  PUSH.createChannel({ id: 'promemoria', name: 'Promemoria appuntamenti', description: 'Avvisi prima dei tuoi appuntamenti', importance: 4, visibility: 1, vibration: true }).catch(() => {});
  PUSH.createChannel({ id: 'salone', name: 'Comunicazioni del salone', description: 'Novità, punti fedeltà e messaggi del salone', importance: 3, visibility: 1 }).catch(() => {});
  PUSH.addListener('tokenReceived', e => { if (utente && PROF && PROF.notifiche) salvaDispositivo(e.token); });
  /* con l'app aperta Android non mostra la notifica: la faccio vedere io */
  PUSH.addListener('notificationReceived', e => { const n = e.notification || {}; if (n.title || n.body) toast((n.title ? n.title + ' – ' : '') + (n.body || '')); });
  PUSH.addListener('notificationActionPerformed', e => { const d = (e.notification && e.notification.data) || {}; if (['pm', 'pa', 'pf', 'ph', 'p1', 'pi'].includes(d.pagina)) setTimeout(() => vai(d.pagina), 700); });
}
window.aggiornaPush();

/* ---------- promemoria GRATUITI sul telefono (notifiche locali) ----------
   Valgono finché il server delle notifiche è spento. L'app li programma da sola per gli appuntamenti futuri del cliente,
   con gli stessi orari e testi del gestionale (24 ore prima, 1 ora prima…) e rispettando l'orario di silenzio.
   Si riallineano a ogni apertura dell'app: se un appuntamento viene spostato o annullato lo vedono solo allora.
   Quando il titolare accende le notifiche del server, questi si spengono da soli (niente doppioni). */
const LFUSO = 'Europe/Rome';
function lRoma(ms) {
  const o = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: LFUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { k: `${o.year}-${o.month}-${o.day}`, m: +o.hour * 60 + +o.minute };
}
function lIstante(k, minuti) {
  const [y, mo, d] = k.split('-').map(Number), finto = Date.UTC(y, mo - 1, d, 0, minuti); let t = finto;
  for (let i = 0; i < 2; i++) { const r = lRoma(t), v = Date.UTC(...r.k.split('-').map((x, j) => j === 1 ? x - 1 : +x), 0, r.m); t += finto - v; }
  return t;
}
const lPiu = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lMin = t => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function lFineSilenzio(sil, ms) {
  if (!sil || !sil.da || !sil.a || sil.da === sil.a) return ms;
  const r = lRoma(ms), da = lMin(sil.da), a = lMin(sil.a), dentro = da < a ? (r.m >= da && r.m < a) : (r.m >= da || r.m < a);
  return dentro ? lIstante(r.m < a ? r.k : lPiu(r.k, 1), a) : ms;
}
const LGIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'], LMESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
function lValori(p, quandoMs) {
  const oggiR = lRoma(quandoMs).k, [y, mo, d] = p.data.split('-').map(Number), gs = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), ora = hm(p.ini);
  return { nome: p.nome || '', ora, giorno: `${LGIORNI[gs]} ${d} ${LMESI[mo - 1]}`, servizi: (p.servizi || []).map(s => s.nome).join(', '), operatore: p.staffNome || '', salone: C.nome || '',
    quando: (p.data === oggiR ? 'oggi' : p.data === lPiu(oggiR, 1) ? 'domani' : `${LGIORNI[gs]} ${d}`) + ' alle ' + ora };
}
const lId = t => { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 2147483000; return h + 1; };
var locDeb = 0, locCanale = false;
function sincLocali() { if (!LOC) return; clearTimeout(locDeb); locDeb = setTimeout(sincLocaliOra, 700); }
async function sincLocaliOra() {
  if (!LOC) return;
  try {
    const pend = (await LOC.getPending()).notifications || [];
    if (pend.length) await LOC.cancel({ notifications: pend.map(n => ({ id: n.id })) });
    if (!locAttive() || !utente || !PROF || PROF.notifiche !== true || !mieOk) return;
    if ((await LOC.checkPermissions()).display !== 'granted') return;
    if (!locCanale) { locCanale = true; LOC.createChannel({ id: 'promemoria', name: 'Promemoria appuntamenti', description: 'Avvisi prima dei tuoi appuntamenti', importance: 4, visibility: 1, vibration: true }).catch(() => {}); }
    const adesso = Date.now(), N = C.notifiche || {}, vis = new Set(), da = [];
    MIE.filter(attiva).forEach(b => {
      if (!b.data || !(b.ini >= 0)) return;
      const inizio = lIstante(b.data, b.ini);
      (N.promemoria || []).filter(r => r.attivo && r.prima >= 1 && String(r.testo || '').trim()).forEach(r => {
        const quando = inizio - r.prima * 60000;
        if (b.creata > quando) return;
        const fire = lFineSilenzio(N.silenzio, quando);
        if (fire >= inizio || fire <= adesso + 5000) return;
        let id = lId(b.id + '|' + r.id); while (vis.has(id)) id++; vis.add(id);
        da.push({ id, fire, title: window.testoNotifica(r.titolo, lValori(b, fire)) || C.nome || 'Promemoria', body: window.testoNotifica(r.testo, lValori(b, fire)) });
      });
    });
    da.sort((a, b) => a.fire - b.fire);
    /* isExactNotification: false = il plugin non apre la schermata "Sveglie e promemoria" (permesso tolto dal manifest);
       allowWhileIdle: true = suona anche col telefono a riposo, con qualche minuto di tolleranza */
    const l = da.slice(0, 50).map(n => ({ id: n.id, title: n.title, body: n.body, schedule: { at: new Date(n.fire), allowWhileIdle: true }, isExactNotification: false, channelId: 'promemoria', smallIcon: 'ic_notifica', extra: { pagina: 'pm' } }));
    if (l.length) await LOC.schedule({ notifications: l });
  } catch (e) {}
}
async function permessoLocali(chiedi) {
  try {
    let p = (await LOC.checkPermissions()).display;
    if (p !== 'granted' && chiedi) p = (await LOC.requestPermissions()).display;
    return p === 'granted' ? 'si' : p === 'denied' ? 'negato' : 'no';
  } catch (e) { return 'errore'; }
}
async function salvaPref(v) {
  if (!utente) return;
  try { await setDoc(doc(db, 'saloni', SALONE, 'clienti', utente.uid), { agg: Date.now(), notifiche: v }, { merge: true }); PROF = Object.assign(PROF || {}, { notifiche: v }); } catch (e) {}
}
async function commutaLocali() {
  if (PROF && PROF.notifiche) { await salvaPref(false); aggNotifiche(); sincLocali(); toast('Notifiche disattivate'); return; }
  const r = await permessoLocali(true);
  if (r === 'si') { await salvaPref(true); aggNotifiche(); sincLocali(); toast('Notifiche attive'); }
  else if (r === 'negato') avvisa('Le notifiche sono bloccate nelle impostazioni del telefono. Per attivarle: ' + (PIATTAFORMA === 'ios' ? 'Impostazioni → Notifiche → ' + C.nome : 'Impostazioni → App → ' + C.nome + ' → Notifiche') + '.');
  else if (r === 'errore') avvisa('Non è stato possibile attivare le notifiche. Riprova più tardi.');
}
if (LOC) LOC.addListener('localNotificationActionPerformed', e => { const d = (e.notification && e.notification.extra) || {}; if (['pm', 'pa', 'pf', 'ph', 'p1', 'pi'].includes(d.pagina)) setTimeout(() => vai(d.pagina), 700); });

/* ---------- AGGIUNGI AL CALENDARIO (come nella vecchia app Nails & Makeup, già collaudato) ----------
   iPhone: file .ics aperto direttamente → si apre il Calendario dell'iPhone con data e ora già inserite (basta premere Aggiungi).
   Android: app Google Calendar (o, dal sito, un altro calendario del telefono con il file .ics).
   Computer: Google Calendar sul web. */
const ANDROID = /Android/i.test(navigator.userAgent);
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const calDT = (k, m) => { const [y, mo, d] = k.split('-').map(Number), t = new Date(y, mo - 1, d, 0, m); return '' + t.getFullYear() + p2(t.getMonth() + 1) + p2(t.getDate()) + 'T' + p2(t.getHours()) + p2(t.getMinutes()) + '00'; };
const calEsc = t => String(t).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
const calTitolo = b => (b.servizi || []).map(s => s.nome).join(', ') + ' – ' + C.nome;
const calFine = b => b.fine || (b.ini + (b.dur || 60));
const calNote = b => 'Appuntamento prenotato con l’app' + (C.telefono ? '. Per spostarlo: ' + C.telefono : '') + '.';
const calWeb = (b, base) => (base || 'https://calendar.google.com/calendar/render') + '?action=TEMPLATE&text=' + encodeURIComponent(calTitolo(b)) + '&dates=' + calDT(b.data, b.ini) + '/' + calDT(b.data, calFine(b)) + '&ctz=Europe%2FRome&details=' + encodeURIComponent(calNote(b)) + (C.indirizzo ? '&location=' + encodeURIComponent(C.indirizzo) : '');
function apriGoogleCalendar(b) {
  if (APP) { location.href = calWeb(b, 'https://www.google.com/calendar/event'); return; } /* nell'app il link si apre fuori: Android lo passa a Google Calendar */
  if (ANDROID) { /* il Calendar accetta dai link solo www.google.com/calendar/event: con l'intent si apre l'app, se manca si va al Play Store */
    location.href = calWeb(b, 'intent://www.google.com/calendar/event') + '#Intent;scheme=https;package=com.google.android.calendar;S.browser_fallback_url=' + encodeURIComponent('https://play.google.com/store/apps/details?id=com.google.android.calendar') + ';end';
    return;
  }
  const web = calWeb(b); if (IOS) location.href = web; else window.open(web, '_blank', 'noopener') || (location.href = web);
}
function icsAppuntamento(b) {
  const n = new Date(), st = '' + n.getUTCFullYear() + p2(n.getUTCMonth() + 1) + p2(n.getUTCDate()) + 'T' + p2(n.getUTCHours()) + p2(n.getUTCMinutes()) + p2(n.getUTCSeconds()) + 'Z';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//' + C.nome + '//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:' + (C.id || 'app') + '-' + b.id + '@prenota', 'DTSTAMP:' + st,
    'DTSTART:' + calDT(b.data, b.ini), 'DTEND:' + calDT(b.data, calFine(b)), 'SUMMARY:' + calEsc(calTitolo(b)), 'DESCRIPTION:' + calEsc(calNote(b))].concat(C.indirizzo ? ['LOCATION:' + calEsc(C.indirizzo)] : [])
    .concat(['BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Promemoria appuntamento', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR']).join('\r\n') + '\r\n';
}
function scaricaIcs(b) {
  const u = URL.createObjectURL(new Blob([icsAppuntamento(b)], { type: 'text/calendar;charset=utf-8' })), a = document.createElement('a');
  a.href = u; if (!IOS) a.download = 'appuntamento.ics'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 60000);
}
/* tasti nella pagina "Prenotazione confermata" */
let ULTIMA = null;
function tastiCalendario() {
  $('calG').hidden = IOS; $('calA').hidden = APP;
  $('calA').textContent = ANDROID ? '📅 Calendario del telefono (Samsung, altri)' : IOS ? '🍎 Aggiungi al Calendario dell’iPhone' : '🍎 Aggiungi a Calendario Apple / Outlook';
}
$('calG').onclick = () => { if (ULTIMA) apriGoogleCalendar(ULTIMA); };
$('calA').onclick = () => { if (ULTIMA) scaricaIcs(ULTIMA); };
tastiCalendario();
/* domanda subito dopo la prenotazione (e dal tasto 📅 nelle prenotazioni) */
function chiediCalendario(b) {
  return new Promise(fine => {
    const chiudi = () => { $('calq').hidden = true; fine(); };
    const quando = dataLunga(b.data) + ' alle ' + hm(b.ini);
    if (IOS) {
      $('calqTxt').textContent = 'Vuoi aggiungere l’appuntamento di ' + quando + ' al Calendario dell’iPhone? Si apre già con data e ora inserite: ti basta premere Aggiungi.';
      $('calqSi').textContent = 'Sì, aggiungi al Calendario'; $('calqAltro').hidden = true;
      $('calqSi').onclick = () => { chiudi(); scaricaIcs(b); };
    } else {
      $('calqTxt').textContent = 'Vuoi aggiungere l’appuntamento di ' + quando + ' a Google Calendar? Si apre già con data e ora inserite: ti basta premere Salva.' + (ANDROID && !APP ? ' Se non hai l’app Google Calendar, scegli “Uso un altro calendario”.' : '');
      $('calqSi').textContent = 'Sì, aggiungi a Google Calendar'; $('calqAltro').hidden = !ANDROID || APP;
      $('calqSi').onclick = () => { chiudi(); apriGoogleCalendar(b); };
      $('calqAltro').onclick = () => { chiudi(); scaricaIcs(b); };
    }
    $('calqNo').onclick = chiudi;
    $('calq').hidden = false;
  });
}
