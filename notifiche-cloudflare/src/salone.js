/* Un giro (ogni minuto, o subito quando il gestionale suona il campanello) per un salone. Ogni giro fa poco lavoro, per stare nei limiti gratuiti di Cloudflare:
   impostazioni → promemoria → una ricerca di novità → preparazione messaggi → invio di un gruppo di telefoni. */
import { Google, TroppeChiamate, micro } from './google.js';
import * as L from './logica.js';

/* Letture di Firebase: ogni ricerca costa almeno 1 lettura anche se non trova niente, quindi poche ricerche e niente riletture.
   Spostamenti, comunicazioni e punti si cercano con l'ora del server (modS, creatoS, aggS, scritte dal gestionale con serverTimestamp):
   si legge solo quello dopo l'ultimo visto. Per PASSAGGIO dopo l'aggiornamento si guarda anche l'ora del dispositivo
   (modSalone, creato, agg, 15 minuti indietro), per i gestionali aperti che non hanno ancora preso la versione nuova. */
const MIN = 60000, GIORNO = 864e5;
const CAMBI_OGNI = 5 * MIN;      /* spostamenti e annullamenti senza campanello (con il campanello: subito) */
const NOVITA_OGNI = 10 * MIN;    /* comunicazioni e punti senza campanello (con il campanello: subito) */
const PASSAGGIO = 3 * GIORNO;
const CAMPI_PREN = ['uid', 'data', 'ini', 'stato', 'creata', 'nome', 'servizi', 'staffNome'];
const iso = ms => new Date(ms).toISOString();
const unisci = (a, b, chiave) => { const m = new Map(); for (const x of [...a, ...b]) m.set(chiave(x), x); return [...m.values()]; };
const CHIAMATE = 36;          /* chiamate verso Google per giro (il limite gratuito è 50 in tutto) */
const TELEFONI = 28;          /* telefoni per giro */
const PAGINA = 150;           /* clienti preparati per giro in una comunicazione */
const MARGINE = 15 * MIN;     /* si riguarda un po' indietro: l'orologio del computer del salone può sbagliare */
const CAMPI_CLIENTE = ['notifiche', 'dispositivi', 'nome', 'notVer', 'promo'];
/* chi ha accettato solo i vecchi promemoria (notVer mancante) riceve solo quelli; le promozioni solo chi ha detto sì (promo) */
const vuoleAvvisi = c => c.notVer >= 2, vuolePromo = c => c.notVer >= 2 && c.promo === true;

/* etichetta corta e fissa di un messaggio (stesso messaggio = stessa etichetta) */
export function etichetta(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return s.slice(0, 3) + (b >>> 0).toString(36) + (a >>> 0).toString(36);
}

export class Giro {
  constructor(env, conf, ora) {
    this.env = env; this.conf = conf; this.ora = ora; this.S = conf.id; this.sal = 'saloni/' + conf.salone;
    this.g = new Google(env, conf, ora, CHIAMATE);
    this.st = {}; this.prima = {}; this.conti = { inviate: 0, tolti: 0, scartate: 0, errori: 0 };
  }
  q(sql, ...p) { this.query = (this.query || 0) + 1; return this.env.DB.prepare(sql).bind(...p); }
  log(ev, dati) { console.log(JSON.stringify({ salone: this.S, ev, ...dati })); }
  num(k) { return Number(this.st[k] || 0); }

