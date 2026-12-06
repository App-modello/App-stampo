/* Prova del campanello con dati finti: motore vero di Cloudflare (miniflare), emulatore di Firestore, finte chiavi di Google e finta consegna.
   Uso: node prove/prova-campanello.mjs <cartella node_modules con miniflare ed esbuild> [indirizzo emulatore]  */
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const qui = path.dirname(fileURLToPath(import.meta.url)), req = createRequire(path.join(path.resolve(process.argv[2]), 'x.js'));
const { Miniflare } = req('miniflare'), esbuild = req('esbuild'), EMU = process.argv[3] || 'http://127.0.0.1:8085';
const PROG = 'demo-notifiche', RAD = `projects/${PROG}/databases/(default)/documents`, SAL = 'saloni/prova';
let ok = 0, ko = 0; const ctl = (n, v, extra) => { v ? ok++ : ko++; console.log(v ? 'OK ' : 'NO ', n, v ? '' : extra === undefined ? '' : JSON.stringify(extra)); };
const aspetta = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Firestore finto ---------- */
/* il gestionale aggiornato scrive anche l'ora del server (modS, creatoS, aggS) */
const conOra = (p, d) => { const x = { ...d };
  if (/\/prenotazioni\//.test(p) && d.modSalone) x.modS = { __ts: d.modSalone };
  if (/\/avvisi\//.test(p) && d.creato) x.creatoS = { __ts: d.creato };
  if (/\/punti\//.test(p) && d.agg && d.id) x.aggS = { __ts: d.agg };
  return x; };
const val = v => v && v.__ts ? { timestampValue: new Date(v.__ts).toISOString() } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(Math.round(v)) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: campi(v) } };
const campi = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
async function scrivi(l) { const r = await fetch(`${EMU}/v1/${RAD}:commit`, { method: 'POST', headers: H, body: JSON.stringify({ writes: l.map(([p, d0, solo]) => [p, conOra(p, d0), solo]).map(([p, d, solo]) => ({ update: { name: `${RAD}/${p}`, fields: campi(d) }, ...(solo ? { updateMask: { fieldPaths: Object.keys(d) } } : {}) })) }) }); if (!r.ok) throw new Error(await r.text()); }

/* ---------- chiavi di Google finte (quelle vere firmano i pass di Firebase) ---------- */
const vera = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), falsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...vera.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
let chiaviChieste = 0;
const srvChiavi = http.createServer((q, r) => { chiaviChieste++; r.setHeader('Cache-Control', 'public, max-age=20000'); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ keys: [jwk] })); }).listen(0, '127.0.0.1');
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function pass(uid, cambia = {}, chiave = vera.privateKey, kid = 'k1') {
  const s = Math.floor(Date.now() / 1000);
  const corpo = b64({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROG, aud: PROG, auth_time: s - 100, user_id: uid, sub: uid, iat: s - 10, exp: s + 3600, ...cambia });
  return corpo + '.' + crypto.sign('sha256', Buffer.from(corpo), chiave).toString('base64url');
}

/* ---------- consegna finta e passaggio verso l'emulatore (per contare le letture) ---------- */
let inviati = [], percorsi = [];
const corpo = q => new Promise(r => { const l = []; q.on('data', d => l.push(d)); q.on('end', () => r(Buffer.concat(l).toString())); });
const fcm = http.createServer(async (q, r) => { const b = JSON.parse(await corpo(q)); inviati.push({ t: b.message.token, ora: Date.now(), titolo: b.message.notification.title, corpo: b.message.notification.body }); r.setHeader('Content-Type', 'application/json'); r.end('{"name":"x"}'); }).listen(0, '127.0.0.1');
const pass2 = http.createServer(async (q, r) => { const b = await corpo(q); percorsi.push(q.url + ' ' + b.slice(0, 300)); const x = await fetch(EMU + q.url, { method: q.method, headers: H, body: b || undefined }); r.statusCode = x.status; r.setHeader('Content-Type', 'application/json'); r.end(await x.text()); }).listen(0, '127.0.0.1');
await aspetta(300);

