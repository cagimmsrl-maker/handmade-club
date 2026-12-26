# CLAUDE.md — App Clienti Handmade ("Handmade Club")

## Cos'è questo progetto

App web pubblica (PWA) per i clienti finali dei punti vendita Handmade Café (Car Food S.r.l.).
Funzionalità: registrazione immediata con verifica OTP differita, tessera fedeltà digitale con QR statico,
promozioni da caricare, 
livelli dinamici basati sulle visite, convenzioni aziendali, pannello admin, schermata scansione operatore.

**Questo NON è il gestionale interno.** È un sistema separato: repository separato, database separato,
processo PM2 separato, sottodominio separato. Non toccare mai il database o i file del gestionale ordini.

## Stack

- Frontend: React + Vite (PWA, installabile su home screen, mobile-first)
- Backend: Node.js + Express
- Database: PostgreSQL — database `handmade_clienti`, utente dedicato `hclub` (NON l'utente del gestionale)
- Process manager: PM2, processo `handmade-club` su porta 3002
- Reverse proxy: Nginx su **https://club.handmadecafe.it** (dal 18/10/2026), config
  `/etc/nginx/sites-available/club.handmadecafe.it.conf` → `proxy_pass http://127.0.0.1:3002` con
  `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`. Certificato Let's Encrypt via `certbot --nginx`
  (rinnovo automatico), http → 301 https. Express ha `trust proxy 1`: il rate limiting vede l'IP reale.
  **La porta 3002 resta chiusa all'esterno** (ufw apre solo 22/80/443): si entra solo da nginx.
  Non aprirla e non esporre altre porte. In `server/.env` di produzione `COOKIE_SECURE=true`
  (cookie di sessione `Secure`): il `.env` non è nel repo, si cambia a mano con backup e `pm2 restart --update-env`.
  Le config nginx del sito (`handmadecafe.conf`) e del gestionale (`cagimm`) non vanno toccate.

## Regole di produzione (NON derogabili)

1. **Migrazioni numerate.** Ogni modifica allo schema passa da un file `migrations/NNN_descrizione.sql`
   progressivo. Mai ALTER manuali fuori migrazione. Ogni migrazione registra sé stessa nella tabella
   `schema_migrations`.
2. **Deploy automatico (regola aggiornata 18/10/2026).** Esiste la GitHub Action
   `.github/workflows/deploy.yml`: ogni push su `main` lancia `./scripts/deploy.sh --pull` sul server.
   Quindi il flusso è: **commit → (al "deploy" di Ciro) git push → la Action fa il deploy.**
   Mai fare git push senza il "deploy" esplicito: il push È il deploy in produzione.
   Lo script esegue la sequenza nell'ordine corretto e si ferma al primo errore:
   backup DB → migrazioni pendenti (+ GRANT a `hclub`) → `pm2 restart handmade-club` →
   build frontend in cartella temporanea → scambio atomico di `client/dist` → `check.sh`.
       ./scripts/deploy.sh             # deploy manuale (emergenze / GitHub non raggiungibile)
       ./scripts/deploy.sh --dry-run   # mostra cosa farebbe, non tocca nulla
       ./scripts/check.sh              # solo verifiche, non tocca nulla
       ./scripts/rollback.sh [--db]    # torna alla versione precedente
   Backup e log di deploy in `/root/backups/handmade-club/`. Stato delle Action su
   https://github.com/cagimmsrl-maker/handmade-club/actions.
   **Mai `npm run build` nel repo:** `client/dist` è servita direttamente in produzione, quindi una build
   nel repo pubblica all'istante il frontend. Per verificare che compili, buildare fuori dal repo:
       cd client && npx vite build --outDir /tmp/verifica-build-hclub --emptyOutDir
   Le migrazioni le applica solo deploy.sh (come `postgres` con `SET ROLE hclub`, così gli oggetti
   restano di `hclub`); ogni file `NNN_*.sql` deve avere il suo BEGIN/COMMIT e l'INSERT in
   `schema_migrations (versione, descrizione)` con versione = NNN.
3. **Niente dati fittizi in produzione.** Nessun seed di clienti di prova nel DB di produzione.
   Per i test si usano numeri di telefono reali del titolare/staff.
4. **Questo è un sistema pubblico esposto a Internet.** A differenza del gestionale (trust-based),
   qui la sicurezza è rigorosa:
   - Rate limiting su tutte le rotte pubbliche. Per IP: login admin/operatore 5/15 min; registrazione
     120/15 min; OTP 40/15 min (dal 26/10/2026: nel locale tutti i clienti escono con lo stesso IP, e
     le reti mobili usano CGNAT — il limite per IP ferma solo gli abusi automatici). Il tetto vero per
     gli OTP è **per numero** (otpService: max richieste per numero, 3 tentativi per codice).
   - OTP a 6 cifre, validità 5 minuti, monouso, max 3 tentativi di verifica
   - Sessioni con JWT httpOnly + secure. **La tessera del cliente è perenne (19/11/2026, deciso dal titolare):**
     token e cookie durano 400 giorni (il massimo che i browser concedono a un cookie) e `authCliente` li riemette
     a ogni uso se hanno più di un giorno: scade solo chi non apre l'app per 13 mesi. Fino al 19/11 duravano 30
     giorni dalla registrazione senza rinnovo, e le tessere di staff del 18-20/10 sono scadute. Resta revocabile:
     blocco tessera, cancellazione account, `sessioni_valide_da`. Operatore 24 h e admin 12 h restano invariati.
   - Input validation su ogni endpoint (mai fidarsi del client)
   - Nessun dato sensibile nei log
5. **Ruoli separati.** Tre superfici distinte:
   - `/` → app cliente (pubblica, registrazione immediata + verifica OTP differita, vedi sotto)
   - `/operatore` → schermata scansione QR (login con PIN sede, pensata per tablet al banco)
   - `/admin` → pannello amministrazione (login con password, solo titolare/manager)
6. **QR statico (dal 18/10/2026, migrazione 003; formato EAN-13 dal 27/10/2026, migrazione 012).** Il
   codice del cliente è `tessere.codice_qr`: **13 cifre, prefisso `99911` + 7 cifre casuali + cifra di
   controllo EAN-13** (richiesta TGS; `promozioniService.generaCodiceQr`/`codiceCardValido`, vincolo
   CHECK `tessere_codice_qr_formato`; alla registrazione si ritenta su collisione). In app è mostrato
   sia come QR sia come codice a barre EAN-13 (`CodiceBarre.jsx`, jsbarcode) per i lettori laser 1D.
   I codici esadecimali precedenti sono stati ri-emessi dalla 012 (nessuna card stampata, nessun
   cliente ancora in TGS). Se una card già creata in TGS venisse ri-emessa, va rifatta anche lì.
   Ha sostituito il token JWT rotante: lo screenshot condiviso è un rischio accettato, mitigato dal
   fatto che l'operatore vede nome e livello e che le promo sono legate all'account; con TGS sarà la
   cassa a verificare. `GET /cliente/qr-token` e il campo `qrToken` della scansione restano solo per
   compatibilità con le app già installate e vanno rimossi in una fase successiva. Il codice umano
   `tessere.codice` (HC-000042) non va MAI usato come QR: è sequenziale e indovinabile.
7. **GDPR by design.** Consensi tracciati con timestamp in colonne dedicate. Consenso marketing
   SEPARATO e facoltativo. Endpoint di cancellazione account self-service (soft delete + anonimizzazione).
   Dal 21/10/2026 (migrazione 006): informativa pubblica su `/privacy` (testo in
   `client/src/lib/informativa.js`, UN solo posto), linkata dalla casella di consenso e dal profilo;
   `clienti.informativa_versione` salva la versione accettata (`server/config/privacy.js`,
   `INFORMATIVA_VERSIONE` = data del testo: **aggiornarla insieme al testo**); consenso marketing
   attivabile/revocabile dal profilo (`POST`/`DELETE /cliente/consenso-marketing`, revoca tracciata in
   `consenso_marketing_revocato_il`); "Scarica i miei dati" (`GET /cliente/esporta-dati`, JSON);
   `pulizieService` anonimizza ogni giorno i clienti senza attività da 24 mesi, come promesso
   nell'informativa — se cambia la promessa, cambiare `MESI_INATTIVITA`. Email privacy:
   privacy@handmadecafe.it. Nessun DPO nominato (non obbligatorio per questa scala).
8. **Lingua.** Tutta l'interfaccia utente in italiano.

## Accesso cliente — "entri subito, verifichi dopo" (migrazione 004, dal 18/10/2026)

- **Registrazione immediata** (`POST /auth/registra`): nome + telefono + consensi → tessera subito,
  sessione aperta, `telefono_verificato = false`. Nessun OTP all'ingresso: al banco l'iscrizione deve
  durare 10 secondi. Se il numero esiste già → 409 `GIA_REGISTRATO` e si manda al login con codice.
- **Verifica differita** (`POST /cliente/verifica/richiedi` + `/conferma`, cliente loggato): l'OTP
  va al numero già registrato. È richiesta per **caricare una promozione** (`carica` risponde 403
  `VERIFICA_RICHIESTA` se non verificato) e lo sarà per le notifiche push. Componente
  `VerificaNumero` nel client, usato da Profilo e bacheca Promo.
- **Login con codice** (`/auth/richiedi-otp` + `/verifica-otp`): per chi ha già la tessera e deve
  rientrare (telefono nuovo, sessione scaduta). Chi supera l'OTP è il titolare del numero: se
  l'account era stato creato senza verifica, `clienti.sessioni_valide_da = now()` e `authCliente`
  rifiuta ogni JWT emesso prima (`iat`). Così chi si fosse registrato con il numero di un altro
  perde l'accesso nel momento in cui il vero titolare verifica. Non rimuovere questo controllo.
- **SMS**: `smsService` ha i provider `console` (solo log: in produzione il cliente NON riceve il
  codice) e `skebby` (API REST, variabili `SKEBBY_*` nel `.env`). Finché `SMS_PROVIDER=console`,
  la verifica funziona solo leggendo il codice dai log PM2: va attivato Skebby prima di aprire
  l'app ai clienti. Nei log il numero è sempre mascherato.
  **Causa vera degli SMS non consegnati (trovata il 12/12/2026): era un nostro errore di formato.** `numeroPerSkebby`
  mandava `39335…` senza il `+`; Skebby lo trattava da numero nazionale e ci rimetteva `+39` → `+3939335…` (14 cifre),
  numero inesistente: WAIT4DLVR → TIMEOUT. Tutti i 28 SMS dal 15/11 al 12/12 erano così; una prova con `+39335…` è
  arrivata (DLVRD) in meno di 20 secondi. Ora il numero parte SEMPRE con il `+`. Quanto scritto qui sotto su
  WindTre/ho., ticket e qualità `TI` descriveva quel sintomo: non era un limite di Skebby. Per controllare un invio:
  `GET /sms/{order_id}` e guardare che `destination` abbia 12 cifre.
  **Stato Skebby (31/10/2026):** tipo `GP` (Classic+), numeri in formato internazionale (`numeroPerSkebby`).
  `SKEBBY_SENDER` è **vuoto** in produzione dal 30/10: l'alias "HandmadeCl" non è registrato (obbligo
  AGCOM) — da riattivare solo dopo l'approvazione dell'alias sul pannello Skebby. Problema aperto con
  ticket Skebby del 31/10: **gli SMS verso numeri WindTre (339/393/344) restano WAIT4DLVR → TIMEOUT**,
  con o senza alias; verso TIM arrivano. Lo stato di consegna si legge dalle API Skebby
  (`GET /smshistory`, `GET /sms/{order_id}`): non viene salvato nel DB. Anti-spreco: tra due OTP per lo
  stesso numero passano almeno 60 s (`INTERVALLO_MINIMO_SECONDI`, 429) e `VerificaNumero` mostra il
  conto alla rovescia; dal secondo invio avvisa che l'SMS può non arrivare e offre "Più tardi".
  **Sospensione (8/11/2026):** `VERIFICA_NUMERO_ATTIVA=false` nel `.env` (default true) nasconde la verifica
  nell'app (`/cliente/me` → `verificaDisponibile`) e `carica` non la richiede più; da rimettere a true
  quando gli SMS arrivano (riavvio `--update-env`, nessun deploy). Il login con codice resta.
  **Codice di accesso dall'admin (19/11/2026)** per chi deve rientrare e non riceve l'SMS: admin → Clienti →
  "Codice di accesso" (`POST /admin/clienti/:id/codice-accesso`, `otpService.codiceDaAdmin`): stessa tabella
  `otp_codes`, valido 30 minuti, una volta. `verificaOtp` accetta QUALSIASI codice non usato e non scaduto del
  numero (ultimi 5), quindi l'ordine non conta: resta buono anche se il cliente chiede un SMS prima o dopo (il
  primo tentativo del titolare è fallito proprio per l'ordine). Nell'app, dopo il numero, "Ho già un codice dalla
  cassa" porta alla schermata del codice senza far partire l'SMS. Al primo uso il numero risulta verificato
  (garantisce chi genera il codice). Nel log solo l'id cliente.
  **Stesso codice dal banco**: nella schermata `/operatore` (PIN sede) "Il cliente non riesce a entrare nella
  tessera?" → numero → nome del cliente + codice (`POST /operatore/codice-accesso`, max 10 l'ora per sede, in
  memoria). Nell'app la schermata del codice dice "Non ti arriva l'SMS? Chiedi il codice alla cassa".
  **Codice di rinnovo unico (20/11/2026, deciso dal titolare)** per rimediare in fretta alle tessere scadute: un
  solo codice di 6 cifre uguale per tutti, nel `.env` (`CODICE_RINNOVO`, vuoto = spento; `CODICE_RINNOVO_FINO_AL`
  AAAA-MM-GG facoltativo; si cambia con `pm2 restart --update-env`, senza deploy). `authController.entraConCodiceRinnovo`
  lo prova prima degli OTP in `/auth/verifica-otp`: apre la sessione ma NON segna il numero verificato e NON tocca
  `sessioni_valide_da` (non dimostra chi sei). Max 3 rientri al giorno per numero (in memoria) + limite per IP.
  Rischio noto e accettato dal titolare: chi sa codice e numero entra in quella tessera. È una misura provvisoria:
  quando non serve più, svuotare `CODICE_RINNOVO`.
  **Numero ricordato (20/11/2026)**: `lib/numeroRicordato.js` salva in localStorage il numero della tessera a ogni
  `/cliente/me` riuscito e a ogni ingresso; se la sessione cade, `Onboarding` parte da "Bentornato! Rientra nella tua
  tessera" con il numero già scritto invece che da "Crea la tua tessera". Si cancella con la cancellazione dell'account.
  Vale solo da quando il telefono ha aperto l'app con questa versione (e, su iPhone, Safari e app sulla Home sono separati).
  `authController.telefonoCanonico`: il numero scritto al login si riporta a quello salvato (ultime 10 cifre, se
  il cliente è uno solo), così "+39 333…" e "333…" trovano la stessa tessera. `authCliente` confronta
  `sessioni_valide_da` **al secondo**: al millisecondo respingeva subito chi era appena rientrato col codice.
  Prova Skebby in alta qualità (`TI`) del 19/11 verso un numero ho.: resta `SENT`, mai consegnato → non è la
  qualità del canale; per gli SMS serve un altro fornitore (branch `twilio-sms`).
  L'accesso al pannello web Skebby ha una verifica in due passi sul cellulare/email dell'account; in
  emergenza `GET /API/v1.0/REST/dashboard` restituisce un link di accesso diretto (da mandare via SMS al
  titolare, mai nei log).

