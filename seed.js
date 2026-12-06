/* Valori iniziali del negozio.
   Vengono usati finché il titolare non salva le sue impostazioni dal gestionale
   (poi l'app legge tutto da Firebase: saloni/<APP.salone>, vedi config.js).
   Sono solo un esempio: servizi, staff e orari veri si impostano dal gestionale. */
window.APP_SEED = {
  id: window.APP.salone,
  nome: window.APP.nome,
  sottotitolo: window.APP.sottotitolo,
  descrizione: 'Scegli i servizi, l’operatore e l’orario che preferisci: ti aspettiamo.',
  indirizzo: '',
  telefono: '',
  whatsapp: '',
  instagram: '',
  colore: window.APP.coloreTema,
  /* 0 = domenica … 6 = sabato; ogni giorno: elenco di fasce [inizio, fine] in minuti */
  orari: {
    0: [],
    1: [[555, 1140]],
    2: [[540, 1200]],
    3: [[540, 780], [900, 1200]],
    4: [[540, 780], [900, 1200]],
    5: [[540, 1200]],
    6: [[540, 1200]]
  },
  eccezioni: [],   /* {data:'2026-12-24', fasce:[[540,1080]]} */
  chiusure: [],    /* {da:'2026-08-10', a:'2026-08-20', msg:'Ferie estive'} */
  regole: {
    giorniMax: 60,      /* si prenota al massimo fino a 60 giorni avanti */
    maxServizi: 5,      /* servizi per prenotazione */
    passo: 40,          /* un orario ogni 40 minuti */
    annulloMin: 60,     /* si annulla dall'app fino a 60 minuti prima */
    anticipoMin: 20,    /* si prenota fino a 20 minuti prima */
    maxAttive: 3,       /* prenotazioni attive per cliente */
    tempiDinamici: true /* durata = somma dei servizi scelti */
  },
  staff: [
    { id: 's1', nome: 'Operatore 1', foto: '', servizi: [] },
    { id: 's2', nome: 'Operatore 2', foto: '', servizi: [] }
  ],
  /* tipo: base | aggiuntivo (solo insieme a un servizio base o combo) | combo (una sola per prenotazione) */
  categorie: [
    { id: 'gen', nome: 'Capelli', icona: 'forbici', tipo: 'base' },
    { id: 'col', nome: 'Colore', icona: 'pennello', tipo: 'aggiuntivo' },
    { id: 'mani', nome: 'Mani e piedi', icona: 'mani', tipo: 'base' },
    { id: 'combo', nome: 'Combo', icona: 'cuore', tipo: 'combo' }
  ],
  servizi: [
    ['gen', 'Piega', '15 €', 30, 'phon'],
    ['gen', 'Taglio + shampoo', '20 €', 45, 'forbici'],
    ['gen', 'Barba', '8 €', 20, 'rasoio'],
    ['col', 'Colore', 'a partire da 25 €', 60, 'pennello', 'Da abbinare a un servizio capelli.'],
    ['mani', 'Manicure', '15 €', 40, 'mani'],
    ['mani', 'Pedicure', '20 €', 45, 'piedi'],
    ['combo', 'Taglio + barba', '25 €', 60, 'cuore']
  ].map((s, i) => ({ id: 'v' + (i + 1), cat: s[0], nome: s[1], prezzo: s[2], durata: s[3], icona: s[4], descr: s[5] || '', visibile: true }))
};
/* Firestore non accetta liste dentro liste: le fasce orarie si salvano come {da, a} e si rileggono come [da, a] */
window.fasceDaDb = c => {
  const f = l => (l || []).map(x => Array.isArray(x) ? x : [x.da, x.a]);
  if (c && c.orari) Object.keys(c.orari).forEach(g => { c.orari[g] = f(c.orari[g]); });
  if (c && c.eccezioni) c.eccezioni.forEach(e => { e.fasce = f(e.fasce); });
  return c;
};
window.fasceVersoDb = c => {
  const o = JSON.parse(JSON.stringify(c)), f = l => (l || []).map(x => Array.isArray(x) ? { da: x[0], a: x[1] } : x);
  if (o.orari) Object.keys(o.orari).forEach(g => { o.orari[g] = f(o.orari[g]); });
  if (o.eccezioni) o.eccezioni.forEach(e => { e.fasce = f(e.fasce); });
  return o;
};

/* Riepilogo per giorno degli orari occupati (stesso file per app e gestionale).
   giorni/<data> = { o: { <id>: { i: inizio, f: fine, s: operatore } } }: un solo documento per giorno, senza dati personali.
   L'app legge solo quello (1 lettura) invece di un documento per appuntamento.
   calendario/pieni = { g: { <data>: { s: [operatori senza più orari liberi], c: firma } } }: il calendario dell'app mostra "completo"
   i giorni in cui nessun operatore adatto ha più un orario libero, così il cliente non li apre.
   La firma cambia se cambiano orari, passo, operatori o durate: un "completo" calcolato con impostazioni vecchie non vale più. */