  async esegui() {
    /* un giro alla volta: se il precedente non è finito, si aspetta il prossimo minuto */
    const b = await this.env.DB.batch([
      this.q("INSERT OR IGNORE INTO stato VALUES (?1,'blocco','0')", this.S),
      this.q("UPDATE stato SET v=?2 WHERE salone=?1 AND k='blocco' AND CAST(v AS INTEGER)<?3", this.S, String(this.ora), this.ora - 150000),
      this.q('SELECT k,v FROM stato WHERE salone=?1', this.S)]);
    if (!b[1].meta.changes) return 'occupato';
    for (const r of b[2].results) if (r.k !== 'blocco') this.st[r.k] = r.v;
    this.prima = { ...this.st };
    if (!this.num('nuovoDal')) this.st.nuovoDal = String(this.ora);   /* primo giro di questa versione: parte il PASSAGGIO */
    /* campanello suonato dal gestionale: si cercano subito le novità, senza aspettare i soliti 2-5 minuti */
    this.suono = this.num('suonato') > this.num('suonoVisto');
    if (this.suono) this.st.suonoVisto = this.st.suonato;
    try {
      if (!await this.passo('impostazioni', () => this.impostazioni()) || !this.n.attive) return 'spento';
      await this.passo('promemoria', () => this.promemoria());
      await this.passo('cambi', () => this.cambi());
      if (this.suono) {
        this.st.avvisiOra = this.st.puntiOra = String(this.ora);
        await this.passo('avvisi', () => this.avvisi());
        await this.passo('punti', () => this.punti());
      } else await this.passo('novita', () => this.novita());
      await this.passo('lavori', () => this.lavori());
      await this.passo('invio', () => this.invio());
      return 'fatto';
    } finally { await this.chiudi(); }
  }
  /* un errore in un passo non ferma gli altri */
  async passo(nome, f) {
    try { const r = await f(); return r === undefined ? true : r; }
    catch (e) { if (!(e instanceof TroppeChiamate)) { this.conti.errori++; this.log('errore', { passo: nome, motivo: e.message, testo: e.testo }); } return false; }
  }
  async chiudi() {
    const oggi = L.roma(this.ora).k, c = JSON.parse(this.st.conti || '{}'), n = c.g === oggi ? c : { g: oggi };
    const tot = { letture: this.g.letture, ...this.conti };
    if (Object.values(tot).some(Boolean)) { for (const k in tot) n[k] = (n[k] || 0) + tot[k]; this.st.conti = JSON.stringify(n); }
    const nuovi = Object.keys(this.st).filter(k => this.st[k] !== this.prima[k]).map(k => [k, String(this.st[k])]);
    await this.env.DB.batch([
      this.q('INSERT OR REPLACE INTO stato SELECT ?1, value->>0, value->>1 FROM json_each(?2)', this.S, JSON.stringify(nuovi)),
      this.q("UPDATE stato SET v='0' WHERE salone=?1 AND k='blocco'", this.S)]);
    if (tot.inviate || tot.errori || tot.scartate) this.log('giro', tot);
    if (this.env.PROVA_FIRESTORE) this.log('limiti', { chiamate: this.g.usate, query: this.query });
  }

  /* ---------- impostazioni del gestionale (rilette ogni 5 minuti) ---------- */
  async impostazioni() {
    if (!this.st.imp || this.ora - this.num('impLette') >= 5 * MIN) {
      const d = await this.g.documento(this.sal, ['nome', 'notifiche', 'fidelity.validitaMesi', 'fidelity.scadenzaTipo', 'fidelity.scadenzaMese']);
      if (!d) throw new Error('documento del salone non trovato');
      const fi = d.fidelity || {};
      this.st.imp = JSON.stringify({ nome: d.nome || this.conf.nome || '', notifiche: d.notifiche || {}, mesi: { validitaMesi: fi.validitaMesi || 12, scadenzaTipo: fi.scadenzaTipo || 'mesi', scadenzaMese: fi.scadenzaMese } });
      this.st.impPrima = this.st.impLette || String(this.ora); this.st.impLette = String(this.ora);
    }
    const i = JSON.parse(this.st.imp);
    this.n = L.impostazioni(i.notifiche); this.nome = i.nome; this.mesi = i.mesi;
    if (this.n.attive && !this.num('attivaDal')) {
      /* acceso adesso: si parte da adesso, niente messaggi vecchi */
      for (const k of ['attivaDal', 'promDa', 'avvisiDa', 'puntiDa']) this.st[k] = String(this.ora);
      for (const k of ['cambiS', 'avvisiS', 'puntiS']) this.st[k] = iso(this.ora);
      /* un telefono può registrarsi tra il clic sull'interruttore e questo momento: vale anche quello */
      this.st.telefoniDal = String(this.num('impPrima') - MARGINE);
      this.log('acceso');
    } else if (!this.n.attive && this.num('attivaDal')) {
      this.st.attivaDal = '0';
      await this.env.DB.batch([this.q('DELETE FROM coda WHERE salone=?1', this.S), this.q('DELETE FROM lavori WHERE salone=?1', this.S)]);
      this.log('spento');
    }
    return true;
  }

