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
  const visti = new Map();
  for (const r of rows) {
    const chiave = smsService.numeroPerSkebby(r.telefono);
    if (/^\+\d{10,15}$/.test(chiave) && !visti.has(chiave)) visti.set(chiave, r.telefono);
  }
  return [...visti.values()];
}

async function anteprima(req, res, next) {
  try {
    const numeri = await numeriMarketing();
    res.json({
      destinatari: numeri.length,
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
    const numeri = await numeriMarketing();
    if (numeri.length === 0) return res.status(400).json({ errore: 'Nessun cliente con consenso marketing.' });
    const credito = await smsService.creditoSms();
    if (credito != null && credito < numeri.length) {
      return res.status(400).json({ errore: `Credito SMS insufficiente: ${credito} disponibili, ${numeri.length} da inviare.` });
    }
    ultimoInvio = { testo, quando: Date.now() };
    try {
      const inviati = await smsService.inviaMolti(numeri, testo);
      console.log(`[sms-marketing] inviati ${inviati} SMS (${lunghezza} caratteri)`);
      res.json({ inviati, destinatari: numeri.length });
    } catch (err) {
      console.error(`[sms-marketing] invio interrotto: ${err.message}`);
      res.status(502).json({ errore: `Invio interrotto: ${err.inviati || 0} SMS partiti su ${numeri.length}. Non riprovare subito: avvisa chi segue il programma.` });
    }
  } catch (err) {
    next(err);
  }
}

module.exports = { anteprima, invia };
