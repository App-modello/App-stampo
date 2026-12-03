/* Calcoli senza rete: orari (fuso di Roma), silenzio, testi, saldo Fidelity. Si provano con "npm test". */
export const FUSO = 'Europe/Rome';
const p2 = n => String(n).padStart(2, '0');
/* creato una volta sola: costruirlo a ogni calcolo consumerebbe troppo tempo di Cloudflare */
let formato;
/* ora di Roma di un istante: { k: 'AAAA-MM-GG', m: minuti dalla mezzanotte } */
export function roma(ms) {
  formato = formato || new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o = {}; for (const x of formato.formatToParts(new Date(ms))) o[x.type] = x.value;
  return { k: `${o.year}-${o.month}-${o.day}`, m: +o.hour * 60 + +o.minute };
}
/* istante (ms) di un giorno e minuto dell'ora di Roma */
export function istante(k, minuti) {
  const [y, mo, d] = k.split('-').map(Number), finto = Date.UTC(y, mo - 1, d, 0, minuti);
  let t = finto;
  for (let i = 0; i < 2; i++) { const r = roma(t), v = Date.UTC(...r.k.split('-').map((x, j) => j === 1 ? x - 1 : +x), 0, r.m); t += finto - v; }
  return t;
}
export const piuGiorni = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hm = m => p2(Math.floor(m / 60)) + ':' + p2(m % 60);
const aMin = t => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

export function inSilenzio(sil, ms) {
  if (!sil || !sil.da || !sil.a || sil.da === sil.a) return false;
  const m = roma(ms).m, da = aMin(sil.da), a = aMin(sil.a);
  return da < a ? (m >= da && m < a) : (m >= da || m < a);
}
/* primo istante fuori dal silenzio */
export function fineSilenzio(sil, ms) {
  if (!inSilenzio(sil, ms)) return ms;
  const r = roma(ms), a = aMin(sil.a);
  return istante(r.m < a ? r.k : piuGiorni(r.k, 1), a);
}

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export function valoriPromemoria(p, salone, adesso) {
  const oggi = roma(adesso).k, [y, mo, d] = p.data.split('-').map(Number), gs = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const ora = hm(p.ini), giorno = `${GIORNI[gs]} ${d} ${MESI[mo - 1]}`;
  const quando = (p.data === oggi ? 'oggi' : p.data === piuGiorni(oggi, 1) ? 'domani' : `${GIORNI[gs]} ${d}`) + ' alle ' + ora;
  return { nome: p.nome || '', quando, ora, giorno, servizi: (p.servizi || []).map(s => s.nome).join(', '), operatore: p.staffNome || '', salone };
}
export const testo = (t, v) => String(t || '').replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] !== undefined && v[k] !== null ? String(v[k]) : '');

/* appuntamenti che hanno il promemoria nei minuti (da, a]: { giorno: [minuti d'inizio] } */
export function minutiDovuti(prima, da, a) {
  const out = {};
  for (let t = Math.floor(da / 60000) * 60000 + 60000; t <= a; t += 60000) { const r = roma(t + prima * 60000); (out[r.k] = out[r.k] || []).push(r.m); }
  return out;
}

/* saldo Fidelity: uguale a FID.saldo di seed.js */
const piuMesi = (k, m) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
/* scadenza: f = numero di mesi (vecchio modo) oppure { scadenzaTipo, validitaMesi, scadenzaMese } come in seed.js */
export function scadDi(data, f) {
  const c = typeof f === 'object' && f ? f : { validitaMesi: f };
  if (c.scadenzaTipo !== 'anno') return piuMesi(data, c.validitaMesi || 12);
  const n = Number(c.scadenzaMese), m = n >= 0 && n <= 12 ? Math.floor(n) : 3, a = Number(String(data).slice(0, 4)) + 1;
  return m === 12 ? (a + 1) + '-01-01' : a + '-' + String(m + 1).padStart(2, '0') + '-01';
}
export function saldo(movs, f, oggi) {
  const L = movs.slice().sort((a, b) => (a.data + (a.punti < 0 ? 1 : 0) + (a.ts || 0)).localeCompare(b.data + (b.punti < 0 ? 1 : 0) + (b.ts || 0)));
  const cred = []; let debito = 0;
  for (const m of L) {
    /* i punti tolti che non trovano punti più vecchi da cui scalare (es. punti con data futura) si scalano dai successivi */
    if (m.punti > 0) { const c = { scad: scadDi(m.data, f), resto: m.punti }, x = Math.min(c.resto, debito); c.resto -= x; debito -= x; cred.push(c); }
    else if (m.punti < 0) { let da = -m.punti; for (const c of cred) { if (c.scad <= m.data || !c.resto) continue; const x = Math.min(c.resto, da); c.resto -= x; da -= x; if (!da) break; } debito += da; }
  }
  return cred.filter(c => c.scad > oggi).reduce((a, c) => a + c.resto, 0);
}

/* appuntamenti fissati, annullati o spostati dal salone: testi di partenza (uguali a seed.js) */
export const CAMBI = {
  nuovo: { titolo: 'Nuovo appuntamento', testo: 'Ciao {{nome}}, {{salone}} ti ha fissato un appuntamento {{quando}} con {{operatore}}. Lo trovi nell’app.' },
  annullato: { titolo: 'Appuntamento annullato', testo: 'Ciao {{nome}}, il tuo appuntamento di {{quando}} da {{salone}} è stato annullato. Apri l’app per prenotarne un altro.' },
  spostato: { titolo: 'Appuntamento spostato', testo: 'Ciao {{nome}}, il tuo appuntamento da {{salone}} è stato spostato a {{quando}} con {{operatore}}.' }
};
function cambi(c) {
  c = c || {};
  const t = k => { const x = Object.assign({}, CAMBI[k], c[k]); if (!String(x.testo || '').trim()) x.testo = CAMBI[k].testo; return x; };
  return { attivo: c.attivo !== false, nuovo: t('nuovo'), annullato: t('annullato'), spostato: t('spostato') };
}

/* impostazioni del gestionale, con i valori di partenza se mancano (uguali a seed.js) */
export function impostazioni(n) {
  n = n || {};
  return {
    cambi: cambi(n.cambi),
    attive: n.attive === true,
    promemoria: (n.promemoria || []).filter(r => r && r.attivo && r.prima >= 1 && String(r.testo || '').trim()),
    comunicazioni: n.comunicazioni !== false,
    punti: Object.assign({ attivo: true, testo: 'Hai ricevuto {{punti}} punti! Ora ne hai {{saldo}}.' }, n.punti),
    inattivi: Object.assign({ attivo: false, giorni: 45, testo: '' }, n.inattivi),
    silenzio: n.silenzio || { da: '21:00', a: '08:30' }
  };
}