  /* telefoni di un cliente che vuole le notifiche → righe della coda */
  righe(c, m, dal) {
    if (c.notifiche !== true) return [];
    const grezzi = ((c.grezzo.dispositivi || {}).arrayValue || {}).values || [];
    return (c.dispositivi || []).map((x, i) => ({ x, grezzo: grezzi[i] })).filter(({ x }) => x && x.token && (!dal || (x.agg || 0) >= dal))
      .map(({ x, grezzo }) => ({ e: etichetta(m.chiave), c: m.chiave, u: c.id, t: x.token, d: JSON.stringify(grezzo), ti: m.titolo, co: m.corpo, p: m.pagina, ca: m.canale, s: m.scade || 0, ur: m.urgente ? 1 : 0 }));
  }
  inCoda(righe, controlla) {
    return this.q(`INSERT OR IGNORE INTO coda (salone,etichetta,uid,token,telefono,titolo,corpo,pagina,canale,dopo,scade,urgente)
      SELECT ?1,j.value->>'e',j.value->>'u',j.value->>'t',j.value->>'d',j.value->>'ti',j.value->>'co',j.value->>'p',j.value->>'ca',?3,j.value->>'s',j.value->>'ur' FROM json_each(?2) j`
      + (controlla ? " WHERE NOT EXISTS (SELECT 1 FROM fatti f WHERE f.salone=?1 AND f.chiave=j.value->>'c')" : ''), this.S, JSON.stringify(righe), this.ora);
  }
  segnaFatti(chiavi) { return this.q('INSERT OR IGNORE INTO fatti SELECT ?1,value,?3 FROM json_each(?2)', this.S, JSON.stringify(chiavi), this.ora); }
  /* messaggi da preparare più tardi (es. fine del silenzio), una volta sola */
  nuoviLavori(l) {
    return [this.q(`INSERT OR IGNORE INTO lavori (salone,chiave,tipo,dati,dopo) SELECT ?1,j.value->>'chiave',j.value->>'tipo',j.value->>'dati',?3 FROM json_each(?2) j
      WHERE NOT EXISTS (SELECT 1 FROM fatti f WHERE f.salone=?1 AND f.chiave=j.value->>'chiave')`, this.S, JSON.stringify(l), L.fineSilenzio(this.n.silenzio, this.ora)),
      this.segnaFatti(l.map(x => x.chiave))];
  }