const codice = esbuild.buildSync({ entryPoints: [path.join(qui, '../src/indice.js')], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
const uscite = [];
const mf = new Miniflare({ modules: true, script: codice, compatibilityDate: '2026-08-01', d1Databases: ['DB'],
  bindings: { INVIO: 'vero', PROVA_FIRESTORE: 'http://127.0.0.1:' + pass2.address().port, PROVA_FCM: 'http://127.0.0.1:' + fcm.address().port, PROVA_CHIAVI: 'http://127.0.0.1:' + srvChiavi.address().port, SALONI: JSON.stringify([{ id: 'prova', progetto: PROG, salone: 'prova', nome: 'Salone' }]) },
  handleRuntimeStdio: (o, e) => { const f = d => String(d).split('\n').forEach(x => { const m = x.match(/\{.*\}/); if (m) try { uscite.push(JSON.parse(m[0])); } catch {} }); o.on('data', f); e.on('data', f); } });
const DB = await mf.getD1Database('DB');
for (const s of fs.readFileSync(path.join(qui, '../schema.sql'), 'utf8').replace(/^--.*$/gm, '').split(';').map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) await DB.prepare(s).run();
const W = await mf.getWorker();
const suona = async (tok, metodo = 'POST', dove = '/campanello') => { const r = await mf.dispatchFetch('https://radix-notifiche.prova.workers.dev' + dove, { method: metodo, headers: tok === undefined ? {} : { Authorization: 'Bearer ' + tok } }); return { s: r.status, t: await r.text(), h: r.headers }; };
const arriva = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const x = inviati.find(f); if (x) return x; await aspetta(100); } return null; };
const giro = () => W.scheduled({ scheduledTime: new Date(Date.now()), cron: '* * * * *' });
const leggiStato = async k => DB.prepare('SELECT v FROM stato WHERE salone=?1 AND k=?2').bind('prova', k).first('v');
const indietro = async () => DB.prepare("UPDATE stato SET v=CAST(CAST(v AS INTEGER)-20000 AS TEXT) WHERE salone='prova' AND k='suonato'").run();

/* ---------- dati finti: salone acceso, silenzio spento, un gestore e un cliente ---------- */
await fetch(`${EMU}/emulator/v1/projects/${PROG}/databases/(default)/documents`, { method: 'DELETE' });
const ora0 = Date.now(), domani = new Date(ora0 + 864e5).toISOString().slice(0, 10);
await scrivi([[SAL, { nome: 'Salone Prova', notifiche: { attive: true, comunicazioni: true, punti: { attivo: true, testo: 'Hai ricevuto {{punti}} punti! Ora ne hai {{saldo}}.' }, silenzio: { da: '00:00', a: '00:00' } } }],
  [`${SAL}/admin/gest1`, { nome: 'Titolare' }],
  [`${SAL}/clienti/c1`, { nome: 'Mario', notifiche: true, notVer: 2, promo: true, dispositivi: [{ token: 't1', os: 'android', agg: ora0 }] }],
  [`${SAL}/prenotazioni/A`, { id: 'A', uid: 'c1', data: domani, ini: 600, fine: 630, stato: 'ok', nome: 'Mario', staffNome: 'Simone', servizi: [{ nome: 'Taglio' }], creata: ora0 - 864e5 }],
  [`${SAL}/prenotazioni/B`, { id: 'B', uid: 'c1', data: domani, ini: 900, fine: 930, stato: 'ok', nome: 'Mario', staffNome: 'Simone', servizi: [{ nome: 'Piega' }], creata: ora0 - 864e5 }]]);
await giro();   /* primo giro: il programma si accende da adesso */
await aspetta(50);