window.RIEP = (() => {
  const voce = b => ({ i: b.ini, f: b.fine, s: b.staff });
  const daVoci = (data, o) => Object.keys(o || {}).map(id => ({ id, data, ini: o[id].i, fine: o[id].f, staff: o[id].s }));
  const fasce = (C, k) => {
    if ((C.chiusure || []).find(c => k >= c.da && k <= c.a)) return [];
    const e = (C.eccezioni || []).find(x => x.data === k); if (e) return e.fasce || [];
    return (C.orari || {})[new Date(k + 'T12:00').getDay()] || [];
  };
  const passo = C => +(C.regole && C.regole.passo) || 30;
  /* il servizio più corto che l'operatore fa (tra quelli che i clienti vedono) */
  const piuCorto = (C, st) => {
    const d = (C.servizi || []).filter(s => s.visibile !== false && (!(st.servizi && st.servizi.length) || st.servizi.includes(s.id))).map(s => +s.durata || 0).filter(x => x > 0);
    return d.length ? Math.min(...d) : 0;
  };
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const firma = (C, k) => hash(JSON.stringify([fasce(C, k), passo(C), (C.staff || []).map(st => [st.id, piuCorto(C, st)])]));
  /* operatori che in quel giorno non hanno più nessun orario di partenza libero, nemmeno per il loro servizio più corto */
  const pieni = (C, k, o) => {
    const f = fasce(C, k), p = passo(C), occ = Object.values(o || {});
    if (!f.length) return [];
    return (C.staff || []).filter(st => {
      const d = piuCorto(C, st); if (!d) return false;
      const mie = occ.filter(v => v.s === st.id);
      return !f.some(([a, b]) => { for (let m = a; m + d <= b; m += p) if (!mie.some(v => m < v.f && v.i < m + d)) return true; return false; });
    }).map(st => st.id);
  };
  /* valore da scrivere in calendario/pieni per quel giorno (null = nessun operatore pieno, la voce si toglie) */
  const valorePieni = (C, k, o) => { const s = pieni(C, k, o); return s.length ? { s, c: firma(C, k) } : null; };
  /* giorno completo per tutti gli operatori indicati (la voce vale solo se calcolata con le impostazioni di oggi) */
  const completo = (C, k, P, ids) => { const v = P && P[k]; return !!(v && v.c === firma(C, k) && Array.isArray(v.s) && ids.length && ids.every(id => v.s.includes(id))); };
  return { voce, daVoci, fasce, firma, pieni, valorePieni, completo };
})();

