/* Letture di Firebase in giornate tranquille (nessuna novità): conta quante ne fa il programma in 24 ore.
   Giorno 1 = appena aggiornato (3 giorni di passaggio, guarda anche l'ora del dispositivo); giorno 5 = dopo il passaggio.
   Uso: node prove/prova-letture.mjs <cartella node_modules con miniflare ed esbuild> [cartella src, di solito ../src] [indirizzo emulatore] */
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as L from '../src/logica.js';
const qui = path.dirname(fileURLToPath(import.meta.url)), req = createRequire(path.join(path.resolve(process.argv[2]), 'x.js'));
const { Miniflare } = req('miniflare'), esbuild = req('esbuild');
const SRC = path.resolve(process.argv[3] || path.join(qui, '../src')), EMU = process.argv[4] || 'http://127.0.0.1:8085';
const PROG = 'demo-letture', RAD = `projects/${PROG}/databases/(default)/documents`, SAL = 'saloni/prova', H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const val = v => v && v.__ts ? { timestampValue: new Date(v.__ts).toISOString() } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: campi(v) } };
const campi = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const scrivi = async l => { const r = await fetch(`${EMU}/v1/${RAD}:commit`, { method: 'POST', headers: H, body: JSON.stringify({ writes: l.map(([p, d]) => ({ update: { name: `${RAD}/${p}`, fields: campi(d) } })) }) }); if (!r.ok) throw new Error(await r.text()); };

const codice = esbuild.buildSync({ entryPoints: [path.join(SRC, 'indice.js')], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
const mf = new Miniflare({ modules: true, script: codice, compatibilityDate: '2026-08-01', d1Databases: ['DB'],
  bindings: { INVIO: 'prova', PROVA_FIRESTORE: EMU, PROVA_FCM: 'http://127.0.0.1:9', SALONI: JSON.stringify([{ id: 'prova', progetto: PROG, salone: 'prova', nome: 'Salone' }]) } });
const DB = await mf.getD1Database('DB');
for (const s of fs.readFileSync(path.join(SRC, '../schema.sql'), 'utf8').replace(/^--.*$/gm, '').split(';').map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) await DB.prepare(s).run();
const W = await mf.getWorker();
const giro = t => W.scheduled({ scheduledTime: new Date(t), cron: '* * * * *' });
const letture = async () => JSON.parse((await DB.prepare("SELECT v FROM stato WHERE k='conti'").first('v')) || '{}').letture || 0;

/* salone come Radici: 2 promemoria, comunicazioni, punti, cambi; un po' di dati "di ieri" come succede davvero */
const G0 = '2026-12-10', I = L.istante, t0 = I(G0, 0) - 30 * 60000;
await fetch(`${EMU}/emulator/v1/projects/${PROG}/databases/(default)/documents`, { method: 'DELETE' });
const notifiche = { attive: true, promemoria: [{ id: 'r24', attivo: true, prima: 1440, titolo: 'P', testo: 'x' }, { id: 'r1', attivo: true, prima: 60, titolo: 'P', testo: 'x' }],
  comunicazioni: true, punti: { attivo: true, testo: 'Hai ricevuto {{punti}} punti' }, cambi: { attivo: true }, inattivi: { attivo: false }, silenzio: { da: '21:00', a: '08:00' } };
const ieri = t0 - 60 * 60000;   /* prima dell'accensione: niente da mandare */
await scrivi([[SAL, { nome: 'Salone', notifiche }], [`${SAL}/clienti/c1`, { nome: 'A', notifiche: true, notVer: 2, dispositivi: [{ token: 't1', agg: ieri }] }],
  [`${SAL}/prenotazioni/x1`, { id: 'x1', uid: 'c1', data: '2026-12-09', ini: 600, stato: 'annullata', modSalone: ieri, modS: { __ts: ieri } }],
  [`${SAL}/prenotazioni/x2`, { id: 'x2', uid: 'c1', data: '2026-12-09', ini: 640, stato: 'ok', modSalone: ieri, modS: { __ts: ieri } }],
  [`${SAL}/avvisi/a1`, { id: 'a1', tipo: 'avviso', titolo: 'x', testo: 'x', creato: ieri, creatoS: { __ts: ieri }, scade: ieri + 1 }],
  ...[1, 2, 3, 4, 5].map(i => [`${SAL}/punti/p${i}`, { id: 'p' + i, uid: 'c1', punti: 5, data: '2026-12-09', ts: ieri, agg: ieri, aggS: { __ts: ieri } }])]);
/* acceso il giorno prima: le novità di "ieri" sono già state viste */
for (let t = t0 - 20 * 60000; t < t0; t += 60000) await giro(t);
const misura = async (giorno, nome) => {
  /* il contatore del programma riparte ogni giorno (ora italiana): a fine giornata contiene tutta la giornata */
  const da = I(giorno, 0);
  for (let t = da; t < da + 864e5; t += 60000) await giro(t);
  const n = await letture();
  console.log(nome + ':', n, 'letture in 24 ore');
  return n;
};
const g1 = await misura(G0, 'giorno 1 (passaggio)');
const g5 = await misura('2026-12-15', 'giorno 5 (dopo il passaggio)');
await mf.dispose();
console.log(JSON.stringify({ g1, g5 }));
