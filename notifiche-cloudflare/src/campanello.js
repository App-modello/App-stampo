/* Campanello: subito dopo un salvataggio (punti, spostamento, annullamento, comunicazione) il gestionale avvisa qui
   "c'è una novità, vai a guardare". Non porta dati: i testi si leggono sempre da Firebase.
   Si accetta solo con il pass di Firebase (accesso al gestionale) di chi gestisce quel salone; il pass non si salva da nessuna parte.
   Se il campanello si perde, la novità la trova lo stesso il giro di ogni minuto, con i tempi di sempre. */
import { Giro } from './salone.js';
import { Google } from './google.js';

const CHIAVI = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const PAUSA = 10000;            /* al massimo un giro da campanello ogni 10 secondi per salone */
const VALE_SI = 7 * 864e5;      /* chi gestisce il salone si ricontrolla ogni 7 giorni */
const VALE_NO = 3600000;        /* chi non lo gestisce (es. un cliente dell'app) si ricontrolla dopo un'ora */
const RILEGGI = 10000;          /* controlli su Firebase di persone nuove: al massimo uno ogni 10 secondi per salone */
const INTESTAZIONI = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400' };
const risposta = (stato, testo) => new Response(testo || null, { status: stato, headers: INTESTAZIONI });

const daB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = s => { try { return JSON.parse(new TextDecoder().decode(daB64(s))); } catch { return null; } };

/* chiavi pubbliche di Google per controllare i pass, tenute in memoria (cambiano ogni qualche giorno) */
let chiavi = { fino: 0, k: {} }, cercate = 0;
async function chiave(env, kid) {
  const ora = Date.now();
  if (chiavi.k[kid] && chiavi.fino > ora) return chiavi.k[kid];
  if (ora - cercate < 60000 && chiavi.fino > ora) return null;   /* codice sconosciuto: non si richiede a Google a ogni chiamata */
  cercate = ora;
  const r = await fetch(env.PROVA_CHIAVI || CHIAVI, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('chiavi Google ' + r.status);
  const eta = Number((/max-age=(\d+)/.exec(r.headers.get('Cache-Control') || '') || [])[1]) || 3600;
  const k = {};
  for (const j of (await r.json()).keys || []) k[j.kid] = await crypto.subtle.importKey('jwk', j, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  chiavi = { fino: ora + Math.min(eta, 86400) * 1000, k };
  return k[kid] || null;
}

/* controlla il pass (ID token di Firebase Authentication): firma di Google, progetto, scadenza */
export async function controllaPass(env, pass, saloni, adesso = Date.now()) {
  const parti = String(pass || '').split('.');
  if (parti.length !== 3 || pass.length > 4096) return null;
  const h = json(parti[0]), p = json(parti[1]), sec = adesso / 1000;
  if (!h || !p || h.alg !== 'RS256' || !h.kid) return null;
  const conf = saloni.find(s => s.progetto === p.aud);
  if (!conf || p.iss !== 'https://securetoken.google.com/' + p.aud) return null;
  if (!(p.exp > sec) || !(p.iat <= sec + 300) || !(p.auth_time <= sec + 300)) return null;
  if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) return null;
  const k = await chiave(env, h.kid); if (!k) return null;
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, daB64(parti[2]), new TextEncoder().encode(parti[0] + '.' + parti[1]));
  return ok ? { conf, uid: p.sub } : null;
}

export async function campanello(req, env, ctx) {
  const url = new URL(req.url);
  if (url.pathname !== '/campanello') return risposta(404);
  if (req.method === 'OPTIONS') return risposta(204);
  if (req.method !== 'POST') return risposta(405);
  const saloni = JSON.parse(env.SALONI || '[]');
  let chi;
  try { chi = await controllaPass(env, (req.headers.get('Authorization') || '').replace(/^Bearer /, ''), saloni); }
  catch (e) { console.log(JSON.stringify({ ev: 'errore', passo: 'campanello', motivo: e.message })); return risposta(503); }
  if (!chi) return risposta(401);
  const { conf, uid } = chi, S = conf.id, ora = Date.now();
  const st = Object.fromEntries((await env.DB.prepare("SELECT k,v FROM stato WHERE salone=?1 AND k IN ('suonato','gestori','nonGestori','gestoriLetti')").bind(S).all()).results.map(r => [r.k, r.v]));
  const salva = (k, v) => env.DB.prepare('INSERT OR REPLACE INTO stato VALUES (?1,?2,?3)').bind(S, k, typeof v === 'string' ? v : JSON.stringify(v));

  /* è di chi gestisce il salone? (documento admin/<uid> in Firebase, come per entrare nel gestionale) */
  const gestori = JSON.parse(st.gestori || '{}'), non = JSON.parse(st.nonGestori || '{}');
  if (!(gestori[uid] > ora - VALE_SI)) {
    if (non[uid] > ora - VALE_NO) return risposta(403);
    if (ora - Number(st.gestoriLetti || 0) < RILEGGI) return risposta(429);
    const g = new Google(env, conf, ora, 3);
    const d = await g.documento(`saloni/${conf.salone}/admin/${uid}`, ['nome']).catch(() => undefined);
    if (d === undefined) return risposta(503);
    const pulisci = (o, vale) => { for (const k in o) if (!(o[k] > ora - vale)) delete o[k]; const l = Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 99); return Object.fromEntries(l); };
    if (!d) { const n = pulisci(non, VALE_NO); n[uid] = ora; await env.DB.batch([salva('nonGestori', n), salva('gestoriLetti', String(ora))]); return risposta(403); }
    const n = pulisci(gestori, VALE_SI); n[uid] = ora;
    await env.DB.batch([salva('gestori', n), salva('gestoriLetti', String(ora))]);
  }

  /* si segna subito: se adesso non si può fare il giro, lo fa quello del minuto dopo */
  await salva('suonato', String(ora)).run();
  if (ora - Number(st.suonato || 0) < PAUSA) return risposta(202, 'dopo');
  ctx.waitUntil(new Giro(env, conf, ora).esegui().then(esito => { if (esito === 'occupato') console.log(JSON.stringify({ salone: S, ev: 'campanello', esito })); },
    e => console.log(JSON.stringify({ salone: S, ev: 'errore', passo: 'campanello', motivo: e.message }))));
  return risposta(202, 'ok');
}