/* Testi legali standard. I segnaposto tra {{ }} si riempiono da soli con i dati del negozio e le regole di prenotazione. */
window.APP_SEED.privacy = `## Informativa sul trattamento dei dati personali
Ai sensi degli articoli 13 e 14 del Regolamento (UE) 2016/679 ("GDPR") e del D.Lgs. 196/2003, come modificato dal D.Lgs. 101/2018, ti spieghiamo come trattiamo i tuoi dati quando usi l'app e il sito di prenotazione di {{nome}}.

## 1. Titolare del trattamento
Il titolare del trattamento è {{nome}} (di seguito "il Salone"), l'attività presso cui prenoti: {{ragione}}, P.IVA {{piva}}, {{indirizzo}}. Email: {{email}}. Telefono: {{telefono}}.
Il Salone decide perché e come vengono usati i dati dei propri clienti: per gestire appuntamenti, Fidelity Card, pacchetti di servizi e avvisi.

## Chi fornisce l'app (responsabile del trattamento)
L'app e il sito di prenotazione sono forniti e gestiti per conto del Salone da {{svil_nome}}, con sede in {{svil_sede}}, P.IVA {{svil_piva}}, nell'ambito del servizio {{svil_servizio}}. Il fornitore tratta i dati solo per far funzionare e assistere il servizio, secondo le istruzioni del Salone e sulla base di un accordo scritto, come responsabile del trattamento (art. 28 GDPR). Non usa i dati per scopi propri. Per problemi tecnici dell'app: {{svil_email}}.

## 2. Quali dati trattiamo
- Dati dell'account: nome, cognome, indirizzo email, numero di telefono e, se scegli di caricarla, la foto del profilo.
- Se accedi con Google: nome, email e immagine del profilo che Google ci comunica con il tuo consenso.
- Dati delle prenotazioni: servizi scelti, operatore, data, ora, durata, prezzo indicativo, eventuali note che scrivi e lo stato della prenotazione (confermata o annullata).
- Se richiedi un pacchetto di servizi: il pacchetto scelto, la quantità, il prezzo, la data della richiesta e del pagamento in salone, i servizi utilizzati e la scadenza.
- Data e ora in cui hai accettato i Termini e questa Informativa.
- Se attivi le notifiche: il codice del tuo telefono necessario a consegnarle e la tua scelta su promozioni e offerte, con data e ora.
- Dati tecnici strettamente necessari al funzionamento (identificativo dell'account, dati di accesso, indirizzo IP nei registri di sicurezza dei fornitori).
Non trattiamo dati sanitari o altre categorie particolari di dati. Ti chiediamo di non inserirli nelle note.

## 3. Perché li trattiamo e su quale base giuridica
a) Creare e gestire il tuo account, le tue prenotazioni e i pacchetti di servizi che richiedi, mostrarti gli orari disponibili, ricordarti gli appuntamenti e contattarti in caso di modifiche o annullamenti. Base giuridica: esecuzione del servizio richiesto (art. 6.1.b GDPR).
b) Adempiere agli obblighi di legge, ad esempio fiscali e contabili. Base giuridica: obbligo legale (art. 6.1.c GDPR).
c) Garantire la sicurezza dell'app, prevenire abusi e tutelare i diritti del Salone. Base giuridica: legittimo interesse (art. 6.1.f GDPR).
d) Conservare la prova dell'accettazione dei Termini e dell'Informativa. Base giuridica: legittimo interesse e obbligo di responsabilizzazione (art. 5.2 GDPR).
e) Inviarti, se attivi le notifiche, promemoria degli appuntamenti, avvisi del Salone (per esempio chiusure e cambi di orario) e avvisi sui punti della Fidelity Card. Base giuridica: esecuzione del servizio richiesto (art. 6.1.b GDPR) e, per accedere alle notifiche del telefono, la tua autorizzazione.
f) Inviarti, solo se lo accetti con una scelta separata e facoltativa, notifiche con promozioni, offerte e inviti a tornare se non prenoti da tempo (in questo caso si usa solo la data dell'ultimo appuntamento). Base giuridica: consenso (art. 6.1.a GDPR e art. 130 D.Lgs. 196/2003), che puoi ritirare in qualsiasi momento dal Profilo, senza conseguenze sulle prenotazioni.
I tuoi dati non sono usati per pubblicità di terzi, non sono venduti e non sono oggetto di decisioni automatizzate che producono effetti su di te.

## 4. Conferimento dei dati
Nome, cognome, email e telefono sono necessari per prenotare: senza non è possibile fornire il servizio. La foto del profilo e le note sono facoltative.

## 5. Come trattiamo i dati e chi li riceve
I dati sono trattati con strumenti elettronici e misure di sicurezza adeguate. Possono accedervi il titolare e il personale del Salone autorizzato e, solo quando serve per far funzionare o assistere il servizio, il fornitore dell'app. Il Salone usa i dati solo per gestire i tuoi appuntamenti, la Fidelity Card, i pacchetti di servizi e gli avvisi.
Per far funzionare l'app il fornitore si serve, con l'autorizzazione del Salone, di questi altri fornitori, che agiscono come ulteriori responsabili del trattamento:
- Google Ireland Limited (Google Firebase): autenticazione, archiviazione dei dati e consegna delle notifiche. Il database si trova in data center dell'Unione Europea; i dati di accesso degli utenti (Firebase Authentication) sono trattati da Google negli Stati Uniti, nel rispetto del capo V del GDPR.
- Cloudflare, Inc.: preparazione e invio delle notifiche, se le attivi. Conserva il testo del messaggio e il codice del telefono solo fino all'invio, e un elenco tecnico dei messaggi già inviati per 130 giorni.
- GitHub, Inc.: pubblicazione del sito e dei file dell'app, con registri tecnici di accesso.
Alcuni fornitori potrebbero trattare dati anche fuori dall'Unione Europea. In questo caso il trasferimento avviene nel rispetto del GDPR, sulla base del Data Privacy Framework UE-USA o delle Clausole Contrattuali Standard approvate dalla Commissione Europea.
I dati non sono diffusi. Possono essere comunicati alle autorità solo se richiesto dalla legge.

## 6. Per quanto tempo li conserviamo
- Dati dell'account: finché l'account resta attivo. Se cancelli il profilo, i dati dell'account e la foto vengono eliminati.
- Prenotazioni: per il tempo necessario a gestirle e, per lo storico, per un massimo di 24 mesi dall'appuntamento.
- Pacchetti di servizi: per un massimo di 24 mesi dalla loro fine (servizi esauriti, scadenza o annullamento).
- Prova del consenso a Termini e Informativa: per la durata dell'account e fino a 24 mesi dopo la sua cancellazione.
- Dati necessari agli obblighi fiscali: per il tempo previsto dalla legge (fino a 10 anni).

## 7. I tuoi diritti
Puoi chiedere in qualsiasi momento di accedere ai tuoi dati, correggerli, cancellarli, limitarne il trattamento, riceverli in un formato leggibile (portabilità) e opporti al trattamento basato sul legittimo interesse (articoli 15–22 GDPR).
Puoi modificare i tuoi dati dalla sezione Profilo dell'app e cancellare l'account con "Cancella profilo". Per le altre richieste scrivi al Salone: {{email}}. Se scrivi al fornitore dell'app ({{svil_email}}), la tua richiesta viene girata subito al Salone.
Se ritieni che il trattamento violi il GDPR puoi presentare reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it).

## 8. Minori
Il servizio è riservato a chi ha compiuto 14 anni. Per i minori di 14 anni la prenotazione deve essere fatta da un genitore o da chi ne esercita la responsabilità.

## 9. Cookie e memoria del dispositivo
L'app e il sito non usano cookie di profilazione né strumenti pubblicitari. Usano solo la memoria del dispositivo per ragioni tecniche: mantenere l'accesso, ricordare le tue preferenze e far funzionare l'app anche senza connessione. Per questi strumenti tecnici non è richiesto il consenso.

## 10. Notifiche
Se le attivi, ricevi promemoria degli appuntamenti, avvisi del Salone e avvisi sui punti della Fidelity Card. Le promozioni e le offerte arrivano solo se le accetti con una scelta a parte. Puoi disattivare le une e le altre in qualsiasi momento dal Profilo dell'app; tutte le notifiche anche dalle impostazioni del telefono.

## 11. Modifiche
Questa Informativa può essere aggiornata. La versione in vigore è sempre disponibile nell'app, nella sezione Profilo.`;

