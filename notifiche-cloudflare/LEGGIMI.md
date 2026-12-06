# Notifiche push con Cloudflare

Programma che invia le notifiche ai clienti dei saloni. Sostituisce quello per Firebase Cloud Functions (cartella `functions/`): **non serve il piano Blaze**.
Gira su Cloudflare Workers (piano gratuito) ogni minuto, legge Firebase e fa consegnare i messaggi a Firebase Cloud Messaging.
Unico indirizzo pubblico: il **campanello** (vedi sotto), che il gestionale suona dopo un salvataggio per far partire subito il giro.

## Cosa invia (lo decide il titolare nel gestionale → Notifiche push)
- **Promemoria** prima degli appuntamenti, sempre all'orario giusto (anche nel silenzio, come scritto nel gestionale), con al massimo 2-3 minuti di ritardo. L'appuntamento si legge in quel momento: se è stato spostato o annullato vale la situazione vera.
- **Comunicazioni** del salone: subito con il campanello, altrimenti cercate ogni 10 minuti, circa 28 telefoni al minuto. Il titolare sceglie **Avviso** (chiusure, orari: va a chi ha `notifiche` e `notVer` 2) o **Promozione** (solo a chi ha anche `promo` vero).
- **Appuntamenti fissati, annullati o spostati dal salone** (campi `modSalone` e `cambio` = `nuovo`/`spostato`/`annullato`, scritti dal gestionale; senza `cambio` si decide dallo stato): avviso al cliente dell'app in pochi secondi con il campanello (altrimenti entro 5 minuti), anche nel silenzio, solo per appuntamenti non ancora passati. Testi e interruttore nel gestionale (`notifiche.cambi`: `nuovo`, `annullato`, `spostato`). Ai clienti inseriti solo con il nome non arriva niente. Costa una lettura di Firebase ogni 2 minuti.
- **Punti Fidelity** ricevuti, con il saldo.
- **Clienti assenti**: alle 10, a chi manca esattamente da N giorni, non ha appuntamenti in programma e ha accettato le promozioni.
- **Orario di silenzio** per comunicazioni, punti e assenti. Una comunicazione tolta durante il silenzio non parte.

`notVer` e `promo` li scrive l'app nuova (`clienti/<uid>`, con data `promoIl`). Chi non ha ancora aggiornato l'app riceve solo i promemoria.

Interruttore "Invio notifiche attivo" spento = non parte niente (1 lettura ogni 5 minuti). Spegnendolo, entro 5 minuti si ferma tutto.
**Accenderlo solo a programma installato e provato:** quando il cliente apre l'app, i promemoria gratuiti del telefono si spengono.
I promemoria vanno solo ai telefoni registrati dopo l'accensione: chi non ha ancora riaperto l'app tiene quelli già programmati sul telefono.

