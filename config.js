/* =====================================================================
   IMPOSTAZIONI DELL'APP – l'unico file da cambiare per creare una nuova app.
   Lo leggono: il sito e l'app (index.html, app.js, pagine legali) e lo script
   app-android/personalizza.js, che copia nome, pacchetto e colori nei progetti
   Android e iPhone. Le fabbriche di GitHub lanciano personalizza.js da sole.

   Tutto il resto del negozio (servizi, orari, staff, testi legali, fidelity)
   NON sta qui: lo imposta il titolare dal gestionale e arriva da Firebase
   (documento saloni/<salone>). I valori di partenza sono in seed.js.
   ===================================================================== */
window.APP = {
  /* Nome mostrato sotto l'icona del telefono e negli store (breve, max ~12 caratteri) */
  nome: 'Nome App',
  /* Seconda riga del marchio (es. il nome completo del negozio) */
  sottotitolo: 'Nome del negozio',
  /* Frase per i motori di ricerca e per il manifest del sito */
  descrizione: 'Prenota il tuo appuntamento.',

  /* Identificativo dell'app negli store: unico al mondo e NON si cambia più dopo la prima pubblicazione.
     Solo lettere minuscole, numeri e punti, es. it.nomenegozio.prenota */
  pacchetto: 'it.appmodello.prenota',

  /* Codice del negozio in Firebase: saloni/<salone> (minuscole, senza spazi) */
  salone: 'modello',

  /* Colore di sfondo all'avvio dell'app (Android e iPhone) e colore del tema del sito */
  coloreAvvio: '#6E7A3C',
  coloreTema: '#8E9A55',

  /* Marchio della schermata iniziale: 'semplice' (solo la scritta) oppure 'radici' (le radici crescono dalle lettere) */
  marchio: 'semplice',

  /* Chi sviluppa e fornisce l'app. Nei testi legali è lo "Sviluppatore" e il "responsabile del trattamento" (art. 28 GDPR);
     il titolare del trattamento è il salone (ragione sociale e P.IVA si inseriscono dal gestionale → Negozio).
     Di solito resta quello predefinito in seed.js (AMBITO SIMONE, servizio Radici): togli il commento solo se l'app è fornita da un'altra società.
     "servizio" è il nome commerciale del servizio app + gestionale. */
  // sviluppatore: { nome: 'Nome società', piva: '00000000000', sede: 'Via ..., CAP Città (XX)', email: 'info@esempio.it', sito: 'https://esempio.it', servizio: 'Nome del servizio' },

  /* Repository GitHub dell'app (proprietario/nome): da qui l'APK scarica gli aggiornamenti */
  repository: 'App-modello/App-stampo',
  /* Indirizzo del sito pubblicato (GitHub Pages), con la barra finale: serve per i link a privacy e termini */
  sito: 'https://app-modello.github.io/App-stampo/',
  /* Indirizzo delle pagine legali PER GLI STORE, sul sito di chi pubblica l'app (oggi AMBITO SIMONE): privacy, termini e cancellazione account.
     Si creano aggiungendo l'app all'elenco APPS di crea-sito.mjs (sito ambitosimone.it). Lascia vuoto per usare 'sito' qui sopra. */
  sitoStore: '',  // es. 'https://ambitosimone.it/app/nomeapp/'

  /* Indirizzo del campanello del servizio notifiche su Cloudflare (notifiche-cloudflare/LEGGIMI.md), es. 'https://radix-notifiche.<account>.workers.dev/campanello'.
     Con il campanello il gestionale fa partire subito le notifiche di punti, spostamenti, annullamenti e comunicazioni. Vuoto = solo il controllo di ogni pochi minuti. */
  campanello: '',

  /* Nome del file APK pubblicato nelle Releases (senza spazi) */
  apk: 'App.apk',

  /* Configurazione web di Firebase: Console Firebase → ⚙ Impostazioni progetto → Le tue app → app Web → Configurazione.
     Questi valori non sono segreti (finiscono comunque nel sito): la sicurezza la fanno le regole di Firestore. */
  firebase: {
    apiKey: 'DA-COMPILARE',
    authDomain: 'DA-COMPILARE.firebaseapp.com',
    projectId: 'DA-COMPILARE',
    storageBucket: 'DA-COMPILARE.firebasestorage.app',
    messagingSenderId: '0',
    appId: 'DA-COMPILARE'
  }
};
