const gestionale = require('../services/gestionaleInterno');

// Prenotazione online: pagina pubblica, nessun accesso richiesto.
// Il Club fa da sportello: limita gli abusi e controlla la forma dei dati,
// poi passa la richiesta al gestionale. Qui non si salva niente: nome e
// telefono della prenotazione stanno solo nell'agenda del gestionale.
// Nei log mai nome o telefono.

function rispondiErrore(res, next, err) {
  if (err instanceof gestionale.ErroreGestionale) {
    return res.status(err.status).json({ errore: err.message, ...(err.extra?.codice ? { codice: err.extra.codice } : {}), ...(err.extra?.telefono ? { telefono: err.extra.telefono } : {}) });
  }
  next(err);
}

exports.locali = async (req, res, next) => {
  try {
    const locali = await gestionale.locali();
    res.json({ locali: locali.map((l) => ({ id: l.id, nome: l.nome, maxPersone: l.max_persone, anticipoOre: l.anticipo_ore, telefono: l.telefono, giorniAvanti: l.giorni_avanti })) });
  } catch (err) { rispondiErrore(res, next, err); }
};

exports.disponibilita = async (req, res, next) => {
  const sedeId = parseInt(req.query.sede, 10);
  const persone = parseInt(req.query.persone, 10);
  const data = String(req.query.data || '');
  if (!sedeId || !/^\d{4}-\d{2}-\d{2}$/.test(data) || !(persone >= 1 && persone <= 50)) {
    return res.status(400).json({ errore: 'Dati non validi.' });
  }
  try {
    res.json(await gestionale.disponibilita(sedeId, data, persone));
  } catch (err) { rispondiErrore(res, next, err); }
};

exports.richiesta = async (req, res, next) => {
  const b = req.body;
  try {
    const r = await gestionale.richiesta({ sede_id: b.sedeId, data: b.data, ora: b.ora, persone: b.persone, nome: b.nome, telefono: b.telefono, note: b.note || null });
    res.status(201).json({
      codice: r.codice, locale: r.sede_nome, data: r.data, ora: r.ora, persone: r.persone, nome: r.nome,
      giaPresente: r.gia_presente === true,
      // Il link apre WhatsApp verso il locale con il messaggio già scritto:
      // è il cliente a inviarlo, e così il locale vede da che numero arriva.
      whatsappUrl: `https://wa.me/${r.whatsapp}?text=${encodeURIComponent(r.testo)}`,
      testo: r.testo,
    });
  } catch (err) { rispondiErrore(res, next, err); }
};