## Campanello (notifiche in pochi secondi)
Subito dopo punti dati, appuntamento spostato o annullato (clienti dell'app) e comunicazione pubblicata, il gestionale chiama
`POST https://radix-notifiche.<account>.workers.dev/campanello` con il pass di Firebase di chi è entrato (`Authorization: Bearer <ID token>`). Non porta dati.
- Il programma controlla il pass con le chiavi pubbliche di Google (firma, progetto del salone, scadenza) e che sia di chi gestisce il salone (documento `admin/<uid>`, ricontrollato ogni 7 giorni). Il pass non si salva da nessuna parte.
- Chiamate senza pass valido: rifiutate senza leggere Firebase. Pass di chi non gestisce il salone (es. un cliente dell'app): 403, ricontrollato dopo un'ora; persone nuove controllate al massimo una ogni 10 secondi.
- Al massimo un giro da campanello ogni 10 secondi per salone: i campanelli più vicini si segnano e li fa il giro del minuto dopo. Anche un campanello perso (giro occupato, rete) lo recupera il giro del minuto.
- Il giro da campanello cerca subito spostamenti, annullamenti, comunicazioni e punti; silenzio, testi e interruttori restano quelli del gestionale.
- Indirizzo nel gestionale: costante `CAMPANELLO` in `dash.js` (Radici) o `campanello` in `config.js` (stampo). Vuoto = niente campanello, solo i controlli di ogni 5-10 minuti.
- Ogni campanello conta una richiesta sulle 100.000 gratuite al giorno di Cloudflare (più la richiesta preliminare del browser, ricordata per 2 ore).

## File
| File | A cosa serve |
|---|---|
| `src/indice.js` | partenza ogni minuto; con più saloni, uno al minuto a turno (prima chi ha suonato il campanello, nei minuti pari) |
| `src/campanello.js` | il campanello: controllo del pass e giro subito |
| `src/salone.js` | il lavoro di un salone |
| `src/google.js` | accesso a Firebase, database e consegna |
| `src/logica.js` | orari, silenzio, testi, saldo punti |
| `schema.sql` | memoria del programma (Cloudflare D1) |
| `wrangler.toml` | impostazioni: elenco saloni e `INVIO` (`prova` = Firebase controlla ma non consegna, `vero` = consegna) |
| `prove/` | `npm test`, `prova-accesso.js`, `prova-completa.mjs` e `prova-campanello.mjs` (miniflare + emulatore Firestore, dati finti) |

## Limiti gratuiti di Cloudflare rispettati
50 chiamate per giro (massimo misurato: entro 50, memoria compresa), 1.440 giri al giorno su 100.000 più i campanelli, un solo orologio su 5.
Letture Firebase: circa 1.650 al giorno in una giornata tranquilla (2.200 nei 3 giorni dopo l'aggiornamento), più circa 4 per appuntamento (promemoria), circa 10 per punti dati e 1 per cliente a ogni comunicazione (gratuite 50.000 al giorno per salone). Prova: `prove/prova-letture.mjs`.

**Ora del server (dal 06/12/2026):** il gestionale scrive `modS`, `creatoS` e `aggS` con `serverTimestamp()` accanto a `modSalone`, `creato` e `agg`. Il programma cerca solo quello dopo l'ultimo visto (`cambiS`, `avvisiS`, `puntiS` nella memoria), senza rileggere gli ultimi 15 minuti: l'orologio sbagliato di un telefono non fa perdere avvisi. Per 3 giorni dopo l'aggiornamento (`nuovoDal`) guarda anche l'ora del dispositivo, per i gestionali aperti con la versione vecchia. I promemoria (24 ore e 1 ora prima) si cercano con una sola ricerca.
Il calcolo per giro (limite 10 ms) si può verificare davvero solo dopo l'installazione, nella pagina del Worker.

## Installazione (dalla cartella `notifiche-cloudflare`)
1. `wrangler login`
2. `wrangler d1 create radix-notifiche --jurisdiction eu` → scrivere `database_id` in `wrangler.toml`
3. `wrangler d1 execute radix-notifiche --remote --file schema.sql`
4. Account di servizio nel progetto Firebase del salone con due soli ruoli: **Utente Cloud Datastore** e **Amministratore API Firebase Cloud Messaging**. Chiave JSON: `wrangler secret put CHIAVE_<SALONE>`, mai nel repository. Poi cancellare il file scaricato.
5. `wrangler deploy` con `INVIO = "prova"`, controllare i log (`wrangler tail`) e il tempo di calcolo.
6. `INVIO = "vero"`, `wrangler deploy`, poi accendere l'interruttore nel gestionale.

Nuovo salone: una voce in `SALONI` e un segreto con la sua chiave. Un solo programma serve tutti i saloni.
Su iPhone serve anche la chiave APNs nel progetto Firebase.

## Dati personali
Su Cloudflare restano: l'elenco dei messaggi già fatti (codici, anche con il codice del cliente, per 130 giorni) e, solo finché non partono, testo e codice del telefono. Niente telefoni, email o foto. Database con giurisdizione UE. Cloudflare va indicata nell'informativa.
