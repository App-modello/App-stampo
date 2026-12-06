/* Prova completa con dati finti: motore vero di Cloudflare (miniflare), emulatore di Firestore e finta consegna Firebase.
   Uso: node prove/prova-completa.mjs <cartella node_modules con miniflare ed esbuild> [indirizzo emulatore]  */
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as L from '../src/logica.js';
const qui = path.dirname(fileURLToPath(import.meta.url)), req = createRequire(path.join(path.resolve(process.argv[2]), 'x.js'));
const { Miniflare } = req('miniflare'), esbuild = req('esbuild'), EMU = process.argv[3] || 'http://127.0.0.1:8085';
const PROG = 'demo-notifiche', RAD = `projects/${PROG}/databases/(default)/documents`, SAL = 'saloni/prova';
let ok = 0, ko = 0; const ctl = (n, v, extra) => { v ? ok++ : ko++; console.log(v ? 'OK ' : 'NO ', n, v ? '' : extra === undefined ? '' : JSON.stringify(extra)); };

/* ---------- Firestore finto (emulatore) ---------- */
/* il gestionale aggiornato scrive anche l'ora del server (modS, creatoS, aggS): qui è l'ora della prova.
   gestNuovo = false simula un gestionale aperto che non ha ancora preso la versione nuova (solo ora del dispositivo). */