window.APP_SEED.termini = `## Termini e condizioni d'uso
Questi Termini regolano l'uso dell'app e del sito di prenotazione di {{nome}} (di seguito "il Salone"), forniti per conto del Salone da {{svil_nome}}, P.IVA {{svil_piva}}, con sede in {{svil_sede}} (di seguito "lo Sviluppatore"), nell'ambito del servizio {{svil_servizio}}. Registrandoti e usando il servizio dichiari di averli letti e di accettarli.

## 1. Il servizio
L'app permette di consultare i servizi e il listino, vedere gli orari disponibili, prenotare, consultare e annullare i propri appuntamenti e richiedere i pacchetti di servizi proposti dal Salone. Il servizio è gratuito. L'app non gestisce pagamenti: i servizi e i pacchetti si pagano direttamente in salone. I pacchetti seguono il regolamento dei pacchetti, consultabile nell'app.

## 2. Account
- Per prenotare serve un account personale, creato con email e password o con Google.
- Ti impegni a fornire dati veri e aggiornati, in particolare nome e numero di telefono, che il Salone usa per contattarti.
- L'account è personale: sei responsabile della custodia delle tue credenziali e delle prenotazioni fatte con il tuo account.
- Il servizio è riservato a chi ha almeno 14 anni. Per i minori la prenotazione va fatta da un genitore.

## 3. Prenotazioni
- Puoi prenotare fino a {{giorniMax}} giorni prima e fino a {{anticipo}} prima dell'orario scelto.
- Puoi avere al massimo {{maxAttive}} prenotazioni in programma contemporaneamente e scegliere fino a {{maxServizi}} servizi per prenotazione.
- Alcuni servizi si possono prenotare solo insieme ad altri: l'app lo indica al momento della scelta.
- La prenotazione è confermata quando compare nella sezione "Prenotazioni" dell'app.

## 4. Durate e prezzi
Durate e prezzi indicati nell'app sono quelli del listino in vigore e hanno valore indicativo. Per i servizi con prezzo "a partire da" o variabile (ad esempio in base alla lunghezza dei capelli o delle unghie, o ai prodotti usati), il prezzo finale viene definito in salone prima di eseguire il servizio. Il Salone può aggiornare listino e servizi in qualsiasi momento; le modifiche non riguardano gli appuntamenti già confermati, salvo diverso accordo.

## 5. Annullamenti e modifiche da parte del cliente
- Puoi annullare una prenotazione direttamente dall'app fino a {{annullo}} prima dell'appuntamento.
- Dopo questo termine l'annullamento va comunicato al Salone per telefono o messaggio, il prima possibile.
- Per spostare un appuntamento annullalo e prenotane uno nuovo, oppure contatta il Salone.

## 6. Ritardi e mancata presentazione
- In caso di ritardo il Salone potrebbe dover ridurre il servizio o spostare l'appuntamento, per non danneggiare i clienti successivi.
- Se non ti presenti senza avvisare, il Salone può limitare o sospendere la possibilità di prenotare online. In caso di mancate presentazioni ripetute può disattivare l'account.

## 7. Modifiche e annullamenti da parte del Salone
Il Salone può spostare o annullare un appuntamento per cause organizzative, assenza dell'operatore, chiusure straordinarie o cause di forza maggiore. In questi casi ti avvisa appena possibile, ai recapiti che hai indicato, e ti propone una nuova data. Non sono previsti indennizzi.

## 8. Comportamento corretto
Non è consentito fare prenotazioni false o di prova, prenotare a nome di altri senza il loro consenso, usare l'app in modo da danneggiarne il funzionamento o tentare di accedere ai dati di altri utenti. In questi casi il Salone può annullare le prenotazioni e sospendere l'account.

## 9. Disponibilità dell'app
Il Salone si impegna a mantenere l'app funzionante, ma non può garantire che sia sempre disponibile e senza errori: possono esserci interruzioni per manutenzione, aggiornamenti o problemi dei fornitori tecnici. In caso di problemi puoi sempre prenotare contattando direttamente il Salone.

## 10. Responsabilità
Il Salone risponde dei servizi eseguiti in salone secondo la legge. Non risponde dei danni dovuti a uso scorretto dell'app, a dati inseriti in modo errato dal cliente o a malfunzionamenti di reti e dispositivi non sotto il suo controllo, nei limiti consentiti dalla legge. Lo Sviluppatore fornisce la tecnologia dell'app per conto del Salone: il rapporto per i servizi prenotati è tra te e il Salone. Restano salvi i diritti del consumatore previsti dal Codice del Consumo (D.Lgs. 206/2005).

## 11. Contenuti
Nomi, marchi, logo, testi e immagini presenti nell'app appartengono al Salone o ai rispettivi titolari e non possono essere usati senza autorizzazione. La foto del profilo che carichi resta tua: la usiamo solo per mostrarla nel tuo profilo e al personale del Salone. Il software dell'app e del sito appartiene allo Sviluppatore e non può essere copiato o riutilizzato senza autorizzazione.

## 12. Cancellazione dell'account
Puoi cancellare il tuo account in qualsiasi momento con "Cancella profilo". Le prenotazioni in programma vengono annullate e i tuoi dati trattati come indicato nell'Informativa privacy.

## 13. Modifiche ai Termini
Il Salone può aggiornare questi Termini. Le modifiche importanti ti verranno segnalate nell'app. Continuando a usare il servizio dopo l'aggiornamento le accetti.

## 14. Legge applicabile e contatti
Questi Termini sono regolati dalla legge italiana. Per le controversie con i consumatori è competente il foro del luogo di residenza o domicilio del consumatore. Per i servizi, gli appuntamenti e la privacy rivolgiti al Salone: {{email}} – {{telefono}}. Per problemi tecnici dell'app scrivi allo Sviluppatore: {{svil_email}}.`;

