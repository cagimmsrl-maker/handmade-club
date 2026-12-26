const express = require('express');
const prenotaController = require('../controllers/prenotaController');
const validate = require('../middleware/validate');
const { limitatorePrenotaLettura, limitatorePrenotaInvio } = require('../middleware/rateLimiters');
const { richiestaSchema } = require('../schemas/prenota.schema');

// Prenotazione online: pubblica, senza accesso. Limiti per IP su ogni rotta.
const router = express.Router();

router.get('/locali', limitatorePrenotaLettura(), prenotaController.locali);
router.get('/disponibilita', limitatorePrenotaLettura(), prenotaController.disponibilita);
router.post('/', limitatorePrenotaInvio(), validate(richiestaSchema), prenotaController.richiesta);

module.exports = router;
