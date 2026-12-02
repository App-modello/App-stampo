/* Prove dei calcoli, senza rete: node prove/prova-logica.js */
import assert from 'node:assert';
import * as L from '../src/logica.js';
import { etichetta } from '../src/salone.js';
const I = L.istante;
assert.equal(new Date(I('2026-12-11', 540)).toISOString(), '2026-12-11T08:00:00.000Z');
assert.equal(new Date(I('2026-07-11', 540)).toISOString(), '2026-07-11T07:00:00.000Z');
assert.deepEqual(L.roma(I('2026-12-11', 1439)), { k: '2026-12-11', m: 1439 });
/* silenzio a cavallo della mezzanotte */
const s = { da: '21:00', a: '08:00' };
assert.ok(L.inSilenzio(s, I('2026-12-11', 1300)) && L.inSilenzio(s, I('2026-12-11', 60)) && !L.inSilenzio(s, I('2026-12-11', 480)) && !L.inSilenzio(null, 0));
assert.equal(L.fineSilenzio(s, I('2026-12-11', 1300)), I('2026-12-12', 480));
assert.equal(L.fineSilenzio(s, I('2026-12-11', 60)), I('2026-12-11', 480));
/* minuti cercati: ogni minuto una volta sola, anche a cavallo della mezzanotte e col cambio dell'ora */
assert.deepEqual(L.minutiDovuti(60, I('2026-12-11', 540), I('2026-12-11', 542)), { '2026-12-11': [601, 602] });
assert.deepEqual(L.minutiDovuti(60, I('2026-12-11', 1378), I('2026-12-11', 1381)), { '2026-12-11': [1439], '2026-12-12': [0, 1] });
const visti = new Set(); let t = I('2027-03-27', 0);
for (let i = 0; i < 1440; i += 2) { const g = L.minutiDovuti(1440, t, t + 120000); for (const k in g) for (const m of g[k]) { assert.ok(!visti.has(k + m)); visti.add(k + m); } t += 120000; }
assert.ok([540, 600, 1140].every(m => visti.has('2027-03-28' + m)), 'tutti gli orari di lavoro del giorno del cambio ora');
/* testi */
const p = { nome: 'Maria', data: '2026-12-11', ini: 930, servizi: [{ nome: 'Taglio' }, { nome: 'Piega' }], staffNome: 'Simone' };
const v = L.valoriPromemoria(p, 'Radici', I('2026-12-10', 930));
assert.equal(L.testo('Ciao {{nome}}, ti aspettiamo {{quando}} da {{salone}} per {{servizi}} con {{operatore}}{{boh}}.', v), 'Ciao Maria, ti aspettiamo domani alle 15:30 da Radici per Taglio, Piega con Simone.');
assert.equal(L.valoriPromemoria(p, '', I('2026-12-11', 870)).quando, 'oggi alle 15:30');
/* saldo: scadenza e premi */
assert.equal(L.saldo([{ punti: 10, data: '2026-01-10', ts: 1 }, { punti: 20, data: '2026-06-10', ts: 2 }, { punti: -15, data: '2026-07-01', ts: 3 }], 12, '2026-12-01'), 15);
assert.equal(L.saldo([{ punti: 10, data: '2025-01-10', ts: 1 }, { punti: 20, data: '2026-06-10', ts: 2 }], 12, '2026-12-01'), 20);
/* impostazioni */
assert.equal(L.impostazioni(undefined).attive, false); assert.equal(L.impostazioni({ attive: 'true' }).attive, false);
assert.equal(L.impostazioni({ attive: true, promemoria: [{ attivo: true, prima: 60, testo: 'x' }, { attivo: false, prima: 60, testo: 'x' }, { attivo: true, prima: 60, testo: ' ' }] }).promemoria.length, 1);
assert.ok(etichetta('avv|abc').length < 30 && etichetta('avv|abc') !== etichetta('avv|abd'));
console.log('Calcoli: tutte le prove superate');
