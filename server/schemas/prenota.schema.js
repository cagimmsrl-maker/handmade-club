const { z } = require('zod');

// Prenotazione online (pagina pubblica /prenota). Qui si controlla la FORMA
// dei dati; le regole (locale acceso, orari, posti, anticipo, numero di
// persone) le decide il gestionale, che ha l'agenda.
const richiestaSchema = z.object({
  sedeId: z.number().int().positive(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data non valida'),
  ora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ora non valida'),
  persone: z.number().int().min(1).max(50),
  nome: z.string().trim().min(2, 'Scrivi nome e cognome').max(120),
  telefono: z.string().trim().min(9, 'Numero di telefono non valido').max(20).regex(/^[+\d][\d\s./-]*$/, 'Numero di telefono non valido'),
  note: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  privacy: z.literal(true, { errorMap: () => ({ message: 'Serve il consenso al trattamento dei dati per la prenotazione' }) }),
});

module.exports = { richiestaSchema };
