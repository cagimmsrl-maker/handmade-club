// Servizio invio SMS isolato dal resto dell'app. Il provider si sceglie con
// SMS_PROVIDER nel .env:
//   console  → logga soltanto (sviluppo / finché non c'è un provider vero).
//              ATTENZIONE: in produzione il cliente NON riceve nulla.
//   skebby   → API REST Skebby (https://developers.skebby.it). Variabili:
//              SKEBBY_USER, SKEBBY_PASSWORD, SKEBBY_SENDER (alias mittente
//              registrato, max 11 caratteri, es. "HandmadeCl"),
//              SKEBBY_MESSAGE_TYPE (GP = Classic+ con mittente personalizzato,
//              TI = Classic, SI = Basic; default GP).
// Gli errori del provider non devono far cadere il server: si loggano senza
// il numero completo e si rilancia un errore generico al chiamante.

const SKEBBY_BASE = 'https://api.skebby.it/API/v1.0/REST';

// Skebby vuole il numero in formato internazionale CON il '+' (+39335…).
// ATTENZIONE (12/12/2026): senza il '+' Skebby lo prende per un numero
// nazionale e ci rimette davanti +39 → "+3939335…", 14 cifre, un numero che
// non esiste: l'SMS resta WAIT4DLVR e va in TIMEOUT dopo 48 ore. È successo a
// TUTTI gli SMS dal 30/10 al 12/12 (creduto un problema WindTre/ho. di Skebby).
// I clienti spesso si registrano senza +39: qui si normalizza SOLO per
// l'invio, senza toccare il numero salvato. Stessa logica di tgsController.
function numeroPerSkebby(telefono) {
  let s = String(telefono || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  if (!s.startsWith('+')) {
    if (s.startsWith('00')) s = '+' + s.slice(2);
    else if (/^39\d{9,10}$/.test(s)) s = '+' + s;
    else if (/^3\d{8,9}$/.test(s)) s = '+39' + s;
    else if (/^0\d{5,10}$/.test(s)) s = '+39' + s;
  }
  return s.startsWith('+') ? s : `+${s}`;
}

function mascheraNumero(telefono) {
  const t = String(telefono);
  return t.length > 4 ? `${t.slice(0, 3)}…${t.slice(-3)}` : '***';
}

function testoOtp(codice) {
  return `Il tuo codice Handmade Club è ${codice}. Vale 5 minuti. Se non l'hai richiesto, ignora questo messaggio.`;
}

const providers = {
  console: {
    async inviaMolti(telefoni, testo) {
      console.log(`[SMS console] comunicazione a ${telefoni.length} numeri: ${testo}`);
      return { inviati: telefoni.length, rifiutati: 0 };
    },
    async credito() { return null; },
    async inviaOtp(telefono, codice) {
      console.log(`[SMS console a ${mascheraNumero(telefono)}] ${testoOtp(codice)}`);
      // Solo per sviluppo: il codice in chiaro serve a chi fa i test senza SMS.
      if (process.env.NODE_ENV !== 'production') console.log(`[SMS console] codice OTP: ${codice}`);
      else console.log(`[SMS console] OTP per ${mascheraNumero(telefono)}: ${codice} (provider console in produzione: configurare SMS_PROVIDER=skebby)`);
    },
  },

  skebby: {
    sessione: null,

    async login() {
      const user = process.env.SKEBBY_USER;
      const password = process.env.SKEBBY_PASSWORD;
      if (!user || !password) throw new Error('SKEBBY_USER / SKEBBY_PASSWORD mancanti');
      const url = `${SKEBBY_BASE}/login?username=${encodeURIComponent(user)}&password=${encodeURIComponent(password)}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`login Skebby fallito: HTTP ${r.status}`);
      const [userKey, sessionKey] = (await r.text()).trim().split(';');
      if (!userKey || !sessionKey) throw new Error('login Skebby: risposta inattesa');
      this.sessione = { userKey, sessionKey, creataIl: Date.now() };
      return this.sessione;
    },

    async sessioneValida() {
      // La session key Skebby dura alcune ore: la rinnoviamo ogni 60 minuti.
      if (!this.sessione || Date.now() - this.sessione.creataIl > 60 * 60 * 1000) await this.login();
      return this.sessione;
    },

    async invia(telefono, testo, riprova = true) {
      const { userKey, sessionKey } = await this.sessioneValida();
      const corpo = {
        message_type: process.env.SKEBBY_MESSAGE_TYPE || 'GP',
        message: testo,
        recipient: [numeroPerSkebby(telefono)],
        sender: process.env.SKEBBY_SENDER || undefined,
        returnCredits: false,
      };
      const r = await fetch(`${SKEBBY_BASE}/sms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', user_key: userKey, Session_key: sessionKey },
        body: JSON.stringify(corpo),
      });
      if (r.status === 401 && riprova) {
        this.sessione = null;
        return this.invia(telefono, testo, false);
      }
      const dati = await r.json().catch(() => ({}));
      if (!r.ok || dati.result !== 'OK') {
        throw new Error(`invio Skebby fallito: HTTP ${r.status} ${dati.result || ''}`);
      }
      return dati;
    },

    // SMS uguale a molti destinatari (comunicazioni ai clienti con consenso
    // marketing, 12/12/2026): una chiamata ogni 100 numeri.
    async inviaMolti(telefoni, testo) {
      let inviati = 0;
      let rifiutati = 0;
      const manda = async (destinatari) => {
        const corpo = JSON.stringify({
          message_type: process.env.SKEBBY_MESSAGE_TYPE || 'GP',
          message: testo,
          recipient: destinatari,
          sender: process.env.SKEBBY_SENDER || undefined,
          returnCredits: false,
        });
        const chiama = async () => {
          const { userKey, sessionKey } = await this.sessioneValida();
          return fetch(`${SKEBBY_BASE}/sms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', user_key: userKey, Session_key: sessionKey },
            body: corpo,
          });
        };
        let r = await chiama();
        // 401 = la sessione Skebby è scaduta prima dei nostri 60 minuti (scade
        // anche per inattività): nuovo login e si riprova UNA volta. Con 401
        // Skebby non ha preso in carico niente, quindi non c'è doppio invio.
        if (r.status === 401) {
          this.sessione = null;
          r = await chiama();
        }
        const dati = await r.json().catch(() => ({}));
        return { ok: r.ok && dati.result === 'OK', status: r.status, result: dati.result };
      };
      for (let i = 0; i < telefoni.length; i += 100) {
        const blocco = telefoni.slice(i, i + 100).map(numeroPerSkebby);
        const esito = await manda(blocco);
        if (esito.ok) { inviati += blocco.length; continue; }
        // 400 = Skebby ha rifiutato TUTTO il blocco perché un numero non gli va
        // (non ha mandato niente): si rimanda il blocco un numero alla volta,
        // così uno sbagliato non ferma gli altri. (12/12/2026: il primo invio
        // a tutti è fallito per un solo numero scritto male.)
        if (esito.status === 400 && blocco.length > 1) {
          for (const numero of blocco) {
            const uno = await manda([numero]);
            if (uno.ok) inviati += 1; else rifiutati += 1;
          }
          continue;
        }
        if (esito.status === 400) { rifiutati += 1; continue; }
        const e = new Error(`invio Skebby fallito dopo ${inviati} SMS: HTTP ${esito.status} ${esito.result || ''}`);
        e.inviati = inviati;
        throw e;
      }
      if (inviati === 0 && rifiutati > 0) {
        const e = new Error(`Skebby ha rifiutato tutti i ${rifiutati} numeri`);
        e.inviati = 0;
        throw e;
      }
      return { inviati, rifiutati };
    },

    async credito() {
      const chiedi = async () => {
        const { userKey, sessionKey } = await this.sessioneValida();
        return fetch(`${SKEBBY_BASE}/status`, { headers: { user_key: userKey, Session_key: sessionKey } });
      };
      let r = await chiedi();
      if (r.status === 401) { this.sessione = null; r = await chiedi(); }
      if (!r.ok) return null;
      const dati = await r.json().catch(() => ({}));
      const tipo = process.env.SKEBBY_MESSAGE_TYPE || 'GP';
      const riga = (dati.sms || []).find((x) => x.type === tipo);
      return riga ? Number(riga.quantity) : null;
    },

    async inviaOtp(telefono, codice) {
      try {
        await this.invia(telefono, testoOtp(codice));
        console.log(`[SMS skebby] OTP inviato a ${mascheraNumero(telefono)}`);
      } catch (err) {
        console.error(`[SMS skebby] errore invio a ${mascheraNumero(telefono)}: ${err.message}`);
        const e = new Error('Invio SMS non riuscito. Riprova tra qualche minuto.');
        e.status = 502;
        throw e;
      }
    },
  },
};

function getProvider() {
  const nome = process.env.SMS_PROVIDER || 'console';
  const provider = providers[nome];
  if (!provider) {
    throw new Error(`Provider SMS non configurato: ${nome}`);
  }
  return provider;
}

async function inviaOtp(telefono, codice) {
  await getProvider().inviaOtp(telefono, codice);
}

// Un SMS singolo contiene 160 caratteri dell'alfabeto GSM. Un solo carattere
// fuori (emoji, "−" tipografico, "È", virgolette curve…) lo fa passare a 70
// caratteri e raddoppia o triplica il costo: quindi si rifiuta, non si accorcia.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_DOPPI = '^{}\\[~]|€';
function analizzaTestoSms(testo) {
  let lunghezza = 0;
  const nonAmmessi = [];
  for (const c of String(testo)) {
    if (GSM.includes(c)) lunghezza += 1;
    else if (GSM_DOPPI.includes(c)) lunghezza += 2;
    else if (!nonAmmessi.includes(c)) nonAmmessi.push(c);
  }
  return { lunghezza, nonAmmessi };
}

async function inviaMolti(telefoni, testo) {
  return getProvider().inviaMolti(telefoni, testo);
}
async function creditoSms() {
  try { return await getProvider().credito(); } catch { return null; }
}

module.exports = { inviaOtp, numeroPerSkebby, inviaMolti, creditoSms, analizzaTestoSms };
