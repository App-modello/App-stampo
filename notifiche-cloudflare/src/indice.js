/* Notifiche push su Cloudflare (piano gratuito). Parte da solo ogni minuto; con più saloni: uno al minuto, a turno.
   Cosa inviare e quando lo decide il titolare nel gestionale → Notifiche push.
   Unico indirizzo pubblico: /campanello, che il gestionale suona dopo un salvataggio per far partire subito il giro (vedi campanello.js). */
import { Giro } from './salone.js';
import { campanello } from './campanello.js';

export default {
  async scheduled(ev, env) {
    const saloni = JSON.parse(env.SALONI || '[]'); if (!saloni.length) return;
    let conf = saloni[Math.floor(ev.scheduledTime / 60000) % saloni.length];
    /* un salone che ha suonato il campanello senza che sia partito il giro passa prima del turno
       (solo nei minuti pari: nei dispari il turno resta agli altri, così nessuno resta indietro) */
    if (saloni.length > 1 && Math.floor(ev.scheduledTime / 60000) % 2 === 0) {
      const s = await env.DB.prepare(`SELECT a.salone FROM stato a LEFT JOIN stato b ON b.salone=a.salone AND b.k='suonoVisto'
        WHERE a.k='suonato' AND CAST(a.v AS INTEGER) > CAST(COALESCE(b.v,'0') AS INTEGER) LIMIT 1`).first('salone');
      conf = saloni.find(x => x.id === s) || conf;
    }
    const esito = await new Giro(env, conf, ev.scheduledTime).esegui();
    if (esito === 'occupato') console.log(JSON.stringify({ salone: conf.id, ev: 'occupato' }));
  },
  fetch: campanello
};
