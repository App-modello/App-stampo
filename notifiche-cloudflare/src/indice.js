/* Notifiche push su Cloudflare (piano gratuito). Parte da solo ogni minuto; non ha nessun indirizzo pubblico.
   Cosa inviare e quando lo decide il titolare nel gestionale → Notifiche push. Con più saloni: uno al minuto, a turno. */
import { Giro } from './salone.js';

export default {
  async scheduled(ev, env) {
    const saloni = JSON.parse(env.SALONI || '[]'); if (!saloni.length) return;
    const conf = saloni[Math.floor(ev.scheduledTime / 60000) % saloni.length];
    const esito = await new Giro(env, conf, ev.scheduledTime).esegui();
    if (esito === 'occupato') console.log(JSON.stringify({ salone: conf.id, ev: 'occupato' }));
  }
};