  /* ---------- promemoria: si cercano solo gli appuntamenti che lo aspettano in questi minuti ----------
     Letti al momento: se l'appuntamento è stato spostato o annullato, si usa la situazione vera. */
  async promemoria() {
    if (this.ora - this.num('promDa') < 2 * MIN) return;
    const da = Math.max(this.num('promDa'), this.ora - GIORNO), a = Math.min(this.ora, da + 10 * MIN);
    const per = this.n.promemoria.map(r => ({ r, g: L.minutiDovuti(r.prima, da, a) }));
    const trovati = [];
    for (const p of await this.appuntamentiDi(per.map(x => x.g))) {
      if (p.stato !== 'ok' || !p.uid || p.uid === 'manuale') continue;
      const inizio = L.istante(p.data, p.ini);
      for (const { r, g } of per) {
        if (!(g[p.data] || []).includes(p.ini)) continue;
        if (inizio <= this.ora || p.creata > inizio - r.prima * MIN) continue;
        trovati.push({ p, r, inizio });
      }
    }
    if (trovati.length) {
      const cl = new Map((await this.g.documenti(this.sal + '/clienti', [...new Set(trovati.map(x => x.p.uid))], CAMPI_CLIENTE)).map(c => [c.id, c]));
      const righe = [], chiavi = [];
      for (const { p, r, inizio } of trovati) {
        const chiave = ['prm', p.id, p.data, p.ini, r.id].join('|'), v = L.valoriPromemoria(p, this.nome, this.ora), c = cl.get(p.uid);
        chiavi.push(chiave);
        /* solo i telefoni registrati dopo l'accensione: gli altri hanno ancora i promemoria programmati sul telefono */
        if (c) righe.push(...this.righe(c, { chiave, titolo: L.testo(r.titolo, v) || this.nome, corpo: L.testo(r.testo, v), pagina: 'pm', canale: 'promemoria', scade: inizio, urgente: true }, this.num('telefoniDal')));
      }
      await this.env.DB.batch([this.inCoda(righe, true), this.segnaFatti(chiavi)]);
    }
    this.st.promDa = String(a);
  }
  /* ---------- appuntamenti fissati, annullati o spostati dal salone (campi modSalone e cambio, scritti dal gestionale) ----------
     Avviso subito al cliente, anche nel silenzio come i promemoria; solo per appuntamenti non ancora passati. */
  async cambi() {
    if (!this.suono && this.ora - this.num('cambiOra') < CAMBI_OGNI) return;
    this.st.cambiOra = String(this.ora);
    const campi = ['uid', 'data', 'ini', 'stato', 'nome', 'servizi', 'staffNome', 'modSalone', 'cambio'];
    const chiave = p => 'cam|' + p.id + '|' + (p.modSalone || p.modS);
    let l = await this.nuovi('prenotazioni', 'modS', 'cambiS', campi, 100);
    if (this.vecchio()) {
      if (!this.num('cambiDa')) this.st.cambiDa = String(this.num('attivaDal') || this.ora);
      const da = Math.max(this.num('attivaDal'), this.num('cambiDa') - MARGINE);
      const v = await this.g.cerca(this.sal, 'prenotazioni', [['modSalone', 'GREATER_THAN', da]], campi, { limite: 100 });
      if (v.length) this.st.cambiDa = String(Math.min(this.ora, Math.max(this.num('cambiDa'), ...v.map(p => p.modSalone || 0))));
      l = unisci(l, v, chiave);
    }
    if (!l.length) return;
    const buoni = this.n.cambi.attivo ? l.filter(p => p.uid && p.uid !== 'manuale' && p.data && p.ini >= 0 && L.istante(p.data, p.ini) > this.ora) : [];
    const righe = [];
    if (buoni.length) {
      const cl = new Map((await this.g.documenti(this.sal + '/clienti', [...new Set(buoni.map(p => p.uid))], CAMPI_CLIENTE)).map(c => [c.id, c]));
      for (const p of buoni) {
        const c = cl.get(p.uid); if (!c) continue;
        /* senza "cambio" (gestionale non aggiornato) si decide dallo stato, come prima */
        const t = p.stato === 'annullata' ? this.n.cambi.annullato : p.cambio === 'nuovo' ? this.n.cambi.nuovo : this.n.cambi.spostato, v = L.valoriPromemoria(p, this.nome, this.ora);
        righe.push(...this.righe(c, { chiave: chiave(p), titolo: L.testo(t.titolo, v) || this.nome, corpo: L.testo(t.testo, v), pagina: 'pm', canale: 'promemoria', scade: L.istante(p.data, p.ini), urgente: true }));
      }
    }
    await this.env.DB.batch([this.inCoda(righe, true), this.segnaFatti(l.map(chiave))]);
  }
  async appuntamenti(k, minuti) {
    const campi = CAMPI_PREN;
    try { return await this.g.cerca(this.sal, 'prenotazioni', [['data', 'EQUAL', k], ['ini', 'IN', minuti]], campi); }
    catch (e) {
      if (e.stato !== 400 || !/index/i.test(e.testo || '')) throw e;
      return (await this.g.cerca(this.sal, 'prenotazioni', [['data', 'EQUAL', k]], campi)).filter(p => minuti.includes(p.ini));
    }
  }
  /* appuntamenti di tutti i promemoria (24 ore prima, 1 ora prima…) con una sola ricerca invece di una per promemoria */
  async appuntamentiDi(elenco) {
    const per = {};
    for (const g of elenco) for (const k in g) { per[k] = per[k] || new Set(); for (const m of g[k]) per[k].add(m); }
    const gruppi = Object.entries(per).map(([k, s]) => [k, [...s]]);
    if (gruppi.length > 1 && gruppi.reduce((n, [, m]) => n + m.length, 0) <= 30) {
      try { return await this.g.cerca(this.sal, 'prenotazioni', [], CAMPI_PREN, { oppure: gruppi.map(([k, m]) => [['data', 'EQUAL', k], ['ini', 'IN', m]]) }); }
      catch (e) { if (e.stato !== 400) throw e; this.log('errore', { passo: 'promemoria insieme', motivo: e.message, testo: e.testo }); }
    }
    const out = [];
    for (const [k, m] of gruppi) for (let i = 0; i < m.length; i += 30) out.push(...await this.appuntamenti(k, m.slice(i, i + 30)));
    return out;
  }
  vecchio() { return this.ora - this.num('nuovoDal') < PASSAGGIO; }
  /* novità con l'ora del server: solo quelle dopo l'ultima vista (k = dove si è arrivati), in ordine */
  async nuovi(raccolta, campo, k, soloCampi, limite) {
    if (!this.st[k]) this.st[k] = iso(Math.max(this.num('attivaDal'), this.ora - MARGINE));
    else if (micro(this.st[k]) < this.num('attivaDal') * 1000) this.st[k] = iso(this.num('attivaDal'));
    const l = await this.g.cerca(this.sal, raccolta, [[campo, 'GREATER_THAN', { timestampValue: this.st[k] }]], [...soloCampi, campo], { limite, ordina: campo });
    if (l.length) {
      const t = l.map(x => x[campo]), ult = t[t.length - 1];
      /* pagina piena: chi ha la stessa ora dell'ultimo può essere rimasto fuori, si riparte da appena prima (i doppioni si scartano) */
      this.st[k] = (l.length >= limite && t.filter(x => micro(x) < micro(ult)).pop()) || ult;
    }
    return l;
  }