## Installazione sulla Home (PWA)

- Nessun sito può creare da solo un'icona nella Home: su Android/Chrome il browser emette
  `beforeinstallprompt` e si può offrire un pulsante "Installa" (un tocco); su iPhone solo l'utente
  con Condividi → "Aggiungi alla schermata Home" (nessuno script/profilo/APK lo sostituisce).
  L'evento Android si cattura in `client/src/lib/installa.js` **prima** del render (main.jsx) perché
  arriva una volta sola.
- **`/installa`** è la pagina di atterraggio del QR stampato al banco (`/home/claude/club-qr`,
  URL `https://club.handmadecafe.it/installa`): riconosce il telefono e mostra Installa (Android) o la
  guida in 3 passi (iPhone), POI manda alla registrazione. L'ordine conta su iPhone: l'app aggiunta
  alla Home non condivide i cookie con Safari, quindi il cliente deve creare la tessera dentro l'app
  installata, altrimenti si ritrova a fare il login con codice SMS.
- **Samsung Internet → Chrome (28/10/2026).** Su Android 14/15 il pacchetto che Samsung Internet crea con
  "Aggiungi alla Home" viene bloccato da Play Protect ("sviluppata per una versione precedente di Android"):
  difetto del browser, uguale per tutti i siti. Perciò `meglioInChrome()` (Samsung Internet, Firefox, webview
  Instagram/Facebook/WhatsApp) fa continuare in Chrome con un link `intent://…;package=com.android.chrome`
  (`urlApriInChrome`; se Chrome manca → Play Store). Su `/installa` il salto si prova da solo
  (`provaSaltoAChrome`, alcuni browser lo bloccano senza tocco) e poi compare "Continua con Chrome"; nel
  banner dentro l'app solo il pulsante. Chrome e iPhone invariati. Non è una versione di Android a decidere,
  è il browser.
