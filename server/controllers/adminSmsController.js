const pool = require('../db/pool');
const smsService = require('../services/smsService');

// SMS ai clienti con consenso marketing, dal pannello admin (12/12/2026).
// Stessa regola delle notifiche push: SOLO clienti attivi con consenso
// marketing in corso, deciso al momento dell'invio. Il testo deve stare in un
// SMS solo (160 caratteri GSM). Nei log solo i conteggi, mai numeri o testo.

const MAX_CARATTERI = 160;
const ATTESA_STESSO_TESTO_MS = 10 * 60 * 1000;
let ultimoInvio = null; // { testo, quando } — contro il doppio clic e il doppio invio

async function numeriMarketing() {
  const { rows } = await pool.query(
    `SELECT DISTINCT c.telefono
       FROM clienti c
      WHERE c.stato = 'attivo' AND c.consenso_marketing_il IS NOT NULL AND c.consenso_marketing_revocato_il IS NULL
        AND c.telefono IS NOT NULL AND c.telefono <> ''`
  );
  // Stesso numero scritto in due modi (333… e +39333…) = un solo SMS.
  // Solo cellulari italiani scritti bene (+39 3xx e 9-10 cifre): Skebby
  // rifiuta TUTTO il blocco se anche un solo numero è sbagliato (12/12/2026:
  // il primo invio a tutti è fallito così). Gli altri si contano e si saltano.
  const visti = new Map();
  let scartati = 0;
  for (const r of rows) {
    const chiave = smsService.numeroPerSkebby(r.telefono);
    if (!/^\+393\d{8,9}$/.test(chiave)) { scartati += 1; continue; }
    if (!visti.has(chiave)) visti.set(chiave, chiave);
  }
  return { numeri: [...visti.values()], scartati };
}

async function anteprima(req, res, next) {
  try {
    const { numeri, scartati } = await numeriMarketing();
    res.json({
      destinatari: numeri.length,
      scartati,
      credito: await smsService.creditoSms(),
      attivo: (process.env.SMS_PROVIDER || 'console') !== 'console',
      maxCaratteri: MAX_CARATTERI,
    });
  } catch (err) {
    next(err);
  }
}

async function invia(req, res, next) {
  try {
    const testo = String(req.body.testo || '').trim();
    const { lunghezza, nonAmmessi } = smsService.analizzaTestoSms(testo);
    if (nonAmmessi.length > 0) {
      return res.status(400).json({ errore: `Togli questi caratteri, non entrano in un SMS normale: ${nonAmmessi.join(' ')}` });
    }
    if (lunghezza > MAX_CARATTERI) {
      return res.status(400).json({ errore: `Il testo è di ${lunghezza} caratteri: il massimo è ${MAX_CARATTERI}.` });
    }
    if (ultimoInvio && ultimoInvio.testo === testo && Date.now() - ultimoInvio.quando < ATTESA_STESSO_TESTO_MS) {
      return res.status(409).json({ errore: 'Questo stesso SMS è appena stato inviato. Per rimandarlo aspetta 10 minuti.' });
    }
    const { numeri, scartati } = await numeriMarketing();
    if (numeri.length === 0) return res.status(400).json({ errore: 'Nessun cliente con consenso marketing.' });
    const credito = await smsService.creditoSms();
    if (credito != null && credito < numeri.length) {
      return res.status(400).json({ errore: `Credito SMS insufficiente: ${credito} disponibili, ${numeri.length} da inviare.` });
    }
    ultimoInvio = { testo, quando: Date.now() };
    try {
      const { inviati, rifiutati } = await smsService.inviaMolti(numeri, testo);
      console.log(`[sms-marketing] inviati ${inviati} SMS (${lunghezza} caratteri), rifiutati ${rifiutati}, scartati prima ${scartati}`);
      res.json({ inviati, destinatari: numeri.length, rifiutati, scartati });
    } catch (err) {
      // Niente è partito: lo stesso testo si può rimandare subito.
      if (!err.inviati) ultimoInvio = null;
      console.error(`[sms-marketing] invio interrotto: ${String(err.message).replace(/\d{6,}/g, '#')}`);
      res.status(502).json({ errore: `Invio interrotto: ${err.inviati || 0} SMS partiti su ${numeri.length}. Non riprovare subito: avvisa chi segue il programma.` });
    }
  } catch (err) {
    next(err);
  }
}

// Prova: lo stesso SMS a UN numero scritto dall'admin (il suo, di solito),
// per vedere come arriva prima di mandarlo a tutti. Al massimo 5 prove ogni
// 10 minuti, in memoria: non deve diventare un modo per scrivere a chiunque.
const MAX_PROVE = 5;
const FINESTRA_PROVE_MS = 10 * 60 * 1000;
let prove = [];

async function prova(req, res, next) {
  try {
    const testo = String(req.body.testo || '').trim();
    const { lunghezza, nonAmmessi } = smsService.analizzaTestoSms(testo);
    if (nonAmmessi.length > 0) {
      return res.status(400).json({ errore: `Togli questi caratteri, non entrano in un SMS normale: ${nonAmmessi.join(' ')}` });
    }
    if (lunghezza > MAX_CARATTERI) {
      return res.status(400).json({ errore: `Il testo è di ${lunghezza} caratteri: il massimo è ${MAX_CARATTERI}.` });
    }
    const numero = smsService.numeroPerSkebby(req.body.telefono);
    if (!/^\+39\d{9,10}$/.test(numero)) {
      return res.status(400).json({ errore: 'Scrivi un numero di cellulare italiano, es. 333 1234567.' });
    }
    prove = prove.filter((q) => Date.now() - q < FINESTRA_PROVE_MS);
    if (prove.length >= MAX_PROVE) {
      return res.status(429).json({ errore: 'Troppe prove ravvicinate: riprova tra qualche minuto.' });
    }
    prove.push(Date.now());
    try {
      await smsService.inviaMolti([numero], testo);
      console.log(`[sms-marketing] prova inviata (${lunghezza} caratteri)`);
      res.json({ ok: true });
    } catch (err) {
      console.error(`[sms-marketing] prova non riuscita: ${err.message}`);
      res.status(502).json({ errore: 'Invio della prova non riuscito. Riprova tra qualche minuto.' });
    }
  } catch (err) {
    next(err);
  }
}

module.exports = { anteprima, invia, prova };