/* 1. chiamate senza pass valido: rifiutate senza leggere Firebase né scrivere nella memoria */
const p0 = percorsi.length, s0 = await leggiStato('suonato');
const opz = await suona(undefined, 'OPTIONS');
ctl('richiesta preliminare del browser accettata (CORS)', opz.s === 204 && opz.h.get('access-control-allow-origin') === '*' && /Authorization/.test(opz.h.get('access-control-allow-headers')), opz.s);
ctl('altro indirizzo: 404, GET: 405', (await suona(undefined, 'POST', '/')).s === 404 && (await suona(undefined, 'GET')).s === 405);
const rif = [await suona(undefined), await suona('spazzatura'), await suona('a.b.c'), await suona(pass('gest1', {}, falsa.privateKey)), await suona(pass('gest1', { exp: Math.floor(Date.now() / 1000) - 10 })),
  await suona(pass('gest1', { aud: 'altro-progetto', iss: 'https://securetoken.google.com/altro-progetto' })), await suona(pass('gest1', { iss: 'https://securetoken.google.com/altro' })), await suona(pass('gest1', { sub: '' })), await suona(pass('gest1', {}, vera.privateKey, 'sconosciuta'))];
ctl('senza pass, pass falso, firmato da altri, scaduto, altro progetto: tutti 401', rif.every(r => r.s === 401), rif.map(r => r.s));
ctl('per questi nessuna lettura di Firebase e niente memoria', percorsi.length === p0 && (await leggiStato('suonato')) === s0, percorsi.slice(p0));
ctl('chiavi di Google chieste una volta sola (anche con codice sconosciuto)', chiaviChieste === 1, chiaviChieste);

/* 2. pass vero di un cliente dell'app (non gestisce il salone): rifiutato; il secondo tentativo non legge Firebase */
const c1 = await suona(pass('c1')), p1 = percorsi.length, c2 = await suona(pass('c1'));
ctl('cliente dell’app: 403, e non si ricontrolla su Firebase per un’ora', c1.s === 403 && c2.s === 403 && percorsi.length === p1, [c1.s, c2.s]);
const g0 = await suona(pass('gest1'));
ctl('controlli di persone nuove al massimo uno ogni 10 secondi (429)', g0.s === 429 && percorsi.length === p1, g0.s);
await DB.prepare("UPDATE stato SET v=CAST(CAST(v AS INTEGER)-20000 AS TEXT) WHERE salone='prova' AND k='gestoriLetti'").run();