- **Offerta prima della registrazione e canale di acquisizione (15/11/2026, migrazione 015).**
  `OffertaBenvenuto.jsx` mostra su `/installa` e su "Crea la tua tessera" il riquadro con l'offerta corrente
  (`GET /auth/offerta` ← `.env` `OFFERTA_BENVENUTO_TITOLO/_TESTO`, vuoti = nessun riquadro; si cambia con
  `pm2 restart --update-env`, senza deploy). Il link pubblicato porta `?da=<canale>` (`/installa?da=instagram`,
  `sacchetto`, `vetrina`, nome azienda…): `lib/origine.js` lo legge in `main.jsx` prima del render, lo tiene in
  localStorage e `/auth/registra` lo salva in `clienti.origine` (NULL = banco/non noto). Conteggio per canale
  in admin → Clienti (`GET /admin/clienti/origini`, totale e ultimi 30 giorni). Limite: su iPhone l'app sulla
  Home ha storage separato da Safari, quindi il canale si perde se la tessera nasce dentro l'app installata.
- **Anteprima del link (Open Graph, 15/11/2026).** I tag `og:*`/`twitter:*` stanno in `client/index.html`
  (statici: Nginx serve lo stesso file per ogni percorso e i crawler non eseguono JS), immagine
  `client/public/og/natale.jpg` (1200×630; dal 12/12/2026 promo di Natale −50% aperitivo, promo id 5 valida fino al 6/1/2027,
  già attiva in TGS per tutte le card; `tessera.jpg` è la vecchia del −15%). Immagine nuova = nome file nuovo. Quando cambia l'offerta: aggiornare testo e immagine, deploy,
  poi "Scrape Again" su developers.facebook.com/tools/debug per svuotare la cache di Facebook/WhatsApp.