let gestNuovo = true;
const conOra = (p, d) => { if (!gestNuovo) return d; const x = { ...d };
  if (/\/prenotazioni\//.test(p) && d.modSalone) x.modS = { __ts: d.modSalone };
  if (/\/avvisi\//.test(p) && d.creato) x.creatoS = { __ts: d.creato };
  if (/\/punti\//.test(p) && d.agg && d.id) x.aggS = { __ts: d.agg };
  return x; };
const val = v => v && v.__ts ? { timestampValue: new Date(v.__ts).toISOString() } : v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: campi(v) } };
const campi = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
async function scrivi(l) { for (let i = 0; i < l.length; i += 200) { const r = await fetch(`${EMU}/v1/${RAD}:commit`, { method: 'POST', headers: H, body: JSON.stringify({ writes: l.slice(i, i + 200).map(([p, d0, solo]) => [p, conOra(p, d0), solo]).map(([p, d, solo]) => ({ update: { name: `${RAD}/${p}`, fields: campi(d) }, ...(solo ? { updateMask: { fieldPaths: Object.keys(d) } } : {}) })) }) }); if (!r.ok) throw new Error(await r.text()); } }
const togli = p => fetch(`${EMU}/v1/${RAD}/${p}`, { method: 'DELETE', headers: H });
const leggi = async p => (await (await fetch(`${EMU}/v1/${RAD}/${p}`, { headers: H })).json()).fields;

/* ---------- Firebase Cloud Messaging finto + conta delle chiamate ---------- */
let inviati = [], chiamate = 0, maxChiamate = 0, adesso = 0, guasti = {}, pesoMax = 0;
const corpo = q => new Promise(r => { const l = []; q.on('data', d => l.push(d)); q.on('end', () => r(Buffer.concat(l).toString())); });
const fcm = http.createServer(async (q, r) => {
  chiamate++; const b = JSON.parse(await corpo(q)), t = b.message.token; r.setHeader('Content-Type', 'application/json');
  if (t.startsWith('scaduto')) { r.statusCode = 404; return r.end('{"error":{"code":404,"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}'); }
  if (guasti[t] > 0) { guasti[t]--; r.statusCode = 503; return r.end('{}'); }
  inviati.push({ t, ora: adesso, titolo: b.message.notification.title, corpo: b.message.notification.body, pagina: b.message.data.pagina, canale: b.message.android.notification.channel_id, prova: b.validate_only, tag: b.message.android.notification.tag, ttl: b.message.android.ttl });
  r.end('{"name":"x"}');
}).listen(0, '127.0.0.1');
/* passaggio verso l'emulatore, per contare le chiamate e controllare che non si scarichino le foto */
const pass = http.createServer(async (q, r) => {
  chiamate++; const b = await corpo(q);
  const x = await fetch(EMU + q.url, { method: q.method, headers: H, body: b || undefined }), t = await x.text();
  pesoMax = Math.max(pesoMax, t.length); if (t.includes('FOTOFINTA')) ctl('foto scaricate per errore', false);
  r.statusCode = x.status; r.setHeader('Content-Type', 'application/json'); r.end(t);
}).listen(0, '127.0.0.1');
await new Promise(r => setTimeout(r, 300));

const codice = esbuild.buildSync({ entryPoints: [path.join(qui, '../src/indice.js')], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
let limiti = [], uscite = [];
const mf = new Miniflare({ modules: true, script: codice, compatibilityDate: '2026-08-01', d1Databases: ['DB'],
  bindings: { INVIO: 'vero', PROVA_FIRESTORE: 'http://127.0.0.1:' + pass.address().port, PROVA_FCM: 'http://127.0.0.1:' + fcm.address().port, SALONI: JSON.stringify([{ id: 'prova', progetto: PROG, salone: 'prova', nome: 'Salone' }]) },
  handleRuntimeStdio: (o, e) => { const f = d => String(d).split('\n').forEach(x => { const m = x.match(/\{.*\}/); if (!m) return; try { const j = JSON.parse(m[0]); if (j.ev === 'limiti') limiti.push(j); else uscite.push(j); } catch {} }); o.on('data', f); e.on('data', f); } });
const DB = await mf.getD1Database('DB');
for (const s of fs.readFileSync(path.join(qui, '../schema.sql'), 'utf8').replace(/^--.*$/gm, '').split(';').map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) await DB.prepare(s).run();
const W = await mf.getWorker();
const giro = async t => { adesso = t; chiamate = 0; const r = await W.scheduled({ scheduledTime: new Date(t), cron: '* * * * *' }); maxChiamate = Math.max(maxChiamate, chiamate); return r; };
const I = L.istante, vai = async (da, a) => { for (let t = da; t <= a; t += 60000) await giro(t); };
const di = (t, f) => inviati.filter(x => x.t === t && (!f || f(x)));
const conti = async () => JSON.parse((await DB.prepare("SELECT v FROM stato WHERE k='conti'").first('v')) || '{}');

/* ---------- dati finti ---------- */
const G = '2026-12-10', D1 = '2026-12-11', inizio = I(G, 480), vecchia = inizio - 20 * 864e5;
await fetch(`${EMU}/emulator/v1/projects/${PROG}/databases/(default)/documents`, { method: 'DELETE' });
const notifiche = { attive: false, promemoria: [{ id: 'r24', attivo: true, prima: 1440, titolo: 'Promemoria appuntamento', testo: 'Ciao {{nome}}, ti aspettiamo {{quando}} da {{salone}} per {{servizi}} con {{operatore}}.' }, { id: 'r1', attivo: true, prima: 60, titolo: 'Ci vediamo tra poco', testo: 'Alle {{ora}} da {{salone}}.' }],
  comunicazioni: true, punti: { attivo: true, testo: 'Hai ricevuto {{punti}} punti! Ora ne hai {{saldo}}.' }, inattivi: { attivo: true, giorni: 45, testo: 'Ciao {{nome}}, ci manchi!' }, silenzio: { da: '21:00', a: '08:00' } };
const salone = { nome: 'Salone Prova', notifiche, cover: 'FOTOFINTA' + 'x'.repeat(50000) };
const dopoAcceso = inizio + 10 * 60000, cli = [];
for (let i = 0; i < 320; i++) cli.push([`${SAL}/clienti/c${i}`, { nome: 'Nome' + i, notifiche: true, notVer: 2, promo: i >= 20 && i < 120, foto: 'FOTOFINTA' + 'x'.repeat(3000), dispositivi: [{ token: 't' + i, os: 'android', agg: dopoAcceso }] }]);
cli[3][1].dispositivi[0].agg = vecchia;                                             /* registrato prima dell'accensione */
cli[4][1].dispositivi.push({ token: 'scaduto4', os: 'ios', agg: dopoAcceso });      /* un telefono non più valido */
cli[5][1].notifiche = false;
delete cli[16][1].notVer; delete cli[16][1].promo;                                     /* app non ancora aggiornata */
cli[17][1].dispositivi[0].agg = inizio + 7 * 60000;                                  /* registrato tra il clic e quando Cloudflare se ne accorge */
cli[25][1].promo = false;                                                            /* assente che non vuole promozioni */
cli[30][1].notifiche = false;                                                        /* promozioni sì ma notifiche spente */
for (let i = 0; i < 30; i++) cli.push([`${SAL}/clienti/n${i}`, { nome: 'No' + i, notifiche: false, foto: 'FOTOFINTA' }]);
const pren = (id, uid, data, ini, x) => [`${SAL}/prenotazioni/${id}`, { id, uid, data, ini, fine: ini + 30, stato: 'ok', nome: uid.replace('c', 'Nome'), staffNome: 'Simone', servizi: [{ nome: 'Taglio', prezzo: 20 }, { nome: 'Piega' }], creata: vecchia, ...x }];
const base = [pren('A', 'c1', D1, 600), pren('B', 'c2', G, 660), pren('C', 'c6', G, 670, { stato: 'annullata' }), pren('D', 'manuale', G, 675), pren('E', 'c3', G, 665), pren('F', 'c4', G, 690), pren('N', 'c5', G, 690),
  pren('H', 'c7', D1, 540, { creata: I(G, 620) }), pren('M', 'c8', D1, 720), pren('P', 'c9', G, 780),
  pren('V1', 'c20', '2026-10-27', 600), pren('V2', 'c21', '2026-10-27', 600), pren('V3', 'c22', '2026-10-27', 600), pren('V4', 'c21', '2026-11-20', 600), pren('V5', 'c22', '2026-12-20', 600), pren('V6', 'c23', '2026-10-27', 630, { presenza: 'no' }), pren('V7', 'c24', '2026-10-26', 600), pren('V8', 'c25', '2026-10-26', 600), pren('Q', 'c16', G, 700), pren('T', 'c17', G, 705),
  pren('S1', 'c18', D1, 900), pren('S2', 'c19', D1, 930), pren('S3', 'c15', '2026-12-01', 600), pren('S4', 'c26', D1, 600), pren('S5', 'manuale', D1, 600)];
await scrivi([[SAL, salone], ...cli, ...base, [`${SAL}/avvisi/vecchia`, { id: 'vecchia', titolo: 'Vecchia', testo: 'x', creato: vecchia, scade: inizio + 9e9 }], [`${SAL}/punti/pv`, { id: 'pv', uid: 'c10', punti: 30, data: '2026-11-01', ts: 1, agg: vecchia }]]);

/* 1. interruttore spento: non parte niente */
await vai(inizio, inizio + 9 * 60000);
ctl('spento: nessun messaggio e 2 sole letture in 10 minuti', inviati.length === 0 && (await conti()).letture === 2, await conti());
/* 2. acceso alle 08:10 */
await scrivi([[SAL, { notifiche: { ...notifiche, attive: true } }, true]]);
await vai(inizio + 10 * 60000, I(G, 615));
const f = L.roma;
ctl('promemoria 24 ore prima, testo giusto', di('t1').length === 1 && di('t1')[0].corpo === 'Ciao Nome1, ti aspettiamo domani alle 10:00 da Salone Prova per Taglio, Piega con Simone.' && di('t1')[0].pagina === 'pm' && di('t1')[0].canale === 'promemoria', di('t1'));
ctl('arriva entro 3 minuti dall’orario', di('t1')[0] && di('t1')[0].ora - I(G, 600) <= 180000 && di('t1')[0].ora >= I(G, 600));
ctl('promemoria 1 ora prima', di('t2').length === 1 && di('t2')[0].corpo === 'Alle 11:00 da Salone Prova.', di('t2'));
ctl('annullato, manuale, notifiche spente, telefono di prima: niente', !di('t6').length && !di('t3').length && !di('t5').length);
ctl('niente comunicazioni e punti vecchi', !inviati.some(x => x.titolo === 'Vecchia' || /punti/.test(x.corpo)));
ctl('il promemoria scade all’inizio dell’appuntamento', /^\d+s$/.test(di('t2')[0] && di('t2')[0].ttl) && parseInt(di('t2')[0].ttl) <= 3600);
await scrivi([pren('R', 'c11', G, 755)]);
/* richiamo assenti (ultima visita 26/10 = 45 giorni fa) */
ctl('richiamo: solo chi manca da 45 giorni esatti', di('t24', x => /ci manchi/.test(x.corpo)).length === 1 && !inviati.some(x => /ci manchi/.test(x.corpo) && x.t !== 't24'), inviati.filter(x => /ci manchi/.test(x.corpo)));
await vai(I(G, 616), I(G, 655));
ctl('telefono non più valido tolto, l’altro resta e riceve', di('t4').length === 1 && (await leggi(`${SAL}/clienti/c4`)).dispositivi.arrayValue.values.length === 1 && (await leggi(`${SAL}/clienti/c4`)).foto);
/* 3. appuntamento spostato dopo il promemoria */
await vai(I(G, 656), I(G, 719));
await scrivi([[`${SAL}/prenotazioni/A`, { data: '2026-12-12', ini: 615 }, true]]);
/* 3b. il salone sposta un appuntamento e ne annulla altri (uno già passato, uno inserito a mano) alle 11:59 */
const annS = { stato: 'annullata', annullataDa: 'salone', annullataIl: I(G, 719), modSalone: I(G, 719) };
await scrivi([[`${SAL}/prenotazioni/S1`, { data: D1, ini: 960, fine: 990, staffNome: 'Marco', modSalone: I(G, 719) }, true], [`${SAL}/prenotazioni/S3`, annS, true], [`${SAL}/prenotazioni/S5`, annS, true]]);
/* S2 annullato da un gestionale aperto non ancora aggiornato (solo ora del dispositivo): si trova lo stesso nei 3 giorni di passaggio */
gestNuovo = false; await scrivi([[`${SAL}/prenotazioni/S2`, annS, true]]); gestNuovo = true;
/* 4. comunicazione alle 12:00 a 319 clienti, con un promemoria nel mezzo e due giri insieme */
guasti = { t100: 1, t101: 2 };
await scrivi([[`${SAL}/avvisi/n1`, { id: 'n1', tipo: 'avviso', titolo: 'Novità', testo: 'Nuovo servizio', creato: I(G, 720), scade: I(G, 2880) }]]);
await giro(I(G, 721)); await Promise.all([giro(I(G, 722)), giro(I(G, 722))]);
await vai(I(G, 723), I(G, 760));
const n1 = inviati.filter(x => x.titolo === 'Novità');
ctl('avviso a tutti i 317 che lo vogliono, una volta sola', n1.length === 317 && !n1.some(x => ['t16', 't5', 't30'].includes(x.t)) && new Set(n1.map(x => x.t)).size === 317, n1.length);
ctl('app non aggiornata: riceve il promemoria ma non gli avvisi', di('t16', x => /Alle 11:40/.test(x.corpo)).length === 1 && di('t16').length === 1, di('t16'));
ctl('telefono registrato appena dopo il clic sull’interruttore: promemoria sì', di('t17', x => /Alle 11:45/.test(x.corpo)).length === 1, di('t17'));
ctl('anche ai telefoni registrati prima e dopo un guasto di Firebase', ['t3', 't100', 't101'].every(t => n1.some(x => x.t === t)));
const prim = Math.min(...n1.map(x => x.ora)), ult = Math.max(...n1.filter(x => !['t100', 't101'].includes(x.t)).map(x => x.ora));
console.log('    primo telefono dopo', (prim - I(G, 720)) / 60000, 'min, ultimo dopo', (ult - I(G, 720)) / 60000, 'min');
ctl('spostato dal salone: avviso con la data nuova, entro 5 minuti anche senza campanello', di('t18', x => x.pagina === 'pm').length === 1 && di('t18', x => x.pagina === 'pm')[0].corpo === 'Ciao Nome18, il tuo appuntamento da Salone Prova è stato spostato a domani alle 16:00 con Marco.' && di('t18', x => x.pagina === 'pm')[0].titolo === 'Appuntamento spostato' && di('t18', x => x.pagina === 'pm')[0].canale === 'promemoria' && di('t18', x => x.pagina === 'pm')[0].ora - I(G, 719) <= 300000, di('t18', x => x.pagina === 'pm'));
ctl('annullato dal salone: avviso', di('t19', x => x.pagina === 'pm').length === 1 && di('t19', x => x.pagina === 'pm')[0].corpo === 'Ciao Nome19, il tuo appuntamento di domani alle 15:30 da Salone Prova è stato annullato. Apri l’app per prenotarne un altro.' && di('t19', x => x.pagina === 'pm')[0].ora - I(G, 719) <= 300000, di('t19', x => x.pagina === 'pm'));
ctl('annullato già passato: niente', !di('t15', x => x.pagina === 'pm').length, di('t15'));
ctl('promemoria delle 12:00 (appuntamento 13:00) non aspetta la comunicazione', di('t9', x => /13:00/.test(x.corpo)).length === 1 && di('t9', x => /13:00/.test(x.corpo))[0].ora <= I(G, 724), di('t9'));
/* 5. punti: 20 ricevuti + 30 di prima; un altro annullato subito */
await scrivi([[`${SAL}/punti/p1`, { id: 'p1', uid: 'c10', punti: 20, data: G, ts: I(G, 761), agg: I(G, 761) }], [`${SAL}/punti/p2`, { id: 'p2', uid: 'c12', punti: 0, annullato: true, data: G, ts: 1, agg: I(G, 761) }], [`${SAL}/punti/p3`, { id: 'p3', uid: 'c13', punti: -50, data: G, ts: 1, agg: I(G, 761) }]]);
await vai(I(G, 761), I(G, 775));
ctl('punti con saldo', di('t10', x => /punti/.test(x.corpo)).length === 1 && di('t10', x => /punti/.test(x.corpo))[0].corpo === 'Hai ricevuto 20 punti! Ora ne hai 50.', di('t10'));
ctl('punti annullati o premi ritirati: niente', !di('t12', x => /punti/.test(x.corpo)).length && !di('t13', x => /punti/.test(x.corpo)).length);
await scrivi([[`${SAL}/punti/p1`, { agg: I(G, 780) }, true]]); await vai(I(G, 780), I(G, 800));
ctl('punti modificati: nessun secondo avviso', di('t10', x => /punti/.test(x.corpo)).length === 1);
/* 5b. promozione: solo chi ha detto sì; senza tipo (gestionale vecchio) trattata come promozione */
await scrivi([[`${SAL}/avvisi/o1`, { id: 'o1', tipo: 'promo', titolo: 'Sconto', testo: 'x', creato: I(G, 801), scade: I(G, 5000) }], [`${SAL}/avvisi/o2`, { id: 'o2', titolo: 'SenzaTipo', testo: 'x', creato: I(G, 801), scade: I(G, 5000) }]]);
await vai(I(G, 801), I(G, 820));
const pr = inviati.filter(x => x.titolo === 'Sconto'), st = inviati.filter(x => x.titolo === 'SenzaTipo');
ctl('promozione solo ai 98 che l’hanno accettata', pr.length === 98 && pr.every(x => { const i = +x.t.slice(1); return i >= 20 && i < 120 && i !== 25 && i !== 30; }), pr.length);
ctl('comunicazione senza tipo: come promozione', st.length === 98, st.length);
/* 6. silenzio dalle 21: una resta, una viene cancellata prima delle 8 */
await vai(I(G, 821), I(G, 1319)); const prima22 = inviati.length;
await scrivi([[`${SAL}/avvisi/n2`, { id: 'n2', tipo: 'avviso', titolo: 'Notte', testo: 'x', creato: I(G, 1320), scade: I(G, 5000) }], [`${SAL}/avvisi/n3`, { id: 'n3', tipo: 'avviso', titolo: 'Cancellata', testo: 'x', creato: I(G, 1320), scade: I(G, 5000) }]]);
await vai(I(G, 1320), I(G, 1329)); await scrivi([[`${SAL}/prenotazioni/S4`, { ...annS, annullataIl: I(G, 1330), modSalone: I(G, 1330) }, true]]);
await vai(I(G, 1330), I(G, 1439)); await togli(`${SAL}/avvisi/n3`); await vai(I(D1, 0), I(D1, 479));
ctl('nel silenzio non parte nessuna comunicazione', !inviati.some(x => x.titolo === 'Notte'));
ctl('annullato dal salone di sera: avviso subito anche nel silenzio, e niente promemoria dopo', di('t26', x => /annullato/.test(x.corpo)).length === 1 && di('t26', x => /annullato/.test(x.corpo))[0].ora - I(G, 1330) <= 300000 && !di('t26', x => /Alle 10:00/.test(x.corpo)).length, di('t26'));
await vai(I(D1, 480), I(D1, 500));
ctl('alle 8 parte a tutti; quella cancellata no', inviati.filter(x => x.titolo === 'Notte').length === 317 && !inviati.some(x => x.titolo === 'Cancellata') && inviati.find(x => x.titolo === 'Notte').ora >= I(D1, 480), inviati.filter(x => x.titolo === 'Notte').length);
ctl('prenotazione fatta dopo: niente "24 ore", sì "1 ora"', di('t7', x => /Nome7/.test(x.corpo)).length === 0 && di('t7', x => /09:00/.test(x.corpo)).length === 1, di('t7'));
await vai(I(D1, 501), I(D1, 620));
ctl('appuntamento spostato: nuovo promemoria per la data nuova, niente per la vecchia', di('t1', x => /domani alle 10:15/.test(x.corpo)).length === 1 && !di('t1', x => /Alle 10:00/.test(x.corpo)).length, di('t1'));
const c1 = await conti();
/* 7. Cloudflare fermo 40 minuti: recupera */
await scrivi([pren('Z', 'c14', D1, 720)]); await vai(I(D1, 680), I(D1, 690));
ctl('dopo una pausa recupera i promemoria ancora utili', di('t14', x => /Alle 12:00/.test(x.corpo)).length === 1, di('t14'));
/* 8. spento: coda svuotata */
await scrivi([[`${SAL}/avvisi/n4`, { id: 'n4', tipo: 'avviso', titolo: 'Interrotta', testo: 'x', creato: I(D1, 691), scade: I(D1, 5000) }]]); await vai(I(D1, 691), I(D1, 697));
await scrivi([[SAL, { notifiche: { ...notifiche, attive: false } }, true]]); await vai(I(D1, 698), I(D1, 705)); const q1 = inviati.length; await vai(I(D1, 706), I(D1, 730));
ctl('spento di nuovo: entro 5 minuti si ferma tutto e la coda è vuota', inviati.length === q1 && (await DB.prepare('SELECT count(*) n FROM coda').first('n')) === 0);
ctl('nessun doppione in tutta la prova', new Set(inviati.map(x => x.t + x.tag)).size === inviati.length, inviati.length - new Set(inviati.map(x => x.t + x.tag)).size);
ctl('nella memoria di Cloudflare non restano testi di messaggi', (await DB.prepare('SELECT count(*) n FROM coda').first('n')) === 0);
const errori = uscite.filter(x => x.ev === 'errore' && !/notifica/.test(x.passo));
ctl('nessun errore del programma', errori.length === 0, errori.slice(0, 3));
console.log('    chiamate a Google in un giro, massimo:', maxChiamate, '| ricerche nella memoria in un giro, massimo:', Math.max(0, ...limiti.map(x => x.query)), '| risposta più pesante:', Math.round(pesoMax / 1024), 'KB');
ctl('dentro i limiti gratuiti (50 chiamate + ricerche per giro)', limiti.length > 100 && Math.max(...limiti.map(x => x.chiamate + x.query)) <= 50, Math.max(...limiti.map(x => x.chiamate + x.query)));
console.log('    letture Firebase dalle 0:00 alle 10:20 del secondo giorno:', c1.letture, '| conti:', JSON.stringify(c1));
console.log('riuscite', ok, 'fallite', ko);
if (process.argv[4] === 'cpu') { await new Promise(r => setTimeout(r, 5000)); }
await mf.dispose(); fcm.close(); pass.close(); process.exit(ko ? 1 : 0);