/* 3. punti dati dal gestionale + campanello: notifica in pochi secondi */
await indietro();
const tp = Date.now();
await scrivi([[`${SAL}/punti/p1`, { id: 'p1', uid: 'c1', punti: 20, data: new Date().toISOString().slice(0, 10), ts: tp, agg: tp }]]);
const r1 = await suona(pass('gest1')); const n1 = await arriva(x => /punti/.test(x.corpo));
ctl('gestore: campanello accettato', r1.s === 202 && r1.t === 'ok', r1);
ctl('punti: notifica arrivata in meno di 5 secondi, testo giusto', n1 && n1.corpo === 'Hai ricevuto 20 punti! Ora ne hai 20.' && n1.ora - tp < 5000, n1 && { corpo: n1.corpo, dopo: n1.ora - tp });
const pa = percorsi.length; await indietro(); await suona(pass('gest1')); await aspetta(1500);
ctl('gestore già riconosciuto: non si rilegge il documento admin', !percorsi.slice(pa).some(x => /\/admin\//.test(x)), percorsi.slice(pa).filter(x => /admin/.test(x)));

/* 4. secondo campanello entro 10 secondi: niente giro subito, lo fa il giro del minuto */
await indietro(); await suona(pass('gest1')); await aspetta(1500);
const ts = Date.now();
await scrivi([[`${SAL}/prenotazioni/A`, { data: domani, ini: 660, fine: 690, staffNome: 'Marco', modSalone: ts, agg: ts }, true]]);
const r2 = await suona(pass('gest1')); await aspetta(1500);
ctl('campanello troppo vicino: risposta "dopo", nessun invio subito', r2.s === 202 && r2.t === 'dopo' && !inviati.some(x => /spostato/.test(x.corpo)), r2);
await giro(); const n2 = await arriva(x => /spostato/.test(x.corpo), 3000);
ctl('...e il giro del minuto lo prende subito, senza aspettare 2 minuti', n2 && /spostato a domani alle 11:00 con Marco/.test(n2.corpo), n2);

/* 5. comunicazione */
await indietro(); const tc = Date.now();
await scrivi([[`${SAL}/avvisi/n1`, { id: 'n1', tipo: 'avviso', titolo: 'Chiusura', testo: 'Lunedì siamo chiusi', creato: tc, scade: tc + 864e5 }]]);
await suona(pass('gest1')); const n3 = await arriva(x => x.titolo === 'Chiusura');
ctl('comunicazione: arrivata in meno di 5 secondi', n3 && n3.ora - tc < 5000, n3 && n3.ora - tc);

/* 6. campanello mentre un altro giro sta lavorando: lo recupera il giro dopo */
await indietro();
await DB.prepare("INSERT OR REPLACE INTO stato VALUES ('prova','blocco',?1)").bind(String(Date.now())).run();
const ta = Date.now();
await scrivi([[`${SAL}/prenotazioni/B`, { stato: 'annullata', annullataDa: 'salone', annullataIl: ta, modSalone: ta, agg: ta }, true]]);
const r3 = await suona(pass('gest1')); await aspetta(1500);
ctl('giro occupato: nessun invio doppio o perso', r3.s === 202 && !inviati.some(x => /annullato/.test(x.corpo)));
await DB.prepare("UPDATE stato SET v='0' WHERE salone='prova' AND k='blocco'").run();
await giro(); const n4 = await arriva(x => /annullato/.test(x.corpo), 3000);
ctl('...lo manda il giro successivo', !!n4, n4);

/* 6b. appuntamento fissato dal salone a un cliente dell'app (campo cambio = nuovo) */
await indietro(); const tn = Date.now();
await scrivi([[`${SAL}/prenotazioni/N1`, { id: 'N1', uid: 'c1', data: domani, ini: 720, fine: 750, stato: 'ok', nome: 'Mario', staffNome: 'Rossella', servizi: [{ nome: 'Colore' }], creata: tn, orig: 'salone', modSalone: tn, cambio: 'nuovo', agg: tn }]]);
await suona(pass('gest1')); const n5 = await arriva(x => /fissato/.test(x.corpo));
ctl('nuovo appuntamento fissato dal salone: notifica in pochi secondi, testo giusto', n5 && n5.titolo === 'Nuovo appuntamento' && n5.corpo === 'Ciao Mario, Salone Prova ti ha fissato un appuntamento domani alle 12:00 con Rossella. Lo trovi nell’app.' && n5.ora - tn < 5000, n5);
/* lo stesso appuntamento spostato poco dopo: "spostato", non di nuovo "nuovo" */
await indietro(); const tm = Date.now();
await scrivi([[`${SAL}/prenotazioni/N1`, { ini: 780, fine: 810, modSalone: tm, cambio: 'spostato', agg: tm }, true]]);
await suona(pass('gest1')); const n6 = await arriva(x => /spostato a domani alle 13:00 con Rossella/.test(x.corpo));
ctl('...poi spostato: avviso "spostato"', !!n6 && inviati.filter(x => /fissato/.test(x.corpo)).length === 1, n6);

/* 7. riepilogo */
const errori = uscite.filter(x => x.ev === 'errore');
ctl('nessun errore del programma', errori.length === 0, errori.slice(0, 3));
ctl('nessun doppione', new Set(inviati.map(x => x.t + x.corpo)).size === inviati.length, inviati.map(x => x.corpo));
ctl('nella memoria di Cloudflare non resta nessun pass', !(await DB.prepare("SELECT group_concat(v) v FROM stato").first('v') || '').includes('eyJ'));
console.log('riuscite', ok, 'fallite', ko);
await mf.dispose(); fcm.close(); pass2.close(); srvChiavi.close(); process.exit(ko ? 1 : 0);