  /* ---------- novità: una sola ricerca per giro, quella che aspetta da più tempo ---------- */
  async novita() {
    const r = L.roma(this.ora), l = [];
    if (this.ora - this.num('avvisiOra') >= NOVITA_OGNI) l.push(['avvisiOra', () => this.avvisi()]);
    if (this.ora - this.num('puntiOra') >= NOVITA_OGNI) l.push(['puntiOra', () => this.punti()]);
    if (this.n.inattivi.attivo && String(this.n.inattivi.testo).trim() && r.m >= 600 && this.st.inattiviFino !== r.k && this.ora - this.num('assentiOra') >= MIN) l.push(['assentiOra', () => this.assenti(r)]);
    if (this.st.pulito !== r.k) l.push(['pulizia', () => this.pulizia(r.k)]);
    if (!l.length) return;
    l.sort((x, y) => this.num(x[0]) - this.num(y[0]));
    const [k, f] = l[0]; this.st[k] = String(this.ora); await f();
  }
  async avvisi() {
    let l = await this.nuovi('avvisi', 'creatoS', 'avvisiS', ['creato'], 100);
    if (this.vecchio()) {
      const da = Math.max(this.num('attivaDal'), this.num('avvisiDa') - MARGINE);
      const v = await this.g.cerca(this.sal, 'avvisi', [['creato', 'GREATER_THAN', da]], ['creato']);
      if (v.length) this.st.avvisiDa = String(Math.min(this.ora, Math.max(this.num('avvisiDa'), ...v.map(a => a.creato))));
      l = unisci(l, v, a => a.id);
    }
    if (!l.length) return;
    await this.env.DB.batch(this.n.comunicazioni ? this.nuoviLavori(l.map(a => ({ chiave: 'avv|' + a.id, tipo: 'avviso', dati: JSON.stringify({ id: a.id }) }))) : [this.segnaFatti(l.map(a => 'avv|' + a.id))]);
  }
  async punti() {
    const campi = ['agg', 'punti', 'uid', 'annullato'];
    let l = await this.nuovi('punti', 'aggS', 'puntiS', campi, 500);
    if (this.vecchio()) {
      const da = Math.max(this.num('attivaDal'), this.num('puntiDa') - MARGINE);
      const v = await this.g.cerca(this.sal, 'punti', [['agg', 'GREATER_THAN', da]], campi, { limite: 200 });
      if (v.length) this.st.puntiDa = String(Math.min(this.ora, Math.max(this.num('puntiDa'), ...v.map(m => m.agg || 0))));
      l = unisci(l, v, m => m.id);
    }
    if (!l.length) return;
    const buoni = l.filter(m => !m.annullato && m.punti > 0 && m.uid), si = this.n.punti.attivo && String(this.n.punti.testo).trim();
    if (buoni.length) await this.env.DB.batch(si ? this.nuoviLavori(buoni.map(m => ({ chiave: 'pun|' + m.id, tipo: 'punti', dati: JSON.stringify({ id: m.id, uid: m.uid }) }))) : [this.segnaFatti(buoni.map(m => 'pun|' + m.id))]);
  }
  /* clienti assenti: chi era venuto esattamente N giorni fa. Se poi è tornato si controlla al momento di scrivergli. */
  async assenti(r) {
    const giorni = Math.min(365, Math.max(15, this.n.inattivi.giorni || 45));
    if (!this.st.inattiviFino) this.st.inattiviFino = L.piuGiorni(r.k, -1);
    if (this.st.inattiviFino < L.piuGiorni(r.k, -7)) this.st.inattiviFino = L.piuGiorni(r.k, -7);
    const D = L.piuGiorni(this.st.inattiviFino, 1), limite = L.piuGiorni(D, -giorni);
    const l = await this.g.cerca(this.sal, 'prenotazioni', [['data', 'EQUAL', limite]], ['uid', 'stato', 'presenza']);
    const uid = [...new Set(l.filter(p => p.stato === 'ok' && p.uid && p.uid !== 'manuale' && p.presenza !== 'no').map(p => p.uid))];
    if (uid.length) await this.env.DB.batch(this.nuoviLavori(uid.map(u => ({ chiave: 'ina|' + u + '|' + limite, tipo: 'inattivo', dati: JSON.stringify({ uid: u, limite }) }))));
    this.st.inattiviFino = D;
  }
  async pulizia(k) {
    await this.env.DB.batch([
      this.q('DELETE FROM fatti WHERE salone=?1 AND ts<?2', this.S, this.ora - 130 * GIORNO),
      this.q('DELETE FROM coda WHERE salone=?1 AND presa>0 AND presa<?2', this.S, this.ora - 2 * GIORNO)]);
    this.st.pulito = k;
  }