/* Chi sviluppa e fornisce l'app: nei testi legali è il fornitore e "responsabile del trattamento" (art. 28 GDPR);
   il titolare del trattamento è il salone. Cambia solo se l'app è fornita da un'altra società (config.js → sviluppatore). */
/* Dal 04/12/2026 le nuove app sono fornite da AMBITO SIMONE (servizio Radici), su decisione del titolare. */
window.SVILUPPATORE = Object.assign({ nome: 'Ambito Simone (ditta individuale)', piva: '09880261210', sede: 'Via della Libertà 5, 80021 Afragola (NA)', email: 'info@ambitosimone.it', sito: 'https://ambitosimone.it', servizio: 'Radici' }, (window.APP && window.APP.sviluppatore) || {});

/* Riempie i segnaposto con i dati del negozio; quelli mancanti restano evidenti */
window.compilaLegale = (testo, c) => {
  const R = c.regole || {}, mancante = '[da completare]';
  const durata = m => !m ? 'il momento stesso' : m % 1440 === 0 ? (m / 1440) + (m === 1440 ? ' giorno' : ' giorni') : m % 60 === 0 ? (m / 60) + (m === 60 ? ' ora' : ' ore') : m + ' minuti';
  const v = { nome: c.nome, ragione: c.ragioneSociale, piva: c.piva, indirizzo: c.indirizzo, email: c.email, telefono: c.telefono,
    giorniMax: R.giorniMax, maxAttive: R.maxAttive, maxServizi: R.maxServizi, annullo: durata(R.annulloMin), anticipo: durata(R.anticipoMin),
    svil_nome: window.SVILUPPATORE.nome, svil_piva: window.SVILUPPATORE.piva, svil_sede: window.SVILUPPATORE.sede, svil_email: window.SVILUPPATORE.email, svil_sito: window.SVILUPPATORE.sito, svil_servizio: window.SVILUPPATORE.servizio };
  return String(testo || '').replace(/\{\{(\w+)\}\}/g, (_, k) => (v[k] !== undefined && v[k] !== '' && v[k] !== null) ? String(v[k]) : mancante);
};

/* ---------- FIDELITY CARD: regole di partenza (si cambiano dalla dashboard → Fidelity Card → Impostazioni) ---------- */
window.APP_SEED.fidelity = {
  attiva: true,
  /* scadenza dei punti: 'mesi' = validi validitaMesi mesi dall'accredito;
     'anno' = i punti di un anno (1 gennaio - 31 dicembre) valgono fino alla fine del mese scelto dell'anno dopo
     (scadenzaMese: 0 = 31 dicembre dello stesso anno, 1 = gennaio dell'anno dopo … 12 = dicembre dell'anno dopo) */
  scadenzaTipo: 'mesi',
  validitaMesi: 12,
  scadenzaMese: 3,
  /* punti per appuntamento in base alla spesa: da quell'importo in su (fino allo scaglione dopo) */
  scaglioni: [{ da: 0, punti: 5 }, { da: 15, punti: 10 }, { da: 25, punti: 15 }, { da: 35, punti: 20 }, { da: 50, punti: 25 }, { da: 70, punti: 30 }],
  /* maxMese 0 = senza limite */
  bonus: [
    { id: 'ripren', nome: 'Riprenotazione immediata', punti: 5, maxMese: 1, nota: '' },
    { id: 'insta', nome: 'Storia Instagram con il tag del negozio', punti: 5, maxMese: 1, nota: '' },
    { id: 'amico', nome: 'Presenta un amico', punti: 20, maxMese: 0, nota: 'dopo il suo primo servizio pagato' }
  ],
  premi: [
    { id: 'p60', punti: 60, nome: 'Trattamento in omaggio' },
    { id: 'p150', punti: 150, nome: 'Servizio a metà prezzo' },
    { id: 'p250', punti: 250, nome: 'Servizio gratuito' }
  ],
  regolamento: ''
};
/* Regolamento standard. Le liste {{scaglioni}}, {{bonus}} e {{premi}} si scrivono da sole con i valori impostati. */
window.APP_SEED.regolamentoFid = `## Regolamento Fidelity Card {{nome}}
## Chi può partecipare?
La Fidelity Card è gratuita, personale e riservata esclusivamente ai clienti registrati sull'app ufficiale {{nome}}. Senza l'app non è possibile accumulare punti o riscattare premi.
## Come si accumulano i punti?
Ogni appuntamento genera punti in base alla spesa effettuata, sia per i servizi Barber che Nails & Beauty.
{{scaglioni}}
## Bonus fedeltà
{{bonus}}
## Catalogo premi
{{premi}}
## Regole generali
{{scadenzaPunti}}, non sono trasferibili né convertibili in denaro. Ogni premio riscattato comporta la sottrazione dei punti necessari.
I premi sono riscattabili esclusivamente in salone, previa disponibilità. I servizi gratuiti non generano punti. I bonus sono cumulabili nel rispetto delle condizioni indicate.
Per informazioni o assistenza, rivolgiti al nostro staff.
## {{nome}}
*La tua fedeltà merita di essere premiata!*`;

