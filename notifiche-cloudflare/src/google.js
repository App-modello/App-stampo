/* Collegamento con Firebase: accesso, database (Firestore) e invio notifiche (Cloud Messaging).
   Conta ogni chiamata: il piano gratuito di Cloudflare ne permette 50 per volta, qui ci si ferma prima. */
export class TroppeChiamate extends Error {}
const b64 = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64buf = b => b64(String.fromCharCode(...new Uint8Array(b)));
const memoria = new Map();   /* accesso tenuto in memoria tra un giro e l'altro (dura 1 ora) */

/* valori di Firestore <-> valori normali */
export function leggi(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;   /* ora del server, come testo (es. 2026-12-06T16:20:01.123456Z) */
  if ('mapValue' in v) return campi(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(leggi);
  return null;
}
export function campi(f) { const o = {}; for (const k in f || {}) o[k] = leggi(f[k]); return o; }
const val = v => v && v.timestampValue ? v : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { integerValue: String(v) };
const filtro = ([campo, op, v]) => ({ fieldFilter: { field: { fieldPath: campo }, op, value: val(v) } });
const tutti = filtri => filtri.length === 1 ? filtro(filtri[0]) : { compositeFilter: { op: 'AND', filters: filtri.map(filtro) } };
/* ora del server (testo RFC 3339) → microsecondi, per confrontarle */
export const micro = s => { const m = /^(.{19})(?:\.(\d+))?Z$/.exec(s || ''); return m ? Date.parse(m[1] + 'Z') * 1000 + Number(((m[2] || '') + '000000').slice(0, 6)) : 0; };

export class Google {
  constructor(env, conf, ora, limite) {
    this.env = env; this.conf = conf; this.ora = ora; this.limite = limite; this.usate = 0; this.letture = 0;
    this.radice = `projects/${conf.progetto}/databases/(default)/documents`;
    this.db = (env.PROVA_FIRESTORE || 'https://firestore.googleapis.com') + '/v1/';
  }
  resta() { return this.limite - this.usate; }
  async rete(url, opz) {
    if (this.usate >= this.limite) throw new TroppeChiamate('limite di chiamate del giro');
    this.usate++;
    return fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, opz));
  }
  async accesso() {
    if (this.env.PROVA_FIRESTORE) return 'owner';
    const m = memoria.get(this.conf.id);
    if (m && m.fino > Date.now() + 120000) return m.token;
    const chiave = JSON.parse(this.env[this.conf.chiave] || 'null');
    if (!chiave) throw new Error('manca la chiave ' + this.conf.chiave);
    const iat = Math.floor(Date.now() / 1000);
    const corpo = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: chiave.private_key_id })) + '.' + b64(JSON.stringify({
      iss: chiave.client_email, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging' }));
    const der = Uint8Array.from(atob(chiave.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(corpo));
    const r = await this.rete('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + corpo + '.' + b64buf(firma) });
    if (!r.ok) throw new Error('accesso Google rifiutato ' + r.status);
    const j = await r.json();
    memoria.set(this.conf.id, { token: j.access_token, fino: Date.now() + j.expires_in * 1000 });
    return j.access_token;
  }
  async firestore(percorso, corpo, metodo) {
    const t = await this.accesso();
    const r = await this.rete(this.db + percorso, { method: metodo || (corpo ? 'POST' : 'GET'), headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
    if (r.status === 404) { await r.body?.cancel(); return null; }
    if (!r.ok) { const e = new Error('Firestore ' + r.status); e.stato = r.status; e.testo = (await r.text()).slice(0, 300); throw e; }
    return r.json();
  }
  /* un documento, solo i campi che servono (mai foto e immagini) */
  async documento(percorso, soloCampi) {
    this.letture++;
    const d = await this.firestore(`${this.radice}/${percorso}?` + soloCampi.map(c => 'mask.fieldPaths=' + c).join('&'));
    return d && { id: d.name.split('/').pop(), grezzo: d.fields || {}, ...campi(d.fields) };
  }
  async documenti(raccolta, ids, soloCampi) {
    if (!ids.length) return [];
    this.letture += ids.length;
    const l = await this.firestore(this.radice + ':batchGet', { documents: ids.map(i => `${this.radice}/${raccolta}/${i}`), mask: { fieldPaths: soloCampi } });
    return (l || []).filter(x => x.found).map(x => ({ id: x.found.name.split('/').pop(), grezzo: x.found.fields || {}, ...campi(x.found.fields) }));
  }
  /* ricerca: filtri [campo, operazione, valore]; dopo = continua dopo questo documento; ordina = in ordine di quel campo;
     oppure = più gruppi di filtri, basta che ne valga uno (una sola ricerca invece di una per gruppo) */
  async cerca(sopra, raccolta, filtri, soloCampi, opz = {}) {
    const q = { from: [{ collectionId: raccolta }], select: { fields: soloCampi.map(f => ({ fieldPath: f })) },
      where: opz.oppure ? { compositeFilter: { op: 'OR', filters: opz.oppure.map(tutti) } } : tutti(filtri) };
    if (opz.limite) q.limit = opz.limite;
    if (opz.ordina) q.orderBy = [{ field: { fieldPath: opz.ordina }, direction: 'ASCENDING' }];
    if (opz.perNome) { q.orderBy = [{ field: { fieldPath: '__name__' } }]; if (opz.dopo) q.startAt = { before: false, values: [{ referenceValue: `${this.radice}/${sopra}/${raccolta}/${opz.dopo}` }] }; }
    const l = await this.firestore(`${this.radice}/${sopra}:runQuery`, { structuredQuery: q });
    const out = (l || []).filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), grezzo: x.document.fields || {}, ...campi(x.document.fields) }));
    this.letture += Math.max(1, out.length);
    return out;
  }
  /* toglie un telefono non più valido dal cliente, senza toccare gli altri */
  async togliTelefono(percorso, telefono) {
    await this.firestore(this.radice.replace(/\/documents$/, '/documents:commit'), { writes: [{ currentDocument: { exists: true },
      transform: { document: `${this.radice}/${percorso}`, fieldTransforms: [{ fieldPath: 'dispositivi', removeAllFromArray: { values: [telefono] } }] } }] });
  }
  /* una notifica a un telefono. Risponde 'ok', 'via' (telefono non più valido) o 'riprova' */
  async notifica(m, adesso) {
    const t = await this.accesso();
    const msg = { token: m.token, notification: { title: m.titolo, body: m.corpo }, data: { pagina: m.pagina || '' },
      /* stessa etichetta = se per un guasto parte due volte, la seconda prende il posto della prima */
      android: { priority: 'HIGH', notification: { channel_id: m.canale, tag: m.etichetta } },
      apns: { headers: { 'apns-collapse-id': m.etichetta }, payload: { aps: { sound: 'default' } } } };
    if (m.scade) { msg.android.ttl = Math.max(60, Math.floor((m.scade - adesso) / 1000)) + 's'; msg.apns.headers['apns-expiration'] = String(Math.floor(m.scade / 1000)); }
    const base = this.env.PROVA_FCM || 'https://fcm.googleapis.com';
    const r = await this.rete(`${base}/v1/projects/${this.conf.progetto}/messages:send`, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
      body: JSON.stringify({ validate_only: this.env.INVIO !== 'vero', message: msg }) });
    if (r.ok) { await r.body?.cancel(); return 'ok'; }
    const tx = await r.text();
    if (r.status === 401) memoria.delete(this.conf.id);
    if (r.status === 404 || /UNREGISTERED|SENDER_ID_MISMATCH/.test(tx) || (r.status === 400 && /registration token/i.test(tx))) return 'via';
    if (r.status === 400) return 'scarta:' + tx.replace(/\s+/g, ' ').slice(0, 120);
    return 'riprova';
  }
}