  /* ---------- preparazione dei messaggi ---------- */
  async lavori() {
    if (this.g.resta() < 6) return;
    const l = (await this.q('SELECT chiave,tipo,dati,tentativi FROM lavori WHERE salone=?1 AND dopo<=?2 ORDER BY dopo,chiave LIMIT 4', this.S, this.ora).all()).results;
    let pagine = 0;
    for (const j of l) {
      if (this.g.resta() < 6 || (j.tipo === 'avviso' && pagine)) break;
      if (j.tipo === 'avviso') pagine++;
      try { await this['prepara_' + j.tipo](j, JSON.parse(j.dati)); }
      catch (e) {
        if (e instanceof TroppeChiamate) break;
        this.conti.errori++; this.log('errore', { passo: j.tipo, motivo: e.message, testo: e.testo });
        if (j.tentativi >= 6) { this.conti.scartate++; await this.finito(j).run(); }
        else await this.q('UPDATE lavori SET tentativi=tentativi+1,dopo=?3 WHERE salone=?1 AND chiave=?2', this.S, j.chiave, this.ora + 5 * MIN).run();
      }
    }
  }
  finito(j) { return this.q('DELETE FROM lavori WHERE salone=?1 AND chiave=?2', this.S, j.chiave); }
  async prepara_avviso(j, d) {
    const a = await this.g.documento(this.sal + '/avvisi/' + d.id, ['titolo', 'testo', 'scade', 'tipo']);
    if (!a || (a.scade && a.scade <= this.ora) || !this.n.comunicazioni) return this.finito(j).run();   /* tolta o scaduta nel frattempo */
    /* senza tipo (gestionale non aggiornato) si tratta come promozione: nel dubbio va solo a chi ha accettato */
    const avviso = a.tipo === 'avviso';
    const cl = await this.g.cerca(this.sal, 'clienti', [[avviso ? 'notifiche' : 'promo', 'EQUAL', true]], CAMPI_CLIENTE, { perNome: true, dopo: d.dopo, limite: PAGINA });
    const righe = cl.filter(avviso ? vuoleAvvisi : vuolePromo).flatMap(c => this.righe(c, { chiave: j.chiave, titolo: a.titolo || this.nome, corpo: a.testo || '', pagina: 'pa', canale: 'salone', scade: a.scade || 0 }));
    /* messaggi pronti e punto di arrivo salvati insieme: niente doppioni se si interrompe */
    await this.env.DB.batch([this.inCoda(righe), cl.length < PAGINA ? this.finito(j)
      : this.q('UPDATE lavori SET dati=?3 WHERE salone=?1 AND chiave=?2', this.S, j.chiave, JSON.stringify({ id: d.id, dopo: cl[cl.length - 1].id }))]);
  }
  async prepara_punti(j, d) {
    const movs = (await this.g.cerca(this.sal, 'punti', [['uid', 'EQUAL', d.uid]], ['punti', 'data', 'ts', 'annullato'])).filter(m => !m.annullato);
    const m = movs.find(x => x.id === d.id);
    if (!m || !(m.punti > 0) || !this.n.punti.attivo) return this.finito(j).run();   /* annullati nel frattempo */
    const [c] = await this.g.documenti(this.sal + '/clienti', [d.uid], CAMPI_CLIENTE);
    const v = { punti: m.punti, saldo: L.saldo(movs, this.mesi, L.roma(this.ora).k), nome: (c || {}).nome || '', salone: this.nome };
    await this.env.DB.batch([this.inCoda(c && vuoleAvvisi(c) ? this.righe(c, { chiave: j.chiave, titolo: this.nome, corpo: L.testo(this.n.punti.testo, v), pagina: 'pf', canale: 'salone' }) : []), this.finito(j)]);
  }
  async prepara_inattivo(j, d) {
    const [c] = await this.g.documenti(this.sal + '/clienti', [d.uid], CAMPI_CLIENTE);
    if (!this.n.inattivi.attivo || !c || c.notifiche !== true || !vuolePromo(c)) return this.finito(j).run();
    const oggi = L.roma(this.ora).k, l = (await this.g.cerca(this.sal, 'prenotazioni', [['uid', 'EQUAL', d.uid]], ['data', 'stato', 'presenza'])).filter(p => p.stato === 'ok');
    const ultima = l.filter(p => p.data < oggi && p.presenza !== 'no').map(p => p.data).sort().pop();
    if (l.some(p => p.data >= oggi) || ultima !== d.limite) return this.finito(j).run();
    const v = { nome: c.nome || '', salone: this.nome };
    await this.env.DB.batch([this.inCoda(this.righe(c, { chiave: j.chiave, titolo: this.nome, corpo: L.testo(this.n.inattivi.testo, v), pagina: 'p1', canale: 'salone' })), this.finito(j)]);
  }