window.FID = (() => {
  const euro = n => (Math.round(n * 100) / 100).toLocaleString('it-IT', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
  const ordina = f => (f.scaglioni || []).slice().sort((a, b) => a.da - b.da);
  /* punti di un appuntamento in base all'importo speso (0 € = servizio gratuito = 0 punti) */
  const puntiPer = (importo, f) => { if (!(importo > 0)) return 0; let p = 0; ordina(f).forEach(s => { if (importo >= s.da) p = s.punti; }); return p; };
  const piuMesi = (k, m) => { const d = new Date(k + 'T12:00'); d.setMonth(d.getMonth() + m); const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  /* giorno in cui i punti accreditati in una data non valgono più (primo giorno dopo la scadenza) */
  const annuale = f => f.scadenzaTipo === 'anno';
  const meseFine = f => { const m = Number(f.scadenzaMese); return m >= 0 && m <= 12 ? Math.floor(m) : 3; };
  const scadDi = (data, f) => {
    if (!annuale(f)) return piuMesi(data, f.validitaMesi || 12);
    const a = Number(String(data).slice(0, 4)) + 1, m = meseFine(f), p = n => String(n).padStart(2, '0');
    return m === 12 ? (a + 1) + '-01-01' : a + '-' + p(m + 1) + '-01';
  };
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const GG = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  /* fino a quando valgono i punti, in parole (anno = scadenza annuale) */
  const fineMeseTxt = m => m === 2 ? 'termine di febbraio' : GG[m - 1] + ' ' + MESI[m - 1];
  const validitaTxt = f => !annuale(f) ? (f.validitaMesi || 12) + ' mesi' : meseFine(f) === 0 ? 'fino al 31 dicembre dello stesso anno' : 'fino al ' + fineMeseTxt(meseFine(f)) + ' dell’anno successivo';
  const fraseScadenza = f => !annuale(f) ? 'I punti sono validi ' + (f.validitaMesi || 12) + ' mesi dall’accredito'
    : meseFine(f) === 0 ? 'I punti valgono fino al 31 dicembre dell’anno in cui sono stati accumulati'
    : 'I punti accumulati in un anno (dal 1° gennaio al 31 dicembre) sono validi fino al ' + fineMeseTxt(meseFine(f)) + ' dell’anno successivo';
  /* saldo con scadenza: i punti guadagnati scadono (dopo N mesi o alla scadenza annuale); i premi consumano prima i punti più vecchi */
  const saldo = (movs, f, oggi) => {
    const L = movs.slice().sort((a, b) => (a.data + (a.punti < 0 ? 1 : 0) + (a.ts || 0)).localeCompare(b.data + (b.punti < 0 ? 1 : 0) + (b.ts || 0)));
    const cred = []; let debito = 0;
    L.forEach(m => {
      /* i punti tolti che non trovano punti più vecchi da cui scalare (es. punti con data futura) si scalano dai successivi */
      if (m.punti > 0) { const c = { data: m.data, scad: scadDi(m.data, f), resto: m.punti }, x = Math.min(c.resto, debito); c.resto -= x; debito -= x; cred.push(c); }
      else if (m.punti < 0) { let da = -m.punti; for (const c of cred) { if (c.scad <= m.data || !c.resto) continue; const x = Math.min(c.resto, da); c.resto -= x; da -= x; if (!da) break; } debito += da; }
    });
    const vivi = cred.filter(c => c.scad > oggi && c.resto > 0), tra30 = piuMesi(oggi, 1);
    const scadenza = vivi.filter(c => c.scad <= tra30).reduce((a, c) => { a.punti += c.resto; a.data = a.data && a.data < c.scad ? a.data : c.scad; return a; }, { punti: 0, data: '' });
    return { saldo: vivi.reduce((a, c) => a + c.resto, 0), scadenza, vivi: vivi.map(c => ({ scad: c.scad, resto: c.resto })), debito };
  };
  /* quante volte un bonus è già stato dato a un cliente in quel mese (escluso un movimento) */
  const usiMese = (movs, uid, bid, k, tranneId) => movs.filter(m => m.uid === uid && m.bonus === bid && String(m.data).slice(0, 7) === String(k).slice(0, 7) && m.id !== tranneId).length;
  const righeScaglioni = f => { const S = ordina(f); return S.map((s, i) => { const n = S[i + 1]; return '- ' + (i === 0 && !s.da ? 'Fino a ' + euro(n ? n.da - .01 : 0) : n ? 'Da ' + euro(s.da) + ' a ' + euro(n.da - .01) : 'Da ' + euro(s.da) + ' in su') + ' → ' + s.punti + ' punti'; }).join('\n'); };
  const righeBonus = f => (f.bonus || []).map(b => '- ' + b.nome + ': +' + b.punti + ' punti' + (b.nota ? ' ' + b.nota : '') + (b.maxMese ? ' (max ' + b.maxMese + ' al mese)' : '') + '.').join('\n');
  const righePremi = f => (f.premi || []).slice().sort((a, b) => a.punti - b.punti).map(p => '- ' + p.punti + ' punti → ' + p.nome).join('\n');
  const testo = (f, c) => String(f.regolamento || window.APP_SEED.regolamentoFid)
    .replace(/\{\{scaglioni\}\}/g, righeScaglioni(f)).replace(/\{\{bonus\}\}/g, righeBonus(f)).replace(/\{\{premi\}\}/g, righePremi(f))
    .replace(/I punti sono validi \{\{validita\}\} dall['’]accredito/g, fraseScadenza(f)).replace(/\{\{scadenzaPunti\}\}/g, fraseScadenza(f))
    .replace(/\{\{validita\}\}/g, validitaTxt(f)).replace(/\{\{nome\}\}/g, c.nome || '');
  /* testo con ## titoli, - elenchi, *corsivo* → HTML */
  const html = (f, c, esc) => testo(f, c).split('\n').map(r => r.trim()).filter(Boolean).map(r => {
    const it = s => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return r.startsWith('## ') ? `<h3>${it(r.slice(3))}</h3>` : r.startsWith('- ') ? `<p class="li">${it(r.slice(2))}</p>` : `<p>${it(r)}</p>`;
  }).join('');
  return { puntiPer, saldo, usiMese, html, euro, piuMesi, scadDi, fraseScadenza, MESI, fineMeseTxt };
})();

/* ---------- PACCHETTI DI SERVIZI (dashboard → Pacchetti) ----------
   catalogo: { id, nome, descr, voci: [{ serv, qta }], prezzo (€), giorni (0 = fino a esaurimento), maxCliente (0 = senza limite), punti, visibile }
   promo: { id, nome, tipo: 'perc' | 'prezzo', valore (%), prezzi: { idPacchetto: € }, pacchetti: [id], da, a }
   limiti: { idPacchetto: maxCliente } dei soli pacchetti visibili (lo scrive il gestionale, lo usano le regole di Firebase) */
window.APP_SEED.pacchetti = { catalogo: [], promo: [], regolamento: '', limiti: {} };
window.APP_SEED.regolamentoPac = `## Regolamento Pacchetti {{nome}}
## Come si richiede un pacchetto
Scegli il pacchetto nell'app e tocca "Richiedi". Il pacchetto si paga in salone entro {{giorniPaga}} giorni dalla richiesta: se il pagamento non avviene entro questo termine, la richiesta si annulla da sola. Il pacchetto si attiva al momento del pagamento.
Il prezzo è quello in vigore al momento della richiesta, comprese le promozioni attive in quel momento, purché il pagamento avvenga entro {{giorniPaga}} giorni.
## Come si usa
Quando prenoti un servizio compreso in un tuo pacchetto attivo, l'app te lo segnala. Il servizio viene scalato dal pacchetto solo dopo essere stato eseguito in salone.
Se annulli l'appuntamento o non ti presenti, il servizio non viene scalato e resta disponibile.
I servizi prenotati oltre quelli ancora disponibili nel pacchetto si pagano a prezzo di listino.
## Durata
Ogni pacchetto indica la sua durata: fino a esaurimento dei servizi, oppure un numero di giorni dal pagamento. Se acquisti più pacchetti uguali insieme, servizi e giorni si sommano.
I servizi non utilizzati entro la scadenza si perdono e non sono convertibili in denaro.
## Fidelity Card
Se il pacchetto comprende i punti della Fidelity Card, li ricevi a ogni servizio eseguito, calcolati sulla quota del pacchetto: il prezzo pagato diviso il numero dei servizi compresi.
## Regole generali
Il pacchetto è personale: non può essere ceduto né usato da altre persone. Per informazioni o assistenza rivolgiti al nostro staff.`;

window.PAC = (() => {
  const GIORNI_PAGA = 7;
  const p2 = n => String(n).padStart(2, '0');
  const isoD = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const piuGiorni = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return isoD(d); };
  /* data della richiesta: la mette il server di Firebase (Timestamp) */
  const ms = v => v == null ? 0 : typeof v === 'number' ? v : typeof v.toMillis === 'function' ? v.toMillis() : v.seconds ? v.seconds * 1000 : 0;
  const tondo = n => Math.round(n * 100) / 100;
  const euro = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('it-IT', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
  const dataTxt = k => new Date(k + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  /* prezzo di un pacchetto in un giorno: tra le promozioni valide vince quella con il prezzo più basso */
  const prezzo = (k, promo, giorno) => {
    const pieno = tondo(Number(k.prezzo) || 0); let r = { pieno, prezzo: pieno, promo: null };
    (promo || []).forEach(p => {
      if (!p || !p.da || !p.a || giorno < p.da || giorno > p.a || !(p.pacchetti || []).includes(k.id)) return;
      const v = p.tipo === 'prezzo' ? Number((p.prezzi || {})[k.id]) : tondo(pieno * (1 - (Number(p.valore) || 0) / 100));
      if (v >= 0 && v < r.prezzo) r = { pieno, prezzo: tondo(v), promo: p };
    });
    return r;
  };
  const nServizi = k => (k.voci || []).reduce((a, v) => a + (+v.qta || 0), 0);
  /* contenuto di un pacchetto comprato "qta" volte */
  const vociDi = (k, qta, servizi) => (k.voci || []).filter(v => v.qta > 0).map(v => { const s = (servizi || []).find(x => x.id === v.serv); return { serv: v.serv, nome: s ? s.nome : (v.nome || 'Servizio'), tot: v.qta * qta }; });
  const usati = (pk, serv) => (pk.usi || []).filter(u => u.serv === serv).length;
  /* appuntamenti collegati al pacchetto, non annullati e non ancora confermati: i servizi sono "tenuti da parte" */
  const prenotati = (pk, serv, pren, tranne) => (pren || []).filter(b => b.id !== tranne && b.stato !== 'annullata' && !b.presenza && (b.pac || []).some(x => x.id === pk.id && x.serv === serv)).length;
  const resta = (pk, serv, pren, tranne) => { const v = (pk.voci || []).find(x => x.serv === serv); return v ? v.tot - usati(pk, serv) - prenotati(pk, serv, pren, tranne) : 0; };
  const finito = pk => (pk.voci || []).length > 0 && pk.voci.every(v => usati(pk, v.serv) >= v.tot);
  const entro = pk => ms(pk.richiesto) + GIORNI_PAGA * 864e5;
  const scaduto = (pk, oggi) => !!pk.scade && pk.scade < oggi;
  /* pacchetto ancora "vivo" per il cliente: richiesta non ancora scaduta, oppure attivo, non scaduto e non finito */
  const vivo = (pk, oggi) => pk.stato === 'richiesto' ? (!pk.richiesto || entro(pk) > Date.now()) : pk.stato === 'attivo' && !scaduto(pk, oggi) && !finito(pk);
  /* quota di un servizio: prezzo pagato diviso il numero dei servizi compresi */
  const quota = pk => { const n = (pk.voci || []).reduce((a, v) => a + v.tot, 0); return n ? tondo((Number(pk.prezzo) || 0) / n) : 0; };
  /* il pacchetto attivo che copre un servizio in un giorno: prima quello che scade prima */
  const copre = (pks, serv, giorno, pren, tranne) => (pks || []).filter(pk => pk.stato === 'attivo' && (!pk.scade || giorno <= pk.scade) && resta(pk, serv, pren, tranne) > 0)
    .sort((a, b) => (a.scade || '9999').localeCompare(b.scade || '9999') || ms(a.pagatoIl) - ms(b.pagatoIl))[0] || null;
  const durataTxt = (giorni, qta) => !(giorni > 0) ? 'Valido fino a esaurimento' : 'Valido ' + giorni * (qta || 1) + ' giorni dal pagamento';
  const testo = (t, c) => String(t || window.APP_SEED.regolamentoPac).replace(/\{\{giorniPaga\}\}/g, GIORNI_PAGA).replace(/\{\{nome\}\}/g, c.nome || '');
  const html = (t, c, esc) => testo(t, c).split('\n').map(r => r.trim()).filter(Boolean).map(r => {
    const it = s => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return r.startsWith('## ') ? `<h3>${it(r.slice(3))}</h3>` : r.startsWith('- ') ? `<p class="li">${it(r.slice(2))}</p>` : `<p>${it(r)}</p>`;
  }).join('');
  return { GIORNI_PAGA, ms, tondo, euro, dataTxt, piuGiorni, isoD, prezzo, nServizi, vociDi, usati, prenotati, resta, finito, entro, scaduto, vivo, quota, copre, durataTxt, html };
})();

/* ---------- NOTIFICHE PUSH: cosa e quando inviare (dashboard → Notifiche push). Le invia il server (Cloudflare). ---------- */
window.APP_SEED.notifiche = {
  /* interruttore generale: acceso dal gestionale solo quando il programma delle notifiche è installato */
  attive: false,
  /* promemoria prima dell'appuntamento: "prima" in minuti */
  promemoria: [
    { id: 'r24', attivo: true, prima: 1440, titolo: 'Promemoria appuntamento', testo: 'Ciao {{nome}}, ti aspettiamo {{quando}} da {{salone}} per {{servizi}} con {{operatore}}.' },
    { id: 'r1', attivo: true, prima: 60, titolo: 'Ci vediamo tra poco', testo: 'Alle {{ora}} hai appuntamento da {{salone}}. A dopo!' }
  ],
  comunicazioni: true,
  punti: { attivo: true, testo: 'Hai ricevuto {{punti}} punti! Ora ne hai {{saldo}}.' },
  /* appuntamenti fissati, annullati o spostati dal salone: avviso subito al cliente (anche nel silenzio) */
  cambi: {
    attivo: true,
    nuovo: { titolo: 'Nuovo appuntamento', testo: 'Ciao {{nome}}, {{salone}} ti ha fissato un appuntamento {{quando}} con {{operatore}}. Lo trovi nell’app.' },
    annullato: { titolo: 'Appuntamento annullato', testo: 'Ciao {{nome}}, il tuo appuntamento di {{quando}} da {{salone}} è stato annullato. Apri l’app per prenotarne un altro.' },
    spostato: { titolo: 'Appuntamento spostato', testo: 'Ciao {{nome}}, il tuo appuntamento da {{salone}} è stato spostato a {{quando}} con {{operatore}}.' }
  },
  inattivi: { attivo: false, giorni: 45, testo: 'Ciao {{nome}}, è da un po’ che non ci vediamo! Prenota il tuo prossimo appuntamento da {{salone}}.' },
  silenzio: { da: '21:00', a: '08:30' }
};
/* testo di una notifica con i segnaposto riempiti (serve all'anteprima della dashboard e, uguale, al server) */
window.testoNotifica = (t, v) => String(t || '').replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] !== undefined ? String(v[k]) : '');