- Tessera in Apple/Google Wallet: in agenda (serve l'account sviluppatore Apple).

## Logica di dominio — Livelli e convenzioni

- I **livelli** (es. Standard, Oro, Platinum) sono DINAMICI: si calcolano dal numero di scansioni
  (visite) in una finestra mobile configurabile (default: ultimi 90 giorni). Le soglie e gli sconti
  si configurano da `/admin`, non sono hardcoded.
- Il ricalcolo del livello avviene a ogni scansione (non serve un cron per la Tappa 1).
- **Visite nascoste nell'app (12/12/2026, deciso dal titolare)**: finché TGS non manda i passaggi il contatore è a
  zero per tutti, quindi "N visite" sulla tessera e il riquadro "Verso il livello …" non si mostrano
  (`/cliente/me` → `visiteVisibili`). Si riaccendono con `MOSTRA_VISITE=true` nel `.env` e `pm2 restart --update-env`.
- Le **convenzioni** sono STATICHE: il cliente le attiva inserendo un codice convenzione nel profilo.
  Sono una dimensione separata dai livelli.
- Alla scansione, l'operatore vede: nome cliente, livello con sconto, eventuale convenzione con sconto.
  In Tappa 1 lo sconto si applica in cassa manualmente; l'integrazione API TGS arriverà in una fase
  successiva — strutturare il codice della scansione in modo che il punto di aggancio sia isolato
  (un service `cassaService` oggi vuoto/log-only).

## Handmade Cassa (11/11/2026)

La cassa propria di CAR FOOD (repo `handmade-cassa`, cassa.handmadecafe.it) usa le STESSE API del
servizio TGS (`/api/tgs/*`, `X-Api-Key` per sede da `npm run crea-chiave-tgs`): per la cassa Pontani
si genera una chiave con la sede Pontani. In più, solo per lei:
- `GET /api/tgs/clienti/:qrCode` → cliente della tessera (nome, cognome, telefono, email), livello
  con sconto, convenzione, promo caricate utilizzabili ora in quella sede con `promozioneClienteId`
  (l'id da rimandare in `promozioniUsate`). Sola lettura: NON registra la scansione.
- `GET /api/tgs/clienti?dopo=<id>&limite=200` → elenco a pagine di tutti i clienti attivi con
  tessera (id, nome, cognome, telefono, email, qrCode); la cassa lo usa per tenere allineata la
  sua anagrafica (ricerca per nome al banco). `prossimo` = id da cui ripartire, null alla fine.
- La visita e le promo usate arrivano con `POST /api/tgs/passaggi` alla chiusura del conto
  (`numeroScontrino` = "<sede>-<giorno>-<numero conto>", idempotente).

## Logica di dominio — Promozioni "da caricare" (migrazione 003)

- L'admin crea una promozione (`/admin/promozioni`): tipo `sconto_percentuale` | `prezzo_fisso` |
  `omaggio` | `messaggio`, periodo dal/al, fascia oraria e giorni della settimana facoltativi
  (0 = domenica come `Date.getDay()`), destinatari facoltativi (livello, sede), usi per cliente
  (NULL = illimitati). Stati: `bozza` → `pubblicata` → `archiviata`. Si elimina solo una bozza mai
  pubblicata; il resto si archivia per non perdere caricamenti e utilizzi.
- Il cliente vede in bacheca (`/promozioni`) le promo pubblicate non scadute destinate a lui e le
  **carica** (`promozioni_clienti`). Una promo non caricata per quel cliente NON vale: è il punto
  della funzione (creare interazione), non un limite da aggirare. Eccezione voluta (migrazione 013):
  `promozioni.automatica = true` (casella "Caricata automaticamente su tutte le tessere" in admin) per
  le promo di benvenuto: alla pubblicazione viene caricata per tutti i clienti attivi con tessera
  (`caricaAutomaticaPerTutti`) e a ogni registrazione per il nuovo cliente
  (`caricaAutomaticheNuovoCliente`, senza richiedere la verifica del numero).
- Alla scansione l'operatore riceve solo le promo caricate, valide in quell'istante e in quella sede,
  con usi residui (`promozioniService.caricateUtilizzabili`); applica lo sconto in cassa e preme
  "Applicata" (`POST /operatore/promozioni/:id/usa`), che scrive `promozioni_utilizzi`. Il server
  ricontrolla tutto: mai fidarsi di ciò che l'operatore ha a schermo.
- La regola di validità è UNA sola (`promozioniService.validaOra`) e usa l'ora locale del server
  (quella dei locali). Non duplicarla nel frontend: il client mostra, il server decide.
- **Foto della promozione (migrazione 005).** `promozioni.immagine` contiene solo il nome file
  (casuale, generato dal server); il file sta in `uploads/promozioni/` nella root del repo
  (ignorata da git, quindi sopravvive ai deploy; `UPLOADS_DIR` nel `.env` per spostarla) ed è
  servito da Express su `/uploads` con cache immutable. Upload: `POST /admin/promozioni/:id/immagine`
  (multipart, campo `immagine`, multer in memoria, tipo riconosciuto dai magic bytes, max 950 KB);
  `DELETE` per toglierla. Il limite sta sotto 1 MB perché nginx ha `client_max_body_size` di default:
  è il client che ridimensiona la foto prima dell'invio (`client/src/lib/immagini.js`, 1280 px JPEG).
  **La cartella uploads NON è nel backup di deploy.sh** (che salva solo il DB): va inclusa nei backup
  del server.
- **Notifiche push (migrazione 014, 9/11/2026)**: Web Push/VAPID standard, nessun servizio esterno.
  Chiavi nel `.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; `npm run genera-chiavi-push`,
  cambiarle = tutte le iscrizioni muoiono); senza chiavi il modulo è spento e l'app non mostra il pulsante.
  Service worker nostro `client/src/sw.js` (vite-plugin-pwa `injectManifest`): cache come prima + `push` /
  `notificationclick`. Il cliente attiva da Home (`BannerNotifiche`) o Profilo (`InterruttoreNotifiche`,
  `lib/push.js`): il browser dà l'iscrizione → `POST /cliente/push/iscrivi` (upsert su `endpoint`, tabella
  `push_iscrizioni`); su iPhone solo con l'app sulla Home. **Si inviano SOLO a clienti attivi con consenso
  marketing** (deciso all'invio in `pushService.condizioniDestinatari`, non all'iscrizione): attivare le
  notifiche presta anche il consenso marketing, detto esplicitamente. Admin `/admin/notifiche`
  (`POST /admin/notifiche`, filtro livello/sede = TGS o scansioni in quella sede, anteprima destinatari,
  storico in `notifiche`); 404/410 dal servizio push = iscrizione cancellata; cancellazione account e
  anonimizzazione cancellano le iscrizioni. `GET /admin/clienti/export-marketing.csv`: elenco (nome,
  cognome, telefono) dei soli clienti con consenso marketing, per WhatsApp/SMS fatti a mano.
  Stesso elenco in formato rubrica: `GET /admin/clienti/export-marketing.vcf` (vCard 3.0, 30/11/2026), pulsante
  "Scarica per la rubrica del telefono" in admin → Notifiche; ogni contatto finisce con "Club" per trovarli insieme.
  L'elenco non va mai estratto dal server per altre vie (log, Action): contiene nomi e telefoni dei clienti.
  **SMS ai clienti dal pannello (12/12/2026)**: admin → Notifiche → "SMS ai clienti" (`GET`/`POST /admin/sms-marketing`,
  `adminSmsController`, `smsService.inviaMolti` a blocchi di 100). Solo clienti attivi con consenso marketing in corso,
  un SMS per numero (doppioni tolti), testo in un SMS solo: massimo 160 caratteri dell'alfabeto GSM, i caratteri fuori
  (emoji, "−", "È") si rifiutano perché raddoppiano il costo. Controllo del credito prima dell'invio, stesso testo non
  rimandabile per 10 minuti (in memoria), nei log solo i conteggi. Nessuno storico in DB. Prima dell'invio a tutti si può
  mandare una prova a un numero scritto dall'admin (`POST /admin/sms-marketing/prova`, solo cellulari +39, max 5 ogni 10 minuti). Il mittente è un numero (alias
  non registrato): nel testo va scritto chi siete e come disiscriversi (`club.handmadecafe.it/profilo`).
  Informativa aggiornata (versione 2026-11-09) con l'endpoint push tra i dati tecnici.
  **Invito a schermo intero (15/11/2026)**: `InvitoNotifiche.jsx` compare in Home, sopra la tessera, a chi non ha
  le notifiche attive (su iPhone non installata: guida alla Home); "Non ora" lo rimanda di 24 h (localStorage).
  Testo e accensione dal `.env` senza deploy (`INVITO_NOTIFICHE_ATTIVO`, `_TITOLO`, `_TESTO` → `/cliente/me` →
  `invitoNotifiche`, `pm2 restart --update-env`): si cambia per la settimana di una promo. Il tocco del cliente
  resta obbligatorio: nessun sito può iscrivere un telefono alle push da solo, e il consenso forzato non vale.

## Integrazione TGS — modello "pull" (specifica TGS v1 del 26/10/2026, migrazioni 008-009) — IN USO

**Il servizio TGS accanto alla cassa chiama la nostra app ogni ~10 s**; nel punto vendita non si apre
nessuna porta. La specifica ufficiale è il documento HTML "API clienti fidelity TGS v1" (campi in
camelCase); il codice la segue alla lettera, in `tgsController.js`, `tgs.schema.js`, `tgs.routes.js`:
- `GET  /api/tgs/clienti-da-sincronizzare?limite=50` → `{ clienti: [{ id (stringa), nome, cognome,
  telefono, email|null, qrCode, registratoIl }] }` — clienti attivi con tessera attiva senza esito per
  la sede della chiave, dal più vecchio. Limiti TGS: id 64, nome/cognome 100, telefono 15 (solo cifre
  e `+`; **in uscita sempre internazionale `+39…`**, perché TGS riconosce i doppioni dal telefono),
  email 100 (più lunga → null), QR 50. `cognome` è obbligatorio per TGS e, dal 27/10/2026, anche in app (registrazione e profilo); per
  gli iscritti precedenti senza cognome si manda `""` e in caso di `errore` lo aggiungono dal profilo. Date ISO 8601 con fuso di Roma (`isoConFuso`).
- `POST /api/tgs/clienti/{id}/esito` `{ esito: creato|gia_presente|errore, codiceClienteTgs,
  codiceCardTgs, barcodeCard, messaggio, elaboratoIl }` → **204** vuoto; 401 chiave; 404 cliente
  inesistente; **422** corpo non valido. **Idempotente**: upsert su `tgs_sincronizzazioni
  (cliente_id, sede_id)`. Gli `errore` escono dalla lista (niente loop); dall'admin
  `POST /admin/tgs/sincronizzazione/:clienteId/riprova?sede=ID` li rimette in coda.
- Chiavi `X-Api-Key` una per punto vendita: `npm run crea-chiave-tgs` (chiave `hc_…` mostrata UNA
  volta; nel DB solo l'hash SHA-256). Revoca: `UPDATE tgs_chiavi_api SET attiva=false`. Filtro IP
  facoltativo per chiave (`ip_consentiti INET[]`, NULL = tutti): Fiano ha IP statico 5.154.199.20,
  da impostare quando il collegamento è collaudato. `ultimo_uso_il` = "il servizio TGS sta girando".
- Admin: riepilogo per sede `GET /admin/tgs/sincronizzazione`; nella lista clienti la colonna
  "Cassa (TGS)" mostra per sede creato/già presente/errore con messaggio e numero card.
- Nessun ambiente di prova separato: il collaudo con TGS si fa sulla sede reale con i clienti dello
  staff. Prepagate verso la cassa: fase successiva.
- **v2 (27/10/2026, migrazione 010, `tgsPromozioniController.js`), proposta a TGS con
  `docs/API_TGS_v2_promozioni_e_passaggi.html`, già attiva lato app:**
  **Le promozioni si definiscono in TGS**: l'app non le crea in cassa, chiede di ATTIVARE sulla card
  la promozione TGS con il codice che l'admin ha indicato nella promo (`promozioni.codice_tgs`,
  migrazione 011; senza codice la promo resta manuale dalla schermata operatore).
  `GET /api/tgs/promozioni-da-sincronizzare` (promo caricate con `codice_tgs`, da clienti già
  `creato`/`gia_presente` in quella sede; pubblicate, non scadute, destinate alla sede o a tutte;
  id = `promozioni_clienti.id`; campo operativo `codicePromozioneTgs`, blocco `promozione` solo
  informativo), `POST /api/tgs/promozioni/{id}/esito` (`attivata|errore`, `creata` accettato come
  sinonimo; idempotente su `tgs_sinc_promozioni (promozione_cliente_id, sede_id)`), `POST /api/tgs/passaggi` (scontrino con QR:
  crea la `scansione` con la stessa regola 2h della schermata operatore, ricalcola il livello, scrive
  `promozioni_utilizzi` per le `promozioniUsate` del cliente; idempotente su `tgs_passaggi (sede_id,
  numero_scontrino)`; `passatoIl` è la data che conta). Con i passaggi attivi il tablet operatore non
  serve più in cassa. Aperti con TGS: elenco promozioni TGS (codice+descrizione) per sceglierle da lista;
  disattivazione delle promo archiviate.
- Aperto con TGS: con esito `gia_presente` il QR dell'app oggi NON diventa card del cliente
  esistente; da decidere.

## Integrazione TGS — ossatura "push" (27/10/2026, DORMIENTE: `TGS_ENABLED` resta false)

Costruita prima della mail di TGS, quando si pensava di chiamare noi il loro WebService. Resta nel
repo, spenta, per la fase promozioni/prepagate se servirà chiamare la cassa direttamente.

**Cosa sappiamo della cassa** (ricognizione sul server di Fiano, 27/10/2026): il WebService TGS
(`websrv.exe`, ASP.NET/Kestrel, `C:\Progetti_Retail\WebService`) gira su `192.168.10.10:9010`;
autenticazione JWT Bearer; il modulo `Fidelity.dll` espone **GetCustomer, InsertUpdateCustomer,
AddFidelity, GetValueFidelity, InsertValueFidelity**. Rete: server `192.168.10.10` → router Kinetic
`192.168.10.1` (MAC 50-FF-20-FE-66-AD) → FRITZ!Box Connesi `192.168.1.1` → IP pubblico
`5.154.199.20`. Inoltro previsto: `5.154.199.20:9443` → Kinetic → `192.168.10.10:9010`. La
`192.168.192.160` è la rete interna delle casse: non c'entra. La `8443` pubblica è il FRITZ, non TGS.
**Percorsi esatti, metodi, nomi dei campi ed endpoint di login sono ipotesi** (marcate
`DA CONFERMARE CON TGS` in `fidelity.js` e `client.js`) finché TGS non manda specifica e credenziali.
Non ricavarli per tentativi dal servizio o dalle DLL: si chiedono a TGS.

**Struttura** (`server/services/tgs/`): `config.js` (env `TGS_*`, tutto spento di default),
`client.js` (login → token, Bearer, ri-login su 401, timeout corto, certificato autofirmato
accettato SOLO per impronta `TGS_CERT_FINGERPRINT` — mai `rejectUnauthorized=false`),
`fidelity.js` (le 5 operazioni: unico file TGS-specifico), `coda.js` (tabella `tgs_eventi`,
migrazione 007: eventi `cliente_upsert | promo_caricata | scansione`, lavoratore ogni 15 s, un
evento alla volta in ordine, backoff 30s→2h, max 12 tentativi; 4xx = `fallito` subito, 5xx/rete =
si ritenta; cassa irraggiungibile = il giro si ferma), `index.js` (facciata).
**Agganci**: `authController` (registra/completaProfilo) e `clienteController.aggiornaProfilo` →
`clienteCreatoOAggiornato`; `clienteController.caricaPromozione` → `promoCaricata`;
`cassaService.registraScansione` → `scansione`. Tutti fail-open: `accoda()` non lancia mai e con
TGS spento non scrive nemmeno. Le promo `messaggio` non vanno in cassa. I dati del cliente si
rileggono al momento dell'invio (stato attuale, non quello di quando è stato accodato).
**Accensione**: nel `.env` `TGS_ENABLED=true`, `TGS_BASE_URL`, `TGS_USER`, `TGS_PASSWORD`,
`TGS_CERT_FINGERPRINT`, eventuali `TGS_PATH_*`/`TGS_LOGIN_PATH` con i valori confermati, poi
`pm2 restart handmade-club --update-env`; `tgs.prova()` fa solo il login, `tgs.stato()` riassume la coda.
Prepagate (`GetValueFidelity`/`InsertValueFidelity` con tipo `ricarica`) e reparti IVA della cassa:
fase successiva.

## Prenotazione online (26/12/2026)

Pagina pubblica **`/prenota`** (`client/src/pages/Prenota.jsx`, senza tessera né accesso; `?locale=pontani` sceglie il locale):
giorno, persone, orario, nome, telefono, consenso → la richiesta va al **gestionale** (repo cagimm-ordini, migrazione 0049), dove
nasce "da confermare"; il cliente la conferma mandando al locale un WhatsApp precompilato con il codice `HM-XXXXX` (verifica del
numero senza SMS). Qui NON si salva nulla: nome e telefono della prenotazione stanno solo nell'agenda del gestionale.
Il Club è lo sportello: `routes/prenota.routes.js` (`GET /api/prenota/locali`, `GET /api/prenota/disponibilita`,
`POST /api/prenota`), limiti per IP (`limitatorePrenotaLettura` 120, `limitatorePrenotaInvio` 12 ogni 15 min), forma dei dati in
`schemas/prenota.schema.js`. Le REGOLE (locale acceso, orari, anticipo, posti, massimo persone, doppioni) le decide il gestionale.
`services/gestionaleInterno.js` lo chiama su `GESTIONALE_INTERNO_URL` (default `http://127.0.0.1:3091`, il canale interno del
gestionale sullo stesso VPS: solo loopback, nessuna chiave). Gestionale non raggiungibile → 503 "riprova tra poco", mai una
prenotazione finta. Nessun dato della prenotazione nei log. L'informativa privacy non cita ancora le prenotazioni: da aggiornare
(testo + `INFORMATIVA_VERSIONE`) prima di aprire la pagina al pubblico.

## Convenzioni di codice

- Backend: struttura routes/ → controllers/ → services/ → db. Query parametrizzate sempre (pg, mai string interpolation).
- Frontend: componenti funzionali, fetch centralizzato in `src/api.js` con gestione token.
- Commit: messaggi in italiano, un commit per funzionalità completa.