  /* ---------- invio: prima i promemoria, poi il resto ---------- */
  async invio() {
    const quanti = Math.min(TELEFONI, this.g.resta() - 3);
    if (quanti < 1) return;
    const l = (await this.q(`UPDATE coda SET presa=?2,tentativi=tentativi+1 WHERE id IN (SELECT id FROM coda WHERE salone=?1 AND dopo<=?2 AND (presa=0 OR presa<?3) ORDER BY urgente DESC,id LIMIT ?4) RETURNING *`,
      this.S, this.ora, this.ora - 5 * MIN, quanti).all()).results;
    if (!l.length) return;
    const via = [], dopo = [], tolti = [];
    const uno = async m => {
      if (m.scade && m.scade <= this.ora) { via.push(m.id); this.conti.scartate++; return; }
      let r; try { r = await this.g.notifica(m, this.ora); } catch (e) { r = e instanceof TroppeChiamate ? 'libera' : 'riprova'; if (r === 'riprova') this.log('errore', { passo: 'notifica', motivo: e.message }); }
      if (r === 'ok') { via.push(m.id); this.conti.inviate++; }
      else if (r === 'via') { via.push(m.id); tolti.push(m); }
      else if (r === 'libera') dopo.push([m.id, this.ora, m.tentativi - 1]);
      else if (r === 'riprova' && m.tentativi < 6) { this.conti.errori++; dopo.push([m.id, this.ora + Math.pow(2, m.tentativi) * MIN, m.tentativi]); }
      else { via.push(m.id); this.conti.scartate++; this.log('scartata', { motivo: r }); }
    };
    const fila = l.slice(); await Promise.all([1, 2, 3, 4, 5].map(async () => { while (fila.length) await uno(fila.shift()); }));
    await this.env.DB.batch([
      this.q('DELETE FROM coda WHERE id IN (SELECT value FROM json_each(?1))', JSON.stringify(via)),
      this.q('UPDATE coda SET presa=0,dopo=x.d,tentativi=x.t FROM (SELECT value->>0 i,value->>1 d,value->>2 t FROM json_each(?1)) x WHERE coda.id=x.i', JSON.stringify(dopo))]);
    /* i telefoni non più validi si tolgono dal cliente (solo in invio vero); se non bastano le chiamate, alla prossima notifica */
    for (const m of tolti) {
      if (this.env.INVIO !== 'vero') break;
      try { await this.g.togliTelefono(this.sal + '/clienti/' + m.uid, JSON.parse(m.telefono)); this.conti.tolti++; } catch (e) { if (e instanceof TroppeChiamate) break; this.log('errore', { passo: 'togli', motivo: e.message }); }
    }
  }
}
