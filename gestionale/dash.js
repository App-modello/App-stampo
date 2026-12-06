/* Gestionale del titolare (stampo). Impostazioni dell'app in ../config.js */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, query, where, getDocs, limit, orderBy, doc, getDoc, getDocFromServer, setDoc, deleteDoc, collection, onSnapshot, writeBatch, deleteField, increment, Timestamp, runTransaction, documentId, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

/* installabile come app: il service worker (sw.js) fa aprire il gestionale nella sua finestra e più in fretta */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const SALONE = window.APP.salone;

/* indirizzo del campanello del servizio notifiche (config.js, vedi avvisaNotifiche()); vuoto = niente campanello */
const CAMPANELLO = window.APP.campanello || '';
const fbApp = initializeApp(window.APP.firebase);
const auth = getAuth(fbApp);
/* progetto di Eurogestion: da qui il gestionale legge solo le "Novità" (pubbliche, scritte da Eurogestion nel suo pannello) */
const CENTRALE = { apiKey: 'AIzaSyDDU5scVpR5s_IXPm4C2wKBpjfyo17uAOA', authDomain: 'eurogestion-panello.firebaseapp.com', projectId: 'eurogestion-panello', storageBucket: 'eurogestion-panello.firebasestorage.app', messagingSenderId: '10428889246', appId: '1:10428889246:web:6a6163c6745bc6e554638f' };
const dbC = getFirestore(initializeApp(CENTRALE, 'centrale'));
let db; try { db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = getFirestore(fbApp); }
const SAL = doc(db, 'saloni', SALONE), colP = collection(db, 'saloni', SALONE, 'prenotazioni'), colB = collection(db, 'saloni', SALONE, 'busy'), colC = collection(db, 'saloni', SALONE, 'clienti'), colA = collection(db, 'saloni', SALONE, 'avvisi'), colR = collection(db, 'saloni', SALONE, 'rubrica'), colG = collection(db, 'saloni', SALONE, 'galleria'), colGF = collection(db, 'saloni', SALONE, 'galleriaFoto'), colF = collection(db, 'saloni', SALONE, 'punti'), colK = collection(db, 'saloni', SALONE, 'pacchetti'), colKC = collection(db, 'saloni', SALONE, 'pacchettiConti');
/* riepilogo per giorno degli orari occupati, giorni completi e stato dell'allineamento (vedi window.RIEP in seed.js e conRiepilogo) */
const colGi = collection(db, 'saloni', SALONE, 'giorni'), refPieni = doc(db, 'saloni', SALONE, 'calendario', 'pieni'), refRiep = doc(db, 'saloni', SALONE, 'calendario', 'stato');

const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const hm = m => p2(Math.floor(m / 60)) + ':' + p2(m % 60);
const daHm = s => { const [h, m] = String(s).split(':').map(Number); return isNaN(h) ? null : h * 60 + (m || 0); };
const fd = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : '');
const cp = o => JSON.parse(JSON.stringify(o));
const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const dataLunga = k => new Date(k + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'], ORD = [1, 2, 3, 4, 5, 6, 0];
/* icone che si possono scegliere (icone.js → ICONE_SERVIZI: [nome, etichetta]) */
const ICONE = window.ICONE_SERVIZI || ['forbici', 'phon', 'rasoio', 'barba', 'spa', 'pennello', 'viso', 'mani', 'piedi', 'smalto', 'ciglia', 'cuore'].map(n => [n, n]);
/* griglia per scegliere l'icona: tocchi il disegno e cambia subito */
function scegliIcona(btn) {
  const chiave = btn.dataset.ico, parti = chiave.split('.'); let o = D; parti.slice(0, -1).forEach(k => o = o[k]);
  const att = o[parti.at(-1)];
  finestra(`<h3>Scegli l’icona</h3><div class="icogr">${ICONE.map(([n, t]) => `<button class="icoc${n === att ? ' sel' : ''}" data-icona="${n}"><svg data-i="${n}"></svg><span>${esc(t)}</span></button>`).join('')}</div>
    <div style="text-align:right;margin-top:14px"><button class="bt" id="icoNo">Annulla</button></div>`);
  $('icoNo').onclick = chiudi;
  $('modIn').querySelectorAll('[data-icona]').forEach(b => b.onclick = () => {
    o[parti.at(-1)] = b.dataset.icona; segna(); chiudi();
    const sv = btn.querySelector('svg'); sv.dataset.i = b.dataset.icona; window.riempiIcone(btn);
  });
}
const iniz = n => String(n || '?').trim().split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const avatar = s => `<span class="av">${s && s.foto ? `<img src="${esc(s.foto)}" alt="">` : esc(iniz(s && s.nome))}</span>`;
function toast(t) { document.querySelectorAll('.toast').forEach(x => x.remove()); const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2500); }
function finestra(html) { $('modIn').innerHTML = html; $('mod').hidden = false; window.riempiIcone($('modIn')); }
const chiudi = () => { $('mod').hidden = true; };
$('mod').addEventListener('click', e => { if (e.target.id === 'mod') chiudi(); });
function conferma(t, p, ok = 'Sì', no = 'No') { return new Promise(r => { finestra(`<h3>${esc(t)}</h3><p class="hint">${esc(p || '')}</p><div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt" id="cNo">${esc(no)}</button><button class="bt pri" id="cOk">${esc(ok)}</button></div>`); $('cOk').onclick = () => { chiudi(); r(true); }; $('cNo').onclick = () => { chiudi(); r(false); }; }); }
const numWa = t => { const d = String(t).replace(/\D/g, ''); return String(t).trim().startsWith('+') || d.startsWith('39') && d.length > 10 ? d : '39' + d; };

/* ---------- stato ---------- */
let C = cp(window.APP_SEED), D = null, sporco = false, P = [], CL = [], BK = [], AV = [], RB = [], GA = [], FM = [], PK = [], PL = [], PS = [], vista = 'agenda', giorno = iso(new Date()), filtroCl = '', soloRitardatari = false;
/* storico: al primo accesso solo gli ultimi 3 mesi (vedi caricaStorico) */
const GIORNI_PRIMO = 90, STORICO_TUTTO = ['clienti', 'ritardatari', 'statistiche'];
let storicoDa = '', estendendo = null;
/* punti Fidelity: tutti i movimenti salvati sul dispositivo e, per cliente, la data da cui si contano (vedi pulisciPunti) */
let FMtutti = [], PUNTI_DA = null, chiusureOk = false, puntiServer = false, pulitoPunti = false;

/* Campanello: subito dopo punti, spostamenti, annullamenti e comunicazioni avvisa il servizio delle notifiche (Cloudflare),
   così il cliente riceve la notifica in pochi secondi. Manda solo il pass di accesso, nessun dato.
   Se non arriva (internet assente, indirizzo vuoto), la novità la trova lo stesso il controllo di ogni pochi minuti. */
function avvisaNotifiche() {
  if (!CAMPANELLO || !auth.currentUser || !(C.notifiche && C.notifiche.attive)) return;
  auth.currentUser.getIdToken().then(t => fetch(CAMPANELLO, { method: 'POST', headers: { Authorization: 'Bearer ' + t }, keepalive: true })).catch(() => {});
}
const unsub = [];

/* ---------- accesso ---------- */
/* se internet non risponde mentre si controlla l'accesso non si esce dall'account:
   compare "Connessione lenta" con "Riprova" e si riprova da soli ogni 10 secondi */
