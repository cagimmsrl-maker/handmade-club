import { useEffect, useState } from 'react'
import { api } from '../../api.js'

// Notifiche push (migrazione 014): invio a tutti i clienti con consenso
// marketing e telefono iscritto, con anteprima del numero di destinatari e
// storico degli invii. Il server ricontrolla il consenso al momento dell'invio.

export default function Notifiche() {
  const [riepilogo, setRiepilogo] = useState(null)
  const [storico, setStorico] = useState([])
  const [livelli, setLivelli] = useState([])
  const [sedi, setSedi] = useState([])
  const [form, setForm] = useState({ titolo: '', testo: '', url: '/promozioni', livelloId: '', sedeId: '' })
  const [conteggio, setConteggio] = useState(null)
  const [invio, setInvio] = useState(false)
  const [esito, setEsito] = useState('')
  const [errore, setErrore] = useState('')

  function carica() {
    api.get('/admin/notifiche').then((d) => { setRiepilogo(d.riepilogo); setStorico(d.storico) }).catch((e) => setErrore(e.message))
  }
  useEffect(() => {
    carica()
    api.get('/admin/livelli').then(setLivelli).catch(() => {})
    api.get('/admin/sedi').then(setSedi).catch(() => {})
  }, [])

  // Anteprima destinatari quando cambia il filtro.
  useEffect(() => {
    const q = new URLSearchParams()
    if (form.livelloId) q.set('livelloId', form.livelloId)
    if (form.sedeId) q.set('sedeId', form.sedeId)
    api.get(`/admin/notifiche/destinatari?${q}`).then(setConteggio).catch(() => setConteggio(null))
  }, [form.livelloId, form.sedeId])

  async function invia(e) {
    e.preventDefault()
    setErrore(''); setEsito('')
    if (!conteggio || conteggio.telefoni === 0) { setErrore('Nessun telefono iscritto per questi destinatari: la notifica non raggiungerebbe nessuno.'); return }
    if (!window.confirm(`Inviare la notifica a ${conteggio.clienti} clienti (${conteggio.telefoni} telefoni)?`)) return
    setInvio(true)
    try {
      const r = await api.post('/admin/notifiche', {
        titolo: form.titolo.trim(),
        testo: form.testo.trim(),
        url: form.url.trim() || null,
        livelloId: form.livelloId ? Number(form.livelloId) : null,
        sedeId: form.sedeId ? Number(form.sedeId) : null,
      })
      setEsito(`Inviata: ${r.consegnate} consegnate su ${r.inviate} telefoni (${r.destinatari} clienti)${r.fallite ? `, ${r.fallite} fallite` : ''}${r.rimosse ? `, ${r.rimosse} telefoni non più raggiungibili rimossi` : ''}.`)
      setForm((f) => ({ ...f, titolo: '', testo: '' }))
      carica()
    } catch (err) {
      setErrore(err.message)
    }
    setInvio(false)
  }

  const spente = riepilogo && !riepilogo.attivo

  return (
    <>
      <div className="card">
        <h2>Notifiche push</h2>
        {spente && <p className="messaggio-errore">Le notifiche non sono configurate sul server (chiavi VAPID mancanti nel .env).</p>}
        {riepilogo && (
          <p className="testo-secondario">
            Telefoni iscritti: <strong>{riepilogo.telefoni}</strong> ({riepilogo.clientiIscritti} clienti) ·
            raggiungibili con consenso marketing: <strong>{riepilogo.raggiungibili.clienti}</strong> clienti, {riepilogo.raggiungibili.telefoni} telefoni.
            I clienti attivano le notifiche dall'app (banner in Home o dal Profilo).
          </p>
        )}
        <form onSubmit={invia}>
          <div className="campo">
            <label>Titolo <span className="testo-secondario">(max 60)</span></label>
            <input value={form.titolo} maxLength={60} required onChange={(e) => setForm({ ...form, titolo: e.target.value })} placeholder="Es. La −15% continua fino al 30 novembre" />
          </div>
          <div className="campo">
            <label>Testo <span className="testo-secondario">(max 200)</span></label>
            <textarea value={form.testo} maxLength={200} required rows={3} onChange={(e) => setForm({ ...form, testo: e.target.value })} placeholder="Es. Mostra la tessera in cassa a Fiano Romano: 15% di sconto su tutto fino a fine mese." />
          </div>
          <div className="campo">
            <label>Apre la pagina</label>
            <select value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })}>
              <option value="/promozioni">Promozioni</option>
              <option value="/">Tessera</option>
              <option value="/profilo">Profilo</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div className="campo" style={{ flex: 1 }}>
              <label>Solo livello</label>
              <select value={form.livelloId} onChange={(e) => setForm({ ...form, livelloId: e.target.value })}>
                <option value="">Tutti</option>
                {livelli.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
            </div>
            <div className="campo" style={{ flex: 1 }}>
              <label>Solo clienti della sede</label>
              <select value={form.sedeId} onChange={(e) => setForm({ ...form, sedeId: e.target.value })}>
                <option value="">Tutte</option>
                {sedi.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
            </div>
          </div>
          <p className="testo-secondario">
            {conteggio ? <>Destinatari: <strong>{conteggio.clienti}</strong> clienti, <strong>{conteggio.telefoni}</strong> telefoni (solo con consenso marketing).</> : 'Calcolo destinatari…'}
          </p>
          {errore && <p className="messaggio-errore">{errore}</p>}
          {esito && <p className="messaggio-successo">{esito}</p>}
          <button className="btn btn-primario" type="submit" disabled={invio || spente}>{invio ? 'Invio in corso…' : 'Invia notifica'}</button>
        </form>
      </div>

      <InvioSms />

      <div className="card">
        <h2>Contatti per WhatsApp / SMS</h2>
        <p className="testo-secondario">
          Elenco dei clienti che hanno dato il <strong>consenso marketing</strong> (nome, cognome, telefono), in CSV. Solo loro si possono contattare;
          nel messaggio ricorda sempre come smettere di riceverli (es. "rispondi STOP").
        </p>
        <a className="btn btn-primario" href="/api/admin/clienti/export-marketing.vcf" download>Scarica per la rubrica del telefono</a>
        <p className="testo-secondario" style={{ marginTop: 8 }}>
          Apri questo file dal telefono del locale: i contatti entrano in rubrica tutti insieme, con "Club" dopo il nome
          (cerca "Club" per trovarli o cancellarli). Poi in WhatsApp Business li scegli per l'inoltro o la lista broadcast.
        </p>
        <a className="btn btn-secondario" style={{ marginTop: 10 }} href="/api/admin/clienti/export-marketing.csv" download>Scarica elenco (CSV)</a>
      </div>

      <div className="card">
        <h2>Invii</h2>
        {storico.length === 0 ? <p className="testo-secondario">Nessuna notifica inviata finora.</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabella-admin">
              <thead><tr><th>Quando</th><th>Titolo</th><th>Testo</th><th>Clienti</th><th>Consegnate</th><th>Fallite</th></tr></thead>
              <tbody>
                {storico.map((n) => (
                  <tr key={n.id}>
                    <td>{new Date(n.createdAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>{n.titolo}</td>
                    <td className="testo-secondario">{n.testo}</td>
                    <td>{n.destinatari}</td>
                    <td>{n.consegnate} / {n.inviate}</td>
                    <td>{n.fallite}{n.rimosse ? ` (+${n.rimosse} rimossi)` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}

// SMS ai clienti con consenso marketing (12/12/2026). Il server ricontrolla
// tutto: consenso al momento dell'invio, lunghezza, caratteri, credito.
const TESTO_SMS_ESEMPIO = 'Handmade Cafe Fiano Romano: per tutte le feste aperitivo a -50% dalle 18 con la tessera Handmade Club. Ti aspettiamo! Stop SMS: club.handmadecafe.it/profilo'

function InvioSms() {
  const [info, setInfo] = useState(null)
  const [testo, setTesto] = useState('')
  const [invio, setInvio] = useState(false)
  const [esito, setEsito] = useState('')
  const [errore, setErrore] = useState('')
  const [numeroProva, setNumeroProva] = useState('')
  const [invioProva, setInvioProva] = useState(false)

  useEffect(() => { api.get('/admin/sms-marketing').then(setInfo).catch(() => setInfo(null)) }, [])

  async function mandaProva() {
    setErrore(''); setEsito('')
    setInvioProva(true)
    try {
      await api.post('/admin/sms-marketing/prova', { testo: testo.trim(), telefono: numeroProva.trim() })
      setEsito(`Prova inviata al ${numeroProva.trim()}: dovrebbe arrivare in meno di un minuto. Il testo è rimasto qui sotto, pronto per l'invio a tutti.`)
    } catch (err) {
      setErrore(err.message)
    }
    setInvioProva(false)
  }

  const max = info?.maxCaratteri ?? 160
  const lunghezza = testo.trim().length
  const troppo = lunghezza > max

  async function invia(e) {
    e.preventDefault()
    setErrore(''); setEsito('')
    if (!info || info.destinatari === 0) { setErrore('Nessun cliente con consenso marketing.'); return }
    if (!window.confirm(`Inviare questo SMS a ${info.destinatari} clienti? Costa ${info.destinatari} SMS e non si può annullare.`)) return
    setInvio(true)
    try {
      const r = await api.post('/admin/sms-marketing', { testo: testo.trim() })
      setEsito(`SMS partito verso ${r.inviati} clienti${r.rifiutati ? `, ${r.rifiutati} numeri rifiutati` : ''}. La consegna richiede di solito meno di un minuto.`)
      setTesto('')
      api.get('/admin/sms-marketing').then(setInfo).catch(() => {})
    } catch (err) {
      setErrore(err.message)
    }
    setInvio(false)
  }

  return (
    <div className="card">
      <h2>SMS ai clienti</h2>
      <p className="testo-secondario">
        Un SMS uguale per tutti i clienti che hanno dato il <strong>consenso marketing</strong>. Scrivi chi siete (il mittente è un numero, non il nome
        del locale) e come smettere di riceverli. Niente emoji né lettere maiuscole accentate: l'SMS costerebbe il doppio.
      </p>
      {info && !info.attivo && <p className="messaggio-errore">L'invio di SMS non è attivo su questo server.</p>}
      <form onSubmit={invia}>
        <div className="campo">
          <label htmlFor="sms-testo">Testo (massimo {max} caratteri)</label>
          <textarea id="sms-testo" rows={4} value={testo} onChange={(e) => setTesto(e.target.value)} required />
          <p className="testo-secondario" style={{ marginTop: 4, color: troppo ? 'var(--errore, #b3261e)' : undefined }}>
            {lunghezza} / {max} caratteri{troppo ? ': troppo lungo, accorcialo' : ''}
            {' · '}
            <button type="button" className="link-testo" onClick={() => setTesto(TESTO_SMS_ESEMPIO)}>Usa il testo della promo di Natale</button>
          </p>
        </div>
        <div className="campo">
          <label htmlFor="sms-prova">Prima manda una prova a questo numero (facoltativo)</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input id="sms-prova" type="tel" inputMode="tel" placeholder="es. 333 1234567" value={numeroProva}
              onChange={(e) => setNumeroProva(e.target.value)} style={{ flex: '1 1 180px' }} />
            <button type="button" className="btn btn-secondario" onClick={mandaProva}
              disabled={invioProva || troppo || lunghezza < 10 || numeroProva.trim().length < 9 || (info && !info.attivo)}>
              {invioProva ? 'Invio…' : 'Manda la prova'}
            </button>
          </div>
        </div>
        <p className="testo-secondario">
          {info ? <>Destinatari: <strong>{info.destinatari}</strong> clienti{info.scartati > 0 && <> ({info.scartati} esclusi: numero scritto male)</>}{info.credito != null && <> · credito: <strong>{info.credito}</strong> SMS</>}.</> : 'Calcolo destinatari…'}
        </p>
        {errore && <p className="messaggio-errore">{errore}</p>}
        {esito && <p className="messaggio-successo">{esito}</p>}
        <button className="btn btn-primario" type="submit" disabled={invio || troppo || lunghezza < 10 || (info && !info.attivo)}>
          {invio ? 'Invio in corso…' : 'Invia SMS'}
        </button>
      </form>
    </div>
  )
}
