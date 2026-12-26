// Collegamento al gestionale per la prenotazione online.
// Il gestionale gira sullo stesso server e ascolta queste rotte SOLO su
// 127.0.0.1 (porta interna, non inoltrata da nginx): non serve una chiave,
// perché da fuori non ci si arriva. Si cambia con GESTIONALE_INTERNO_URL.
// Se il gestionale non risponde la pagina dice "riprova più tardi": mai un
// errore tecnico al cliente, mai una prenotazione finta.
const BASE = (process.env.GESTIONALE_INTERNO_URL || 'http://127.0.0.1:3091').replace(/\/+$/, '');
const TEMPO_MASSIMO_MS = 6000;

class ErroreGestionale extends Error {
  constructor(status, messaggio, extra = {}) { super(messaggio); this.status = status; this.extra = extra; }
}

async function chiama(metodo, percorso, corpo) {
  let risposta;
  try {
    risposta = await fetch(`${BASE}/prenota${percorso}`, {
      method: metodo,
      headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(TEMPO_MASSIMO_MS),
    });
  } catch (err) {
    console.error(`[prenota] gestionale non raggiungibile: ${err.name}`);
    throw new ErroreGestionale(503, 'La prenotazione online non è disponibile in questo momento. Riprova tra poco oppure chiamaci.');
  }
  const dati = await risposta.json().catch(() => null);
  if (risposta.ok) return dati;
  // 4xx del gestionale = una regola non rispettata: il messaggio è già scritto per il cliente.
  if (risposta.status >= 400 && risposta.status < 500 && dati?.errore) {
    throw new ErroreGestionale(risposta.status, dati.errore, { codice: dati.codice, telefono: dati.telefono });
  }
  console.error(`[prenota] gestionale ha risposto ${risposta.status}`);
  throw new ErroreGestionale(503, 'La prenotazione online non è disponibile in questo momento. Riprova tra poco oppure chiamaci.');
}

module.exports = {
  ErroreGestionale,
  locali: () => chiama('GET', '/locali'),
  disponibilita: (sedeId, data, persone) => chiama('GET', `/disponibilita?sede_id=${sedeId}&data=${data}&persone=${persone}`),
  richiesta: (dati) => chiama('POST', '/richiesta', dati),
};