let rientro = null;
const entra = async u => {
  clearTimeout(rientro);
  unsub.splice(0).forEach(f => f()); galOn = false; PL = []; PS = []; storicoDa = ''; FMtutti = []; PUNTI_DA = null; chiusureOk = puntiServer = pulitoPunti = false;
  $('attesa').hidden = true;
  let ok = false;
  if (u) {
    try { ok = (await getDoc(doc(db, 'saloni', SALONE, 'admin', u.uid))).exists(); }
    catch (e) {
      if (!e || e.code !== 'permission-denied') {
        $('login').hidden = true; $('app').hidden = true; if (window.attesaLenta) window.attesaLenta(); else $('attesa').hidden = false;
        rientro = setTimeout(() => { if (auth.currentUser === u) entra(u); }, 10000);
        return;
      }
    }
  }
  if (u && !ok) { $('lErr').textContent = 'Questo account non ha accesso alla gestione di ' + C.nome + '.'; await signOut(auth); return; }
  /* Eurogestion: un documento eurogestion/<UID> (creato a mano nella console) dà il permesso di sospendere o riattivare il servizio */
  EG = false;
  if (u) { try { EG = (await getDoc(doc(db, 'saloni', SALONE, 'eurogestion', u.uid))).exists(); } catch (e) {} }
  $('login').hidden = !!u; $('app').hidden = !u; $('sospeso').hidden = true;
  if (!u) return;
  /* servizio sospeso da Eurogestion (es. abbonamento non pagato): il gestionale si ferma, l'app dei clienti no */
  unsub.push(onSnapshot(doc(db, 'saloni', SALONE, 'servizio', 'stato'), s => { SERV = s.exists() ? s.data() : {}; aggSospeso(); }, () => {}));
  /* abbonamento (copia scritta da Eurogestion dal suo pannello) e novità di Eurogestion */
  unsub.push(onSnapshot(doc(db, 'saloni', SALONE, 'servizio', 'abbonamento'), s => { ABB = s.exists() ? s.data() : null; aggAbb(); if (vista === 'abbonamento') render(); }, () => {}));
  caricaNovita();
  unsub.push(onSnapshot(SAL, s => { C = Object.assign(cp(window.APP_SEED), s.exists() ? window.fasceDaDb(s.data()) : {}); $('sNome').textContent = C.nome; if (!sporco) { D = cp(C); render(); }
    /* riepilogo dei giorni: si allinea quando arrivano le impostazioni vere (servono per i giorni completi) e se cambia soloRiepilogo */
    if (s.exists() && salOk !== String(C.soloRiepilogo !== false)) { salOk = String(C.soloRiepilogo !== false); allineaRiepilogo(); } }));
  const vive = ['agenda', 'clienti', 'ritardatari', 'statistiche'], fermo = () => document.activeElement && (document.activeElement.matches('input[type=search],#cQ,#sQ') || ($('vista').contains(document.activeElement) && document.activeElement.matches('input,textarea,select')));
  const ridisegna = () => { if ((vive.includes(vista) || (vista === 'fidelity' && ['giornata', 'clienti'].includes(fTab)) || (vista === 'pacchetti' && kTab === 'clienti')) && $('mod').hidden && !fermo()) render(); };
  /* prenotazioni dagli ultimi 7 giorni in avanti (agenda): salvate su questo dispositivo, da Firebase arrivano solo quelle nuove o cambiate (agendaSync).
     Lo storico più vecchio è salvato su questo dispositivo e si scarica solo la parte nuova; le modifiche arrivate da altri dispositivi aggiornano anche quello. */
  taglioAttivo = taglioP(); ridisegnaFn = ridisegna;
  agendaSync(pronta => { if (pronta) controllaNovita(PL); unisciP(); ridisegna(); collega(); });
  storicoPronto = caricaStorico().then(() => { unisciP(); ridisegna(); storicoPacchetti(); if (STORICO_TUTTO.includes(vista)) estendiStorico(''); });
  /* clienti, rubrica e punti: salvati su questo dispositivo, da Firebase arrivano solo quelli cambiati */
  cacheSync(colC, 'clienti', d => Object.assign({ uid: d.id }, d.data()), l => { CL = l; ridisegna(); collega(); });
  /* fasce bloccate e assenze (le sole che servono qui: gli appuntamenti sono già nell'agenda), dagli ultimi 7 giorni in avanti; nei giorni più vecchi l'agenda non le mostra */
  busySync();
  pulisciBusy();
  pulisciStorico();

  cacheSync(colR, 'rubrica', d => Object.assign({ id: d.id }, d.data()), l => { RB = l; ridisegna(); });
  cacheSync(colF, 'punti', d => Object.assign({ id: d.id }, d.data()), (l, daServer) => { FMtutti = l; if (daServer) puntiServer = true; filtraPunti(); ridisegna(); provaPulizia(); });
  unsub.push(onSnapshot(doc(db, 'saloni', SALONE, 'fidelity', 'chiusure'), { includeMetadataChanges: true }, s => { PUNTI_DA = (s.exists() && s.data().k) || {}; if (!s.metadata.fromCache) chiusureOk = true; filtraPunti(); ridisegna(); provaPulizia(); }, () => {}));
  setTimeout(provaPulizia, 60000);
  /* pacchetti dei clienti: salvati su questo dispositivo, da Firebase arrivano solo le richieste nuove e i cambiamenti */
  pacchettiSync((l, pronto) => { PK = l; storicoPacchetti(); if (pronto) { controllaPacchetti(l); manutenzionePac(); collegaPacchetti(); } ridisegna(); });
  /* comunicazioni: in tempo reale solo le ultime 20; quelle senza data di creazione si cercano una volta sola per dispositivo */
  unsub.push(onSnapshot(query(colA, orderBy('creato', 'desc'), limit(MAX_AVVISI)), s => { AVr = s.docs.map(d => Object.assign({ id: d.id }, d.data())); unisciAV(); pulisciAvvisi(); if (vista === 'comunicazioni') render(); }, () => {}));
  avvisiSenzaData().then(() => { unisciAV(); if (vista === 'comunicazioni') render(); });
  /* comunicazioni scadute: si cancellano appena scadono (controllo ogni minuto, senza letture) e una volta al giorno si cercano quelle rimaste */
  const tAv = setInterval(pulisciAvvisi, 60000); unsub.push(() => clearInterval(tAv));
  pulisciAvvisiVecchie();
};
onAuthStateChanged(auth, entra);
/* password dimenticata: Firebase manda all'email un link per sceglierne una nuova (non dice se l'email esiste) */
$('lRes').onclick = async () => {
  const m = $('lMail').value.trim();
  if (!/^\S+@\S+\.\S+$/.test(m)) { $('lErr').textContent = 'Scrivi la tua email qui sopra, poi tocca “Password dimenticata?”.'; return; }
  $('lRes').disabled = true; setTimeout(() => { $('lRes').disabled = false; }, 30000);
  auth.languageCode = 'it';
  try { await sendPasswordResetEmail(auth, m); $('lErr').textContent = 'Se l’email è registrata, ti abbiamo inviato un link per scegliere una nuova password. Controlla anche nella posta indesiderata.'; }
  catch (e) { $('lErr').textContent = e.code === 'auth/too-many-requests' ? 'Troppi tentativi, riprova più tardi.' : e.code === 'auth/network-request-failed' ? 'Controlla la connessione e riprova.' : 'Se l’email è registrata, ti abbiamo inviato un link per scegliere una nuova password. Controlla anche nella posta indesiderata.'; }
};
$('lIn').onclick = async () => { $('lErr').textContent = ''; try { await signInWithEmailAndPassword(auth, $('lMail').value.trim(), $('lPass').value); } catch (e) { $('lErr').textContent = e.code === 'auth/too-many-requests' ? 'Troppi tentativi, riprova più tardi.' : 'Email o password non corretti.'; } };
$('lPass').onkeydown = e => { if (e.key === 'Enter') $('lIn').click(); };
$('esci').onclick = () => signOut(auth);
$('sosEsci').onclick = () => signOut(auth);
let EG = false, SERV = {}, ABB = null, NOV = [];
/* ---------- abbonamento e novità di Eurogestion ---------- */
const ggA = k => Math.round((new Date(k + 'T12:00') - new Date(iso(new Date()) + 'T12:00')) / 864e5);
const dIt = k => k ? new Date(k + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '–';
const euro = n => (Number(n) || 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const contattoEG = () => (window.SVILUPPATORE && window.SVILUPPATORE.email) || 'info@eurogestionradix.it';
function aggAbb() {
  const b = $('abbBanner'); if (!b) return;
  const g = ABB && ABB.scadenza ? ggA(ABB.scadenza) : null;
  if (g === null || g > 7) { b.hidden = true; return; }
  b.hidden = false; b.className = g < 0 ? 'scaduto' : 'scade';
  b.innerHTML = (g < 0 ? `Il tuo abbonamento è <b>scaduto</b> il ${esc(dIt(ABB.scadenza))}.` : g === 0 ? 'Il tuo abbonamento <b>scade oggi</b>.' : `Il tuo abbonamento scade il <b>${esc(dIt(ABB.scadenza))}</b> (tra ${g} giorni).`) + ` <a href="#" id="abbVai">Dettagli</a>`;
  $('abbVai').onclick = e => { e.preventDefault(); vista = 'abbonamento'; render(); };
}
async function caricaNovita() {
  try { const q = await getDocs(query(collection(dbC, 'novita'), orderBy('data', 'desc'), limit(30))); NOV = q.docs.map(d => d.data()); } catch (e) { NOV = []; }
  aggNovita(); if (vista === 'novita') render();
}
const novLette = () => { try { return Number(localStorage.getItem('novLette-' + SALONE)) || 0; } catch (e) { return 0; } };
function aggNovita() { const n = NOV.filter(x => (x.data || 0) > novLette()).length, b = $('novBadge'); if (b) { b.textContent = n || ''; b.style.display = n ? '' : 'none'; } }
function vAbbonamento() {
  const a = ABB, g = a && a.scadenza ? ggA(a.scadenza) : null, u = a && a.ultimoPagamento;
  $('vista').innerHTML = !a ? `<div class="card"><p>Le informazioni sull'abbonamento non sono ancora disponibili.</p><p class="hint">Per informazioni: <a href="mailto:${esc(contattoEG())}">${esc(contattoEG())}</a></p></div>`
    : `<div class="card"><div class="li"><div class="t"><b>Stato</b></div><b style="color:${g === null ? 'inherit' : g < 0 ? '#b3261e' : g <= 7 ? '#9a6b00' : '#2e7d32'}">${g === null ? '–' : g < 0 ? 'Scaduto' : g <= 7 ? 'In scadenza' : 'Attivo'}</b></div>
       <div class="li"><div class="t"><b>Attivo fino al</b></div><b>${esc(dIt(a.scadenza))}</b></div>
       <div class="li"><div class="t"><b>Piano</b></div><b>${esc(({ annuale: 'Annuale (unica rata)', semestrale: 'Semestrale (2 rate l’anno)', mensile: 'Mensile (12 rate l’anno)' })[a.piano] || 'Mensile')}${a.importo ? ' · ' + esc(euro(a.importo)) + ' + IVA' : ''}</b></div>
       <div class="li"><div class="t"><b>Ultimo pagamento ricevuto</b></div><b>${u && u.data ? esc(dIt(u.data)) + (u.importo ? ' · ' + esc(euro(u.importo)) + ' + IVA' : '') : '–'}</b></div></div>
       <p class="hint">Per informazioni sull'abbonamento: <a href="mailto:${esc(contattoEG())}">${esc(contattoEG())}</a>.</p>`;
}
function vNovita() {
  $('vista').innerHTML = NOV.length ? NOV.map(x => `<div class="card"><small class="hint">${esc(new Date(x.data || 0).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }))}${(x.data || 0) > novLette() ? ' <span class="tag">nuova</span>' : ''}</small><h3 style="margin:4px 0 6px">${esc(x.titolo || '')}</h3><p style="margin:0;white-space:pre-line">${esc(x.testo || '')}</p></div>`).join('')
    : '<div class="card"><p class="hint" style="margin:0">Qui trovi le novità e i miglioramenti del gestionale. Per ora non ce ne sono.</p></div>';
  const max = Math.max(0, ...NOV.map(x => x.data || 0)); try { if (max > novLette()) localStorage.setItem('novLette-' + SALONE, String(max)); } catch (e) {}
  setTimeout(aggNovita, 0);
}
function aggSospeso() {
  const sosp = SERV.attivo === false;
  $('sospeso').hidden = !sosp || EG; $('app').hidden = sosp && !EG;
  if (sosp && !EG) {
    $('sosNome').textContent = C.nome || 'questo negozio';
    $('sosMotivo').textContent = SERV.messaggio || '';
    const m = (window.SVILUPPATORE && window.SVILUPPATORE.email) || 'info@eurogestionradix.it';
    $('sosMail').textContent = m; $('sosMail').href = 'mailto:' + m;
  }
  let b = $('egBanner');
  if (sosp && EG) { if (!b) { b = document.createElement('div'); b.id = 'egBanner'; $('vista').before(b); } b.textContent = 'Servizio SOSPESO per questo negozio: il titolare vede la schermata di sospensione. Lo vedi solo tu (Eurogestion).'; }
  else if (b) b.remove();
}

/* ---------- navigazione ---------- */
const TITOLI = { pacchetti: 'Pacchetti', abbonamento: 'Abbonamento', novita: 'Novità', notifiche: 'Notifiche push', fidelity: 'Fidelity Card', galleria: 'Galleria', agenda: 'Agenda', clienti: 'Clienti', ritardatari: 'Ritardatari', statistiche: 'Statistiche', comunicazioni: 'Comunicazioni', servizi: 'Servizi', orari: 'Orari', chiusure: 'Giorni di chiusura', staff: 'Staff', negozio: 'Negozio', regole: 'Regole di prenotazione' };
const IMPOSTAZIONI = ['notifiche', 'servizi', 'orari', 'chiusure', 'staff', 'negozio', 'regole'];
$('nav').querySelectorAll('[data-v]').forEach(b => b.onclick = async () => {
  if (sporco && !await conferma('Modifiche non salvate', 'Vuoi uscire senza salvare?', 'Esci senza salvare', 'Resta')) return;
  sporco = false; D = cp(C); vista = b.dataset.v; $('side').classList.remove('open'); render(); scrollTo(0, 0);
});
$('menuBtn').onclick = () => $('side').classList.toggle('open');
$('side').addEventListener('click', e => { if (e.target.id === 'side') $('side').classList.remove('open'); });
addEventListener('beforeunload', e => { if (sporco) { e.preventDefault(); e.returnValue = ''; } });

function render() {
  if (vista === 'galleria' && !galOn) { galOn = true; unsub.push(onSnapshot(colG, s => { GA = s.docs.map(d => Object.assign({ id: d.id }, d.data())); if (vista === 'galleria' && $('mod').hidden) render(); }, () => {})); }
  if (!D) D = cp(C);
  $('titolo').textContent = TITOLI[vista];
  $('nav').querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-current', b.dataset.v === vista));
  $('azioni').innerHTML = '';
  ({ pacchetti: vPacchetti, abbonamento: vAbbonamento, novita: vNovita, notifiche: vNotifiche, fidelity: vFidelity, galleria: vGalleria, agenda: vAgenda, clienti: vClienti, ritardatari: vRitardatari, statistiche: vStatistiche, comunicazioni: vComunicazioni, servizi: vServizi, orari: vOrari, chiusure: vChiusure, staff: vStaff, negozio: vNegozio, regole: vRegole })[vista]();
  if (IMPOSTAZIONI.includes(vista) || (vista === 'fidelity' && ['impostazioni', 'regolamento'].includes(fTab)) || (vista === 'pacchetti' && kTab !== 'clienti')) $('vista').insertAdjacentHTML('beforeend', `<div class="salva"><span id="stato">${sporco ? 'Modifiche non salvate' : ''}</span><button class="bt" id="annulla">Annulla modifiche</button><button class="bt pri" id="salva">Salva</button></div>`);
  if (storicoDa && STORICO_TUTTO.includes(vista)) { $('vista').insertAdjacentHTML('afterbegin', '<p class="hint" id="stVecchio">Sto scaricando gli appuntamenti più vecchi di 3 mesi (una volta sola su questo dispositivo): visite, clienti da richiamare e statistiche si completano tra poco.</p>'); estendiStorico(''); }
  window.riempiIcone($('vista'));
  if ($('salva')) { $('salva').onclick = salva; $('annulla').onclick = () => { D = cp(C); sporco = false; render(); }; }
}
const segna = () => { sporco = true; if ($('stato')) $('stato').textContent = 'Modifiche non salvate'; };
async function salva() {
  const er = valida(D); if (er) { toast(er); return; }
  $('salva').disabled = true;
  try { D.agg = Date.now(); await setDoc(SAL, window.fasceVersoDb(D)); sporco = false; C = cp(D); toast('Salvato ✓'); render(); }
  catch (e) { console.error(e); toast(e.code === 'permission-denied' ? 'Permesso negato: controlla le regole di Firebase e l’accesso admin.' : 'Salvataggio non riuscito (' + (e.code || e.message || 'errore') + ').'); $('salva').disabled = false; }
}
function valida(d) {
  for (const g of ORD) for (const f of d.orari[g] || []) if (!(f[1] > f[0])) return GIORNI[g] + ': l’orario di chiusura deve essere dopo l’apertura.';
  for (const s of d.servizi) { if (!s.nome.trim()) return 'Ogni servizio deve avere un nome.'; if (!(s.durata >= 5)) return '“' + s.nome + '”: durata di almeno 5 minuti.'; }
  for (const c of d.chiusure) if (!c.da || !c.a || c.a < c.da) return 'Controlla le date delle chiusure.';
  if (!d.staff.length) return 'Serve almeno un operatore.';
  if (d.notifiche) { const n = d.notifiche;
    if ((n.promemoria || []).some(r => !(r.prima >= 1) || !String(r.testo).trim())) return 'Notifiche: ogni promemoria deve avere un messaggio e un anticipo.';
    if (n.inattivi && n.inattivi.attivo && !(n.inattivi.giorni >= 15)) return 'Notifiche: i clienti inattivi vanno cercati dopo almeno 15 giorni.';
    if (n.cambi && n.cambi.attivo && ['nuovo', 'annullato', 'spostato'].some(k => n.cambi[k] && !String(n.cambi[k].testo || '').trim())) return 'Notifiche: scrivi il messaggio per gli appuntamenti fissati, annullati e spostati.'; }
  if (d.fidelity) { const f = d.fidelity;
    if (f.scadenzaTipo === 'anno' ? !(f.scadenzaMese >= 0 && f.scadenzaMese <= 12) : !(f.validitaMesi >= 1)) return 'Fidelity Card: controlla la scadenza dei punti.';
    if (f.scaglioni.some(x => !(x.da >= 0) || !(x.punti >= 0))) return 'Fidelity Card: controlla gli scaglioni (importi e punti).';
    if (f.bonus.some(x => !String(x.nome).trim() || !(x.punti >= 0))) return 'Fidelity Card: ogni bonus deve avere nome e punti.';
    if (f.premi.some(x => !String(x.nome).trim() || !(x.punti >= 1))) return 'Fidelity Card: ogni premio deve avere nome e punti.';
    f.scaglioni.sort((a, b) => a.da - b.da); f.premi.sort((a, b) => a.punti - b.punti); }
  if (d.pacchetti) { const k = d.pacchetti; k.catalogo = k.catalogo || []; k.promo = k.promo || [];
    for (const x of k.catalogo) {
      const n = '“' + (x.nome || 'senza nome') + '”';
      if (!String(x.nome || '').trim()) return 'Pacchetti: ogni pacchetto deve avere un nome.';
      x.voci = (x.voci || []).filter(v => v.serv);
      if (!x.voci.length || x.voci.some(v => !(v.qta >= 1) || !Number.isInteger(v.qta) || !d.servizi.some(s => s.id === v.serv))) return 'Pacchetto ' + n + ': scegli almeno un servizio, con quantità da 1 in su.';
      if (new Set(x.voci.map(v => v.serv)).size !== x.voci.length) return 'Pacchetto ' + n + ': lo stesso servizio compare due volte, metti tutto su una riga.';
      if (!(x.prezzo >= 0)) return 'Pacchetto ' + n + ': controlla il prezzo.';
      if (!(x.giorni >= 0) || !Number.isInteger(x.giorni)) return 'Pacchetto ' + n + ': controlla la durata in giorni.';
      if (!(x.maxCliente >= 0) || !Number.isInteger(x.maxCliente) || x.maxCliente > 20) return 'Pacchetto ' + n + ': il limite per cliente va da 1 a 20 (oppure senza limite).';
    }
    for (const p of k.promo) {
      const n = '“' + (p.nome || 'senza nome') + '”';
      if (!String(p.nome || '').trim()) return 'Promozioni: ogni promozione deve avere un nome (es. Black Friday).';
      if (!p.da || !p.a || p.a < p.da) return 'Promozione ' + n + ': controlla le date.';
      p.pacchetti = (p.pacchetti || []).filter(id => k.catalogo.some(x => x.id === id));
      if (!p.pacchetti.length) return 'Promozione ' + n + ': scegli almeno un pacchetto.';
      if (p.tipo === 'prezzo' ? p.pacchetti.some(id => !((p.prezzi || {})[id] >= 0)) : !(p.valore > 0 && p.valore < 100)) return 'Promozione ' + n + ': ' + (p.tipo === 'prezzo' ? 'scrivi il prezzo speciale di ogni pacchetto.' : 'lo sconto va da 1 a 99%.');
    }
    /* limiti per cliente dei pacchetti che si possono richiedere dall'app: li usano le regole di Firebase */
    k.limiti = {}; k.catalogo.filter(x => x.visibile !== false).forEach(x => { k.limiti[x.id] = x.maxCliente || 0; });
  }
  return '';
}
/* input generici: data-k="percorso.nel.oggetto" e data-n per i numeri */
function leggi(radice) {
  radice.querySelectorAll('[data-k]').forEach(el => el.oninput = el.onchange = () => {
    const parti = el.dataset.k.split('.'); let o = D; parti.slice(0, -1).forEach(k => o = o[k]);
    o[parti.at(-1)] = el.type === 'checkbox' ? el.checked : el.dataset.n !== undefined ? Number(el.value) : el.value; segna();
  });
}

/* ---------- AGENDA ---------- */
const attive = () => P.filter(b => b.stato !== 'annullata');
const prezzoNum = p => parseFloat(String(p).replace(/[^\d.,]/g, '').replace(',', '.')) || 0;
const fasceGiorno = k => C.eccezioni.find(e => e.data === k)?.fasce || (C.chiusure.find(c => k >= c.da && k <= c.a) ? [] : C.orari[new Date(k + 'T12:00').getDay()] || []);
const blocchi = (k, st) => BK.filter(x => x.data === k && x.staff === st && (x.tipo === 'blocco' || x.tipo === 'assenza'));
const assente = (k, st) => BK.some(x => x.data === k && x.staff === st && x.tipo === 'assenza');
const ORIG = { app: ['📱', 'Prenotato dall’app'], web: ['💻', 'Prenotato dal sito'], salone: ['🏪', 'Inserito dal salone'] };
const origine = b => ORIG[b.orig] || (b.uid === 'manuale' ? ORIG.salone : ORIG.web);
const ICO_TEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
const ICO_WA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.4-3.8A8 8 0 1 1 8 19z"/><path d="M9 9.5c0 2.5 2 4.5 4.5 4.5l1-1.5-1.8-.8-.7.8c-.9-.4-1.6-1.1-2-2l.8-.7-.8-1.8z"/></svg>';
/* Pulsanti Chiama e WhatsApp (testo facoltativo già scritto per WhatsApp) */
const contatti = (tel, testo) => !tel ? '' : `<span class="contatti"><a class="az tel" href="tel:${esc(String(tel).replace(/[^\d+]/g, ''))}">${ICO_TEL}<span>Chiama</span></a><a class="az wa" target="_blank" rel="noopener" href="https://wa.me/${numWa(tel)}${testo ? '?text=' + encodeURIComponent(testo) : ''}">${ICO_WA}<span>WhatsApp</span></a></span>`;
let agOp = 'tutti';

function vAgenda() {
  $('azioni').innerHTML = '<button class="bt pri" id="nuovo">+ Nuovo appuntamento</button>';
  $('nuovo').onclick = () => nuovo({ data: giorno, staff: agOp !== 'tutti' ? agOp : '' });
  if (agOp !== 'tutti' && !C.staff.some(s => s.id === agOp)) agOp = 'tutti';
  if (agOp === 'tutti' && innerWidth < 700 && C.staff.length) agOp = C.staff[0].id;
  const L = attive().filter(b => b.data === giorno), inc = L.reduce((a, b) => a + prezzoNum(b.prezzo), 0);
  const fineS = new Date(giorno + 'T12:00'); fineS.setDate(fineS.getDate() + 6);
  const sett = attive().filter(b => b.data >= giorno && b.data <= iso(fineS)).length;
  const oggiK = iso(new Date()), nuove = P.filter(b => b.creata > Date.now() - 864e5 && b.uid !== 'manuale' && b.stato !== 'annullata').length;
  const f = fasceGiorno(giorno);
  const ops = agOp === 'tutti' ? C.staff : C.staff.filter(s => s.id === agOp);
  const ini = Math.floor(Math.min(480, ...f.map(x => x[0]), ...L.map(b => b.ini)) / 10) * 10, fin = Math.ceil(Math.max(1200, ...f.map(x => x[1]), ...L.map(b => b.fine)) / 10) * 10;
  const px = agOp === 'tutti' ? 1.3 : 4.6, aperto = m => f.some(x => m >= x[0] && m < x[1]);
  const h = (fin - ini) * px;
  let g = `<div class="hd" style="width:60px"></div>` + ops.map(s => `<div class="hd">${esc(s.nome)}${assente(giorno, s.id) ? ' <small class="ass">assente</small>' : ''}</div>`).join('');
  let ore = ''; const passoOre = agOp === 'tutti' ? 60 : 10;
  for (let m = Math.ceil(ini / passoOre) * passoOre; m < fin; m += passoOre) ore += `<span style="top:${(m - ini) * px}px">${hm(m)}</span>`;
  g += `<div class="ore" style="height:${h}px">${ore}</div>`;
  ops.forEach(s => {
    let sfondo = '';
    for (let m = ini; m < fin; m += 10) if (!aperto(m)) sfondo += `<div class="chiuso" style="top:${(m - ini) * px}px;height:${10 * px}px"></div>`;
    const ass = assente(giorno, s.id);
    if (ass) sfondo += `<div class="bloccato" style="top:0;height:${h}px"><span>Assente</span></div>`;
    else blocchi(giorno, s.id).forEach(x => { sfondo += `<div class="bloccato" style="top:${(Math.max(x.ini, ini) - ini) * px}px;height:${(Math.min(x.fine, fin) - Math.max(x.ini, ini)) * px}px"></div>`; });
    let righe = '';
    if (agOp !== 'tutti' && !ass) for (let m = ini; m < fin; m += 10) {
      const bl = BK.find(x => x.data === giorno && x.staff === s.id && x.tipo === 'blocco' && x.ini === m);
      righe += `<div class="riga" style="top:${(m - ini) * px}px;height:${10 * px}px"><button class="piu" data-piu="${m}" aria-label="Nuovo alle ${hm(m)}">+</button><button class="blk${bl ? ' on' : ''}" data-blk="${m}" aria-label="${bl ? 'Sblocca' : 'Blocca'} ${hm(m)}" title="${bl ? 'Sblocca' : 'Blocca'} la fascia">⦸</button></div>`;
    }
    /* appuntamenti corti: riquadro compatto (senza riga divisoria) o, se ancora più basso, nome e servizi su una riga sola */
    const ev = L.filter(b => b.staff === s.id).map(b => { const o = origine(b), alt = Math.max(22, b.dur * px - 2), sv = esc(b.servizi.map(x => x.nome).join(', ')), chi = `${esc(b.nome)} ${esc(b.cogn || '')}`;
      const forma = alt < (agOp === 'tutti' ? 40 : 60) ? ' mini' : alt < (agOp === 'tutti' ? 55 : 100) ? ' corto' : '';
      return `<button class="ev${b.uid === 'manuale' ? ' man' : ''}${forma}" data-b="${b.id}" title="${hm(b.ini)}–${hm(b.fine)} · ${chi} · ${sv}" style="top:${(b.ini - ini) * px + 1}px;height:${alt}px"><span class="eh"><b>${hm(b.ini)}–${hm(b.fine)}</b><i title="${o[1]}">${o[0]}</i></span>${forma === ' mini' ? `<span class="en1"><b>${chi}</b> · ${sv}</span>` : `<b class="en">${chi}</b><small>${sv}</small>`}</button>`; }).join('');
    g += `<div class="col${agOp !== 'tutti' ? ' singolo' : ''}" style="height:${h}px;background-size:100% ${(agOp === 'tutti' ? 60 : 10) * px}px;background-position:0 ${((Math.ceil(ini / 60) * 60) - ini) * px}px">${sfondo}${righe}${ev}</div>`;
  });
  const sel = C.staff.find(s => s.id === agOp);
  $('vista').innerHTML = `<div class="stat"><div><b>${L.length}</b><span>appuntamenti ${giorno === oggiK ? 'oggi' : 'nel giorno'}</span></div><div><b>${Math.round(inc)} €</b><span>incasso previsto</span></div><div><b>${sett}</b><span>nei prossimi 7 giorni</span></div><div><b>${nuove}</b><span>prenotate online nelle ultime 24 h</span></div></div>
   <div class="bar" style="margin-bottom:10px"><button class="bt" id="gPrev" aria-label="Giorno precedente">‹</button><input type="date" id="gData" value="${giorno}" style="width:auto"><button class="bt" id="gNext" aria-label="Giorno successivo">›</button><button class="bt" id="gOggi">Oggi</button><b style="text-transform:capitalize">${esc(dataLunga(giorno))}</b></div>
   <div class="optabs"><button data-op="tutti" aria-pressed="${agOp === 'tutti'}">Tutti</button>${C.staff.map(s => `<button data-op="${s.id}" aria-pressed="${agOp === s.id}">${esc(s.nome)}</button>`).join('')}</div>
   ${sel ? `<div class="bar presenza"><span class="hint" style="margin:0;flex:1"><b>+</b> nuovo appuntamento · <b>⦸</b> blocca o sblocca la fascia</span><button class="az pres${assente(giorno, sel.id) ? '' : ' on'}" id="pPres">✓ Presente</button><button class="az ass${assente(giorno, sel.id) ? ' on' : ''}" id="pAss">✕ Assente</button></div>` : ''}
   ${f.length ? '' : '<p class="hint">Salone chiuso in questo giorno.</p>'}
   <div class="ag" style="grid-template-columns:60px repeat(${ops.length},minmax(${agOp === 'tutti' ? 140 : 200}px,1fr))">${g}</div>`;
  const sposta = n => { const d = new Date(giorno + 'T12:00'); d.setDate(d.getDate() + n); giorno = iso(d); render(); };
  $('gPrev').onclick = () => sposta(-1); $('gNext').onclick = () => sposta(1); $('gOggi').onclick = () => { giorno = iso(new Date()); render(); };
  $('gData').onchange = e => { if (e.target.value) { giorno = e.target.value; render(); } };
  $('vista').querySelectorAll('[data-op]').forEach(b => b.onclick = () => { agOp = b.dataset.op; render(); });
  $('vista').querySelectorAll('[data-b]').forEach(b => b.onclick = () => dettaglio(P.find(x => x.id === b.dataset.b)));
  $('vista').querySelectorAll('[data-piu]').forEach(b => b.onclick = () => nuovo({ data: giorno, staff: agOp, ora: +b.dataset.piu }));
  $('vista').querySelectorAll('[data-blk]').forEach(b => b.onclick = () => bloccaFascia(agOp, giorno, +b.dataset.blk));
  if (sel) { $('pPres').onclick = () => presenza(sel, false); $('pAss').onclick = () => presenza(sel, true); }
}
/* Fasce bloccate e assenze: stanno tra gli orari occupati, così l'app non le propone ai clienti */
async function bloccaFascia(st, k, m) {
  if (k < giorniFa(GIORNI_BUSY)) return toast(VECCHIO_BUSY);
  const id = 'k_' + st + '_' + k + '_' + m, c = BK.find(x => x.id === id);
  const nb = c ? busyTolto(c) : { data: k, ini: m, fine: m + 10, staff: st, tipo: 'blocco', agg: Date.now() };
  try { await conRiepilogo([{ data: k, id, v: c ? null : { i: m, f: m + 10, s: st } }], tx => tx.set(doc(colB, id), nb)); }
  catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase.' : 'Non riuscito. Riprova.'); }
}
async function presenza(s, ass) {
  if (giorno < giorniFa(GIORNI_BUSY)) return toast(VECCHIO_BUSY);
  const id = 'a_' + s.id + '_' + giorno;
  if (ass && attive().some(b => b.data === giorno && b.staff === s.id) && !await conferma(s.nome + ' ha appuntamenti in questo giorno', 'Segnandolo assente i clienti non potranno più prenotarlo, ma gli appuntamenti già presi restano: spostali o annullali tu.', 'Segna assente', 'Annulla')) return;
  const k = giorno, nb = ass ? { data: k, ini: 0, fine: 1440, staff: s.id, tipo: 'assenza', agg: Date.now() } : busyTolto({ data: k });
  try { await conRiepilogo([{ data: k, id, v: ass ? { i: 0, f: 1440, s: s.id } : null }], tx => tx.set(doc(colB, id), nb)); }
  catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase.' : 'Non riuscito. Riprova.'); }
}
function dettaglio(b) {
  if (!b) return;
  const st = C.staff.find(s => s.id === b.staff) || { nome: b.staffNome }, o = origine(b), cl = CL.find(c => c.uid === b.uid);
  /* servizi compresi in un pacchetto (o già scalati), e conferma del servizio per gli appuntamenti di oggi o passati */
  const cop = coperturaPren(b), daPac = s => cop.find(c => c.serv === s.id && (c.usato || (c.collegato && c.ok))), passato = b.data <= iso(new Date());
  const statoP = b.presenza === 'si' ? '✓ Servizio eseguito' : b.presenza === 'no' ? '✗ Non presentato' : 'Da confermare';
  finestra(`<div class="li" style="border:0;padding:0 0 6px">${avatar(cl ? { nome: b.nome, foto: cl.foto } : { nome: b.nome })}<div class="t"><h3 style="margin:0">${esc(b.nome)} ${esc(b.cogn || '')}</h3><small>${o[0]} ${o[1]}${b.uid !== 'manuale' ? ' · vede l’appuntamento nell’app' : ''}</small></div></div>
   <p class="hint" style="text-transform:capitalize">${esc(dataLunga(b.data))}, ${hm(b.ini)}–${hm(b.fine)} · ${esc(st.nome)}</p>
   <div class="card" style="box-shadow:none">${b.servizi.map(s => { const c = daPac(s); return `<div class="li"><div class="t"><b>${esc(s.nome)}</b><small>${fd(s.durata)}${c ? ' · 📦 ' + (c.usato ? 'scalato dal' : 'compreso nel') + ' pacchetto “' + esc(c.pk.titolo || '') + '”' : ''}</small></div><b>${c ? 'pacchetto' : esc(s.prezzo)}</b></div>`; }).join('')}<div class="li"><div class="t"><b>Totale</b></div><b>${esc(b.prezzo)}</b></div></div>
   ${b.note ? `<p><b>Note:</b> ${esc(b.note)}</p>` : ''}
   ${b.tel ? `<p style="margin:0 0 6px">${esc(b.tel)}</p>${contatti(b.tel)}` : ''}
   <p class="hint" style="margin-top:12px">${b.uid === 'manuale' ? 'Inserito dalla gestione' : 'Prenotato il ' + new Date(b.creata).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
   ${passato ? `<div class="faz" style="margin:0 0 10px;justify-content:flex-start;align-items:center"><span class="fst ${b.presenza === 'si' ? 'si' : b.presenza === 'no' ? 'no' : ''}">${statoP}</span>${b.presenza !== 'no' ? '<button class="bt sm no" id="dNoP">✗ Non presentato</button>' : ''}${b.presenza !== 'si' ? '<button class="bt sm pri" id="dEse">✓ Servizio eseguito</button>' : ''}</div>` : ''}
   <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="bt" id="dX">Chiudi</button><button class="bt" id="dSp">Sposta</button><button class="bt no" id="dAnn">Annulla appuntamento</button></div>`);
  $('dX').onclick = chiudi;
  if ($('dEse')) $('dEse').onclick = async () => { chiudi(); await segnaPresenza(b.id, 'si'); };
  if ($('dNoP')) $('dNoP').onclick = async () => { chiudi(); await segnaPresenza(b.id, 'no'); };
  $('dSp').onclick = () => sposta(b);
  $('dAnn').onclick = async () => {
    if (!await conferma('Annullare l’appuntamento?', b.nome + ' – ' + dataLunga(b.data) + ' ' + hm(b.ini) + (b.uid !== 'manuale' ? '. Il cliente riceverà una notifica.' : ''), 'Sì, annulla')) return;
    if (!PL.some(x => x.id === b.id) && !await aggiornatoDaServer(b)) return;
    /* modSalone: il servizio delle notifiche avvisa il cliente. modS (e creatoS, aggS) = ora del server: il servizio cerca con quella,
       così l'orologio sbagliato di un telefono non fa perdere avvisi e non serve rileggere gli ultimi 15 minuti */
    try { const ora = Date.now(), ann = { stato: 'annullata', annullataIl: ora, annullataDa: 'salone', modSalone: ora, cambio: 'annullato', agg: ora }; await conRiepilogo([{ data: b.data, id: b.id, v: null }], tx => { tx.update(doc(colP, b.id), Object.assign({ modS: serverTimestamp() }, ann)); tx.delete(doc(colB, b.id)); }); storicoAggiorna(b.id, x => x && Object.assign(x, ann)); toast('Appuntamento annullato'); if (b.uid !== 'manuale') avvisaNotifiche(); }
    catch (e) { toast('Non riuscito. Riprova.'); }
  };
}
/* Sposta un appuntamento (giorno, ora, operatore) senza annullarlo: stessi servizi, durata e cliente.
   Se è di un cliente dell'app, il servizio delle notifiche lo avvisa con il nuovo orario (campo modSalone). */
function sposta(b) {
  if (b.data < giorniFa(GIORNI_BUSY)) return toast(VECCHIO_BUSY);
  finestra(`<h3>Sposta appuntamento</h3>
   <p class="hint" style="margin:0 0 10px"><b>${esc(b.nome)} ${esc(b.cogn || '')}</b> · ${esc(b.servizi.map(s => s.nome).join(', '))} · ${fd(b.dur)}<br>Ora: <span style="text-transform:capitalize">${esc(dataLunga(b.data))}</span>, ${hm(b.ini)} con ${esc(b.staffNome || '')}</p>
   <div class="grid3"><label>Operatore<select id="sSt">${C.staff.map(s => `<option value="${s.id}" ${s.id === b.staff ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label><label>Giorno<input type="date" id="sData" value="${b.data}"></label><label>Ora<input type="time" id="sOra" step="300" value="${hm(b.ini)}"></label></div>
   ${b.uid !== 'manuale' ? '<p class="hint" style="margin:10px 0 0">Il cliente vede subito il nuovo orario nell’app e riceve una notifica.</p>' : ''}
   <p class="err" id="sErr"></p>
   <div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt" id="sNo">Annulla</button><button class="bt pri" id="sOk">Sposta</button></div>`);
  $('sNo').onclick = () => dettaglio(b);
  $('sOk').onclick = async () => {
    const data = $('sData').value, ini = daHm($('sOra').value), st = C.staff.find(s => s.id === $('sSt').value);
    if (!data || ini == null || !st) return $('sErr').textContent = 'Scegli giorno, ora e operatore.';
    if (data === b.data && ini === b.ini && st.id === b.staff) return $('sErr').textContent = 'Scegli un giorno, un’ora o un operatore diversi.';
    if (data < giorniFa(GIORNI_BUSY)) return $('sErr').textContent = VECCHIO_BUSY;
    const dur = b.dur || (b.fine - b.ini), fine = ini + dur;
    if (fine > 1440) return $('sErr').textContent = 'L’appuntamento finirebbe dopo mezzanotte: scegli un’ora prima.';
    if (data === iso(new Date()) && ini < new Date().getHours() * 60 + new Date().getMinutes() && !await conferma('Orario già passato', 'Spostare comunque l’appuntamento a un orario di oggi già passato?', 'Sposta comunque', 'No')) return;
    if (!fasceGiorno(data).some(f => ini >= f[0] && fine <= f[1]) && !await conferma('Fuori orario', 'In quell’orario il salone risulta chiuso. Spostare comunque?', 'Sposta comunque', 'No')) return;
    const sovr = attive().find(x => x.id !== b.id && x.data === data && x.staff === st.id && ini < x.fine && x.ini < fine);
    if (sovr && !await conferma('Orario occupato', st.nome + ' ha già ' + sovr.nome + ' alle ' + hm(sovr.ini) + '. Spostare comunque?', 'Sposta comunque', 'No')) return;
    const blk = BK.find(x => x.data === data && x.staff === st.id && (x.tipo === 'blocco' || x.tipo === 'assenza') && ini < x.fine && x.ini < fine);
    if (blk && !await conferma(blk.tipo === 'assenza' ? st.nome + ' è segnato assente' : 'Fascia bloccata', 'Spostare comunque l’appuntamento?', 'Sposta comunque', 'No')) return;
    if (!PL.some(x => x.id === b.id) && !await aggiornatoDaServer(b)) return;
    const ora = Date.now(), mod = { data, ini, fine, dur, staff: st.id, staffNome: st.nome, spostataIl: ora, orarioPrima: { data: b.data, ini: b.ini, staff: b.staff }, modSalone: ora, cambio: 'spostato', agg: ora };
    $('sOk').disabled = true;
    try { await conRiepilogo([{ data: b.data, id: b.id, v: null }, { data, id: b.id, v: { i: ini, f: fine, s: st.id } }], tx => { tx.update(doc(colP, b.id), Object.assign({ modS: serverTimestamp() }, mod)); tx.set(doc(colB, b.id), { data, ini, fine, staff: st.id }); }); storicoAggiorna(b.id, x => x && Object.assign(x, mod)); if (b.uid !== 'manuale') avvisaNotifiche(); chiudi(); giorno = data; toast(b.uid !== 'manuale' ? 'Spostato: il cliente riceverà una notifica' : 'Appuntamento spostato'); render(); }
    catch (e) { $('sOk').disabled = false; $('sErr').textContent = e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase.' : 'Spostamento non riuscito. Riprova.'; }
  };
}
/* Nuovo appuntamento: si può scegliere un cliente registrato, così lo vede nella sua app */
const telN = t => String(t || '').replace(/\D/g, '').replace(/^(0039|39)(?=\d{9,})/, '');
function nuovo(pre = {}) {
  const vis = C.servizi.filter(s => s.visibile !== false); let scelto = null;
  finestra(`<h3>Nuovo appuntamento</h3>
   <label>Cerca cliente (facoltativo)<input id="nCerca" placeholder="Cerca per nome o telefono" autocomplete="off"></label>
   <div id="nRis" class="ris"></div><div id="nSel"></div>
   <div class="grid2" style="margin-top:10px"><label>Nome<input id="nNome"></label><label>Cognome<input id="nCogn"></label></div>
   <label style="margin-top:10px">Telefono<input id="nTel" type="tel"></label>
   <p class="hint" style="margin:12px 0 4px">Servizi</p><div class="svl">${C.categorie.map(c => { const l = vis.filter(s => s.cat === c.id); return l.length ? `<b style="display:block;margin-top:6px">${esc(c.nome)}</b>` + l.map(s => `<label><input type="checkbox" value="${s.id}">${esc(s.nome)} <small style="color:var(--mute)">· ${fd(s.durata)}</small></label>`).join('') : ''; }).join('')}</div>
   <div class="grid3" style="margin-top:10px"><label>Operatore<select id="nSt">${C.staff.map(s => `<option value="${s.id}" ${pre.staff === s.id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label><label>Giorno<input type="date" id="nData" value="${pre.data || giorno}"></label><label>Ora<input type="time" id="nOra" step="300" value="${hm(pre.ora != null ? pre.ora : 540)}"></label></div>
   <label style="margin-top:10px">Note<input id="nNote"></label>
   <p class="err" id="nErr"></p>
   <div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt" id="nNo">Annulla</button><button class="bt pri" id="nOk">Salva</button></div>`);
  const mostraSel = () => {
    $('nSel').innerHTML = scelto ? `<div class="scelto">${avatar(scelto)}<div class="t"><b>${esc(scelto.nome)} ${esc(scelto.cogn || '')}</b><small>Vedrà l’appuntamento nella sua app</small></div><button class="ib" id="nTogli" aria-label="Togli cliente">✕</button></div>` : '';
    if (scelto) $('nTogli').onclick = () => { scelto = null; mostraSel(); };
  };
  $('nCerca').oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    const tutti = CL.map(c => Object.assign({ k: 'u:' + c.uid }, c)).concat(RB.filter(r => !accountDi(r)).map(r => Object.assign({ k: 'r:' + r.id }, r)));
    const l = q.length < 2 ? [] : tutti.filter(c => ((c.nome || '') + ' ' + (c.cogn || '') + ' ' + (c.tel || '')).toLowerCase().includes(q) || (telN(q) && telN(c.tel).includes(telN(q)))).slice(0, 6);
    $('nRis').innerHTML = l.map(c => `<button class="ri" data-u="${esc(c.k)}">${avatar(c)}<span><b>${esc(c.nome || '')} ${esc(c.cogn || '')}${c.uid ? ' <span class="tag">app</span>' : ''}</b><small>${esc(c.tel || c.mail || '')}</small></span></button>`).join('') || (q.length >= 2 ? '<p class="hint" style="margin:4px 0">Nessun cliente con questo nome: compila i campi qui sotto.</p>' : '');
    $('nRis').querySelectorAll('[data-u]').forEach(b => b.onclick = () => {
      const c = tutti.find(x => x.k === b.dataset.u); scelto = c.uid ? c : null; $('nNome').value = c.nome || ''; $('nCogn').value = c.cogn || ''; $('nTel').value = c.tel || '';
      $('nRis').innerHTML = ''; $('nCerca').value = ''; mostraSel();
    });
  };
  $('nNo').onclick = chiudi;
  $('nOk').onclick = async () => {
    const ids = [...$('modIn').querySelectorAll('.svl input:checked')].map(x => x.value), sv = ids.map(id => C.servizi.find(s => s.id === id));
    const nome = $('nNome').value.trim(), data = $('nData').value, ini = daHm($('nOra').value), st = C.staff.find(s => s.id === $('nSt').value), tel = $('nTel').value.trim();
    if (!nome) return $('nErr').textContent = 'Inserisci il nome o scegli un cliente.'; if (!sv.length) return $('nErr').textContent = 'Scegli almeno un servizio.'; if (!data || ini == null) return $('nErr').textContent = 'Scegli giorno e ora.';
    const dur = sv.reduce((a, s) => a + (+s.durata || 0), 0), fine = ini + dur;
    const sovr = attive().find(b => b.data === data && b.staff === st.id && ini < b.fine && b.ini < fine);
    if (sovr && !await conferma('Orario occupato', st.nome + ' ha già ' + sovr.nome + ' alle ' + hm(sovr.ini) + '. Inserire comunque?', 'Inserisci comunque', 'No')) return;
    const blk = BK.find(x => x.data === data && x.staff === st.id && (x.tipo === 'blocco' || x.tipo === 'assenza') && ini < x.fine && x.ini < fine);
    if (blk && !await conferma(blk.tipo === 'assenza' ? st.nome + ' è segnato assente' : 'Fascia bloccata', 'Inserire comunque l’appuntamento?', 'Inserisci comunque', 'No')) return;
    if (!scelto && telN(tel)) scelto = CL.find(c => telN(c.tel) && telN(c.tel) === telN(tel)) || null;
    const id = nid('m'), pks = pacDelCliente(scelto ? scelto.uid : 'manuale', tel), pac = [];
    /* servizi compresi in un pacchetto attivo del cliente: l'appuntamento resta collegato al pacchetto */
    sv.forEach(s => { const pk = PAC.copre(pks, s.id, data, P, id); if (pk) pac.push({ serv: s.id, id: pk.id }); });
    const tot = sv.filter(s => !pac.some(x => x.serv === s.id)).reduce((a, s) => a + prezzoNum(s.prezzo), 0);
    const rec = { id, uid: scelto ? scelto.uid : 'manuale', orig: 'salone', nome, cogn: $('nCogn').value.trim(), tel, mail: scelto ? scelto.mail || '' : '', note: $('nNote').value.trim(), data, ini, fine, dur, staff: st.id, staffNome: st.nome, servizi: sv.map(s => ({ id: s.id, nome: s.nome, prezzo: s.prezzo, durata: s.durata })), prezzo: tot + ' €', stato: 'ok', creata: Date.now(), agg: Date.now(), riep: 1 };
    if (pac.length) rec.pac = pac;
    /* cliente dell'app: il servizio delle notifiche gli manda "Nuovo appuntamento" */
    if (scelto) { rec.modSalone = rec.creata; rec.cambio = 'nuovo'; }
    try { await conRiepilogo([{ data, id, v: { i: ini, f: fine, s: st.id } }], tx => { tx.set(doc(colP, id), scelto ? Object.assign({ modS: serverTimestamp() }, rec) : rec); tx.set(doc(colB, id), { data, ini, fine, staff: st.id }); }); storicoAggiorna(id, () => cp(rec)); if (scelto) avvisaNotifiche(); chiudi(); giorno = data; toast((scelto ? 'Salvato: ' + scelto.nome + ' lo vede nella sua app' : 'Appuntamento salvato') + (pac.length ? ' · compreso nel pacchetto' : '')); render(); }
    catch (e) { $('nErr').textContent = 'Salvataggio non riuscito.'; }
  };
}
/* Collega da solo gli appuntamenti inseriti a mano al cliente che si registra con lo stesso numero */
let collegando = false;
async function collega() {
  collegaPacchetti();
  if (collegando || !P.length || !CL.length) return;
  const oggiK = iso(new Date()), w = writeBatch(db); let n = 0;
  P.forEach(b => { if (b.uid !== 'manuale' || b.stato === 'annullata' || b.data < oggiK || !telN(b.tel)) return;
    const c = CL.find(x => telN(x.tel) === telN(b.tel)); if (c) { w.update(doc(colP, b.id), { uid: c.uid, mail: c.mail || '', agg: Date.now() }); n++; } });
  if (!n) return;
  collegando = true; try { await w.commit(); toast(n === 1 ? '1 appuntamento collegato all’app del cliente' : n + ' appuntamenti collegati all’app dei clienti'); } catch (e) {} collegando = false;
}

/* ---------- CLIENTI: account dell'app + rubrica del salone (importata o inserita a mano) ---------- */
const mailN = m => String(m || '').trim().toLowerCase();
/* Un cliente della rubrica corrisponde a un account dell'app se ha lo stesso telefono o la stessa email */
const accountDi = r => CL.find(c => (telN(r.tel) && telN(c.tel) === telN(r.tel)) || (mailN(r.mail) && mailN(c.mail) === mailN(r.mail)));
function elencoClienti() {
  const per = {}; P.filter(b => b.stato !== 'annullata').forEach(b => { const k = b.uid !== 'manuale' ? b.uid : 'm:' + (telN(b.tel) || b.nome.toLowerCase()); (per[k] = per[k] || []).push(b); });
  const oggiK = iso(new Date()), usati = new Set();
  const riga = (base, bs) => { bs = bs || []; const pass = bs.filter(b => b.data <= oggiK).sort((a, b) => b.data.localeCompare(a.data));
    return Object.assign(base, { visite: pass.length, ultima: pass[0] ? pass[0].data : '', prossima: bs.filter(b => b.data > oggiK).map(b => b.data).sort()[0] || '' }); };
  const L = [];
  CL.forEach(c => { const bs = (per[c.uid] || []).concat(per['m:' + telN(c.tel)] || []); usati.add(c.uid); if (telN(c.tel)) usati.add('m:' + telN(c.tel));
    const r = RB.find(x => accountDi(x) === c);
    L.push(riga({ app: true, foto: c.foto || '', nome: ((c.nome || '') + ' ' + (c.cogn || '')).trim() || c.mail || 'Cliente', tel: c.tel || (r && r.tel) || '', mail: c.mail || '', dal: r && r.dal }, bs)); });
  RB.forEach(r => { if (accountDi(r)) return; const k = 'm:' + telN(r.tel); if (telN(r.tel)) usati.add(k);
    L.push(riga({ app: false, rubrica: true, foto: '', nome: ((r.nome || '') + ' ' + (r.cogn || '')).trim() || r.mail || 'Cliente', tel: r.tel || '', mail: r.mail || '', dal: r.dal }, telN(r.tel) ? per[k] : [])); });
  Object.entries(per).forEach(([k, bs]) => { if (usati.has(k)) return; const b0 = bs[0];
    L.push(riga({ app: false, foto: '', nome: (b0.nome + ' ' + (b0.cogn || '')).trim(), tel: b0.tel, mail: b0.mail || '' }, bs)); });
  return L;
}
let mostraCl = 150;
function vClienti() {
  $('azioni').innerHTML = '<button class="bt" id="ricar" title="Riscarica da Firebase clienti, punti e storico salvati su questo dispositivo">↻ Ricarica dati</button> <button class="bt" id="imp">⬆ Importa da CSV</button>';
  $('ricar').onclick = async () => { if (await conferma('Ricaricare tutti i dati?', 'Usalo solo se qualcosa sembra non aggiornato: riscarica da Firebase agenda, clienti, pacchetti e appuntamenti dell’ultimo mese.', 'Ricarica', 'Annulla')) ricaricaTutto(); else render(); };
  $('imp').onclick = importa;
  let L = elencoClienti().sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
  if (filtroCl) { const q = filtroCl.toLowerCase(), qt = telN(filtroCl); L = L.filter(x => (x.nome + ' ' + x.mail).toLowerCase().includes(q) || (qt && telN(x.tel).includes(qt))); }
  const nApp = L.filter(x => x.app).length, tot = L.length, vis = L.slice(0, mostraCl);
  $('vista').innerHTML = `<div class="bar"><input id="cQ" type="search" placeholder="Cerca per nome, telefono o email" value="${esc(filtroCl)}" style="max-width:340px"><span class="hint" style="margin:0">${tot} clienti · ${nApp} con l’app</span></div>
   <div class="card">${vis.length ? vis.map(x => `<div class="li">${avatar(x)}<div class="t"><b>${esc(x.nome)}${x.app ? ' <span class="tag">app</span>' : ''}</b><small>${x.visite} visite · ultima: ${x.ultima ? esc(dataLunga(x.ultima)) : '—'}${x.prossima ? ' · prossima: ' + esc(dataLunga(x.prossima)) : ''}${x.dal ? ' · cliente dal ' + new Date(x.dal + 'T12:00').toLocaleDateString('it-IT') : ''}</small></div>${contatti(x.tel)}</div>`).join('') : '<p class="hint" style="margin:0">Nessun cliente. Puoi importarli dal vecchio gestionale con “Importa da CSV”.</p>'}
   ${tot > vis.length ? `<button class="bt" id="altri" style="margin-top:10px">Mostra altri ${Math.min(150, tot - vis.length)} (su ${tot - vis.length})</button>` : ''}</div>`;
  $('cQ').oninput = e => { filtroCl = e.target.value; mostraCl = 150; const pos = e.target.selectionStart; render(); $('cQ').focus(); $('cQ').setSelectionRange(pos, pos); };
  if ($('altri')) $('altri').onclick = () => { mostraCl += 150; render(); };
}

/* ---------- IMPORTAZIONE da CSV (es. lista clienti esportata da un altro gestionale) ---------- */
/* Legge un CSV con ; o , come separatore, virgolette, BOM e celle Excel tipo ="+39333..." */
function leggiCsv(testo) {
  testo = testo.replace(/^﻿/, '');
  const prima = testo.split(/\r?\n/)[0] || '', sep = (prima.match(/;/g) || []).length >= (prima.match(/,/g) || []).length ? ';' : ',';
  const righe = []; let riga = [], cella = '', virg = false;
  for (let i = 0; i < testo.length; i++) {
    const ch = testo[i];
    if (virg) { if (ch === '"') { if (testo[i + 1] === '"') { cella += '"'; i++; } else virg = false; } else cella += ch; }
    else if (ch === '"') virg = true;
    else if (ch === sep) { riga.push(cella); cella = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && testo[i + 1] === '\n') i++; riga.push(cella); righe.push(riga); riga = []; cella = ''; }
    else cella += ch;
  }
  if (cella || riga.length) { riga.push(cella); righe.push(riga); }
  const pulisci = v => String(v || '').trim().replace(/^="?(.*?)"?$/, '$1').trim();
  return righe.filter(r => r.some(c => pulisci(c))).map(r => r.map(pulisci));
}
const CAMPI = [['nome', 'Nome', /^nome$|first ?name|^name$/i], ['cogn', 'Cognome', /cognome|last ?name|surname/i], ['tel', 'Telefono', /tel|cell|phone|mobile/i], ['mail', 'Email', /mail/i], ['dal', 'Cliente dal', /cliente dal|registraz|creat|dal$|data/i]];
const dataIso = v => { const m = String(v || '').match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + p2(+m[2]) + '-' + p2(+m[1]); } return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : ''; };
/* Doppione solo se coincidono contatto e nome: familiari con lo stesso numero restano clienti distinti */
const idRubrica = r => ('r_' + (telN(r.tel) || mailN(r.mail).replace(/[^a-z0-9]/g, '_') || 'x') + '_' + ((r.nome || '') + '_' + (r.cogn || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_')).slice(0, 140);
function importa() {
  finestra(`<h3>Importa clienti da CSV</h3>
   <p class="hint">Carica il file esportato dal vecchio gestionale (Excel → “Salva come CSV” va bene). I clienti vanno nella rubrica del salone; chi si registra poi nell’app con lo stesso telefono o la stessa email viene collegato da solo.</p>
   <label class="bt" style="cursor:pointer;display:inline-flex">Scegli il file CSV<input type="file" id="iF" accept=".csv,text/csv,text/plain" hidden></label>
   <div id="iPrev"></div><p class="err" id="iE"></p>
   <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:10px"><button class="bt" id="iNo">Chiudi</button><button class="bt pri" id="iOk" hidden>Importa</button></div>`);
  $('iNo').onclick = chiudi;
  let righe = [], mappa = {};
  const anteprima = () => {
    const h = righe[0], dati = righe.slice(1);
    const sceltaCol = (k, t) => `<label>${t}<select data-m="${k}"><option value="">— non importare —</option>${h.map((c, i) => `<option value="${i}" ${mappa[k] === i ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
    const val = (r, k) => mappa[k] === undefined || mappa[k] === '' ? '' : (r[mappa[k]] || '').trim();
    const recs = dati.map(r => ({ nome: val(r, 'nome'), cogn: val(r, 'cogn'), tel: val(r, 'tel').replace(/[^\d+]/g, ''), mail: val(r, 'mail'), dal: dataIso(val(r, 'dal')) })).filter(r => r.nome || r.cogn || r.tel || r.mail);
    const ids = new Set(RB.map(x => x.id)), unici = new Set(recs.map(idRubrica)), nuovi = [...unici].filter(id => !ids.has(id)).length, doppi = recs.length - unici.size;
    const senza = recs.filter(r => !telN(r.tel) && !mailN(r.mail)).length, conApp = recs.filter(r => accountDi(r)).length;
    $('iPrev').innerHTML = `<div class="grid3" style="margin:12px 0">${CAMPI.map(([k, t]) => sceltaCol(k, t)).join('')}</div>
      <div class="stat" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><b>${unici.size}</b><span>clienti da importare</span></div><div><b>${nuovi}</b><span>nuovi (gli altri si aggiornano)</span></div><div><b>${conApp}</b><span>già registrati nell’app</span></div></div>
      ${doppi ? `<p class="hint">${doppi} righe ripetute nel file (stesso nome e stesso contatto): vengono importate una volta sola.</p>` : ''}
      ${senza ? `<p class="hint">${senza} senza telefono né email: si importano lo stesso, ma non si potranno collegare all’app.</p>` : ''}
      <div class="card" style="box-shadow:none;max-height:200px;overflow:auto"><b style="display:block;margin-bottom:6px">Anteprima</b>${recs.slice(0, 5).map(r => `<div class="li"><div class="t"><b>${esc(r.nome)} ${esc(r.cogn)}</b><small>${esc(r.tel || '—')} · ${esc(r.mail || '—')}${r.dal ? ' · dal ' + new Date(r.dal + 'T12:00').toLocaleDateString('it-IT') : ''}</small></div></div>`).join('')}</div>`;
    $('iPrev').querySelectorAll('[data-m]').forEach(s => s.onchange = () => { mappa[s.dataset.m] = s.value === '' ? '' : +s.value; anteprima(); });
    $('iOk').hidden = !recs.length; $('iOk').textContent = 'Importa ' + unici.size + ' clienti';
    $('iOk').onclick = async () => {
      $('iOk').disabled = true; $('iE').textContent = '';
      try {
        const ora = Date.now();
        for (let i = 0; i < recs.length; i += 400) {
          const w = writeBatch(db);
          recs.slice(i, i + 400).forEach(r => { const d = { nome: r.nome, cogn: r.cogn, tel: r.tel, mail: r.mail, fonte: 'import', importato: ora, agg: ora }; if (r.dal) d.dal = r.dal; w.set(doc(colR, idRubrica(r)), d, { merge: true }); });
          await w.commit(); $('iOk').textContent = 'Importati ' + Math.min(i + 400, recs.length) + ' / ' + recs.length + '…';
        }
        chiudi(); toast(unici.size + ' clienti importati'); vista = 'clienti'; render();
      } catch (e) { $('iOk').disabled = false; $('iOk').textContent = 'Riprova'; $('iE').textContent = e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase (sezione rubrica).' : 'Importazione non riuscita (' + (e.code || e.message) + ').'; }
    };
  };
  $('iF').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const buf = await f.arrayBuffer(); let t = new TextDecoder('utf-8').decode(buf); if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
      righe = leggiCsv(t);
      if (righe.length < 2) { $('iE').textContent = 'Il file sembra vuoto o non è un CSV.'; return; }
      mappa = {}; CAMPI.forEach(([k, , re]) => { const i = righe[0].findIndex((c, j) => re.test(c) && !Object.values(mappa).includes(j)); if (i >= 0) mappa[k] = i; });
      $('iE').textContent = ''; anteprima();
    } catch (x) { $('iE').textContent = 'Non riesco a leggere il file.'; }
  };
}
/* ---------- RITARDATARI: chi non viene da un po', dal più vecchio ---------- */
function vRitardatari() {
  const gg = C.regole.ritardoGiorni || 45, giorniDa = k => Math.round((Date.now() - new Date(k + 'T12:00')) / 864e5);
  let L = elencoClienti().filter(x => !x.prossima && x.ultima && giorniDa(x.ultima) >= gg).sort((a, b) => a.ultima.localeCompare(b.ultima));
  if (filtroCl) L = L.filter(x => (x.nome + ' ' + x.tel).toLowerCase().includes(filtroCl.toLowerCase()));
  $('vista').innerHTML = `<p class="hint">Clienti che non tornano da almeno <b>${gg} giorni</b> e non hanno appuntamenti in programma (il numero di giorni si cambia in Regole prenotazione).</p>
   <div class="bar"><input id="cQ" type="search" placeholder="Cerca qui" value="${esc(filtroCl)}" style="max-width:340px"><span class="hint" style="margin:0">${L.length} da richiamare</span></div>
   <div class="card tab"><div class="th"><span>Foto</span><span>Nome cliente</span><span>Ultima prenotazione</span><span></span></div>
   ${L.length ? L.map(x => `<div class="tr">${avatar(x)}<b>${esc(x.nome)}</b><span>${new Date(x.ultima + 'T12:00').toLocaleDateString('it-IT')}<small>${giorniDa(x.ultima)} giorni fa</small></span>${contatti(x.tel, 'Ciao ' + x.nome.split(' ')[0] + ', è da un po’ che non ci vediamo! Ti va di prenotare il prossimo appuntamento da ' + C.nome + '?')}</div>`).join('') : '<p class="hint" style="margin:10px 0 0">Nessuno: tutti i clienti sono tornati di recente.</p>'}</div>`;
  $('cQ').oninput = e => { filtroCl = e.target.value; const pos = e.target.selectionStart; render(); $('cQ').focus(); $('cQ').setSelectionRange(pos, pos); };
}
/* ---------- STATISTICHE: prenotazioni per operatore in un periodo ---------- */
let stDa = null, stA = null, stOp = null, stQ = '';
function vStatistiche() {
  const t = new Date(); if (!stDa) { stDa = iso(new Date(t.getFullYear(), t.getMonth(), 1)); stA = iso(new Date(t.getFullYear(), t.getMonth() + 1, 0)); }
  const nel = attive().filter(b => b.data >= stDa && b.data <= stA);
  if (!stOp || !C.staff.some(s => s.id === stOp)) stOp = C.staff[0] && C.staff[0].id;
  const conta = id => nel.filter(b => b.staff === id), sel = C.staff.find(s => s.id === stOp) || {};
  let L = conta(stOp).sort((a, b) => (b.data + p2(b.ini)).localeCompare(a.data + p2(a.ini)));
  if (stQ) L = L.filter(b => (b.nome + ' ' + (b.cogn || '') + ' ' + b.servizi.map(x => x.nome).join(' ')).toLowerCase().includes(stQ.toLowerCase()));
  const inc = conta(stOp).reduce((a, b) => a + prezzoNum(b.prezzo), 0);
  $('vista').innerHTML = `<div class="optabs st">${C.staff.map(s => `<button data-so="${s.id}" aria-pressed="${s.id === stOp}"><b>${esc(s.nome)}</b><small>Prenotazioni: ${conta(s.id).length}</small></button>`).join('')}</div>
   <div class="bar"><label>Da<input type="date" id="sDa" value="${stDa}"></label><label>A<input type="date" id="sA" value="${stA}"></label><input id="sQ" type="search" placeholder="Filtra" value="${esc(stQ)}" style="max-width:260px;align-self:flex-end"></div>
   <div class="stat" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><b>${conta(stOp).length}</b><span>prenotazioni di ${esc(sel.nome || '')}</span></div><div><b>${Math.round(inc)} €</b><span>incasso indicativo</span></div><div><b>${nel.length}</b><span>prenotazioni totali del salone</span></div></div>
   ${grafici(nel)}
   <h2 style="color:var(--acc);font-size:1.6rem;margin:6px 0 10px">${esc(sel.nome || '')}</h2>
   <div class="card tab"><div class="th st"><span>Nome cliente</span><span>Data e ora</span><span>Servizi</span></div>
   ${L.length ? L.map(b => `<div class="tr st" data-b="${b.id}"><b>${esc(b.nome)} ${esc(b.cogn || '')}</b><span>${new Date(b.data + 'T12:00').toLocaleDateString('it-IT')}, ${hm(b.ini)}</span><small>${esc(b.servizi.map(x => x.nome).join(', '))}</small></div>`).join('') : '<p class="hint" style="margin:10px 0 0">Nessuna prenotazione in questo periodo.</p>'}</div>` + classifica();
  $('vista').querySelectorAll('[data-so]').forEach(b => b.onclick = () => { stOp = b.dataset.so; render(); });
  $('sDa').onchange = e => { if (e.target.value) { stDa = e.target.value; render(); } };
  $('sA').onchange = e => { if (e.target.value) { stA = e.target.value; render(); } };
  $('sQ').oninput = e => { stQ = e.target.value; const pos = e.target.selectionStart; render(); $('sQ').focus(); $('sQ').setSelectionRange(pos, pos); };
  $('vista').querySelectorAll('[data-b]').forEach(r => r.onclick = () => dettaglio(P.find(x => x.id === r.dataset.b)));
  if ($('claAltri')) $('claAltri').onclick = () => { mostraCla += 20; render(); };
}
/* Classifica clienti: chi ha fatto più visite da sempre (appuntamenti già passati, non annullati) */
let mostraCla = 20;
function classifica() {
  const L = elencoClienti().filter(x => x.visite > 0).sort((a, b) => b.visite - a.visite || b.ultima.localeCompare(a.ultima)), vis = L.slice(0, mostraCla);
  return `<h2 style="color:var(--acc);font-size:1.6rem;margin:22px 0 10px">Classifica clienti</h2>
   <p class="hint">I clienti con più visite da sempre, contando gli appuntamenti già passati e non annullati.</p>
   <div class="card tab"><div class="th cla"><span>Pos.</span><span>Foto</span><span>Cliente</span><span>Visite</span></div>
   ${vis.length ? vis.map((x, i) => `<div class="tr cla"><span class="pos">#${i + 1}</span>${avatar(x)}<b>${esc(x.nome)}<small>ultima: ${new Date(x.ultima + 'T12:00').toLocaleDateString('it-IT')}</small></b><span class="nv">${x.visite}</span></div>`).join('') : '<p class="hint" style="margin:10px 0 0">Ancora nessuna visita registrata.</p>'}
   ${L.length > vis.length ? `<button class="bt" id="claAltri" style="margin-top:10px">Mostra altri (${vis.length} di ${L.length})</button>` : ''}</div>`;
}
/* Grafici delle statistiche: una sola serie per grafico, colore unico, valori al passaggio del dito o del mouse */
function grafici(nel) {
  const giorni = [], d0 = new Date(stDa + 'T12:00'), d1 = new Date(stA + 'T12:00');
  for (let d = new Date(d0); d <= d1 && giorni.length < 93; d.setDate(d.getDate() + 1)) giorni.push(iso(d));
  const perG = giorni.map(k => ({ k, n: nel.filter(b => b.data === k).length })), maxG = Math.max(1, ...perG.map(x => x.n));
  const tick = n => { const p = Math.max(1, Math.ceil(n / 4)); return [0, p, 2 * p, 3 * p, 4 * p].filter(v => v <= Math.max(n, 4 * p)).slice(0, 5); };
  const tk = tick(maxG), top = tk[tk.length - 1];
  const col = perG.map(x => { const dt = new Date(x.k + 'T12:00'), dom = dt.getDay() === 0;
    return `<div class="gc" data-tip="${dt.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}: ${x.n} ${x.n === 1 ? 'prenotazione' : 'prenotazioni'}"><i style="height:${x.n / top * 100}%"></i><span class="${dt.getDate() === 1 || giorni.length <= 14 || dt.getDay() === 1 ? '' : 'nasc'}${dom ? ' dom' : ''}">${dt.getDate()}</span></div>`; }).join('');
  const barre = (righe, unita) => { const m = Math.max(1, ...righe.map(r => r.v)); return righe.map(r => `<div class="gb" data-tip="${esc(r.l)}: ${r.v} ${unita}"><span class="gl">${esc(r.l)}</span><span class="gt"><i style="width:${r.v / m * 100}%"></i></span><b>${r.v}</b></div>`).join(''); };
  const perOp = C.staff.map(s => ({ l: s.nome, v: nel.filter(b => b.staff === s.id).length })).sort((a, b) => b.v - a.v);
  const sv = {}; nel.forEach(b => b.servizi.forEach(x => { sv[x.nome] = (sv[x.nome] || 0) + 1; }));
  const topSv = Object.entries(sv).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v).slice(0, 6);
  if (!nel.length) return '<div class="card"><p class="hint" style="margin:0">Nessuna prenotazione nel periodo: i grafici compariranno qui.</p></div>';
  return `<div class="card graf"><h3>Prenotazioni al giorno</h3><p class="hint" style="margin:-6px 0 10px">Tutto il salone, dal ${new Date(stDa + 'T12:00').toLocaleDateString('it-IT')} al ${new Date(stA + 'T12:00').toLocaleDateString('it-IT')}</p>
    <div class="gcol"><div class="gy">${tk.map(v => `<span style="bottom:${v / top * 100}%">${v}</span>`).join('')}</div><div class="garea">${tk.map(v => `<em style="bottom:${v / top * 100}%"></em>`).join('')}<div class="gbars">${col}</div></div></div></div>
   <div class="grid2"><div class="card graf"><h3>Per operatore</h3>${barre(perOp, 'prenotazioni')}</div>
   <div class="card graf"><h3>Servizi più richiesti</h3>${topSv.length ? barre(topSv, 'volte') : '<p class="hint">—</p>'}</div></div>`;
}
/* Etichetta che segue il dito o il mouse sui grafici */
(() => { const t = document.createElement('div'); t.className = 'gtip'; t.hidden = true; document.body.appendChild(t);
  const mostra = e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (!el) { t.hidden = true; return; } t.textContent = el.dataset.tip; t.hidden = false;
    const r = el.getBoundingClientRect(); t.style.left = Math.min(innerWidth - t.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - t.offsetWidth / 2)) + 'px'; t.style.top = Math.max(8, r.top - t.offsetHeight - 8) + 'px'; };
  document.addEventListener('pointerover', mostra); document.addEventListener('pointerdown', mostra); addEventListener('scroll', () => { t.hidden = true; }, true); })();
/* ---------- COMUNICAZIONI: avvisi che i clienti vedono nell'app ---------- */
function vComunicazioni() {
  const ora = Date.now(), L = AV.slice().sort((a, b) => (b.creato || 0) - (a.creato || 0));
  const dom = new Date(); dom.setDate(dom.getDate() + 7);
  $('vista').innerHTML = `<div class="card"><h3>Crea comunicazione</h3><p class="hint">I clienti la vedono nell’app, in Profilo → Avvisi, con un pallino finché non la leggono. Sparisce da sola alla scadenza.</p>
    <label>Tipo<select id="cTipo"><option value="">Scegli…</option><option value="avviso">Avviso del negozio (chiusure, orari, informazioni)</option><option value="promo">Promozione (sconti, offerte, inviti)</option></select></label><p class="hint" id="cTipoH" style="margin:4px 0 8px">Tutti la vedono nell’app. La notifica sul telefono dipende dal tipo.</p>
    <label>Titolo<input id="cT" maxlength="30" placeholder="Es. Chiusura per ferie"></label><small class="cnt" id="cTn">0 / 30</small>
    <label style="margin-top:8px">Testo<textarea id="cX" maxlength="2000" style="min-height:140px" placeholder="Scrivi il messaggio per i clienti"></textarea></label><small class="cnt" id="cXn">Caratteri: 0/2000</small>
    <div class="grid2" style="margin-top:8px"><label>Data di scadenza<input type="date" id="cD" value="${iso(dom)}"></label><label>Orario di scadenza<input type="time" id="cO" value="23:59"></label></div>
    <p class="err" id="cE"></p><button class="bt pri" id="cInv">Invia a tutti i clienti</button></div>
   <div class="card"><h3>Comunicazioni inviate</h3><p class="hint" style="margin-top:0">Qui vedi le ultime ${MAX_AVVISI} inviate.</p>${L.length ? L.map(a => `<div class="li"><div class="t"><b>${esc(a.titolo)}</b><small>${a.tipo === 'promo' ? 'Promozione · ' : a.tipo === 'avviso' ? 'Avviso · ' : ''}${a.scade > ora ? 'Visibile fino al ' + new Date(a.scade).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'Scaduta'} · inviata il ${new Date(a.creato).toLocaleDateString('it-IT')}</small><p style="margin:6px 0 0;white-space:pre-line">${esc(a.testo)}</p></div><button class="bt sm no" data-del="${esc(a.id)}">Elimina</button></div>`).join('') : '<p class="hint" style="margin:0">Nessuna comunicazione.</p>'}</div>`;
  $('cTipo').onchange = e => { $('cTipoH').textContent = e.target.value === 'avviso' ? 'La notifica va a chi ha attivato promemoria e avvisi. Non usarlo per sconti e offerte.' : e.target.value === 'promo' ? 'La notifica va solo a chi ha accettato promozioni e offerte.' : 'Tutti la vedono nell’app. La notifica sul telefono dipende dal tipo.'; };
  $('cT').oninput = e => { $('cTn').textContent = e.target.value.length + ' / 30'; };
  $('cX').oninput = e => { $('cXn').textContent = 'Caratteri: ' + e.target.value.length + '/2000'; };
  $('cInv').onclick = async () => {
    const tipo = $('cTipo').value, titolo = $('cT').value.trim(), testo = $('cX').value.trim(), scade = new Date($('cD').value + 'T' + ($('cO').value || '23:59')).getTime();
    if (!tipo) return $('cE').textContent = 'Scegli il tipo: avviso o promozione.';
    if (!titolo || !testo) return $('cE').textContent = 'Scrivi titolo e testo.';
    if (!(scade > Date.now())) return $('cE').textContent = 'La scadenza deve essere nel futuro.';
    const id = nid('n');
    try { await setDoc(doc(colA, id), { id, tipo, titolo, testo, creato: Date.now(), creatoS: serverTimestamp(), scade }); avvisaNotifiche(); toast('Comunicazione inviata'); render(); }
    catch (e) { $('cE').textContent = e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase.' : 'Invio non riuscito. Riprova.'; }
  };
  $('vista').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!await conferma('Eliminare la comunicazione?', 'I clienti non la vedranno più.', 'Elimina')) return; try { await deleteDoc(doc(colA, b.dataset.del)); avvisoTolto(b.dataset.del); toast('Eliminata'); } catch (e) { toast('Non riuscito.'); } });
}

/* ---------- SERVIZI ---------- */
function vServizi() {
  $('vista').innerHTML = `<p class="hint">Tipo di categoria: <b>base</b> (si prenota da sola), <b>aggiuntivo</b> (solo insieme a un servizio base o a una combo), <b>combo</b> (una sola per prenotazione). Il prezzo è testo libero: “20 €”, “a partire da 10 €”…</p>` +
   D.categorie.map((c, ci) => `<div class="cat"><div class="cath"><button class="icob" data-ico="categorie.${ci}.icona" title="Cambia icona"><svg data-i="${esc(c.icona)}"></svg></button><input data-k="categorie.${ci}.nome" value="${esc(c.nome)}">
     <select data-k="categorie.${ci}.tipo">${['base', 'aggiuntivo', 'combo'].map(t => `<option ${c.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
     <button class="ib" data-c="su" data-i2="${ci}">↑</button><button class="ib" data-c="giu" data-i2="${ci}">↓</button><button class="ib no" data-c="del" data-i2="${ci}">✕</button></div>
     ${D.servizi.map((s, si) => s.cat !== c.id ? '' : `<div class="srow${s.visibile === false ? ' nas' : ''}"><button class="icob" data-ico="servizi.${si}.icona" title="Cambia icona"><svg data-i="${esc(s.icona)}"></svg></button><input data-k="servizi.${si}.nome" value="${esc(s.nome)}" aria-label="Nome"><input data-k="servizi.${si}.prezzo" value="${esc(s.prezzo)}" aria-label="Prezzo"><input data-k="servizi.${si}.durata" data-n type="number" min="5" step="5" value="${s.durata}" aria-label="Minuti">
       <div class="az"><button class="ib" data-s="vis" data-i2="${si}" title="Visibile ai clienti">${s.visibile === false ? '◌' : '👁'}</button><button class="ib" data-s="su" data-i2="${si}">↑</button><button class="ib" data-s="giu" data-i2="${si}">↓</button><button class="ib no" data-s="del" data-i2="${si}">✕</button></div>
       <input class="descr" data-k="servizi.${si}.descr" value="${esc(s.descr || '')}" placeholder="Descrizione (facoltativa)"></div>`).join('')}
     <div style="padding:10px 14px"><button class="bt sm" data-c="add" data-i2="${ci}">+ Servizio</button></div></div>`).join('') +
   '<button class="bt" id="addCat">+ Nuova categoria</button>';
  leggi($('vista'));
  $('vista').querySelectorAll('[data-ico]').forEach(b => b.onclick = () => scegliIcona(b));
  const sw = (a, i, j) => { if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; };
  $('vista').querySelectorAll('[data-c]').forEach(b => b.onclick = async () => { const i = +b.dataset.i2, c = D.categorie[i];
    if (b.dataset.c === 'su') sw(D.categorie, i, i - 1); else if (b.dataset.c === 'giu') sw(D.categorie, i, i + 1);
    else if (b.dataset.c === 'add') D.servizi.push({ id: nid('v'), cat: c.id, nome: 'Nuovo servizio', prezzo: '0 €', durata: 30, icona: c.icona, descr: '', visibile: true });
    else if (b.dataset.c === 'del') { if (!await conferma('Eliminare la categoria?', '“' + c.nome + '” e tutti i suoi servizi.', 'Elimina')) return; D.servizi = D.servizi.filter(s => s.cat !== c.id); D.categorie.splice(i, 1); }
    segna(); render(); });
  $('vista').querySelectorAll('[data-s]').forEach(b => b.onclick = () => { const i = +b.dataset.i2, s = D.servizi[i];
    const vic = d => { for (let j = i + d; j >= 0 && j < D.servizi.length; j += d) if (D.servizi[j].cat === s.cat) return j; return -1; };
    if (b.dataset.s === 'vis') s.visibile = s.visibile === false; else if (b.dataset.s === 'su') sw(D.servizi, i, vic(-1)); else if (b.dataset.s === 'giu') sw(D.servizi, i, vic(1)); else if (b.dataset.s === 'del') D.servizi.splice(i, 1);
    segna(); render(); });
  $('addCat').onclick = () => { D.categorie.push({ id: nid('c'), nome: 'Nuova categoria', icona: 'forbici', tipo: 'base' }); segna(); render(); };
}

/* ---------- ORARI ---------- */
function fasceHtml(arr, base) { return arr.map((f, i) => `<span class="fa"><input type="time" step="300" value="${hm(f[0])}" data-f="${base}|${i}|0"><input type="time" step="300" value="${hm(f[1])}" data-f="${base}|${i}|1"><button class="ib no" data-fd="${base}|${i}">✕</button></span>`).join('') + `<button class="bt sm" data-fa="${base}">+ Fascia</button>`; }
function arrDi(base) { const [t, k] = base.split(':'); return t === 'g' ? (D.orari[k] = D.orari[k] || []) : D.eccezioni[+k].fasce; }
function vOrari() {
  $('vista').innerHTML = `<div class="card"><h3>Orari settimanali</h3><p class="hint">Per l’orario spezzato aggiungi una seconda fascia (es. 9:00–13:00 e 15:00–20:00). Nessuna fascia = chiuso.</p>
    ${ORD.map(g => `<div class="gg"><b>${GIORNI[g]}</b><div class="fasce">${(D.orari[g] || []).length ? '' : '<span class="hint" style="margin:0">Chiuso</span>'}${fasceHtml(D.orari[g] || [], 'g:' + g)}</div></div>`).join('')}</div>
   <div class="card"><h3>Orari eccezionali</h3><p class="hint">Un giorno con orario diverso dal solito (es. vigilia di Natale).</p>
    ${D.eccezioni.map((e, i) => `<div class="gg"><span><input type="date" value="${esc(e.data)}" data-ed="${i}"><button class="bt sm no" data-ex="${i}" style="margin-top:6px">Elimina</button></span><div class="fasce">${fasceHtml(e.fasce, 'e:' + i)}</div></div>`).join('') || '<p class="hint">Nessun orario eccezionale.</p>'}
    <button class="bt" id="addEcc">+ Aggiungi giorno</button></div>`;
  const V = $('vista');
  V.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { const [b, i, j] = el.dataset.f.split('|'); const m = daHm(el.value); if (m != null) { arrDi(b)[+i][+j] = m; segna(); } });
  V.querySelectorAll('[data-fd]').forEach(el => el.onclick = () => { const [b, i] = el.dataset.fd.split('|'); arrDi(b).splice(+i, 1); segna(); render(); });
  V.querySelectorAll('[data-fa]').forEach(el => el.onclick = () => { const a = arrDi(el.dataset.fa), u = a[a.length - 1]; a.push(u ? [Math.min(u[1] + 60, 1320), Math.min(u[1] + 240, 1380)] : [540, 1140]); segna(); render(); });
  V.querySelectorAll('[data-ed]').forEach(el => el.onchange = () => { D.eccezioni[+el.dataset.ed].data = el.value; segna(); });
  V.querySelectorAll('[data-ex]').forEach(el => el.onclick = () => { D.eccezioni.splice(+el.dataset.ex, 1); segna(); render(); });
  $('addEcc').onclick = () => { D.eccezioni.push({ data: iso(new Date()), fasce: [[540, 1080]] }); segna(); render(); };
}

/* ---------- CHIUSURE ---------- */
function vChiusure() {
  $('vista').innerHTML = `<div class="card"><p class="hint">In questi giorni i clienti non possono prenotare e vedono il messaggio nelle informazioni del negozio.</p>
   ${D.chiusure.map((c, i) => `<div class="gg" style="grid-template-columns:minmax(0,1fr)"><div class="grid3"><label>Dal<input type="date" data-k="chiusure.${i}.da" value="${esc(c.da)}"></label><label>Al<input type="date" data-k="chiusure.${i}.a" value="${esc(c.a)}"></label><span style="align-self:end"><button class="bt no" data-del="${i}">Elimina</button></span></div><label style="margin-top:8px">Messaggio ai clienti (facoltativo)<input data-k="chiusure.${i}.msg" value="${esc(c.msg || '')}" placeholder="Es. Ferie estive, ci vediamo il 21 agosto!"></label></div>`).join('') || '<p class="hint">Nessuna chiusura programmata.</p>'}
   <button class="bt" id="addCh">+ Aggiungi chiusura</button></div>`;
  leggi($('vista'));
  $('vista').querySelectorAll('[data-del]').forEach(b => b.onclick = () => { D.chiusure.splice(+b.dataset.del, 1); segna(); render(); });
  $('addCh').onclick = () => { const o = iso(new Date()); D.chiusure.push({ da: o, a: o, msg: '' }); segna(); render(); };
}

/* ---------- STAFF ---------- */
function vStaff() {
  $('vista').innerHTML = D.staff.map((s, i) => `<div class="card"><div class="li" style="border:0;padding:0 0 10px">${avatar(s)}<div class="t"><input data-k="staff.${i}.nome" value="${esc(s.nome)}" style="font-weight:700"></div><label class="bt sm" style="cursor:pointer">Foto<input type="file" accept="image/*" data-foto="${i}" hidden></label>${s.foto ? `<button class="bt sm" data-nofoto="${i}">Togli foto</button>` : ''}<button class="bt sm no" data-del="${i}">Elimina</button></div>
    <p class="hint" style="margin:0 0 6px">Servizi che esegue (nessuno selezionato = tutti)</p>
    <div class="svl">${D.categorie.map(c => { const l = D.servizi.filter(x => x.cat === c.id); return l.length ? `<b style="display:block;margin-top:6px">${esc(c.nome)}</b>` + l.map(x => `<label><input type="checkbox" data-sv="${i}|${x.id}" ${(s.servizi || []).includes(x.id) ? 'checked' : ''}>${esc(x.nome)}</label>`).join('') : ''; }).join('')}</div></div>`).join('') +
   '<button class="bt" id="addSt">+ Nuovo operatore</button><p class="hint" style="margin-top:10px">Le foto delle persone vanno pubblicate solo con il loro consenso.</p>';
  leggi($('vista'));
  const V = $('vista');
  V.querySelectorAll('[data-sv]').forEach(el => el.onchange = () => { const [i, id] = el.dataset.sv.split('|'); const s = D.staff[+i]; s.servizi = s.servizi || []; if (el.checked) s.servizi.push(id); else s.servizi = s.servizi.filter(x => x !== id); segna(); });
  V.querySelectorAll('[data-foto]').forEach(el => el.onchange = async () => { const f = el.files[0]; if (!f) return; D.staff[+el.dataset.foto].foto = await riduci(f, 240, PESO.staff); segna(); render(); });
  V.querySelectorAll('[data-nofoto]').forEach(el => el.onclick = () => { D.staff[+el.dataset.nofoto].foto = ''; segna(); render(); });
  V.querySelectorAll('[data-del]').forEach(el => el.onclick = async () => { const s = D.staff[+el.dataset.del]; if (!await conferma('Eliminare ' + s.nome + '?', 'Gli appuntamenti già fissati restano in agenda.', 'Elimina')) return; D.staff.splice(+el.dataset.del, 1); segna(); render(); });
  $('addSt').onclick = () => { D.staff.push({ id: nid('s'), nome: 'Nuovo operatore', foto: '', servizi: [] }); segna(); render(); };
}
/* riduce una foto e la salva dentro le impostazioni (niente servizi esterni), entro un peso massimo (in caratteri del testo salvato):
   prima abbassa la qualità, poi, se non basta, la misura. Le immagini con parti trasparenti (es. un logo PNG) restano trasparenti
   (WebP, oppure PNG dove il browser non sa creare WebP), invece di diventare nere col JPEG. */
const PESO = { copertina: 100 * 1024, foto: 200 * 1024, mini: 30 * 1024, logo: 30 * 1024, staff: 30 * 1024 };
const caricaImmagine = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = r.result; }; r.onerror = ko; r.readAsDataURL(blob); });
function haTrasparenza(x, w, h) {
  const d = x.getImageData(0, 0, w, h).data, passo = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4;
  for (let i = 3; i < d.length; i += passo) if (d[i] < 250) return true;
  return false;
}
async function riduci(file, lato, maxCar = PESO.foto) {
  const im = await caricaImmagine(file);
  let l = lato, out = '', trasp = null;
  for (let giro = 0; giro < 8; giro++) {
    const sc = Math.min(1, l / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.width * sc)); c.height = Math.max(1, Math.round(im.height * sc));
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height);
    if (trasp === null) trasp = file.type !== 'image/jpeg' && haTrasparenza(x, c.width, c.height);
    if (trasp) {
      for (const q of [0.9, 0.8, 0.7]) { out = c.toDataURL('image/webp', q); if (!out.startsWith('data:image/webp')) break; if (out.length <= maxCar) return out; }
      if (!out.startsWith('data:image/webp')) { out = c.toDataURL('image/png'); if (out.length <= maxCar) return out; }
    } else {
      for (const q of [0.8, 0.72, 0.64, 0.56]) { out = c.toDataURL('image/jpeg', q); if (out.length <= maxCar) return out; }
    }
    l = Math.round(l * 0.85);
  }
  return out;
}

/* copertina salvata prima di questa versione (può pesare centinaia di KB): un tasto la alleggerisce una volta sola.
   Prima scarica sul dispositivo una copia dell'originale, poi salva solo il campo "cover" (le altre impostazioni non si toccano). */
const coperturaPesante = () => (!sporco && C.cover && C.cover.length > PESO.copertina * 1.3)
  ? `<div class="li" style="background:#fff7e0;border-radius:12px;padding:10px"><div class="t"><b>La foto di copertina pesa ${Math.round(C.cover.length / 1024)} KB</b><small>Rallenta l'apertura dell'app e del gestionale. Prima scarichiamo sul tuo dispositivo una copia dell'originale.</small></div><button class="bt sm pri" id="alleggerisci">Alleggerisci</button></div>`
  : '';
async function alleggerisciCopertina() {
  if (sporco) { toast('Prima salva o annulla le modifiche in corso.'); return; }
  const orig = C.cover; if (!orig) return;
  try {
    const a = document.createElement('a'); a.href = orig; a.download = 'copertina-originale-' + iso(new Date()) + (orig.startsWith('data:image/png') ? '.png' : '.jpg');
    document.body.appendChild(a); a.click(); a.remove();
    const nuova = await riduci(await (await fetch(orig)).blob(), 1200, PESO.copertina);
    if (!(nuova.length < orig.length)) { toast('La copertina è già leggera.'); return; }
    await setDoc(SAL, { cover: nuova, agg: Date.now() }, { merge: true });
    C.cover = nuova; if (D) D.cover = nuova;
    toast('Copertina alleggerita: da ' + Math.round(orig.length / 1024) + ' a ' + Math.round(nuova.length / 1024) + ' KB'); render();
  } catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato.' : 'Non riuscito. Riprova.'); }
}

/* ---------- NEGOZIO ---------- */
function vNegozio() {
  const img = (k, t, lato, peso) => `<div class="li"><span class="av" style="width:64px;height:64px;border-radius:14px">${D[k] ? `<img src="${esc(D[k])}" alt="">` : ''}</span><div class="t"><b>${t}</b><small>${D[k] ? 'Caricata' : 'Nessuna immagine'}</small></div><label class="bt sm" style="cursor:pointer">Carica<input type="file" accept="image/*" data-img="${k}" data-lato="${lato}" data-peso="${peso}" hidden></label>${D[k] ? `<button class="bt sm" data-noimg="${k}">Togli</button>` : ''}</div>`;
  $('vista').innerHTML = `<div class="card"><h3>Dati del negozio</h3><div class="grid2"><label>Nome<input data-k="nome" value="${esc(D.nome)}"></label><label>Sottotitolo<input data-k="sottotitolo" value="${esc(D.sottotitolo || '')}"></label></div>
    <label style="margin-top:10px">Descrizione<textarea data-k="descrizione">${esc(D.descrizione || '')}</textarea></label>
    <label style="margin-top:10px">Indirizzo<input data-k="indirizzo" value="${esc(D.indirizzo || '')}" placeholder="Via, numero, CAP, città"></label>
    <div class="grid3" style="margin-top:10px"><label>Ragione sociale<input data-k="ragioneSociale" value="${esc(D.ragioneSociale || '')}" placeholder="Es. Salone di Mario Rossi"></label><label>Partita IVA<input data-k="piva" value="${esc(D.piva || '')}"></label><label>Email del salone<input data-k="email" type="email" value="${esc(D.email || '')}"></label></div>
    <div class="grid3" style="margin-top:10px"><label>Telefono<input data-k="telefono" value="${esc(D.telefono || '')}"></label><label>WhatsApp<input data-k="whatsapp" value="${esc(D.whatsapp || '')}" placeholder="+39…"></label><label>Instagram<input data-k="instagram" value="${esc(D.instagram || '')}" placeholder="@nomeprofilo"></label></div></div>
   <div class="card"><h3>Immagini</h3>${img('logo', 'Logo', 300, PESO.logo)}${img('cover', 'Foto di copertina', 1200, PESO.copertina)}${coperturaPesante()}</div>
   <div class="card"><h3>Testi legali</h3><p class="hint">Mostrati ai clienti nel profilo. Le parole tra {{ }} si riempiono da sole con i dati qui sopra e con le regole di prenotazione: {{nome}} {{ragione}} {{piva}} {{indirizzo}} {{email}} {{telefono}} {{annullo}} {{anticipo}} {{giorniMax}} {{maxAttive}} {{maxServizi}}; dati di chi fornisce l'app: {{svil_nome}} {{svil_piva}} {{svil_sede}} {{svil_email}} {{svil_servizio}}. Nella privacy il titolare del trattamento è il salone: compila ragione sociale, Partita IVA, indirizzo ed email qui sopra. Le righe che iniziano con ## diventano titoli.</p>
    <label>Informativa privacy<textarea data-k="privacy" style="min-height:260px">${esc(D.privacy || window.APP_SEED.privacy)}</textarea></label><button class="bt sm" data-std="privacy" style="margin-top:6px">Ripristina il testo standard</button>
    <label style="margin-top:14px">Termini e condizioni<textarea data-k="termini" style="min-height:260px">${esc(D.termini || window.APP_SEED.termini)}</textarea></label><button class="bt sm" data-std="termini" style="margin-top:6px">Ripristina il testo standard</button></div>`;
  leggi($('vista'));
  $('vista').querySelectorAll('[data-img]').forEach(el => el.onchange = async () => { const f = el.files[0]; if (!f) return; D[el.dataset.img] = await riduci(f, +el.dataset.lato, +el.dataset.peso); segna(); render(); });
  if ($('alleggerisci')) $('alleggerisci').onclick = alleggerisciCopertina;
  $('vista').querySelectorAll('[data-std]').forEach(b => b.onclick = () => { D[b.dataset.std] = window.APP_SEED[b.dataset.std]; segna(); render(); });
  $('vista').querySelectorAll('[data-noimg]').forEach(el => el.onclick = () => { D[el.dataset.noimg] = ''; segna(); render(); });
}

/* ---------- REGOLE ---------- */
function vRegole() {
  const R = D.regole; R.ritardoGiorni = R.ritardoGiorni || 45;
  const n = (k, t, h, min, max) => `<label>${t}<input type="number" data-k="regole.${k}" data-n min="${min}" max="${max}" value="${R[k]}"><small style="display:block;margin-top:4px">${h}</small></label>`;
  /* tempi in minuti, ore o giorni: si salva sempre in minuti */
  const U = [[1440, 'giorni'], [60, 'ore'], [1, 'minuti']], un = m => (U.find(([u]) => m && m % u === 0) || U[2])[0];
  const t = (k, tit, h) => `<label>${tit}<span class="tempo"><input type="number" min="0" data-tv="${k}" value="${(R[k] || 0) / un(R[k] || 0)}"><select data-tu="${k}">${U.map(([u, x]) => `<option value="${u}" ${u === un(R[k] || 0) ? 'selected' : ''}>${x}</option>`).join('')}</select><span>prima</span></span><small style="display:block;margin-top:4px">${h}</small></label>`;
  $('vista').innerHTML = `<div class="card"><div class="grid2">
   ${n('giorniMax', 'Giorni massimi di anticipo', 'Fino a quanti giorni avanti si può prenotare (max 180).', 1, 180)}
   ${n('maxServizi', 'Servizi massimi per prenotazione', 'Quanti servizi può scegliere il cliente insieme.', 1, 10)}
   ${n('passo', 'Un orario ogni (minuti)', 'Distanza tra gli orari proposti ai clienti.', 5, 120)}
   ${t('annulloMin', 'La cliente può annullare dall’app fino a', 'Es. 2 giorni: un appuntamento di venerdì si annulla entro mercoledì alla stessa ora.')}
   ${t('anticipoMin', 'Si può prenotare fino a', 'Es. 1 ora: per le 9:00 si prenota entro le 8:00.')}
   ${n('maxAttive', 'Prenotazioni attive per cliente', 'Quante prenotazioni future può avere insieme.', 1, 20)}
   ${n('ritardoGiorni', 'Clienti “da richiamare” dopo (giorni)', 'Usato nella sezione Clienti.', 7, 365)}
   </div><label class="chk" style="margin-top:14px"><input type="checkbox" data-k="regole.tempiDinamici" ${R.tempiDinamici ? 'checked' : ''}>Tempi dinamici: la durata è la somma dei servizi scelti</label></div>`;
  leggi($('vista'));
  $('vista').querySelectorAll('[data-tv],[data-tu]').forEach(el => el.oninput = el.onchange = () => {
    const k = el.dataset.tv || el.dataset.tu, v = Math.max(0, Math.round(+$('vista').querySelector(`[data-tv="${k}"]`).value || 0)), u = +$('vista').querySelector(`[data-tu="${k}"]`).value;
    R[k] = v * u; segna();
  });
}
window.riempiIcone(document.getElementById('nav'));

/* ---------- GALLERIA: album di foto dei lavori, salvate nel database (miniatura + foto grande separata) ---------- */
let albumSel = null;
const albumDi = () => (C.album || []);
function vGalleria() {
  const A = albumDi();
  if (!albumSel || !A.some(a => a.id === albumSel)) albumSel = A[0] ? A[0].id : null;
  const foto = GA.filter(f => f.album === albumSel).sort((a, b) => (a.ordine || 0) - (b.ordine || 0));
  $('vista').innerHTML = `<p class="hint">Le foto compaiono ai clienti in “Informazioni negozio”. Vengono rimpicciolite automaticamente. Pubblica foto di persone solo con il loro consenso.</p>
   <div class="optabs gal">${A.map(a => `<button data-al="${esc(a.id)}" aria-pressed="${a.id === albumSel}">${esc(a.nome)} <small>${GA.filter(f => f.album === a.id).length}</small></button>`).join('')}<button id="alNuovo">+ Nuovo album</button></div>
   ${albumSel ? `<div class="bar"><b style="flex:1;font:400 1.4rem 'Fraunces',serif;color:var(--head)">${esc((A.find(a => a.id === albumSel) || {}).nome || '')}</b><button class="bt sm" id="alRin">✎ Rinomina</button><button class="bt sm no" id="alDel">Elimina album</button>
     <label class="bt pri" style="cursor:pointer">+ Aggiungi foto<input type="file" id="gFile" accept="image/*" multiple hidden></label></div>
     <p class="hint" id="gStato"></p>
     <div class="ggrid">${foto.map((f, i) => `<div class="gfoto"><img src="${f.mini}" alt="" loading="lazy"><div class="gaz"><button class="ib" data-gsu="${i}" title="Sposta prima" ${i ? '' : 'disabled'}>←</button><label class="ib" title="Sostituisci foto" style="cursor:pointer">🖼<input type="file" accept="image/*" data-gsost="${esc(f.id)}" hidden></label><button class="ib no" data-gdel="${esc(f.id)}" title="Elimina">🗑</button><button class="ib" data-ggiu="${i}" title="Sposta dopo" ${i < foto.length - 1 ? '' : 'disabled'}>→</button></div></div>`).join('') || '<p class="hint">Nessuna foto in questo album: tocca “Aggiungi foto”.</p>'}</div>`
   : '<div class="card"><p class="hint" style="margin:0">Crea il primo album con “+ Nuovo album”, per esempio “Tagli uomo” o “Nail art”.</p></div>'}`;
  const salvaAlbum = async l => { try { await setDoc(SAL, { album: l }, { merge: true }); C.album = l; if (D) D.album = cp(l); render(); } catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato: controlla le regole di Firebase.' : 'Non riuscito.'); } };
  const chiediNome = (t, v) => new Promise(r => { finestra(`<h3>${t}</h3><label>Nome dell’album<input id="alN" maxlength="40" value="${esc(v || '')}"></label><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="bt" id="alX">Annulla</button><button class="bt pri" id="alOk">Salva</button></div>`); $('alN').focus(); $('alX').onclick = () => { chiudi(); r(null); }; $('alOk').onclick = () => { const n = $('alN').value.trim(); if (!n) return; chiudi(); r(n); }; });
  $('vista').querySelectorAll('[data-al]').forEach(b => b.onclick = () => { albumSel = b.dataset.al; render(); });
  $('alNuovo').onclick = async () => { const n = await chiediNome('Nuovo album'); if (!n) return; const id = nid('al'); albumSel = id; salvaAlbum(albumDi().concat({ id, nome: n })); };
  if (!albumSel) return;
  $('alRin').onclick = async () => { const a = albumDi().find(x => x.id === albumSel), n = await chiediNome('Rinomina album', a.nome); if (!n) return; salvaAlbum(albumDi().map(x => x.id === albumSel ? { id: x.id, nome: n } : x)); };
  $('alDel').onclick = async () => {
    if (!await conferma('Eliminare l’album?', foto.length ? 'Verranno eliminate anche le ' + foto.length + ' foto che contiene.' : '', 'Elimina')) return;
    try { for (let i = 0; i < foto.length; i += 200) { const w = writeBatch(db); foto.slice(i, i + 200).forEach(f => { w.delete(doc(colG, f.id)); w.delete(doc(colGF, f.id)); }); await w.commit(); } } catch (e) { toast('Non riuscito.'); return; }
    const l = albumDi().filter(x => x.id !== albumSel); albumSel = null; salvaAlbum(l);
  };
  const carica = async (file, id, ordine) => {
    const [mini, img] = await Promise.all([riduci(file, 420, PESO.mini), riduci(file, 1400, PESO.foto)]);
    const w = writeBatch(db); w.set(doc(colG, id), { id, album: albumSel, mini, ordine, creata: Date.now() }, { merge: true }); w.set(doc(colGF, id), { img }); await w.commit();
  };
  $('gFile').onchange = async e => {
    const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
    let ord = foto.length ? Math.max(...foto.map(f => f.ordine || 0)) + 1 : 0, ok = 0;
    for (const f of files) { $('gStato').textContent = 'Carico la foto ' + (ok + 1) + ' di ' + files.length + '…'; try { await carica(f, nid('g'), ord++); ok++; } catch (x) { toast(x.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase.' : 'Una foto non è stata caricata.'); } }
    $('gStato').textContent = ''; if (ok) toast(ok === 1 ? 'Foto aggiunta' : ok + ' foto aggiunte');
  };
  $('vista').querySelectorAll('[data-gsost]').forEach(el => el.onchange = async () => { const f = el.files[0]; if (!f) return; const v = GA.find(x => x.id === el.dataset.gsost); try { await carica(f, v.id, v.ordine || 0); toast('Foto sostituita'); } catch (x) { toast('Non riuscito.'); } });
  $('vista').querySelectorAll('[data-gdel]').forEach(b => b.onclick = async () => { if (!await conferma('Eliminare la foto?', '', 'Elimina')) return; try { const w = writeBatch(db); w.delete(doc(colG, b.dataset.gdel)); w.delete(doc(colGF, b.dataset.gdel)); await w.commit(); } catch (e) { toast('Non riuscito.'); } });
  const scambia = async (i, j) => { const a = foto[i], b = foto[j]; if (!a || !b) return; const w = writeBatch(db), oa = a.ordine || i, ob = b.ordine || j; w.update(doc(colG, a.id), { ordine: ob === oa ? j : ob }); w.update(doc(colG, b.id), { ordine: ob === oa ? i : oa }); try { await w.commit(); } catch (e) { toast('Non riuscito.'); } };
  $('vista').querySelectorAll('[data-gsu]').forEach(b => b.onclick = () => scambia(+b.dataset.gsu, +b.dataset.gsu - 1));
  $('vista').querySelectorAll('[data-ggiu]').forEach(b => b.onclick = () => scambia(+b.dataset.ggiu, +b.dataset.ggiu + 1));
}

/* ---------- FIDELITY CARD: conferma presenze per giornata, saldo dei clienti, impostazioni e regolamento ---------- */
let fTab = 'giornata', fGiorno = iso(new Date()), fQ = '';
const fBozza = {};   /* importi e bonus scritti ma non ancora confermati, per appuntamento */
const FIDT = { giornata: 'Conferma giornata', clienti: 'Punti clienti', impostazioni: 'Impostazioni', regolamento: 'Regolamento' };
const fidC = () => Object.assign(cp(window.APP_SEED.fidelity), C.fidelity || {});
const fidD = () => { if (!D.fidelity) D.fidelity = cp(window.APP_SEED.fidelity); return D.fidelity; };
const contaApp = b => b.uid && b.uid !== 'manuale';
const movDi = uid => FM.filter(m => m.uid === uid);
const nomeCl = uid => { const c = CL.find(x => x.uid === uid); return c ? ((c.nome || '') + ' ' + (c.cogn || '')).trim() || c.mail || 'Cliente' : 'Cliente'; };
const saldoDi = uid => window.FID.saldo(movDi(uid), fidC(), iso(new Date()));
const puntiTxt = n => (n > 0 ? '+' : '') + n + (Math.abs(n) === 1 ? ' punto' : ' punti');
function vFidelity() {
  const f = fidC();
  $('vista').innerHTML = `<div class="optabs">${Object.entries(FIDT).map(([k, t]) => `<button data-ft="${k}" aria-pressed="${k === fTab}">${t}</button>`).join('')}</div>
   ${!f.attiva && fTab !== 'impostazioni' ? '<p class="hint" style="color:var(--wait)">La Fidelity Card è disattivata: i clienti non la vedono nell’app. Si attiva da Impostazioni.</p>' : ''}<div id="fCorpo"></div>`;
  $('vista').querySelectorAll('[data-ft]').forEach(b => b.onclick = async () => {
    if (sporco && !await conferma('Modifiche non salvate', 'Vuoi uscire senza salvare?', 'Esci senza salvare', 'Resta')) return;
    sporco = false; D = cp(C); fTab = b.dataset.ft; render();
  });
  ({ giornata: fGiornata, clienti: fClienti, impostazioni: fImpostazioni, regolamento: fRegolamento })[fTab]();
}

/* --- Conferma giornata: con "Servizio eseguito" il cliente prende i punti dello scaglione e i bonus spuntati, e i servizi del pacchetto si scalano --- */
function fGiornata() {
  const f = fidC(), oggiK = iso(new Date());
  const L = attive().filter(b => b.data === fGiorno).sort((a, b) => a.ini - b.ini);
  /* giorni passati (ultimi 60) con appuntamenti di clienti dell'app ancora da confermare */
  const da60 = iso(new Date(Date.now() - 60 * 864e5));
  const giorniAperti = [...new Set(attive().filter(b => b.data <= oggiK && b.data >= da60 && contaApp(b) && !b.presenza).map(b => b.data))].sort().reverse();
  const conf = L.filter(b => b.presenza === 'si'), dati = FM.filter(m => L.some(b => b.id === m.pren)).reduce((a, m) => a + m.punti, 0);
  const sposta = n => { const d = new Date(fGiorno + 'T12:00'); d.setDate(d.getDate() + n); fGiorno = iso(d); render(); };
  $('fCorpo').innerHTML = `<p class="hint">A fine giornata segna i servizi eseguiti e chi non si è presentato: i punti si calcolano dall’importo speso (puoi correggerlo) secondo gli scaglioni, più i bonus che spunti. Solo i clienti registrati nell’app ricevono punti. I servizi compresi in un pacchetto si scalano dal pacchetto con “Servizio eseguito”.</p>
   <div class="bar"><button class="bt sm" id="fPrima">‹</button><input type="date" id="fG" value="${fGiorno}" style="max-width:180px"><button class="bt sm" id="fDopo">›</button><button class="bt sm" id="fOggi">Oggi</button><b style="font:400 1.25rem 'Fraunces',serif;color:var(--head);text-transform:capitalize">${esc(dataLunga(fGiorno))}</b></div>
   ${giorniAperti.length ? `<div class="card" style="padding:12px 14px"><b style="display:block;margin-bottom:6px">Giorni da confermare</b><div class="optabs" style="margin:0;padding:0;flex-wrap:wrap">${giorniAperti.slice(0, 20).map(k => `<button class="sm" data-fg="${k}" aria-pressed="${k === fGiorno}" style="padding:6px 12px">${new Date(k + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })} <small>${attive().filter(b => b.data === k && contaApp(b) && !b.presenza).length}</small></button>`).join('')}</div></div>` : ''}
   <div class="stat"><div><b>${L.length}</b><span>appuntamenti</span></div><div><b>${conf.length}</b><span>servizi eseguiti</span></div><div><b>${L.filter(b => b.presenza === 'no').length}</b><span>non presentati</span></div><div><b>${dati}</b><span>punti assegnati</span></div></div>
   ${L.length ? L.map(fRiga).join('') : '<div class="card"><p class="hint" style="margin:0">Nessun appuntamento in questo giorno.</p></div>'}`;
  $('fPrima').onclick = () => sposta(-1); $('fDopo').onclick = () => sposta(1); $('fOggi').onclick = () => { fGiorno = oggiK; render(); };
  $('fG').onchange = e => { if (e.target.value) { fGiorno = e.target.value; render(); } };
  $('fCorpo').querySelectorAll('[data-fg]').forEach(b => b.onclick = () => { fGiorno = b.dataset.fg; render(); });
  $('fCorpo').querySelectorAll('[data-fimp]').forEach(el => el.oninput = () => {
    const id = el.dataset.fimp, v = parseFloat(String(el.value).replace(',', '.')), z = fBozza[id] = fBozza[id] || {}; z.importo = el.value; z.impMan = true;
    $('fp_' + id).textContent = puntiTxt(window.FID.puntiPer(isNaN(v) ? 0 : v, f));
  });
  $('fCorpo').querySelectorAll('[data-fbon]').forEach(el => el.onchange = () => { const [id, bid] = el.dataset.fbon.split('|'); const z = fBozza[id] = fBozza[id] || {}; z.bonus = z.bonus || {}; z.bonus[bid] = el.checked; });
  /* servizio dal pacchetto sì/no: l'importo per i punti si ricalcola (se non l'hai scritto tu) */
  $('fCorpo').querySelectorAll('[data-fpac]').forEach(el => el.onchange = () => {
    const [id, serv] = el.dataset.fpac.split('|'), b = P.find(x => x.id === id), z = fBozza[id] = fBozza[id] || {}; if (!b) return;
    z.pac = z.pac || {}; z.pac[serv] = el.checked;
    if (!z.impMan) z.importo = String(importoPren(b, usaDefault(b, coperturaPren(b), z)));
    render();
  });
  $('fCorpo').querySelectorAll('[data-fsi]').forEach(b => b.onclick = () => segnaPresenza(b.dataset.fsi, 'si'));
  $('fCorpo').querySelectorAll('[data-fno]').forEach(b => b.onclick = () => segnaPresenza(b.dataset.fno, 'no'));
  $('fCorpo').querySelectorAll('[data-freset]').forEach(b => b.onclick = () => segnaPresenza(b.dataset.freset, ''));
  $('fCorpo').querySelectorAll('[data-fcl]').forEach(b => b.onclick = () => schedaPunti(b.dataset.fcl));
}
/* importo proposto: quello scritto, quello già confermato, oppure i servizi (quelli del pacchetto valgono la quota o zero) */
function importoProposto(b, z, cop) {
  if (z.importo !== undefined) return z.importo;
  if (b.importo !== undefined && b.presenza === 'si') return b.importo;
  return cop.length ? importoPren(b, usaDefault(b, cop, z)) : (b.importo !== undefined ? b.importo : prezzoNum(b.prezzo));
}
function fRiga(b) {
  const f = fidC(), app = contaApp(b), z = fBozza[b.id] || {}, cop = coperturaPren(b), usa = usaDefault(b, cop, z);
  const imp = importoProposto(b, z, cop);
  const impN = parseFloat(String(imp).replace(',', '.')) || 0;
  const mv = FM.filter(m => m.pren === b.id), bonusDati = mv.filter(m => m.tipo === 'bonus');
  const st = b.presenza === 'si' ? `<span class="fst si">✓ Servizio eseguito${app ? ' · ' + puntiTxt(mv.reduce((a, m) => a + m.punti, 0)) : ''}</span>` : b.presenza === 'no' ? '<span class="fst no">✗ Non presentato</span>' : '<span class="fst">Da confermare</span>';
  const bon = (f.bonus || []).map(x => {
    const preso = bonusDati.some(m => m.bonus === x.id), spunt = z.bonus && z.bonus[x.id] !== undefined ? z.bonus[x.id] : preso;
    const pieno = x.maxMese && window.FID.usiMese(FM, b.uid, x.id, b.data, 'b_' + b.id + '_' + x.id) >= x.maxMese;
    return `<label class="fbon${pieno && !preso ? ' off' : ''}"><input type="checkbox" data-fbon="${b.id}|${esc(x.id)}" ${spunt ? 'checked' : ''} ${pieno && !preso ? 'disabled' : ''}>${esc(x.nome)} <b>+${x.punti}</b>${pieno && !preso ? ' <small>già dato questo mese</small>' : ''}</label>`;
  }).join('');
  const pac = cop.map(c => `<label class="fbon${c.ok ? '' : ' off'}"><input type="checkbox" data-fpac="${b.id}|${esc(c.serv)}" ${c.ok && usa.includes(c) ? 'checked' : ''} ${c.ok ? '' : 'disabled'}>📦 ${esc(c.nome)} dal pacchetto “${esc(c.pk ? c.pk.titolo : '')}” ${c.ok ? `<small>${c.usato ? 'già scalato' : 'ancora disponibili: ' + c.resta}${c.pk.punti ? '' : ' · senza punti'}</small>` : `<small>${esc(c.motivo)}: si paga a prezzo normale</small>`}</label>`).join('');
  return `<div class="card friga${b.presenza ? ' ' + (b.presenza === 'si' ? 'ok' : 'ko') : ''}">
    <div class="fte">${avatar({ nome: b.nome + ' ' + (b.cogn || ''), foto: (CL.find(c => c.uid === b.uid) || {}).foto })}<div style="flex:1;min-width:0"><b>${esc(b.nome)} ${esc(b.cogn || '')}</b>${app ? ` <button class="lnk" data-fcl="${esc(b.uid)}">${saldoDi(b.uid).saldo} punti</button>` : ' <span class="tag">non registrato</span>'}<small>${hm(b.ini)} · ${esc(b.staffNome || '')} · ${esc(b.servizi.map(x => x.nome).join(', '))}</small></div>${st}</div>
    ${pac ? `<div class="fbons kpren">${pac}</div>` : ''}
    ${app ? `<div class="fimp"><label>Speso €<input inputmode="decimal" data-fimp="${b.id}" value="${esc(imp)}"></label><span class="fpt" id="fp_${b.id}">${puntiTxt(window.FID.puntiPer(impN, f))}</span>${usa.length ? `<small class="hint" style="margin:0 0 10px">i servizi del pacchetto contano ${usa.some(c => c.pk.punti) ? 'la quota del pacchetto' : 'zero'}</small>` : ''}</div>${bon ? `<div class="fbons">${bon}</div>` : ''}` : '<p class="hint" style="margin:8px 0 0">Non ha l’app: puoi segnare il servizio, ma non riceve punti.</p>'}
    <div class="faz">${b.presenza ? `<button class="bt sm" data-freset="${b.id}">↺ Da confermare</button>` : ''}${b.data > iso(new Date()) ? '<span class="hint" style="margin:0">Si può segnare dal giorno dell’appuntamento.</span>' : `<button class="bt sm no" data-fno="${b.id}" ${b.presenza === 'no' ? 'disabled' : ''}>✗ Non presentato</button><button class="bt sm pri" data-fsi="${b.id}">${b.presenza === 'si' ? 'Aggiorna' : '✓ Servizio eseguito'}</button>`}</div></div>`;
}
async function segnaPresenza(id, val) {
  const b = P.find(x => x.id === id); if (!b) return;
  /* un appuntamento futuro non si può segnare come eseguito o non presentato (i punti avrebbero una data futura) */
  if (val && b.data > iso(new Date())) { toast('Si può segnare dal giorno dell’appuntamento.'); return; }
  if (!PL.some(x => x.id === id) && !await aggiornatoDaServer(b)) return;
  const f = fidC(), z = fBozza[id] || {}, w = writeBatch(db), mv = FM.filter(m => m.pren === id), ora = Date.now(); let modP = null;
  /* pacchetti: con "Servizio eseguito" si scalano i servizi scelti; con "Non presentato" o "Da confermare" tornano disponibili */
  const cop = coperturaPren(b), usa = val === 'si' ? usaDefault(b, cop, z) : [], persi = val === 'si' ? cop.filter(c => c.collegato && !c.ok) : [];
  const toccati = new Set(PK.filter(pk => (pk.usi || []).some(u => u.pren === id)).map(pk => pk.id)); usa.forEach(c => toccati.add(c.pk.id));
  toccati.forEach(pid => {
    const pk = PK.find(x => x.id === pid); if (!pk) return;
    const usi = (pk.usi || []).filter(u => u.pren !== id).concat(usa.filter(c => c.pk.id === pid).map(c => ({ pren: id, serv: c.serv, data: b.data })));
    const dopo = Object.assign({}, pk, { usi }), mod = { usi, agg: ora };
    if (pk.stato === 'attivo' && PAC.finito(dopo)) { mod.stato = 'esaurito'; mod.finitoIl = ora; contoPac(w, pk, -1); }
    else if (pk.stato === 'esaurito' && !PAC.finito(dopo)) { mod.stato = 'attivo'; mod.finitoIl = deleteField(); contoPac(w, pk, +1); }
    w.update(doc(colK, pid), mod);
  });
  if (!val) { modP = x => { delete x.presenza; delete x.confermataIl; }; w.update(doc(colP, id), { presenza: deleteField(), confermataIl: deleteField(), agg: ora }); mv.forEach(m => w.set(doc(colF, m.id), { annullato: true, punti: 0, agg: Date.now() }, { merge: true })); }
  else if (val === 'no') { modP = x => Object.assign(x, { presenza: 'no', confermataIl: ora }); w.update(doc(colP, id), { presenza: 'no', confermataIl: ora, agg: ora }); mv.forEach(m => w.set(doc(colF, m.id), { annullato: true, punti: 0, agg: Date.now() }, { merge: true })); }
  else {
    const raw = z.importo !== undefined ? z.importo : (b.importo !== undefined && b.presenza === 'si' ? b.importo : cop.length ? importoPren(b, usa) : (b.importo !== undefined ? b.importo : prezzoNum(b.prezzo)));
    const imp = Math.max(0, parseFloat(String(raw).replace(',', '.')) || 0);
    modP = x => Object.assign(x, { presenza: 'si', confermataIl: ora, importo: imp }); w.update(doc(colP, id), { presenza: 'si', confermataIl: ora, importo: imp, agg: ora });
    if (contaApp(b)) {
      const p = window.FID.puntiPer(imp, f), vid = 'v_' + id;
      if (p > 0) w.set(doc(colF, vid), { agg: Date.now(), aggS: serverTimestamp(), id: vid, uid: b.uid, data: b.data, ts: ora, tipo: 'visita', punti: p, importo: imp, pren: id, nota: b.servizi.map(x => x.nome).join(', ') });
      else if (mv.some(m => m.id === vid)) w.set(doc(colF, vid), { annullato: true, punti: 0, agg: Date.now() }, { merge: true });
      (f.bonus || []).forEach(x => {
        const bid = 'b_' + id + '_' + x.id, gia = mv.some(m => m.id === bid), vuole = z.bonus && z.bonus[x.id] !== undefined ? z.bonus[x.id] : gia;
        if (vuole && !gia) w.set(doc(colF, bid), { agg: Date.now(), aggS: serverTimestamp(), id: bid, uid: b.uid, data: b.data, ts: ora, tipo: 'bonus', bonus: x.id, punti: x.punti, pren: id, nota: x.nome });
        if (!vuole && gia) w.set(doc(colF, bid), { annullato: true, punti: 0, agg: Date.now() }, { merge: true });
      });
    }
  }
  try {
    await w.commit(); storicoAggiorna(id, x => { if (!x) return null; modP(x); return x; }); delete fBozza[id]; if (val === 'si' && contaApp(b)) avvisaNotifiche();
    toast(val === 'si' ? 'Servizio eseguito' + (usa.length ? ' · scalato dal pacchetto' : '') + (persi.length ? ' · ' + persi.map(c => c.nome).join(', ') + ' si paga a prezzo normale (' + persi[0].motivo + ')' : '') : val === 'no' ? 'Segnato come non presentato' : 'Tornato da confermare');
  }
  catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase (sezioni punti e pacchetti).' : 'Non riuscito (' + (e.code || e.message) + ').'); }
}

/* --- Punti clienti: saldo di ognuno, premi, bonus e correzioni --- */
let fMostra = 60;
function fClienti() {
  const q = fQ.toLowerCase();
  let L = CL.map(c => ({ uid: c.uid, foto: c.foto, nome: nomeCl(c.uid), tel: c.tel || '', mail: c.mail || '', s: saldoDi(c.uid) }));
  if (q) L = L.filter(x => (x.nome + ' ' + x.mail + ' ' + x.tel).toLowerCase().includes(q));
  L.sort((a, b) => b.s.saldo - a.s.saldo || a.nome.localeCompare(b.nome, 'it'));
  const tot = L.reduce((a, x) => a + x.s.saldo, 0);
  $('fCorpo').innerHTML = `<div class="bar"><input id="fQ" type="search" placeholder="Cerca cliente" value="${esc(fQ)}" style="max-width:320px"><span class="hint" style="margin:0">${L.length} clienti con l’app · ${tot} punti attivi in totale</span></div>
   <div class="card">${L.slice(0, fMostra).map(x => `<div class="li" data-fcl="${esc(x.uid)}" style="cursor:pointer">${avatar(x)}<div class="t"><b>${esc(x.nome)}</b><small>${x.s.scadenza.punti ? x.s.scadenza.punti + ' punti scadono il ' + new Date(x.s.scadenza.data + 'T12:00').toLocaleDateString('it-IT') : esc(x.tel || x.mail)}</small></div><b class="fsal">${x.s.saldo}<small> punti</small></b></div>`).join('') || '<p class="hint" style="margin:0">Nessun cliente registrato nell’app.</p>'}
   ${L.length > fMostra ? `<button class="bt" id="fAltri" style="margin-top:10px">Mostra altri</button>` : ''}</div>`;
  $('fQ').oninput = e => { fQ = e.target.value; const pos = e.target.selectionStart; render(); $('fQ').focus(); $('fQ').setSelectionRange(pos, pos); };
  if ($('fAltri')) $('fAltri').onclick = () => { fMostra += 60; render(); };
  $('fCorpo').querySelectorAll('[data-fcl]').forEach(r => r.onclick = () => schedaPunti(r.dataset.fcl));
}
const TIPI = { visita: 'Visita', bonus: 'Bonus', premio: 'Premio', rettifica: 'Correzione' };
function schedaPunti(uid) {
  const f = fidC(), s = saldoDi(uid), oggiK = iso(new Date()), M = movDi(uid).sort((a, b) => (b.data + (b.ts || 0)).localeCompare(a.data + (a.ts || 0)));
  const premi = (f.premi || []).slice().sort((a, b) => a.punti - b.punti), prossimo = premi.find(p => p.punti > s.saldo);
  finestra(`<h3>${esc(nomeCl(uid))}</h3>
    <div class="stat" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div><b>${s.saldo}</b><span>punti attivi</span></div><div><b>${prossimo ? prossimo.punti - s.saldo : '—'}</b><span>${prossimo ? 'mancano per: ' + esc(prossimo.nome) : 'tutti i premi raggiungibili'}</span></div></div>
    ${s.scadenza.punti ? `<p class="hint">${s.scadenza.punti} punti scadono il ${new Date(s.scadenza.data + 'T12:00').toLocaleDateString('it-IT')}.</p>` : ''}
    <b style="display:block;margin:6px 0">Riscatta un premio</b><div class="fpremi">${premi.map(p => `<button class="bt sm${p.punti <= s.saldo ? ' pri' : ''}" data-fpr="${esc(p.id)}" ${p.punti <= s.saldo ? '' : 'disabled'}>${esc(p.nome)} · ${p.punti}</button>`).join('') || '<span class="hint">Nessun premio nel catalogo.</span>'}</div>
    <b style="display:block;margin:12px 0 6px">Aggiungi un bonus</b><div class="fpremi">${(f.bonus || []).map(x => { const pieno = x.maxMese && window.FID.usiMese(FM, uid, x.id, oggiK) >= x.maxMese; return `<button class="bt sm" data-fbx="${esc(x.id)}" ${pieno ? 'disabled title="Già dato questo mese"' : ''}>${esc(x.nome)} +${x.punti}</button>`; }).join('')}<button class="bt sm" id="fRett">± Correggi punti</button></div>
    <b style="display:block;margin:14px 0 4px">Movimenti</b><div style="max-height:260px;overflow:auto">${M.map(m => `<div class="li" style="padding:7px 0"><div class="t"><b style="font-weight:600">${TIPI[m.tipo] || ''}${m.nota ? ': ' + esc(m.nota) : ''}</b><small>${new Date(m.data + 'T12:00').toLocaleDateString('it-IT')}</small></div><b style="color:${m.punti < 0 ? 'var(--wait)' : 'var(--ok)'}">${m.punti > 0 ? '+' : ''}${m.punti}</b><button class="ib no" data-fdel="${esc(m.id)}" title="Elimina">🗑</button></div>`).join('') || '<p class="hint" style="margin:0">Ancora nessun movimento.</p>'}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="bt" id="fChiudi">Chiudi</button></div>`);
  const scrivi = async (m, msg) => { try { const id = nid('f'); await setDoc(doc(colF, id), Object.assign({ id, uid, data: oggiK, ts: Date.now(), agg: Date.now(), aggS: serverTimestamp() }, m)); if (m.punti > 0) avvisaNotifiche(); toast(msg); setTimeout(() => schedaPunti(uid), 300); } catch (e) { toast(e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase (sezione punti).' : 'Non riuscito.'); } };
  $('fChiudi').onclick = chiudi;
  $('modIn').querySelectorAll('[data-fpr]').forEach(b => b.onclick = async () => { const p = premi.find(x => x.id === b.dataset.fpr); if (!await conferma('Consegnare “' + p.nome + '”?', 'Verranno tolti ' + p.punti + ' punti a ' + nomeCl(uid) + '.', 'Consegna premio', 'Annulla')) { schedaPunti(uid); return; } scrivi({ tipo: 'premio', premio: p.id, punti: -p.punti, nota: p.nome }, 'Premio consegnato'); });
  $('modIn').querySelectorAll('[data-fbx]').forEach(b => b.onclick = () => { const x = (f.bonus || []).find(y => y.id === b.dataset.fbx); scrivi({ tipo: 'bonus', bonus: x.id, punti: x.punti, nota: x.nome }, 'Bonus aggiunto'); });
  $('modIn').querySelectorAll('[data-fdel]').forEach(b => b.onclick = async () => { const m = M.find(x => x.id === b.dataset.fdel) || {};
    const testo = m.tipo === 'visita' ? 'Al cliente vengono tolti i ' + m.punti + ' punti di questa visita. L’appuntamento resta segnato come servizio eseguito.' : m.punti < 0 ? 'Al cliente vengono ridati i ' + (-m.punti) + ' punti.' : 'Al cliente vengono tolti i ' + m.punti + ' punti.';
    if (!await conferma('Eliminare il movimento?', testo, 'Elimina', 'Annulla')) { schedaPunti(uid); return; } try { await setDoc(doc(colF, b.dataset.fdel), { annullato: true, punti: 0, agg: Date.now() }, { merge: true }); toast('Eliminato'); } catch (e) { toast('Non riuscito.'); } setTimeout(() => schedaPunti(uid), 300); });
  $('fRett').onclick = () => {
    /* togli o aggiungi con una scelta: sul telefono la tastiera dei numeri spesso non ha il segno meno */
    finestra(`<h3>Correggi i punti di ${esc(nomeCl(uid))}</h3><p class="hint">Ora ha ${s.saldo} ${s.saldo === 1 ? 'punto' : 'punti'}. Per togliere i punti di una visita o di un bonus sbagliato puoi anche usare il cestino 🗑 accanto al movimento.</p>
      <div class="grid2"><label>Cosa vuoi fare<select id="rS"><option value="-1">Togli punti</option><option value="1">Aggiungi punti</option></select></label><label>Quanti punti<input id="rP" type="number" min="1" inputmode="numeric" placeholder="es. 10"></label></div>
      <label style="margin-top:10px">Motivo<input id="rN" maxlength="60" placeholder="es. Errore di conferma"></label>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="bt" id="rX">Annulla</button><button class="bt pri" id="rOk">Salva</button></div>`);
    $('rX').onclick = () => schedaPunti(uid);
    $('rOk').onclick = () => {
      const q = Math.abs(parseInt($('rP').value, 10) || 0), segno = +$('rS').value; if (!q) { toast('Scrivi quanti punti.'); return; }
      if (segno < 0 && q > s.saldo) { toast(s.saldo ? 'Ha solo ' + s.saldo + ' punti: puoi toglierne al massimo ' + s.saldo + '.' : 'Non ha punti da togliere.'); return; }
      scrivi({ tipo: 'rettifica', punti: segno * q, nota: $('rN').value.trim() }, segno < 0 ? 'Punti tolti' : 'Punti aggiunti');
    };
  };
}

/* --- Impostazioni: scaglioni, bonus, premi, validità --- */
function fImpostazioni() {
  const f = fidD(), riga = (k, i, campi) => `<div class="frow">${campi}<button class="ib no" data-fdelr="${k}|${i}" title="Elimina">✕</button></div>`;
  f.scaglioni.sort((a, b) => a.da - b.da);
  $('fCorpo').innerHTML = `<div class="card"><label class="sw"><input type="checkbox" data-k="fidelity.attiva" ${f.attiva ? 'checked' : ''}> Fidelity Card attiva (i clienti la vedono nell’app)</label>
     <div class="grid2" style="margin-top:12px;max-width:640px"><label>Scadenza dei punti<select id="fScTipo"><option value="mesi"${f.scadenzaTipo !== 'anno' ? ' selected' : ''}>Dopo un numero di mesi da quando vengono assegnati</option><option value="anno"${f.scadenzaTipo === 'anno' ? ' selected' : ''}>Tutti insieme: i punti dell’anno valgono fino al mese scelto</option></select></label>
     ${f.scadenzaTipo === 'anno' ? `<label>Valgono fino a<select id="fScMese">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(m => `<option value="${m}"${Number(f.scadenzaMese ?? 3) === m ? ' selected' : ''}>${m === 0 ? '31 dicembre dello stesso anno' : window.FID.fineMeseTxt(m) + ' dell’anno dopo'}</option>`).join('')}</select></label>`
       : `<label>I punti scadono dopo (mesi)<input type="number" min="1" max="60" data-k="fidelity.validitaMesi" data-n value="${f.validitaMesi}"></label>`}</div>
     <p class="hint" style="margin-top:8px">${esc(window.FID.fraseScadenza(f))}. Il regolamento nell’app si aggiorna da solo.</p></div>
   <div class="card"><h3 style="margin:0 0 4px">Punti per appuntamento</h3><p class="hint">Da quale importo speso si prendono quanti punti. Un servizio gratuito (0 €) non dà punti.</p>
     <div class="fhead"><span>Da € in su</span><span>Punti</span><span></span></div>
     ${f.scaglioni.map((s, i) => riga('scaglioni', i, `<input type="number" min="0" step="0.01" data-k="fidelity.scaglioni.${i}.da" data-n value="${s.da}"><input type="number" min="0" data-k="fidelity.scaglioni.${i}.punti" data-n value="${s.punti}">`)).join('')}
     <button class="bt sm" data-fadd="scaglioni">+ Aggiungi scaglione</button></div>
   <div class="card"><h3 style="margin:0 0 4px">Bonus fedeltà</h3><p class="hint">Si spuntano nella conferma della giornata o si aggiungono dalla scheda del cliente. “Max al mese” 0 = senza limite.</p>
     <div class="fhead b"><span>Nome</span><span>Punti</span><span>Max al mese</span><span>Condizione (facoltativa)</span><span></span></div>
     ${f.bonus.map((x, i) => riga('bonus', i, `<input data-k="fidelity.bonus.${i}.nome" value="${esc(x.nome)}" maxlength="60"><input type="number" min="0" data-k="fidelity.bonus.${i}.punti" data-n value="${x.punti}"><input type="number" min="0" data-k="fidelity.bonus.${i}.maxMese" data-n value="${x.maxMese || 0}"><input data-k="fidelity.bonus.${i}.nota" value="${esc(x.nota || '')}" maxlength="80" placeholder="es. dopo il suo primo servizio">`)).join('')}
     <button class="bt sm" data-fadd="bonus">+ Aggiungi bonus</button></div>
   <div class="card"><h3 style="margin:0 0 4px">Catalogo premi</h3><p class="hint">Quando consegni un premio dalla scheda del cliente, i punti vengono tolti.</p>
     <div class="fhead"><span>Punti</span><span>Premio</span><span></span></div>
     ${f.premi.map((p, i) => riga('premi', i, `<input type="number" min="1" data-k="fidelity.premi.${i}.punti" data-n value="${p.punti}"><input data-k="fidelity.premi.${i}.nome" value="${esc(p.nome)}" maxlength="60">`)).join('')}
     <button class="bt sm" data-fadd="premi">+ Aggiungi premio</button></div>`;
  $('fCorpo').querySelectorAll('.frow').forEach(r => r.classList.add(r.querySelectorAll('input').length === 4 ? 'b' : 'x'));
  leggi($('fCorpo'));
  $('fScTipo').onchange = e => { f.scadenzaTipo = e.target.value; if (!(Number(f.scadenzaMese) >= 0)) f.scadenzaMese = 3; if (!(f.validitaMesi >= 1)) f.validitaMesi = 12; segna(); fImpostazioni(); };
  if ($('fScMese')) $('fScMese').onchange = e => { f.scadenzaMese = Number(e.target.value); segna(); fImpostazioni(); };
  $('fCorpo').querySelectorAll('[data-fadd]').forEach(b => b.onclick = () => {
    const k = b.dataset.fadd, l = f[k];
    if (k === 'scaglioni') l.push({ da: (l.length ? l[l.length - 1].da : 0) + 10, punti: (l.length ? l[l.length - 1].punti : 0) + 5 });
    if (k === 'bonus') l.push({ id: nid('b'), nome: 'Nuovo bonus', punti: 5, maxMese: 0, nota: '' });
    if (k === 'premi') l.push({ id: nid('p'), punti: (l.length ? Math.max(...l.map(p => p.punti)) : 0) + 50, nome: 'Nuovo premio' });
    segna(); render();
  });
  $('fCorpo').querySelectorAll('[data-fdelr]').forEach(b => b.onclick = () => { const [k, i] = b.dataset.fdelr.split('|'); f[k].splice(+i, 1); segna(); render(); });
}

/* --- Regolamento: testo libero, le liste si aggiornano da sole --- */
function fRegolamento() {
  const f = fidD(), testo = f.regolamento || window.APP_SEED.regolamentoFid;
  $('fCorpo').innerHTML = `<p class="hint">È il regolamento che i clienti leggono nell’app. Scrivi <b>## </b> all’inizio di una riga per un titolo, <b>- </b> per un punto dell’elenco, <b>*testo*</b> per il corsivo. <b>{{scaglioni}}</b>, <b>{{bonus}}</b> e <b>{{premi}}</b> diventano da soli gli elenchi impostati in Impostazioni; <b>{{scadenzaPunti}}</b> la frase sulla scadenza dei punti (segue la scelta in Impostazioni), <b>{{validita}}</b> solo la durata, <b>{{nome}}</b> il nome del salone.</p>
   <div class="grid2"><div><textarea id="fReg" style="min-height:460px;width:100%">${esc(testo)}</textarea><button class="bt sm" id="fStd" style="margin-top:6px">Ripristina il testo standard</button></div>
   <div class="card legale" id="fAnt" style="max-height:520px;overflow:auto"></div></div>`;
  const ant = () => { $('fAnt').innerHTML = window.FID.html(Object.assign({}, f, { regolamento: $('fReg').value }), D, esc); };
  ant();
  $('fReg').oninput = () => { f.regolamento = $('fReg').value; segna(); ant(); };
  $('fStd').onclick = () => { $('fReg').value = window.APP_SEED.regolamentoFid; f.regolamento = ''; segna(); ant(); };
}

/* ---------- PACCHETTI DI SERVIZI: pacchetti dei clienti, catalogo, promozioni, regolamento ----------
   Il cliente richiede il pacchetto dall'app e lo paga in salone entro 7 giorni; con "Pagato" parte la durata.
   I servizi si scalano con "Servizio eseguito" (Fidelity → Conferma giornata, o dall'appuntamento in agenda). */
let kTab = 'clienti', kFiltro = 'richiesto', kQ = '';
const KTAB = { clienti: 'Pacchetti dei clienti', catalogo: 'Catalogo', promo: 'Promozioni', regolamento: 'Regolamento' };
const pacC = () => Object.assign(cp(window.APP_SEED.pacchetti), C.pacchetti || {});
const pacD = () => { if (!D.pacchetti) D.pacchetti = cp(window.APP_SEED.pacchetti); const k = D.pacchetti; k.catalogo = k.catalogo || []; k.promo = k.promo || []; return k; };
const catDi = id => (pacC().catalogo || []).find(x => x.id === id);
const PAC = window.PAC;
const kStato = pk => { const oggiK = iso(new Date()); if (pk.stato === 'richiesto') return pk.richiesto && PAC.entro(pk) < Date.now() ? 'scaduta' : 'richiesto'; if (pk.stato === 'attivo') return PAC.finito(pk) ? 'esaurito' : PAC.scaduto(pk, oggiK) ? 'scaduto' : 'attivo'; return pk.stato; };
const KSTATI = { richiesto: ['Da pagare', ''], scaduta: ['Non pagato in tempo', 'no'], attivo: ['Attivo', 'si'], esaurito: ['Esaurito', ''], scaduto: ['Scaduto', 'no'], annullato: ['Annullato', 'no'] };
const dataDi = v => iso(new Date(PAC.ms(v)));
/* pacchetti di un cliente: per account dell'app, oppure per telefono se assegnato al banco a chi non ha l'app */
const pacDelCliente = (uid, tel) => PK.filter(pk => (uid && uid !== 'manuale' && pk.uid === uid) || (telN(tel) && pk.uid === 'manuale' && telN(pk.tel) === telN(tel)));
/* prezzo giusto di una richiesta: dal catalogo, con la promozione valida il giorno della richiesta (data del server di Firebase).
   Il prezzo resta bloccato se paga entro 7 giorni; dopo vale il prezzo di oggi. Quello scritto dall'app non conta. */
function prezzoGiusto(pk) {
  const k = catDi(pk.pac); if (!k) return null;
  const g = pk.richiesto && PAC.entro(pk) >= Date.now() ? dataDi(pk.richiesto) : iso(new Date()), p = PAC.prezzo(k, pacC().promo, g);
  return { k, unit: p.prezzo, tot: PAC.tondo(p.prezzo * (pk.qta || 1)), promo: p.promo ? p.promo.nome : '' };
}
/* limite per cliente: pacchetti uguali già attivi + questo */
function limiteSuperato(pk) {
  const k = catDi(pk.pac); if (!k || !(k.maxCliente > 0)) return '';
  const n = PK.filter(x => x.id !== pk.id && x.pac === pk.pac && x.uid === pk.uid && pk.uid !== 'manuale' && kStato(x) === 'attivo').reduce((a, x) => a + (x.qta || 1), 0) + (pk.qta || 1);
  return n > k.maxCliente ? 'Con questo il cliente avrebbe ' + n + ' pacchetti “' + k.nome + '” attivi: il limite è ' + k.maxCliente + '.' : '';
}
/* conto dei pacchetti richiesti + attivi di un cliente (serve alle regole di Firebase per il limite) */
const contoPac = (w, pk, segno) => { if (pk.uid && pk.uid !== 'manuale' && pk.pac) w.set(doc(colKC, pk.uid), { [pk.pac]: increment(segno * (pk.qta || 1)) }, { merge: true }); };
const vociHtml = pk => `<div class="kvoci">${(pk.voci || []).map(v => { const u = PAC.usati(pk, v.serv), pr = PAC.prenotati(pk, v.serv, P); return `<span class="chip"><b>${esc(v.nome)}</b>: restano ${Math.max(0, v.tot - u)} su ${v.tot}${pr ? ' · ' + pr + ' prenotat' + (pr === 1 ? 'o' : 'i') : ''}</span>`; }).join('')}</div>`;
const errK = e => e && e.code === 'permission-denied' ? 'Permesso negato: aggiorna le regole di Firebase (sezione pacchetti).' : 'Non riuscito (' + ((e && (e.code || e.message)) || 'errore') + ').';

function vPacchetti() {
  $('vista').innerHTML = `<div class="optabs">${Object.entries(KTAB).map(([k, t]) => `<button data-kt="${k}" aria-pressed="${k === kTab}">${t}</button>`).join('')}</div><div id="kCorpo"></div>`;
  $('vista').querySelectorAll('[data-kt]').forEach(b => b.onclick = async () => {
    if (sporco && !await conferma('Modifiche non salvate', 'Vuoi uscire senza salvare?', 'Esci senza salvare', 'Resta')) return;
    sporco = false; D = cp(C); kTab = b.dataset.kt; render();
  });
  ({ clienti: kClienti, catalogo: kCatalogo, promo: kPromo, regolamento: kRegolamento })[kTab]();
}

/* --- Pacchetti dei clienti: da pagare, attivi, finiti --- */
function kClienti() {
  $('azioni').innerHTML = '<button class="bt pri" id="kAss">+ Assegna pacchetto</button>';
  $('kAss').onclick = () => assegnaPac();
  const gruppi = { richiesto: ['richiesto'], attivo: ['attivo'], finiti: ['esaurito', 'scaduto', 'annullato', 'scaduta'] };
  const L0 = PK.map(pk => ({ pk, st: kStato(pk) })), conta = g => L0.filter(x => gruppi[g].includes(x.st)).length;
  let L = L0.filter(x => gruppi[kFiltro].includes(x.st));
  if (kQ) { const q = kQ.toLowerCase(), qt = telN(kQ); L = L.filter(x => ((x.pk.nome || '') + ' ' + (x.pk.cogn || '') + ' ' + (x.pk.titolo || '') + ' ' + (x.pk.mail || '')).toLowerCase().includes(q) || (qt && telN(x.pk.tel).includes(qt))); }
  const ordine = { richiesto: (a, b) => PAC.ms(b.pk.richiesto) - PAC.ms(a.pk.richiesto), attivo: (a, b) => (a.pk.scade || '9999').localeCompare(b.pk.scade || '9999') || PAC.ms(b.pk.pagatoIl) - PAC.ms(a.pk.pagatoIl), finiti: (a, b) => (PAC.ms(b.pk.finitoIl || b.pk.annullatoIl || b.pk.agg)) - (PAC.ms(a.pk.finitoIl || a.pk.annullatoIl || a.pk.agg)) };
  L.sort(ordine[kFiltro]);
  $('kCorpo').innerHTML = `${!(pacC().catalogo || []).length ? '<div class="card"><p class="hint" style="margin:0">Non hai ancora pacchetti nel catalogo: creali in <b>Catalogo</b>. I clienti li vedranno nell’app e li potranno richiedere.</p></div>' : ''}
   <div class="bar"><div class="optabs st" style="margin:0">${[['richiesto', 'Da pagare'], ['attivo', 'Attivi'], ['finiti', 'Finiti']].map(([k, t]) => `<button data-kf="${k}" aria-pressed="${k === kFiltro}">${t}<small>${conta(k)}</small></button>`).join('')}</div><input id="kQ" type="search" placeholder="Cerca cliente o pacchetto" value="${esc(kQ)}" style="max-width:300px"></div>
   ${L.length ? L.slice(0, 200).map(x => kRiga(x.pk, x.st)).join('') : `<div class="card"><p class="hint" style="margin:0">${{ richiesto: 'Nessuna richiesta da pagare.', attivo: 'Nessun pacchetto attivo.', finiti: 'Nessun pacchetto finito.' }[kFiltro]}</p></div>`}`;
  $('kCorpo').querySelectorAll('[data-kf]').forEach(b => b.onclick = () => { kFiltro = b.dataset.kf; render(); });
  $('kQ').oninput = e => { kQ = e.target.value; const pos = e.target.selectionStart; render(); $('kQ').focus(); $('kQ').setSelectionRange(pos, pos); };
  $('kCorpo').querySelectorAll('[data-kpag]').forEach(b => b.onclick = () => pagaPac(PK.find(x => x.id === b.dataset.kpag)));
  $('kCorpo').querySelectorAll('[data-kann]').forEach(b => b.onclick = () => annullaPac(PK.find(x => x.id === b.dataset.kann)));
  $('kCorpo').querySelectorAll('[data-ksto]').forEach(b => b.onclick = () => utilizziPac(PK.find(x => x.id === b.dataset.ksto)));
}
function kRiga(pk, st) {
  const [stT, stC] = KSTATI[st] || [st, ''], chi = ((pk.nome || '') + ' ' + (pk.cogn || '')).trim() || pk.mail || 'Cliente', app = pk.uid && pk.uid !== 'manuale';
  let corpo = '';
  if (pk.stato === 'richiesto') {
    const g = prezzoGiusto(pk), oltre = limiteSuperato(pk);
    corpo = `<small class="kinfo">Richiesto${pk.richiesto ? ' il ' + PAC.dataTxt(dataDi(pk.richiesto)) : ''} · ${st === 'scaduta' ? 'non pagato entro ' + PAC.GIORNI_PAGA + ' giorni: si annulla da solo' : 'da pagare entro il ' + PAC.dataTxt(dataDi(PAC.entro(pk)))}</small>
      <div class="kvoci">${(g ? PAC.vociDi(g.k, pk.qta || 1, C.servizi) : pk.voci || []).map(v => `<span class="chip">${esc(v.nome)} ×${v.tot}</span>`).join('')}</div>
      ${g ? `<p class="kprezzo"><b>${PAC.euro(g.tot)}</b>${g.promo ? ` <span class="tag">${esc(g.promo)}</span>` : ''} <small>· ${esc(PAC.durataTxt(g.k.giorni, pk.qta))}</small>${Math.abs((Number(pk.prezzo) || 0) - g.tot) > 0.009 ? `<span class="kwarn">⚠ Nell’app risultava ${PAC.euro(pk.prezzo)}: vale il prezzo del catalogo</span>` : ''}</p>` : '<p class="kwarn">⚠ Questo pacchetto non è più nel catalogo: non si può attivare. Annulla la richiesta.</p>'}
      ${oltre ? `<p class="kwarn">⚠ ${esc(oltre)}</p>` : ''}`;
  } else {
    const pag = pk.pagatoIl ? ' · pagato il ' + PAC.dataTxt(dataDi(pk.pagatoIl)) + (pk.prezzo != null ? ', ' + PAC.euro(pk.prezzo) : '') : '';
    const quando = pk.stato === 'annullato' ? 'Annullato' + (pk.annullatoDa === 'cliente' ? ' dal cliente' : pk.annullatoDa === 'scadenza' ? ': non pagato entro ' + PAC.GIORNI_PAGA + ' giorni' : ' dal salone') + (pk.annullatoIl ? ' il ' + PAC.dataTxt(dataDi(pk.annullatoIl)) : '')
      : pk.scade ? (st === 'scaduto' ? 'Scaduto il ' : 'Valido fino al ') + PAC.dataTxt(pk.scade) : 'Valido fino a esaurimento';
    corpo = (pk.stato === 'annullato' && !pk.pagatoIl ? '' : vociHtml(pk)) + `<small class="kinfo">${quando}${pag}${pk.punti ? ' · con punti Fidelity' : ''}</small>`;
  }
  const az = pk.stato === 'richiesto' ? `<button class="bt sm no" data-kann="${esc(pk.id)}">Annulla richiesta</button><button class="bt sm pri" data-kpag="${esc(pk.id)}" ${prezzoGiusto(pk) ? '' : 'disabled'}>✓ Pagato</button>`
    : (pk.pagatoIl ? `<button class="bt sm" data-ksto="${esc(pk.id)}">Utilizzi</button>` : '') + (st === 'attivo' ? `<button class="bt sm no" data-kann="${esc(pk.id)}">Annulla pacchetto</button>` : '');
  return `<div class="card friga${st === 'attivo' ? ' ok' : ['annullato', 'scaduta', 'scaduto'].includes(st) ? ' ko' : ''}"><div class="fte">${avatar({ nome: chi, foto: (CL.find(c => c.uid === pk.uid) || {}).foto })}<div style="flex:1;min-width:0"><b>${esc(chi)}</b>${app ? '' : ' <span class="tag">senza app</span>'}<small>${esc(pk.titolo || 'Pacchetto')}${pk.qta > 1 ? ' ×' + pk.qta : ''}${pk.tel ? ' · ' + esc(pk.tel) : ''}</small></div><span class="fst ${stC}">${stT}</span></div>${corpo}${az ? `<div class="faz">${az}</div>` : ''}</div>`;
}
async function pagaPac(pk) {
  if (!pk) return; const g = prezzoGiusto(pk); if (!g) return;
  const oggiK = iso(new Date()), gg = (g.k.giorni || 0) * (pk.qta || 1), oltre = limiteSuperato(pk), chi = ((pk.nome || '') + ' ' + (pk.cogn || '')).trim();
  if (!await conferma('Pacchetto pagato?', chi + ' – ' + g.k.nome + (pk.qta > 1 ? ' ×' + pk.qta : '') + ': ' + PAC.euro(g.tot) + (g.promo ? ' (' + g.promo + ')' : '') + '. Da oggi è attivo ' + (gg > 0 ? 'fino al ' + PAC.dataTxt(PAC.piuGiorni(oggiK, gg)) : 'fino a esaurimento') + '.' + (oltre ? ' Attenzione: ' + oltre : ''), 'Sì, pagato', 'Annulla')) return;
  const ora = Date.now(), mod = { stato: 'attivo', pagatoIl: ora, voci: PAC.vociDi(g.k, pk.qta || 1, C.servizi), giorni: gg, punti: !!g.k.punti, prezzo: g.tot, promo: g.promo, titolo: g.k.nome, agg: ora };
  if (gg > 0) mod.scade = PAC.piuGiorni(oggiK, gg);
  try { const w = writeBatch(db); w.update(doc(colK, pk.id), mod); await w.commit(); toast('Pacchetto attivo ✓'); }
  catch (e) { toast(errK(e)); }
}
async function annullaPac(pk) {
  if (!pk) return; const att = pk.stato === 'attivo';
  if (!await conferma(att ? 'Annullare il pacchetto?' : 'Annullare la richiesta?', att ? 'Il cliente non potrà più usare i servizi rimasti. Un eventuale rimborso lo gestisci tu in salone.' : 'Il cliente vedrà nell’app che la richiesta è stata annullata.', 'Sì, annulla', 'No')) return;
  const ora = Date.now(), w = writeBatch(db);
  w.update(doc(colK, pk.id), { stato: 'annullato', annullatoIl: ora, annullatoDa: 'salone', finitoIl: ora, agg: ora }); contoPac(w, pk, -1);
  try { await w.commit(); toast(att ? 'Pacchetto annullato' : 'Richiesta annullata'); } catch (e) { toast(errK(e)); }
}
function utilizziPac(pk) {
  if (!pk) return;
  const usi = (pk.usi || []).slice().sort((a, b) => b.data.localeCompare(a.data)), nome = id => ((pk.voci || []).find(v => v.serv === id) || {}).nome || 'Servizio';
  const pren = P.filter(b => b.stato !== 'annullata' && !b.presenza && (b.pac || []).some(x => x.id === pk.id)).sort((a, b) => (a.data + p2(a.ini)).localeCompare(b.data + p2(b.ini)));
  finestra(`<h3>${esc(pk.titolo || 'Pacchetto')}${pk.qta > 1 ? ' ×' + pk.qta : ''}</h3><p class="hint" style="margin:0 0 8px">${esc(((pk.nome || '') + ' ' + (pk.cogn || '')).trim())}</p>${vociHtml(pk)}
    <b style="display:block;margin:12px 0 4px">Servizi eseguiti</b>${usi.length ? usi.map(u => `<div class="li" style="padding:7px 0"><div class="t"><b style="font-weight:600">${esc(nome(u.serv))}</b><small style="text-transform:capitalize">${esc(dataLunga(u.data))}</small></div></div>`).join('') : '<p class="hint" style="margin:0">Ancora nessuno.</p>'}
    ${pren.length ? `<b style="display:block;margin:12px 0 4px">Prenotati</b>${pren.map(b => `<div class="li" style="padding:7px 0"><div class="t"><b style="font-weight:600">${esc(b.pac.filter(x => x.id === pk.id).map(x => nome(x.serv)).join(', '))}</b><small style="text-transform:capitalize">${esc(dataLunga(b.data))}, ${hm(b.ini)}</small></div></div>`).join('')}` : ''}
    <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="bt" id="kuX">Chiudi</button></div>`);
  $('kuX').onclick = chiudi;
}
/* pacchetto dato al banco (comprato in negozio o da chi non usa l'app): è già pagato e parte da oggi */
function assegnaPac() {
  const cat = pacC().catalogo || []; let scelto = null;
  if (!cat.length) { toast('Crea prima un pacchetto nel Catalogo.'); return; }
  finestra(`<h3>Assegna un pacchetto</h3><p class="hint" style="margin:0 0 10px">Per chi lo compra e lo paga in salone: è attivo da subito.</p>
   <label>Cerca cliente<input id="aCerca" placeholder="Cerca per nome o telefono" autocomplete="off"></label><div id="aRis" class="ris"></div><div id="aSel"></div>
   <div class="grid2" style="margin-top:10px"><label>Nome<input id="aNome"></label><label>Cognome<input id="aCogn"></label></div>
   <label style="margin-top:10px">Telefono<input id="aTel" type="tel"></label>
   <div class="grid2" style="margin-top:10px"><label>Pacchetto<select id="aK">${cat.map(k => `<option value="${esc(k.id)}">${esc(k.nome)}${k.visibile === false ? ' (non visibile nell’app)' : ''}</option>`).join('')}</select></label><label>Quantità<input id="aQ" type="number" min="1" max="20" value="1"></label></div>
   <p class="hint" id="aPr" style="margin:10px 0 0"></p><p class="err" id="aErr"></p>
   <div style="display:flex;gap:8px;justify-content:flex-end"><button class="bt" id="aNo">Annulla</button><button class="bt pri" id="aOk">Assegna (pagato)</button></div>`);
  const conto = () => { const k = cat.find(x => x.id === $('aK').value), q = Math.max(1, Math.min(20, parseInt($('aQ').value, 10) || 1)), p = PAC.prezzo(k, pacC().promo, iso(new Date()));
    return { k, q, tot: PAC.tondo(p.prezzo * q), promo: p.promo ? p.promo.nome : '' }; };
  const agg = () => { const c = conto(); $('aPr').innerHTML = `Prezzo: <b>${PAC.euro(c.tot)}</b>${c.promo ? ' (' + esc(c.promo) + ')' : ''} · ${esc(PAC.vociDi(c.k, c.q, C.servizi).map(v => v.nome + ' ×' + v.tot).join(', '))} · ${esc(PAC.durataTxt(c.k.giorni, c.q))}`; };
  $('aK').onchange = agg; $('aQ').oninput = agg; agg();
  const mostraSel = () => { $('aSel').innerHTML = scelto ? `<div class="scelto">${avatar(scelto)}<div class="t"><b>${esc(scelto.nome)} ${esc(scelto.cogn || '')}</b><small>Vedrà il pacchetto nella sua app</small></div><button class="ib" id="aTogli" aria-label="Togli cliente">✕</button></div>` : ''; if (scelto) $('aTogli').onclick = () => { scelto = null; mostraSel(); }; };
  $('aCerca').oninput = e => {
    const q = e.target.value.trim().toLowerCase(), tutti = CL.map(c => Object.assign({ k: 'u:' + c.uid }, c)).concat(RB.filter(r => !accountDi(r)).map(r => Object.assign({ k: 'r:' + r.id }, r)));
    const l = q.length < 2 ? [] : tutti.filter(c => ((c.nome || '') + ' ' + (c.cogn || '') + ' ' + (c.tel || '')).toLowerCase().includes(q) || (telN(q) && telN(c.tel).includes(telN(q)))).slice(0, 6);
    $('aRis').innerHTML = l.map(c => `<button class="ri" data-u="${esc(c.k)}">${avatar(c)}<span><b>${esc(c.nome || '')} ${esc(c.cogn || '')}${c.uid ? ' <span class="tag">app</span>' : ''}</b><small>${esc(c.tel || c.mail || '')}</small></span></button>`).join('');
    $('aRis').querySelectorAll('[data-u]').forEach(b => b.onclick = () => { const c = tutti.find(x => x.k === b.dataset.u); scelto = c.uid ? c : null; $('aNome').value = c.nome || ''; $('aCogn').value = c.cogn || ''; $('aTel').value = c.tel || ''; $('aRis').innerHTML = ''; $('aCerca').value = ''; mostraSel(); });
  };
  $('aNo').onclick = chiudi;
  $('aOk').onclick = async () => {
    const nome = $('aNome').value.trim(), tel = $('aTel').value.trim(), c = conto();
    if (!nome) return $('aErr').textContent = 'Scegli un cliente o scrivi il nome.';
    if (!scelto && telN(tel)) scelto = CL.find(x => telN(x.tel) && telN(x.tel) === telN(tel)) || null;
    if (!scelto && !telN(tel)) return $('aErr').textContent = 'Per chi non ha l’app serve il telefono: così il pacchetto si collega ai suoi appuntamenti.';
    const ora = Date.now(), oggiK = iso(new Date()), gg = (c.k.giorni || 0) * c.q, id = nid('k');
    const rec = { id, uid: scelto ? scelto.uid : 'manuale', nome, cogn: $('aCogn').value.trim(), tel, mail: scelto ? scelto.mail || '' : '', pac: c.k.id, titolo: c.k.nome, qta: c.q, voci: PAC.vociDi(c.k, c.q, C.servizi), giorni: gg, punti: !!c.k.punti, prezzo: c.tot, promo: c.promo, stato: 'attivo', richiesto: ora, pagatoIl: ora, orig: 'salone', agg: ora };
    if (gg > 0) rec.scade = PAC.piuGiorni(oggiK, gg);
    $('aOk').disabled = true;
    try { const w = writeBatch(db); w.set(doc(colK, id), rec); contoPac(w, rec, +1); await w.commit(); chiudi(); kFiltro = 'attivo'; toast(scelto ? 'Assegnato: ' + scelto.nome + ' lo vede nella sua app' : 'Pacchetto assegnato'); render(); }
    catch (e) { $('aOk').disabled = false; $('aErr').textContent = errK(e); }
  };
}

/* --- Catalogo: i pacchetti che il salone propone --- */
function kCatalogo() {
  const k = pacD();
  const servOpt = sel => C.categorie.map(c => { const l = C.servizi.filter(s => s.cat === c.id); return l.length ? `<optgroup label="${esc(c.nome)}">${l.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.nome)} · ${esc(s.prezzo)}</option>`).join('')}</optgroup>` : ''; }).join('');
  const quotaTxt = x => { const n = PAC.nServizi(x), lis = (x.voci || []).reduce((a, v) => a + (+v.qta || 0) * prezzoNum((C.servizi.find(s => s.id === v.serv) || {}).prezzo), 0);
    return n ? `${n} ${n === 1 ? 'servizio' : 'servizi'} a ${PAC.euro(Number(x.prezzo) || 0)} (${PAC.euro(PAC.tondo((Number(x.prezzo) || 0) / n))} l’uno).${lis ? ' Senza pacchetto costerebbero ' + PAC.euro(lis) + '.' : ''}` : 'Aggiungi almeno un servizio.'; };
  /* frase sotto "Dà i punti Fidelity": la quota è il prezzo diviso il numero dei servizi */
  const fidTxt = x => { const n = PAC.nServizi(x); return 'Il cliente prende i punti ogni volta che fa un servizio del pacchetto, come se avesse speso ' + (n ? PAC.euro(PAC.tondo((Number(x.prezzo) || 0) / n)) : 'il prezzo diviso il numero dei servizi') + '.'; };
  $('kCorpo').innerHTML = `<p class="hint">I pacchetti visibili compaiono nell’app: il cliente li richiede e li paga in salone entro ${PAC.GIORNI_PAGA} giorni. Se compra lo stesso pacchetto più volte insieme, servizi e giorni si sommano. Le modifiche valgono per le richieste nuove: chi ha già un pacchetto attivo tiene il suo. Ricordati di premere <b>Salva</b>.</p>
   ${k.catalogo.map((x, i) => `<div class="card kcat">
     <div class="kcat-top"><label class="sw"><input type="checkbox" data-k="pacchetti.catalogo.${i}.visibile" ${x.visibile !== false ? 'checked' : ''}> Visibile nell’app</label><button class="bt sm no" data-kdel="${i}">Elimina</button></div>
     <div class="grid2"><label>Nome<input data-k="pacchetti.catalogo.${i}.nome" value="${esc(x.nome)}" maxlength="50" placeholder="es. Mese capelli perfetti"></label><label>Prezzo €<input type="number" min="0" step="0.5" data-k="pacchetti.catalogo.${i}.prezzo" data-n value="${x.prezzo}"></label></div>
     <label style="margin-top:10px">Descrizione (facoltativa)<input data-k="pacchetti.catalogo.${i}.descr" value="${esc(x.descr || '')}" maxlength="160" placeholder="es. Quattro tagli da usare quando vuoi"></label>
     <b class="ksub">Servizi compresi</b>
     ${(x.voci || []).map((v, j) => `<div class="kvoce"><select data-kvs="${i}|${j}">${servOpt(v.serv)}</select><input type="number" min="1" max="99" data-k="pacchetti.catalogo.${i}.voci.${j}.qta" data-n value="${v.qta}" aria-label="Quantità"><button class="ib no" data-kvd="${i}|${j}" title="Togli">✕</button></div>`).join('')}
     <button class="bt sm" data-kva="${i}">+ Aggiungi servizio</button>
     <div class="grid2" style="margin-top:12px">
      <label>Fino a quando vale<select data-kdur="${i}"><option value="0" ${!(x.giorni > 0) ? 'selected' : ''}>Finché non usa tutti i servizi</option><option value="1" ${x.giorni > 0 ? 'selected' : ''}>Per un numero di giorni</option></select></label>
      ${x.giorni > 0 ? `<label>Giorni (si contano dal giorno in cui paga)<input type="number" min="1" max="730" data-k="pacchetti.catalogo.${i}.giorni" data-n value="${x.giorni}"></label>` : '<span></span>'}
      <label>Limite per cliente<select data-klim="${i}"><option value="0" ${!(x.maxCliente > 0) ? 'selected' : ''}>Nessun limite</option><option value="1" ${x.maxCliente > 0 ? 'selected' : ''}>Sì, metti un limite</option></select></label>
      ${x.maxCliente > 0 ? `<label>Quanti pacchetti uguali può avere insieme<input type="number" min="1" max="20" data-k="pacchetti.catalogo.${i}.maxCliente" data-n value="${x.maxCliente}"><small class="hint" style="display:block;margin:4px 0 0;font-weight:400">Contano anche quelli non ancora pagati. Quando uno finisce o scade, può richiederne un altro.</small></label>` : '<span></span>'}
     </div>
     <label class="sw" style="margin-top:12px"><input type="checkbox" data-k="pacchetti.catalogo.${i}.punti" ${x.punti ? 'checked' : ''}> Dà i punti Fidelity</label>
     <p class="hint" data-kf="${i}" style="margin:2px 0 0">${fidTxt(x)}</p>
     <p class="hint" data-kq="${i}" style="margin:6px 0 0">${quotaTxt(x)}</p>
   </div>`).join('')}
   <button class="bt pri" id="kNuovo">+ Nuovo pacchetto</button>`;
  leggi($('kCorpo'));
  $('kCorpo').addEventListener('input', () => $('kCorpo').querySelectorAll('[data-kq]').forEach(p => { const x = k.catalogo[+p.dataset.kq]; if (x) p.textContent = quotaTxt(x); }) || $('kCorpo').querySelectorAll('[data-kf]').forEach(p => { const x = k.catalogo[+p.dataset.kf]; if (x) p.textContent = fidTxt(x); }));
  const ij = el => el.split('|').map(Number);
  $('kCorpo').querySelectorAll('[data-kvs]').forEach(s => s.onchange = () => { const [i, j] = ij(s.dataset.kvs); k.catalogo[i].voci[j].serv = s.value; segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kvd]').forEach(b => b.onclick = () => { const [i, j] = ij(b.dataset.kvd); k.catalogo[i].voci.splice(j, 1); segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kva]').forEach(b => b.onclick = () => { const x = k.catalogo[+b.dataset.kva], libero = C.servizi.find(s => !(x.voci || []).some(v => v.serv === s.id)); (x.voci = x.voci || []).push({ serv: (libero || C.servizi[0] || {}).id, qta: 1 }); segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kdur]').forEach(s => s.onchange = () => { const x = k.catalogo[+s.dataset.kdur]; x.giorni = s.value === '1' ? (x.giorni > 0 ? x.giorni : 30) : 0; segna(); render(); });
  $('kCorpo').querySelectorAll('[data-klim]').forEach(s => s.onchange = () => { const x = k.catalogo[+s.dataset.klim]; x.maxCliente = s.value === '1' ? (x.maxCliente > 0 ? x.maxCliente : 1) : 0; segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kdel]').forEach(b => b.onclick = async () => {
    const i = +b.dataset.kdel, x = k.catalogo[i];
    if (!await conferma('Togliere “' + (x.nome || 'questo pacchetto') + '” dal catalogo?', 'Non si potrà più richiedere. Chi l’ha già comprato continua a usarlo; le richieste ancora da pagare non si potranno attivare.', 'Togli', 'Annulla')) { render(); return; }
    k.catalogo.splice(i, 1); k.promo.forEach(p => { p.pacchetti = (p.pacchetti || []).filter(id => id !== x.id); }); segna(); render();
  });
  $('kNuovo').onclick = () => { k.catalogo.push({ id: nid('k'), nome: '', descr: '', voci: [{ serv: (C.servizi[0] || {}).id, qta: 4 }], prezzo: 0, giorni: 30, maxCliente: 0, punti: true, visibile: true }); segna(); render(); };
}

/* --- Promozioni: sconti a tempo su uno o più pacchetti --- */
function kPromo() {
  const k = pacD(), oggiK = iso(new Date());
  $('kCorpo').innerHTML = `<p class="hint">Uno sconto su uno o più pacchetti in un periodo scelto, per esempio il Black Friday. Nell’app il cliente vede il prezzo pieno barrato e fino a quando vale lo sconto. Finito il periodo, lo sconto sparisce da solo. Chi richiede il pacchetto durante la promozione tiene il prezzo scontato se paga entro ${PAC.GIORNI_PAGA} giorni.</p>
   ${!k.catalogo.length ? '<div class="card"><p class="hint" style="margin:0">Crea prima almeno un pacchetto nel Catalogo.</p></div>' : ''}
   ${k.promo.map((p, i) => { const st = !p.da || !p.a ? '' : oggiK < p.da ? 'Programmata' : oggiK > p.a ? 'Finita' : 'In corso';
    return `<div class="card kcat"><div class="kcat-top"><span class="fst${st === 'In corso' ? ' si' : st === 'Finita' ? ' no' : ''}">${st || 'Da completare'}</span><button class="bt sm no" data-kpdel="${i}">Elimina</button></div>
     <div class="grid3"><label>Nome<input data-k="pacchetti.promo.${i}.nome" value="${esc(p.nome)}" maxlength="40" placeholder="es. Black Friday"></label><label>Dal<input type="date" data-k="pacchetti.promo.${i}.da" value="${p.da || ''}"></label><label>Al (compreso)<input type="date" data-k="pacchetti.promo.${i}.a" value="${p.a || ''}"></label></div>
     <div class="grid2" style="margin-top:10px"><label>Tipo di sconto<select data-kptipo="${i}"><option value="perc" ${p.tipo !== 'prezzo' ? 'selected' : ''}>Sconto in percentuale</option><option value="prezzo" ${p.tipo === 'prezzo' ? 'selected' : ''}>Prezzo speciale per ogni pacchetto</option></select></label>
     ${p.tipo !== 'prezzo' ? `<label>Sconto %<input type="number" min="1" max="99" data-k="pacchetti.promo.${i}.valore" data-n value="${p.valore || ''}"></label>` : '<span></span>'}</div>
     <b class="ksub">Pacchetti in promozione</b>
     ${k.catalogo.map(x => { const on = (p.pacchetti || []).includes(x.id); return `<div class="kvoce kp"><label class="sw"><input type="checkbox" data-kpk="${i}|${esc(x.id)}" ${on ? 'checked' : ''}> ${esc(x.nome || 'Senza nome')} <small style="color:var(--mute)">(${PAC.euro(x.prezzo)})</small></label>${on && p.tipo === 'prezzo' ? `<input type="number" min="0" step="0.5" data-kpp="${i}|${esc(x.id)}" value="${(p.prezzi || {})[x.id] ?? ''}" placeholder="Prezzo €" aria-label="Prezzo speciale">` : on && p.valore > 0 && p.valore < 100 ? `<small>diventa ${PAC.euro(PAC.tondo(x.prezzo * (1 - p.valore / 100)))}</small>` : ''}</div>`; }).join('')}
    </div>`; }).join('')}
   ${k.catalogo.length ? '<button class="bt pri" id="kpNuova">+ Nuova promozione</button>' : ''}`;
  leggi($('kCorpo'));
  const pi = s => { const [i, id] = s.split('|'); return [k.promo[+i], id]; };
  $('kCorpo').querySelectorAll('[data-kptipo]').forEach(s => s.onchange = () => { const p = k.promo[+s.dataset.kptipo]; p.tipo = s.value; p.prezzi = p.prezzi || {}; segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kpk]').forEach(c => c.onchange = () => { const [p, id] = pi(c.dataset.kpk); p.pacchetti = (p.pacchetti || []).filter(x => x !== id).concat(c.checked ? [id] : []); segna(); render(); });
  $('kCorpo').querySelectorAll('[data-kpp]').forEach(c => c.oninput = () => { const [p, id] = pi(c.dataset.kpp); p.prezzi = p.prezzi || {}; if (c.value === '') delete p.prezzi[id]; else p.prezzi[id] = Number(c.value); segna(); });
  $('kCorpo').querySelectorAll('[data-kpdel]').forEach(b => b.onclick = () => { k.promo.splice(+b.dataset.kpdel, 1); segna(); render(); });
  if ($('kpNuova')) $('kpNuova').onclick = () => { k.promo.push({ id: nid('pr'), nome: 'Black Friday', tipo: 'perc', valore: 20, prezzi: {}, pacchetti: [], da: oggiK, a: PAC.piuGiorni(oggiK, 3) }); segna(); render(); };
}

/* --- Regolamento dei pacchetti: testo libero, come quello della Fidelity --- */
function kRegolamento() {
  const k = pacD(), testo = k.regolamento || window.APP_SEED.regolamentoPac;
  $('kCorpo').innerHTML = `<p class="hint">È il regolamento dei pacchetti che i clienti leggono nell’app. Scrivi <b>## </b> all’inizio di una riga per un titolo, <b>- </b> per un punto dell’elenco, <b>*testo*</b> per il corsivo. <b>{{nome}}</b> diventa il nome del salone, <b>{{giorniPaga}}</b> i giorni per pagare (${PAC.GIORNI_PAGA}). Trattandosi di servizi pagati in anticipo, conviene farlo vedere al proprio consulente.</p>
   <div class="grid2"><div><textarea id="kReg" style="min-height:460px;width:100%">${esc(testo)}</textarea><button class="bt sm" id="kStd" style="margin-top:6px">Ripristina il testo standard</button></div>
   <div class="card legale" id="kAnt" style="max-height:520px;overflow:auto"></div></div>`;
  const ant = () => { $('kAnt').innerHTML = PAC.html($('kReg').value, D, esc); };
  ant();
  $('kReg').oninput = () => { k.regolamento = $('kReg').value; segna(); ant(); };
  $('kStd').onclick = () => { $('kReg').value = window.APP_SEED.regolamentoPac; k.regolamento = ''; segna(); ant(); };
}

/* servizi di un appuntamento coperti da un pacchetto: collegati dall'app (campo pac), già scalati, oppure coperti da un pacchetto attivo del cliente */
const restaPer = (pk, serv, pren) => { const v = (pk.voci || []).find(x => x.serv === serv); return v ? v.tot - (pk.usi || []).filter(u => u.serv === serv && u.pren !== pren).length : 0; };
function coperturaPren(b) {
  const pks = pacDelCliente(b.uid, b.tel), out = [];
  const utile = (pk, s) => pk && ['attivo', 'esaurito', 'scaduto'].includes(pk.stato) && (!pk.scade || b.data <= pk.scade) && (pk.voci || []).some(v => v.serv === s);
  (b.servizi || []).forEach(s => {
    const usato = pks.find(pk => (pk.usi || []).some(u => u.pren === b.id && u.serv === s.id));
    const link = (b.pac || []).find(x => x.serv === s.id), pkL = link ? PK.find(pk => pk.id === link.id) : null;
    const pk = usato || (utile(pkL, s.id) ? pkL : null) || pks.filter(x => utile(x, s.id) && x.stato !== 'esaurito').sort((a, c) => (a.scade || '9999').localeCompare(c.scade || '9999'))[0] || pkL;
    if (!pk) { if (link) out.push({ serv: s.id, nome: s.nome, pk: null, collegato: true, ok: false, motivo: 'pacchetto non trovato' }); return; }
    const resta = restaPer(pk, s.id, b.id), ok = utile(pk, s.id) && resta > 0;
    out.push({ serv: s.id, nome: s.nome, pk, collegato: !!link || !!usato, usato: !!usato, ok, resta,
      motivo: ok ? '' : pk.stato === 'annullato' ? 'pacchetto annullato' : pk.stato === 'richiesto' ? 'pacchetto non ancora pagato' : pk.scade && b.data > pk.scade ? 'pacchetto scaduto il ' + PAC.dataTxt(pk.scade) : 'servizi del pacchetto finiti' });
  });
  return out;
}
/* importo su cui si calcolano i punti: i servizi del pacchetto valgono la quota (se il pacchetto comprende i punti) oppure zero */
const importoPren = (b, usa) => PAC.tondo((b.servizi || []).reduce((a, s) => { const c = usa.find(x => x.serv === s.id); return a + (c ? (c.pk.punti ? PAC.quota(c.pk) : 0) : prezzoNum(s.prezzo)); }, 0));
const usaDefault = (b, cop, z) => cop.filter(c => c.ok && ((z.pac || {})[c.serv] !== undefined ? z.pac[c.serv] : (b.presenza === 'si' ? c.usato : c.collegato)));

/* ---------- NOTIFICHE PUSH: promemoria prima degli appuntamenti e altri messaggi ai clienti ---------- */
const notD = () => { if (!D.notifiche) D.notifiche = cp(window.APP_SEED.notifiche); const n = D.notifiche, s = window.APP_SEED.notifiche; ['punti', 'inattivi', 'silenzio', 'cambi'].forEach(k => { if (!n[k]) n[k] = cp(s[k]); }); ['nuovo', 'annullato', 'spostato'].forEach(k => { if (!n.cambi[k]) n.cambi[k] = cp(s.cambi[k]); }); if (!n.promemoria) n.promemoria = []; return n; };
const UNITA = [[1440, 'giorni'], [60, 'ore'], [1, 'minuti']];
const unitaDi = m => UNITA.find(([u]) => m % u === 0) || UNITA[2];
const quandoTxt = m => { const [u, t] = unitaDi(m), n = m / u; return n + ' ' + (n === 1 ? { giorni: 'giorno', ore: 'ora', minuti: 'minuto' }[t] : t) + ' prima'; };
function esempioNotifica(prima) {
  const d = new Date(Date.now() + (prima || 0) * 60000); d.setMinutes(prima >= 1440 ? 30 : d.getMinutes() < 30 ? 30 : 0); if (prima < 1440 && d.getMinutes() === 0) d.setHours(d.getHours() + 1);
  const oggiK = iso(new Date()), domK = iso(new Date(Date.now() + 864e5)), k = iso(d), ora = hm(d.getHours() * 60 + d.getMinutes());
  const quando = (k === oggiK ? 'oggi' : k === domK ? 'domani' : d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric' })) + ' alle ' + ora;
  const st = C.staff[0] || { nome: 'Simone' };
  return { nome: 'Maria', quando, ora, giorno: d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }), servizi: (C.servizi[0] || { nome: 'Taglio' }).nome, operatore: st.nome, salone: C.nome, punti: 20, saldo: 135 };
}
const anteprima = (titolo, testo, prima) => `<div class="nprev"><span class="nico"><svg data-i="campana"></svg></span><div><b>${esc(window.testoNotifica(titolo, esempioNotifica(prima)) || C.nome)}</b><p>${esc(window.testoNotifica(testo, esempioNotifica(prima)))}</p></div></div>`;
function vNotifiche() {
  const n = notD(), attivi = CL.filter(c => c.notifiche && (c.dispositivi || []).length).length, promo = CL.filter(c => c.notifiche && c.promo === true && (c.dispositivi || []).length).length;
  const seg = '<p class="hint" style="margin:6px 0 0">Puoi usare: <b>{{nome}}</b> (nome del cliente), <b>{{quando}}</b> (es. “domani alle 15:30”), <b>{{ora}}</b>, <b>{{giorno}}</b>, <b>{{servizi}}</b>, <b>{{operatore}}</b>, <b>{{salone}}</b>.</p>';
  $('vista').innerHTML = `<div class="card nstato"><label class="sw" style="font-weight:700"><input type="checkbox" data-k="notifiche.attive" ${n.attive ? 'checked' : ''}> Invio notifiche attivo</label>
     <p class="hint" style="margin:6px 0 0">${n.attive ? 'Acceso: nell’app compaiono la domanda sulle notifiche e, nel Profilo, i tasti “Promemoria e avvisi” e “Promozioni e offerte”, e il servizio di invio manda i messaggi qui sotto.' : 'Spento: l’app non chiede le notifiche e non parte nessun messaggio. Accendilo quando Eurogestion ti conferma che il servizio di invio è pronto. Le impostazioni qui sotto restano salvate e pronte.'}</p>
     <p style="margin:10px 0 0"><b>📣 ${attivi} ${attivi === 1 ? 'cliente ha' : 'clienti hanno'} attivato le notifiche nell’app</b><br><span class="hint">${promo} ${promo === 1 ? 'ha' : 'hanno'} accettato anche promozioni e offerte</span></p></div>
   <div class="card"><h3 style="margin:0 0 4px">Promemoria degli appuntamenti</h3><p class="hint">Quanto tempo prima dell’appuntamento arriva ogni promemoria. Puoi averne fino a 3.</p>
     ${n.promemoria.map((r, i) => { const [u] = unitaDi(r.prima); return `<div class="nrem">
       <div class="nrtop"><label class="sw"><input type="checkbox" data-k="notifiche.promemoria.${i}.attivo" ${r.attivo ? 'checked' : ''}> Attivo</label>
         <div class="nquando"><input type="number" min="1" max="${u === 1440 ? 7 : u === 60 ? 72 : 600}" data-pv="${i}" value="${r.prima / u}"><select data-pu="${i}">${UNITA.map(([v, t]) => `<option value="${v}" ${v === u ? 'selected' : ''}>${t}</option>`).join('')}</select><span>prima</span></div>
         <button class="ib no" data-ndel="${i}" title="Elimina">✕</button></div>
       <div class="grid2"><div><label>Titolo<input data-k="notifiche.promemoria.${i}.titolo" data-nprev="${i}" maxlength="60" value="${esc(r.titolo)}"></label><label style="margin-top:8px">Messaggio<textarea data-k="notifiche.promemoria.${i}.testo" data-nprev="${i}" maxlength="240" style="min-height:76px">${esc(r.testo)}</textarea></label></div>
       <div><span class="hint" style="display:block;margin:0 0 6px">Anteprima</span><div id="nprev_${i}">${anteprima(r.titolo, r.testo, r.prima)}</div></div></div></div>`; }).join('') || '<p class="hint">Nessun promemoria: i clienti non verranno avvisati prima dell’appuntamento.</p>'}
     ${n.promemoria.length < 3 ? '<button class="bt sm" id="nAdd">+ Aggiungi promemoria</button>' : ''}${seg}</div>
   <div class="card"><h3 style="margin:0 0 4px">Appuntamenti fissati, spostati o annullati dal salone</h3><p class="hint">Quando dall’agenda fissi un appuntamento a un cliente dell’app, oppure lo sposti o lo annulli, gli arriva subito una notifica, anche nell’orario di silenzio. Ai clienti inseriti solo con il nome non arriva niente, perché non hanno l’app.</p>
     <label class="sw"><input type="checkbox" data-k="notifiche.cambi.attivo" ${n.cambi.attivo ? 'checked' : ''}> Avvisa il cliente</label>
     ${[['nuovo', 'Nuovo appuntamento fissato dal salone'], ['annullato', 'Appuntamento annullato'], ['spostato', 'Appuntamento spostato (con il nuovo giorno e la nuova ora)']].map(([k, t]) => `<div class="nrem"><b style="display:block;margin-bottom:6px">${t}</b>
       <div class="grid2"><div><label>Titolo<input data-k="notifiche.cambi.${k}.titolo" data-cprev="${k}" maxlength="60" value="${esc(n.cambi[k].titolo)}"></label><label style="margin-top:8px">Messaggio<textarea data-k="notifiche.cambi.${k}.testo" data-cprev="${k}" maxlength="240" style="min-height:76px">${esc(n.cambi[k].testo)}</textarea></label></div>
       <div><span class="hint" style="display:block;margin:0 0 6px">Anteprima</span><div id="cprev_${k}">${anteprima(n.cambi[k].titolo, n.cambi[k].testo, 1440)}</div></div></div></div>`).join('')}${seg}</div>
   <div class="card"><h3 style="margin:0 0 10px">Altri messaggi</h3>
     <label class="sw"><input type="checkbox" data-k="notifiche.comunicazioni" ${n.comunicazioni ? 'checked' : ''}> Quando pubblichi una comunicazione, invia anche una notifica</label><p class="hint" style="margin:4px 0 0">Gli avvisi vanno a chi ha attivato promemoria e avvisi; le promozioni solo a chi le ha accettate.</p>
     <div class="nsep"></div>
     <label class="sw"><input type="checkbox" data-k="notifiche.punti.attivo" ${n.punti.attivo ? 'checked' : ''}> Avvisa il cliente quando riceve punti della Fidelity Card</label>
     <label style="margin-top:8px">Messaggio<input data-k="notifiche.punti.testo" maxlength="160" value="${esc(n.punti.testo)}"></label><p class="hint" style="margin:4px 0 0"><b>{{punti}}</b> = punti ricevuti, <b>{{saldo}}</b> = totale.</p>
     <div class="nsep"></div>
     <label class="sw"><input type="checkbox" data-k="notifiche.inattivi.attivo" ${n.inattivi.attivo ? 'checked' : ''}> Scrivi ai clienti che non vengono da un po’</label>
     <div class="grid2" style="margin-top:8px"><label>Dopo quanti giorni dall’ultima visita<input type="number" min="15" max="365" data-k="notifiche.inattivi.giorni" data-n value="${n.inattivi.giorni}"></label><span></span></div>
     <label style="margin-top:8px">Messaggio<input data-k="notifiche.inattivi.testo" maxlength="200" value="${esc(n.inattivi.testo)}"></label><p class="hint" style="margin:4px 0 0">Arriva una volta sola, a chi ha accettato promozioni e offerte e non ha appuntamenti in programma.</p>
     <div class="nsep"></div>
     <b style="display:block;margin-bottom:6px">Orario di silenzio</b><p class="hint" style="margin:0 0 8px">In queste ore non partono messaggi (comunicazioni, punti, clienti inattivi): arrivano alla fine del silenzio. I promemoria degli appuntamenti partono sempre all’orario giusto.</p>
     <div class="grid2" style="max-width:360px"><label>Dalle<input type="time" data-k="notifiche.silenzio.da" value="${esc(n.silenzio.da)}"></label><label>Alle<input type="time" data-k="notifiche.silenzio.a" value="${esc(n.silenzio.a)}"></label></div></div>`;
  leggi($('vista'));
  const minuti = i => { const v = Math.max(1, Math.round(+$('vista').querySelector(`[data-pv="${i}"]`).value || 1)), u = +$('vista').querySelector(`[data-pu="${i}"]`).value; return v * u; };
  $('vista').querySelectorAll('[data-pv],[data-pu]').forEach(el => el.onchange = el.oninput = () => { const i = +(el.dataset.pv ?? el.dataset.pu); n.promemoria[i].prima = minuti(i); segna(); $('nprev_' + i).innerHTML = anteprima(n.promemoria[i].titolo, n.promemoria[i].testo, n.promemoria[i].prima); window.riempiIcone($('nprev_' + i)); });
  $('vista').querySelectorAll('[data-nprev]').forEach(el => el.addEventListener('input', () => { const i = +el.dataset.nprev, r = n.promemoria[i]; $('nprev_' + i).innerHTML = anteprima(r.titolo, r.testo, r.prima); window.riempiIcone($('nprev_' + i)); }));
  $('vista').querySelectorAll('[data-cprev]').forEach(el => el.addEventListener('input', () => { const k = el.dataset.cprev, r = n.cambi[k]; $('cprev_' + k).innerHTML = anteprima(r.titolo, r.testo, 1440); window.riempiIcone($('cprev_' + k)); }));
  $('vista').querySelectorAll('[data-ndel]').forEach(b => b.onclick = () => { n.promemoria.splice(+b.dataset.ndel, 1); segna(); render(); });
  if ($('nAdd')) $('nAdd').onclick = () => { n.promemoria.push({ id: nid('r'), attivo: true, prima: 180, titolo: 'Promemoria', testo: 'Ti aspettiamo {{quando}} da {{salone}}.' }); segna(); render(); };
}

/* ---------- AVVISI IN TEMPO REALE nel gestionale aperto: nuove prenotazioni, annullamenti, richieste ----------
   Riquadro in alto a destra, segnale sonoro, numero nel titolo della scheda e (se permesso) notifica del computer. */
let visti = null, statiVisti = {}, rqVisti = null, rqStati = {}, nonLetti = 0, audioCtx = null;
const titoloBase = document.title;
document.addEventListener('pointerdown', () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) {} }, { passive: true });
/* suono di avviso: tre note tipo campanello, abbastanza forte da sentirlo con il gestionale in secondo piano */
let suonoOn = true; try { suonoOn = localStorage.getItem('suonoAvvisi') !== '0'; } catch (e) {}
function suona(forza) {
  if (!suonoOn && !forza) return;
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) { return; }
  try {
    const t = audioCtx.currentTime + .02, out = audioCtx.createGain(); out.gain.value = .9; out.connect(audioCtx.destination);
    [[988, 0], [1319, .16], [1568, .32]].forEach(([f, d]) => {
      [1, 2.01].forEach((arm, j) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(), a = t + d; o.type = 'sine'; o.frequency.value = f * arm;
        g.gain.setValueAtTime(.0001, a); g.gain.exponentialRampToValueAtTime(j ? .12 : .45, a + .015); g.gain.exponentialRampToValueAtTime(.0001, a + .9);
        o.connect(g).connect(out); o.start(a); o.stop(a + .95); });
    });
  } catch (e) {}
}
function aggTastoSuono() { const b = $('suonoBtn'); if (b) b.querySelector('span').textContent = 'Suono avvisi: ' + (suonoOn ? 'attivo' : 'spento'); }
if ($('suonoBtn')) $('suonoBtn').onclick = () => { suonoOn = !suonoOn; try { localStorage.setItem('suonoAvvisi', suonoOn ? '1' : '0'); } catch (e) {} aggTastoSuono(); if (suonoOn) { suona(true); toast('Suono attivo: ecco come suona'); } else toast('Suono spento'); };
aggTastoSuono();
const aggTitolo = () => { document.title = (nonLetti ? '(' + nonLetti + ') ' : '') + titoloBase; };
addEventListener('focus', () => { nonLetti = 0; aggTitolo(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { nonLetti = 0; aggTitolo(); } });
function avvisoArrivo(tit, txt, apri) {
  suona(); if (document.hidden || !document.hasFocus()) { nonLetti++; aggTitolo(); }
  const muto = suonoOn && (!audioCtx || audioCtx.state !== 'running');
  let box = $('avvisi'); if (!box) { box = document.createElement('div'); box.id = 'avvisi'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  const el = document.createElement('div'); el.className = 'arr';
  el.innerHTML = `<svg data-i="campana"></svg><div><b>${esc(tit)}</b><span>${esc(txt)}</span>${muto ? '<em>🔇 Il browser ha bloccato il suono: clicca una volta nella pagina per attivarlo</em>' : ''}</div><button aria-label="Chiudi">✕</button>`;
  window.riempiIcone(el);
  el.onclick = e => { el.remove(); if (!e.target.closest('button') && apri) apri(); };
  box.prepend(el); setTimeout(() => el.remove(), 60000);
  if (window.Notification && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try { const n = new Notification(tit, { body: txt, icon: '../icon-192.png', tag: tit + txt }); n.onclick = () => { window.focus(); if (apri) apri(); n.close(); }; } catch (e) {}
  }
}
const apriGiorno = k => () => { vista = 'agenda'; giorno = k; if ($('mod')) $('mod').hidden = true; render(); scrollTo(0, 0); };
/* ultimo controllo fatto da questo dispositivo: se il telefono chiude e riapre la pagina (es. passando all'app per prenotare),
   le prenotazioni e gli annullamenti arrivati nel frattempo (al massimo nelle ultime 12 ore) si avvisano lo stesso */
const vistoK = () => chiaveC('avvisiFinoA');
const vistoFino = () => { try { return Number(localStorage.getItem(vistoK())) || 0; } catch (e) { return 0; } };
const segnaVisto = () => { try { localStorage.setItem(vistoK(), String(Date.now())); } catch (e) {} };
const daAvvisare = b => b.stato !== 'annullata' && b.orig !== 'salone' && b.orig !== 'richiesta' && !b.importato;
const chiQuando = b => [((b.nome || '') + ' ' + (b.cogn || '')).trim(), dataLunga(b.data) + ' alle ' + hm(b.ini)];
const avvisaNuova = b => { const [chi, quando] = chiQuando(b); avvisoArrivo('Nuova prenotazione', chi + ' · ' + quando + ' · ' + (b.servizi || []).map(s => s.nome).join(', '), apriGiorno(b.data)); };
const avvisaAnnullata = b => { const [chi, quando] = chiQuando(b); avvisoArrivo('Prenotazione annullata', chi + ' ha annullato ' + quando, apriGiorno(b.data)); };
function controllaNovita(lista) {
  if (visti === null) {
    const fino = vistoFino(), dal = Math.max(fino, Date.now() - 12 * 3600000);
    visti = new Set(lista.map(b => b.id)); lista.forEach(b => { statiVisti[b.id] = b.stato; });
    if (fino) {
      const nuove = lista.filter(b => daAvvisare(b) && b.creata > dal), ann = lista.filter(b => b.stato === 'annullata' && b.annullataDa === 'cliente' && b.annullataIl > dal);
      if (nuove.length + ann.length > 3) avvisoArrivo('Mentre il gestionale era chiuso', [nuove.length ? nuove.length + (nuove.length === 1 ? ' nuova prenotazione' : ' nuove prenotazioni') : '', ann.length ? ann.length + (ann.length === 1 ? ' annullamento' : ' annullamenti') : ''].filter(Boolean).join(' e ') + '. Le trovi in agenda.', () => { vista = 'agenda'; render(); });
      else { nuove.forEach(avvisaNuova); ann.forEach(avvisaAnnullata); }
    }
    segnaVisto(); return;
  }
  lista.forEach(b => {
    if (!visti.has(b.id)) { visti.add(b.id); statiVisti[b.id] = b.stato; if (daAvvisare(b)) avvisaNuova(b); return; }
    if (statiVisti[b.id] !== 'annullata' && b.stato === 'annullata' && b.annullataDa === 'cliente') avvisaAnnullata(b);
    statiVisti[b.id] = b.stato;
  });
  segnaVisto();
}
function controllaRichiesteNuove(lista) {
  if (rqVisti === null) { rqVisti = new Set(lista.map(r => r.id)); lista.forEach(r => { rqStati[r.id] = r.stato; }); return; }
  const apri = () => { vista = 'richieste'; filtroRq = 'nuova'; render(); scrollTo(0, 0); };
  lista.forEach(r => {
    const chi = ((r.nome || '') + ' ' + (r.cogn || '')).trim(), sv = (r.servizio && r.servizio.nome) || 'trucco';
    if (!rqVisti.has(r.id)) { rqVisti.add(r.id); rqStati[r.id] = r.stato; if (r.stato === 'nuova') avvisoArrivo('Nuova richiesta', chi + ' · ' + sv + (r.dataEvento ? ' · evento ' + dataLunga(r.dataEvento) : ''), apri); return; }
    if (rqStati[r.id] !== 'annullata' && r.stato === 'annullata' && r.annullataDa !== 'salone') avvisoArrivo('Richiesta annullata', chi + ' ha annullato la richiesta per ' + sv.toLowerCase(), () => { vista = 'richieste'; filtroRq = 'annullata'; render(); });
    rqStati[r.id] = r.stato;
  });
}
/* tasto nel menu: permesso per le notifiche del computer */
function aggTastoAvvisi() {
  const b = $('avvBtn'); if (!b) return;
  if (!window.Notification) { b.hidden = true; return; }
  b.querySelector('span').textContent = Notification.permission === 'granted' ? 'Avvisi sul PC: attivi' : Notification.permission === 'denied' ? 'Avvisi sul PC: bloccati' : 'Attiva avvisi sul PC';
}
if ($('avvBtn')) $('avvBtn').onclick = async () => {
  if (!window.Notification) return;
  if (Notification.permission === 'denied') { toast('Sono bloccati dal browser: clicca il lucchetto accanto all’indirizzo → Notifiche → Consenti.'); return; }
  if (Notification.permission === 'default') await Notification.requestPermission();
  aggTastoAvvisi();
  if (Notification.permission === 'granted') { suona(true); toast('Avvisi attivi: tieni aperta questa pagina, anche in secondo piano.'); }
};
aggTastoAvvisi();

/* ---------- LETTURE RIDOTTE (quota gratuita di Firebase) ----------
   I dati che crescono sempre restano salvati su questo dispositivo (IndexedDB): da Firebase si scarica solo quello che è cambiato. */
let galOn = false;
const giorniFa = n => iso(new Date(Date.now() - n * 864e5));
const GIORNI_P = 7, GIORNI_BUSY = 7, MAX_AVVISI = 20;
const VECCHIO_BUSY = 'Pause e assenze si gestiscono solo dagli ultimi ' + GIORNI_BUSY + ' giorni in avanti.';
const taglioP = () => giorniFa(GIORNI_P);
let taglioAttivo = '', storicoPronto = Promise.resolve(), ridisegnaFn = () => {}, AVr = [], AVs = [];
const unisciAV = () => { const ids = new Set(AVr.map(a => a.id)); AV = AVr.concat(AVs.filter(a => !ids.has(a.id))); };
const unisciP = () => { const ids = new Set(PL.map(b => b.id)); P = PS.filter(b => !ids.has(b.id)).concat(PL); };
const idb = (() => { let p = null; const apri = () => p || (p = new Promise((ok, ko) => { const r = indexedDB.open('gestione-' + SALONE, 1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }));
  const op = (m, ...a) => apri().then(d => new Promise((ok, ko) => { const t = d.transaction('c', m === 'get' ? 'readonly' : 'readwrite'), r = t.objectStore('c')[m](...a); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }));
  return { get: k => op('get', k).catch(() => null), set: (k, v) => op('put', v, k).catch(() => {}), del: k => op('delete', k).catch(() => {}), svuota: () => op('clear').catch(() => {}) }; })();
const chiaveC = k => SALONE + ':' + (auth.currentUser ? auth.currentUser.uid : '') + ':' + k;
/* una raccolta salvata sul dispositivo + in tempo reale solo i documenti con "agg" più recente (15 minuti di margine per orologi diversi) */
async function cacheSync(col, nome, leggi, aggiorna) {
  const k = chiaveC(nome), c = (await idb.get(k)) || { docs: {}, ultimo: 0 }, pieno = !c.ultimo;
  if (Object.keys(c.docs).length) aggiorna(Object.values(c.docs));
  const q = c.ultimo ? query(col, where('agg', '>', c.ultimo - 15 * 60000)) : col;
  let stop = null, passato = false;
  stop = onSnapshot(q, s => {
    s.docChanges().forEach(ch => { if (ch.type === 'removed') { if (pieno) delete c.docs[ch.doc.id]; return; } const d = leggi(ch.doc); c.docs[ch.doc.id] = d; });
    const m = Math.max(0, ...Object.values(c.docs).map(d => +d.agg || 0)); c.ultimo = Math.max(c.ultimo || 0, m || Date.now() - 86400e3 * 3650);
    if (!(s.metadata && s.metadata.fromCache)) idb.set(k, c);
    aggiorna(Object.values(c.docs), !(s.metadata && s.metadata.fromCache));
    /* dopo il primo scaricamento completo non si resta in ascolto di tutta la raccolta (a ogni risveglio del dispositivo la riscaricherebbe):
       si passa subito all'ascolto delle sole novità */
    if (pieno && !passato && !(s.metadata && s.metadata.fromCache)) { passato = true; setTimeout(() => { if (stop) stop(); cacheSync(col, nome, leggi, aggiorna); }, 0); }
  }, () => {});
  unsub.push(() => { if (stop) stop(); });
}
/* agenda: prenotazioni dagli ultimi 7 giorni in avanti, salvate su questo dispositivo.
   La prima volta si scaricano tutte; poi da Firebase arrivano solo quelle cambiate, cercate con tre campi:
   agg (ogni modifica fatta dal gestionale), creata (nuove prenotazioni, anche dall'app) e annullataIl (annulli fatti dall'app).
   Un'ora di margine per orologi diversi. Le prenotazioni di oggi si scaricano sempre: la giornata in corso è sempre giusta.
   Le modifiche arrivate a prenotazioni più vecchie aggiornano la copia dello storico. */
const MARGINE_AG = 60 * 60000;
async function agendaSync(fatto) {
  const k = chiaveC('agendaP'), t = taglioAttivo, c = (await idb.get(k)) || { docs: {}, ultimo: 0 };
  for (const id in c.docs) if (!(c.docs[id].data >= t)) delete c.docs[id];
  let pronta = false, tSalva = null;
  const mostra = () => { PL = Object.values(c.docs); fatto(pronta); };
  const salva = () => { clearTimeout(tSalva); tSalva = setTimeout(() => idb.set(k, c), 400); };
  const metti = d => { const b = d.data(); if (b.data >= t) c.docs[d.id] = b; else { delete c.docs[d.id]; storicoAggiorna(d.id, () => b); } };
  const novita = () => {
    const da = c.ultimo - MARGINE_AG, filtri = [where('agg', '>', da), where('creata', '>', da), where('annullataIl', '>', da), where('data', '==', iso(new Date()))];
    let mancano = filtri.length;
    filtri.forEach(f => {
      let primo = true;
      const fine = onSnapshot(query(colP, f), s => {
        /* le novità fatte da app vecchie si riportano anche nel riepilogo dei giorni (ripara) */
        s.docChanges().forEach(ch => { if (ch.type !== 'removed') { metti(ch.doc); if (!s.metadata.hasPendingWrites) ripara(Object.assign({ id: ch.doc.id }, ch.doc.data())); } });
        if (!s.metadata.fromCache) { if (primo) { primo = false; mancano--; } if (!mancano) { c.ultimo = Date.now(); salva(); pronta = true; } }
        mostra();
      }, () => { if (primo) { primo = false; mancano--; } });
      unsub.push(fine);
    });
  };
  if (c.ultimo) { mostra(); novita(); return; }
  /* prima volta su questo dispositivo (o dopo "Ricarica"): tutta l'agenda una volta, poi solo le novità */
  const tutta = onSnapshot(query(colP, where('data', '>=', t)), s => {
    s.docChanges().forEach(ch => { if (ch.type !== 'removed') metti(ch.doc); });
    if (s.metadata.fromCache) { mostra(); return; }
    tutta(); c.ultimo = Date.now(); idb.set(k, c); pronta = true; mostra(); novita();
  }, () => {});
  unsub.push(tutta);
}
/* fasce bloccate e assenze dagli ultimi 7 giorni in avanti, salvate su questo dispositivo.
   Le scrive solo il gestionale, sempre con "agg"; quando si tolgono restano come segnaposto (data "x<giorno>", tipo "tolto"),
   così anche gli altri dispositivi lo sanno. L'app non li vede mai (cerca solo giorni veri) e dopo 30 giorni si cancellano. */
const busyTolto = b => ({ data: 'x' + b.data, tipo: 'tolto', agg: Date.now() });
async function busySync() {
  const k = chiaveC('agendaB'), t = giorniFa(GIORNI_BUSY), c = (await idb.get(k)) || { docs: {}, ultimo: 0 }, tutte = !c.ultimo;
  const vivo = b => (b.tipo === 'blocco' || b.tipo === 'assenza') && b.data >= t;
  for (const id in c.docs) if (!vivo(c.docs[id])) delete c.docs[id];
  const mostra = () => { BK = Object.values(c.docs); if (vista === 'agenda' && $('mod').hidden) render(); };
  if (!tutte) mostra();
  const fine = onSnapshot(query(colB, tutte ? where('tipo', 'in', ['blocco', 'assenza']) : where('agg', '>', c.ultimo - MARGINE_AG)), s => {
    s.docChanges().forEach(ch => {
      if (ch.type === 'removed') { if (tutte) delete c.docs[ch.doc.id]; return; }
      const b = Object.assign({ id: ch.doc.id }, ch.doc.data()); if (vivo(b)) c.docs[b.id] = b; else delete c.docs[b.id];
    });
    if (!s.metadata.fromCache) { c.ultimo = Date.now(); idb.set(k, c); }
    mostra();
  }, () => {});
  unsub.push(fine);
}
/* pacchetti dei clienti, salvati su questo dispositivo. La prima volta si scaricano tutti; poi arrivano solo i cambiati, cercati con:
   agg (ogni modifica del gestionale), richiesto (richieste nuove dall'app, data del server) e annullatoIl (richieste annullate dall'app). */
async function pacchettiSync(aggiorna) {
  const k = chiaveC('pacchetti'), c = (await idb.get(k)) || { docs: {}, ultimo: 0 };
  let tSalva = null, pronto = false;
  const mostra = () => aggiorna(Object.values(c.docs), pronto);
  const salva = () => { clearTimeout(tSalva); tSalva = setTimeout(() => idb.set(k, c), 400); };
  /* le date messe dal server diventano millisecondi (si salvano meglio sul dispositivo) */
  const leggiD = d => { const x = Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' })); ['richiesto', 'annullatoIl'].forEach(f => { if (x[f] && typeof x[f] !== 'number') x[f] = PAC.ms(x[f]); }); return x; };
  const metti = s => s.docChanges().forEach(ch => { if (ch.type !== 'removed') c.docs[ch.doc.id] = leggiD(ch.doc); });
  const novita = () => {
    const da = c.ultimo - MARGINE_AG, ts = Timestamp.fromMillis(Math.max(0, da)), filtri = [where('agg', '>', da), where('richiesto', '>', ts), where('annullatoIl', '>', ts)];
    let mancano = filtri.length;
    filtri.forEach(f => {
      let primo = true;
      const fine = onSnapshot(query(colK, f), s => {
        metti(s);
        if (!s.metadata.fromCache) { if (primo) { primo = false; mancano--; } if (!mancano) { c.ultimo = Date.now(); salva(); pronto = true; } }
        mostra();
      }, () => { if (primo) { primo = false; mancano--; } });
      unsub.push(fine);
    });
  };
  if (c.ultimo) { mostra(); novita(); return; }
  const tutti = onSnapshot(colK, s => {
    metti(s);
    if (s.metadata.fromCache) { mostra(); return; }
    tutti(); c.ultimo = Date.now(); idb.set(k, c); pronto = true; mostra(); novita();
  }, () => {});
  unsub.push(tutti);
}
/* pacchetti cancellati da questo dispositivo: si tolgono anche dalla copia salvata */
async function pacchettiTolti(ids) {
  if (!ids.length) return; const k = chiaveC('pacchetti'), c = await idb.get(k); if (!c) return;
  ids.forEach(id => delete c.docs[id]); await idb.set(k, c); PK = PK.filter(pk => !ids.includes(pk.id));
}
/* nuove richieste di pacchetti e richieste annullate dal cliente: avviso nel gestionale aperto */
let kVisti = null, kStati = {};
function controllaPacchetti(lista) {
  if (kVisti === null) { kVisti = new Set(lista.map(pk => pk.id)); lista.forEach(pk => { kStati[pk.id] = pk.stato; }); return; }
  const apri = f => () => { vista = 'pacchetti'; kTab = 'clienti'; kFiltro = f; if ($('mod')) $('mod').hidden = true; render(); scrollTo(0, 0); };
  lista.forEach(pk => {
    const chi = ((pk.nome || '') + ' ' + (pk.cogn || '')).trim() || 'Un cliente', tit = (pk.titolo || 'pacchetto') + (pk.qta > 1 ? ' ×' + pk.qta : '');
    if (!kVisti.has(pk.id)) { kVisti.add(pk.id); kStati[pk.id] = pk.stato; if (pk.stato === 'richiesto' && pk.orig !== 'salone') avvisoArrivo('Nuova richiesta di pacchetto', chi + ' · ' + tit + ' · da pagare in salone', apri('richiesto')); return; }
    if (kStati[pk.id] === 'richiesto' && pk.stato === 'annullato' && pk.annullatoDa === 'cliente') avvisoArrivo('Richiesta di pacchetto annullata', chi + ' ha annullato la richiesta di ' + tit, apri('finiti'));
    kStati[pk.id] = pk.stato;
  });
}
/* una volta al giorno, senza letture: richieste non pagate entro 7 giorni → annullate; pacchetti oltre la scadenza → scaduti;
   pacchetti finiti da più di 24 mesi → cancellati (privacy) */
let kManut = false;
async function manutenzionePac() {
  const oggiK = iso(new Date()), chiave = 'pacManut-' + SALONE;
  if (kManut) return; try { if (localStorage.getItem(chiave) === oggiK) return; } catch (e) {}
  kManut = true;
  const ora = Date.now(), limite = ora - 730 * 864e5, w = writeBatch(db), via = []; let n = 0;
  for (const pk of PK) {
    if (n >= 150) break;
    const fine = (stato, extra) => { w.update(doc(colK, pk.id), Object.assign({ stato, finitoIl: ora, agg: ora }, extra || {})); contoPac(w, pk, -1); n++; };
    if (pk.stato === 'richiesto' && pk.richiesto && PAC.entro(pk) < ora) fine('annullato', { annullatoIl: ora, annullatoDa: 'scadenza' });
    else if (pk.stato === 'attivo' && PAC.scaduto(pk, oggiK)) fine('scaduto');
    else if (pk.stato === 'attivo' && PAC.finito(pk)) fine('esaurito');
    else if (['esaurito', 'scaduto', 'annullato'].includes(pk.stato) && PAC.ms(pk.finitoIl || pk.annullatoIl || pk.agg) < limite) { w.delete(doc(colK, pk.id)); via.push(pk.id); n++; }
  }
  try { if (n) await w.commit(); await pacchettiTolti(via); try { localStorage.setItem(chiave, oggiK); } catch (e) {} } catch (e) { /* es. servizio sospeso: si riprova alla prossima apertura */ }
  kManut = false;
}
/* pacchetto assegnato al banco a chi non aveva l'app: quando si registra con lo stesso telefono lo vede nella sua app */
let kColl = false;
async function collegaPacchetti() {
  if (kColl || !CL.length || !PK.length) return;
  const w = writeBatch(db); let n = 0;
  PK.forEach(pk => { if (pk.uid !== 'manuale' || pk.stato !== 'attivo' || !telN(pk.tel)) return; const c = CL.find(x => telN(x.tel) === telN(pk.tel)); if (!c) return;
    w.update(doc(colK, pk.id), { uid: c.uid, mail: c.mail || '', agg: Date.now() }); contoPac(w, Object.assign({}, pk, { uid: c.uid }), +1); n++; });
  if (!n) return;
  kColl = true; try { await w.commit(); } catch (e) {} kColl = false;
}
/* comunicazioni scadute: si cancellano subito (l'app le nascondeva già) */
let avvTogliendo = false;
async function pulisciAvvisi() {
  const ora = Date.now(), via = AV.filter(a => a.id && a.scade && a.scade <= ora);
  if (!via.length || avvTogliendo) return;
  avvTogliendo = true;
  try { const w = writeBatch(db); via.forEach(a => w.delete(doc(colA, a.id))); await w.commit(); via.forEach(a => avvisoTolto(a.id)); }
  catch (e) { /* es. servizio sospeso */ }
  finally { avvTogliendo = false; }
}
/* una volta al giorno: quelle scadute che non sono tra le ultime 20 */
async function pulisciAvvisiVecchie() {
  const oggiK = iso(new Date());
  try { if (localStorage.getItem('pulisciAvvisi') === oggiK) return; } catch (e) {}
  try {
    const s = await getDocs(query(colA, where('scade', '<=', Date.now()), limit(400)));
    if (s.size) { const w = writeBatch(db); s.docs.forEach(d => w.delete(d.ref)); await w.commit(); s.docs.forEach(d => avvisoTolto(d.id)); }
    try { localStorage.setItem('pulisciAvvisi', oggiK); } catch (e) {}
  } catch (e) {}
}
/* storico delle prenotazioni più vecchie di 7 giorni: salvato sul dispositivo, si scarica solo il tratto nuovo
   (un dispositivo che aveva lo storico fino a 90 giorni fa scarica una volta sola il tratto uscito dal tempo reale) */
/* Primo accesso su un dispositivo: solo gli ultimi 3 mesi di storico (circa la metà delle letture). Il resto si scarica una volta sola
   quando serve: Clienti, Da richiamare e Statistiche (visite "da sempre"), o un pacchetto attivo chiesto prima di 3 mesi fa.
   storicoDa = data da cui parte lo storico salvato ('' = completo; i dispositivi che avevano già tutto restano completi). */
async function caricaStorico(forza) {
  const k = chiaveC('storicoP'), t = taglioAttivo || taglioP(); let c = forza ? null : await idb.get(k);
  try {
    if (!c) { const da = giorniFa(GIORNI_PRIMO), s = await getDocs(query(colP, where('data', '>=', da), where('data', '<', t))); c = { fino: t, da, docs: s.docs.map(d => d.data()) }; }
    else if (c.fino < t) { const s = await getDocs(query(colP, where('data', '>=', c.fino), where('data', '<', t))); const ids = new Set(s.docs.map(d => d.id)); c = Object.assign(c, { fino: t, docs: c.docs.filter(b => !ids.has(b.id)).concat(s.docs.map(d => d.data())) }); }
    await idb.set(k, c);
  } catch (e) { if (!c) return; }
  PS = c.docs; storicoDa = c.da || '';
}
/* scarica la parte di storico che manca, da "da" in poi ('' = tutta), e la salva sul dispositivo */
function estendiStorico(da) {
  if (!storicoDa || (da && da >= storicoDa)) return Promise.resolve();
  if (estendendo) return estendendo.then(() => estendiStorico(da));
  estendendo = (async () => {
    await storicoPronto;
    const k = chiaveC('storicoP'), c = await idb.get(k);
    if (!c || !c.da) { storicoDa = ''; return; }
    if (da && da >= c.da) return;
    const filtri = da ? [where('data', '>=', da), where('data', '<', c.da)] : [where('data', '<', c.da)];
    try {
      const s = await getDocs(query(colP, ...filtri)), nuovi = s.docs.map(d => d.data()), ids = new Set(nuovi.map(b => b.id));
      c.docs = c.docs.filter(b => !ids.has(b.id)).concat(nuovi); if (da) c.da = da; else delete c.da;
      await idb.set(k, c);
      PS = c.docs; storicoDa = c.da || ''; unisciP(); ridisegnaFn();
    } catch (e) { /* senza connessione: si riprova alla prossima apertura della schermata */ }
  })().finally(() => { estendendo = null; });
  return estendendo;
}
/* i pacchetti attivi o chiesti tengono da parte servizi con appuntamenti che possono essere più vecchi di 3 mesi:
   lo storico si scarica da una settimana prima della richiesta del pacchetto più vecchio */
function storicoPacchetti() {
  if (!storicoDa) return;
  const inizi = PK.filter(pk => (pk.stato === 'attivo' || pk.stato === 'richiesto') && !PAC.finito(pk)).map(pk => Math.min(PAC.ms(pk.richiesto) || Infinity, PAC.ms(pk.pagatoIl) || Infinity));
  if (!inizi.length) return;
  const m = Math.min(...inizi);
  estendiStorico(isFinite(m) ? iso(new Date(m - 7 * 864e5)) : '');
}
/* modifica fatta da questo dispositivo a una prenotazione fuori dal tempo reale: si aggiorna anche la copia salvata,
   così resta giusta anche quando si riapre il gestionale (i punti Fidelity hanno codici fissi: niente doppioni) */
async function storicoAggiorna(id, cambia) {
  await storicoPronto;
  if (PL.some(b => b.id === id)) return; /* è in tempo reale: ci pensa Firebase */
  const k = chiaveC('storicoP'), c = await idb.get(k), vecchio = PS.find(b => b.id === id) || (c && c.docs.find(b => b.id === id));
  const nuovo = cambia(vecchio ? cp(vecchio) : null); if (!nuovo) return;
  if (taglioAttivo && nuovo.data >= taglioAttivo) return;
  PS = PS.filter(b => b.id !== id).concat([nuovo]);
  if (c) { c.docs = c.docs.filter(b => b.id !== id).concat([nuovo]); await idb.set(k, c); }
  unisciP(); ridisegnaFn();
}
/* prenotazione fuori dal tempo reale: prima di modificarla si legge la versione sul server (1 lettura).
   Se un altro dispositivo l'ha cambiata (es. annullata o già confermata), si aggiorna la copia e non si scrive niente:
   così una schermata vecchia non riporta in vita un annullo o dati superati. */
async function aggiornatoDaServer(b) {
  let s;
  try { s = await getDocFromServer(doc(colP, b.id)); }
  catch (e) { toast('Senza connessione non si possono modificare gli appuntamenti più vecchi di ' + GIORNI_P + ' giorni.'); return false; }
  if (!s.exists()) { toast('Questo appuntamento non esiste più.'); return false; }
  const d = s.data();
  if (['stato', 'presenza', 'importo', 'confermataIl', 'data', 'ini', 'staff'].every(k => JSON.stringify(d[k]) === JSON.stringify(b[k]))) return true;
  await storicoAggiorna(b.id, () => d);
  toast('Questo appuntamento era stato cambiato da un altro dispositivo: ora vedi i dati aggiornati. Se serve, ripeti l’operazione.');
  return false;
}
/* comunicazioni senza data di creazione (non rientrano tra le ultime 20): cercate una volta sola, poi salvate qui */
async function avvisiSenzaData() {
  const k = chiaveC('avvisiSenzaData'); let c = await idb.get(k);
  if (!c) { try { const s = await getDocs(colA); c = { docs: s.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(a => !('creato' in a)) }; idb.set(k, c); } catch (e) { return; } }
  AVs = c.docs;
}
function avvisoTolto(id) {
  AVs = AVs.filter(a => a.id !== id); unisciAV();
  const k = chiaveC('avvisiSenzaData'); idb.get(k).then(c => { if (c) { c.docs = c.docs.filter(a => a.id !== id); idb.set(k, c); } });
}
/* gli orari occupati passati non servono più: una volta al giorno si cancellano quelli più vecchi di 30 giorni */
async function pulisciBusy() {
  try { if (localStorage.getItem('pulisciBusy') === iso(new Date())) return; localStorage.setItem('pulisciBusy', iso(new Date())); } catch (e) {}
  try { const s = await getDocs(query(colB, where('data', '<', giorniFa(30)), limit(400))); if (s.size) { const w = writeBatch(db); s.docs.forEach(d => w.delete(d.ref)); await w.commit(); } } catch (e) {}
  /* segnaposto delle fasce tolte (data "x<giorno>"): dopo 30 giorni non servono più */
  try { const s = await getDocs(query(colB, where('data', '>=', 'x'), where('data', '<', 'x' + giorniFa(30)), limit(400))); if (s.size) { const w = writeBatch(db); s.docs.forEach(d => w.delete(d.ref)); await w.commit(); } } catch (e) {}
  /* riepiloghi dei giorni passati da più di 30 giorni e giorni completi già passati */
  try { const s = await getDocs(query(colGi, where(documentId(), '<', giorniFa(30)), limit(400))); if (s.size) { const w = writeBatch(db); s.docs.forEach(d => w.delete(d.ref)); await w.commit(); } } catch (e) {}
  try { const s = await getDocFromServer(refPieni), g = (s.exists() && s.data().g) || {}, vecchi = Object.keys(g).filter(k => k < iso(new Date())); if (vecchi.length) await setDoc(refPieni, { g: Object.fromEntries(vecchi.map(k => [k, deleteField()])) }, { merge: true }); } catch (e) {}
}
/* ----- Riepilogo per giorno degli orari occupati (vedi window.RIEP in seed.js) -----
   Ogni modifica dell'agenda (nuovo, sposta, annulla, fasce bloccate, assenze) aggiorna anche giorni/<data> e i giorni completi
   (calendario/pieni), nella stessa transazione: così l'app legge 1 documento per giorno ed è sempre allineata.
   cambi = [{ data, id, v }] con v = { i, f, s } per mettere, null per togliere. altro(tx) = le altre scritture (prenotazione, busy).
   Se il riepilogo è già giusto (es. riparazione già fatta) non lo si riscrive. */
const giornoVero = d => /^\d{4}-\d\d-\d\d$/.test(String(d || ''));
async function conRiepilogo(cambi, altro) {
  const gg = [...new Set(cambi.filter(c => giornoVero(c.data)).map(c => c.data))];
  await runTransaction(db, async tx => {
    const letti = {};
    for (const d of gg) { const s = await tx.get(doc(colGi, d)); letti[d] = (s.exists() && s.data().o) || {}; }
    if (altro) altro(tx);
    const pieni = {};
    gg.forEach(d => {
      const prima = letti[d], o = Object.assign({}, prima), campo = {};
      cambi.filter(c => c.data === d).forEach(c => { if (c.v) { o[c.id] = c.v; campo[c.id] = c.v; } else { delete o[c.id]; campo[c.id] = deleteField(); } });
      const cambiati = Object.keys(campo).filter(id => JSON.stringify(prima[id] || null) !== JSON.stringify(o[id] || null));
      if (!cambiati.length) return;
      tx.set(doc(colGi, d), { o: Object.fromEntries(cambiati.map(id => [id, campo[id]])), agg: Date.now() }, { merge: true });
      pieni[d] = window.RIEP.valorePieni(C, d, o) || deleteField();
    });
    if (Object.keys(pieni).length) tx.set(refPieni, { g: pieni }, { merge: true });
  });
}
/* Prenotazioni fatte o annullate da app vecchie (non scrivono il riepilogo): il gestionale le riporta nel riepilogo appena le vede.
   Le prenotazioni nuove hanno riep: 1 e sono già a posto. */
const riparate = new Set();
let salOk = ''; /* impostazioni vere del salone arrivate dal server (stringa di soloRiepilogo), '' = non ancora */
function ripara(b) {
  if (!salOk || !b || !b.id || b.riep || b.uid === 'manuale' || !giornoVero(b.data) || b.data < iso(new Date())) return;
  const chiave = [b.id, b.stato, b.data, b.ini, b.fine, b.staff].join('|'); if (riparate.has(chiave)) return; riparate.add(chiave);
  conRiepilogo([{ data: b.data, id: b.id, v: b.stato === 'annullata' ? null : { i: b.ini, f: b.fine, s: b.staff } }]).catch(() => riparate.delete(chiave));
}
/* Allineamento completo del riepilogo con gli orari occupati uno per uno (raccolta "busy", che tutte le app scrivono):
   la prima volta (così entrano le prenotazioni già esistenti) e quando cambia soloRiepilogo (acceso se manca).
   Lo fa il gestionale da solo, una volta; costa una lettura per ogni orario occupato futuro, poi mai più. */
let allineando = false;
async function allineaRiepilogo(forza) {
  if (allineando) return; allineando = true;
  try {
    const solo = C.soloRiepilogo !== false;
    if (!forza) { const s = await getDocFromServer(refRiep), st = s.exists() ? s.data() : {}; if (st.allineato && (!solo || st.solo)) return; }
    const oggiK = iso(new Date());
    const [bs, gs] = await Promise.all([getDocs(query(colB, where('data', '>=', oggiK), where('data', '<', '9'))), getDocs(query(colGi, where(documentId(), '>=', oggiK)))]);
    const per = {};
    bs.docs.forEach(d => { const x = d.data(); if (x.tipo === 'tolto' || !giornoVero(x.data)) return; (per[x.data] = per[x.data] || {})[d.id] = { i: x.ini, f: x.fine, s: x.staff }; });
    gs.docs.forEach(d => { if (giornoVero(d.id) && !per[d.id]) per[d.id] = {}; });
    for (const k of Object.keys(per).sort()) {
      await runTransaction(db, async tx => {
        const s = await tx.get(doc(colGi, k)), o = (s.exists() && s.data().o) || {}, giusto = Object.assign({}, per[k]);
        /* voce nel riepilogo ma non tra quelle lette: si tiene solo se l'orario occupato esiste ancora (scritto un attimo fa) */
        for (const id of Object.keys(o)) if (!giusto[id]) { const b = await tx.get(doc(colB, id)); if (b.exists() && b.data().data === k && b.data().tipo !== 'tolto') giusto[id] = o[id]; }
        const firmaO = x => JSON.stringify(Object.keys(x).sort().map(id => [id, x[id].i, x[id].f, x[id].s]));
        if (firmaO(o) !== firmaO(giusto)) tx.set(doc(colGi, k), { o: giusto, agg: Date.now() });
        tx.set(refPieni, { g: { [k]: window.RIEP.valorePieni(C, k, giusto) || deleteField() } }, { merge: true });
      });
    }
    await setDoc(refRiep, { allineato: Date.now(), solo }, { merge: true });
  } catch (e) { /* senza connessione o servizio sospeso: si riprova alla prossima apertura */ }
  finally { allineando = false; }
}
/* privacy: le prenotazioni si conservano al massimo 24 mesi dall'appuntamento.
   - a ogni apertura si tolgono dalla copia salvata su questo dispositivo quelle più vecchie (anche se le ha cancellate un altro dispositivo);
   - una volta al giorno si cancellano da Firebase, al massimo 400 alla volta.
   La data di oggi è quella del server del sito: se il dispositivo non è d'accordo (più di 2 giorni di differenza) o il server non risponde,
   non si cancella niente. Punti Fidelity, clienti, rubrica, avvisi e galleria non si toccano. */
const MESI_STORICO = 24;
/* Punti Fidelity scaduti da più di un mese: non cambiano più nessun saldo, quindi si tolgono da Firebase (un dispositivo nuovo non li scarica più).
   Per ogni cliente si sceglie una data "da cui si contano i movimenti": prima di quella data tutti i punti sono scaduti da almeno un mese
   (con la scadenza scelta nelle impostazioni: dopo N mesi o annuale) e, togliendo i movimenti più vecchi, i punti ancora validi
   (quanti, con quale scadenza) e i punti tolti in sospeso restano identici; se non è così si aspetta. La data si salva in fidelity/chiusure,
   così anche i dispositivi che hanno ancora salvati i movimenti vecchi li ignorano. I movimenti annullati da più di 30 giorni si cancellano.
   Una volta al giorno, con la data del server, le impostazioni vere del salone e i punti aggiornati dal server. */
const MAX_PULIZIA_PUNTI = 2000;
const filtraPunti = () => { FM = FMtutti.filter(m => !m.annullato && !(PUNTI_DA && PUNTI_DA[m.uid] && m.data < PUNTI_DA[m.uid])); };
function provaPulizia() { if (puntiServer && chiusureOk && salOk && !pulitoPunti) { pulitoPunti = true; setTimeout(pulisciPunti, 20000); } }
async function pulisciPunti() {
  if (!chiusureOk || !salOk || !C.fidelity || !FMtutti.length) return;
  const oggi = await oggiServer(); if (!oggi) return;
  const oggiK = iso(oggi), f = C.fidelity, FID = window.FID, DA = PUNTI_DA || {};
  try { if (localStorage.getItem('pulisciPunti') === oggiK) return; } catch (e) {}
  const prima = k => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() - 1); return iso(d); };
  const morto = k => FID.piuMesi(FID.scadDi(k, f), 1) <= oggiK;
  /* "fine" = primo giorno i cui punti non sono ancora scaduti da un mese: tutti i giorni prima lo sono */
  let fine = oggiK; for (let i = 0; i < 4000 && !morto(prima(fine)); i++) fine = prima(fine);
  const firma = L => { const s = FID.saldo(L, f, oggiK); return JSON.stringify([s.vivi, s.debito]); };
  const per = {}, nuovi = {}, via = [];
  FMtutti.forEach(m => {
    if (DA[m.uid] && m.data < DA[m.uid]) { via.push(m.id); return; } /* già fuori conto: rimasti solo su questo dispositivo */
    if (m.annullato) { if ((+m.agg || 0) < oggi.getTime() - 30 * 864e5) via.push(m.id); return; }
    if (m.uid && typeof m.data === 'string') (per[m.uid] = per[m.uid] || []).push(m);
  });
  if (morto(prima(fine))) for (const [uid, L] of Object.entries(per)) {
    const tutti = firma(L), date = [...new Set(L.map(m => m.data).filter(d => d < fine))].sort().reverse();
    for (const K of [fine].concat(date)) {
      if (K <= (DA[uid] || '')) break;
      const resto = L.filter(m => m.data >= K); if (resto.length === L.length) break;
      if (firma(resto) === tutti) { nuovi[uid] = K; L.forEach(m => { if (m.data < K) via.push(m.id); }); break; }
    }
  }
  try {
    if (Object.keys(nuovi).length) await setDoc(doc(db, 'saloni', SALONE, 'fidelity', 'chiusure'), { k: nuovi, agg: Date.now() }, { merge: true });
    const lista = [...new Set(via)].slice(0, MAX_PULIZIA_PUNTI);
    for (let i = 0; i < lista.length; i += 400) { const w = writeBatch(db); lista.slice(i, i + 400).forEach(id => w.delete(doc(colF, id))); await w.commit(); }
    if (lista.length) {
      const tolti = new Set(lista), k = chiaveC('punti'), c = await idb.get(k);
      if (c) { lista.forEach(id => delete c.docs[id]); await idb.set(k, c); }
      FMtutti = FMtutti.filter(m => !tolti.has(m.id)); filtraPunti();
    }
    try { localStorage.setItem('pulisciPunti', oggiK); } catch (e) {}
  } catch (e) { /* es. servizio sospeso o senza connessione: si riprova alla prossima apertura */ }
}
async function oggiServer() {
  try {
    const r = await fetch(location.href.split('#')[0], { method: 'HEAD', cache: 'no-store' });
    const d = new Date(r.headers.get('date') || '');
    if (isNaN(d) || Math.abs(d - Date.now()) > 2 * 864e5) return null;
    return d;
  } catch (e) { return null; }
}
const limiteStorico = d => iso(new Date(d.getFullYear(), d.getMonth() - MESI_STORICO, d.getDate()));
async function pulisciStorico() {
  await storicoPronto;
  const oggi = await oggiServer(); if (!oggi) return;
  const lim = limiteStorico(oggi), vecchia = b => typeof b.data === 'string' && b.data < lim;
  if (PS.some(vecchia)) {
    PS = PS.filter(b => !vecchia(b));
    const k = chiaveC('storicoP'), c = await idb.get(k);
    if (c) { c.docs = c.docs.filter(b => !vecchia(b)); await idb.set(k, c); }
    unisciP(); ridisegnaFn();
  }
  const oggiK = iso(oggi);
  try { if (localStorage.getItem('pulisciStorico') === oggiK) return; } catch (e) {}
  try {
    const s = await getDocs(query(colP, where('data', '<', lim), limit(400)));
    const da = s.docs.filter(d => vecchia(d.data()));
    if (da.length) { const w = writeBatch(db); da.forEach(d => w.delete(d.ref)); await w.commit(); }
    try { localStorage.setItem('pulisciStorico', oggiK); } catch (e) {}
  } catch (e) { /* es. servizio sospeso: si riprova alla prossima apertura */ }
}
/* se qualcosa sembra non aggiornato: svuota i dati salvati sul dispositivo e ricarica tutto */
/* si riscaricano agenda, fasce bloccate, clienti, pacchetti e l'ultimo mese di storico; punti, rubrica e storico più vecchio restano salvati
   (si aggiornano già da soli). Costa circa un decimo di un riscaricamento completo. */
async function ricaricaTutto() {
  for (const n of ['agendaP', 'agendaB', 'clienti', 'avvisiSenzaData', 'pacchetti']) await idb.del(chiaveC(n));
  const k = chiaveC('storicoP'), c = await idb.get(k), da = giorniFa(GIORNI_P + 30);
  if (c) { c.docs = c.docs.filter(b => !(b.data >= da)); if (c.fino > da) c.fino = da; await idb.set(k, c); }
  try { localStorage.removeItem('pulisciBusy'); localStorage.removeItem('pulisciStorico'); localStorage.removeItem('pulisciAvvisi'); localStorage.removeItem('pacManut-' + SALONE); } catch (e) {}
  location.reload();
}
