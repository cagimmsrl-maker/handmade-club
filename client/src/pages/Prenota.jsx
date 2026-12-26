import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'

// Prenotazione online, pubblica (nessuna tessera richiesta).
// Tre passi: quando e in quanti → chi sei → conferma su WhatsApp.
// La richiesta arriva al locale come "da confermare": diventa una
// prenotazione quando il locale riceve il WhatsApp e la conferma.
// Orari, posti e limiti li decide il server: qui si mostra soltanto.

const oggiISO = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())
const piuGiorni = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const giornoLungo = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })

export default function Prenota() {
  const [locali, setLocali] = useState(null)
  const [erroreAvvio, setErroreAvvio] = useState('')
  const [sedeId, setSedeId] = useState('')
  const [data, setData] = useState(oggiISO())
  const [persone, setPersone] = useState(2)
  const [orari, setOrari] = useState(null)
  const [avvisoOrari, setAvvisoOrari] = useState(null)   // { testo, telefono? }
  const [ora, setOra] = useState('')
  const [nome, setNome] = useState('')
  const [telefono, setTelefono] = useState('')
  const [note, setNote] = useState('')
  const [privacy, setPrivacy] = useState(false)
  const [errore, setErrore] = useState('')
  const [invio, setInvio] = useState(false)
  const [fatta, setFatta] = useState(null)

  useEffect(() => { document.title = 'Prenota un tavolo · Handmade Café' }, [])

  useEffect(() => {
    api.get('/prenota/locali').then((d) => {
      setLocali(d.locali)
      // ?locale=pontani nel link o nel QR sceglie già il locale
      const voluto = new URLSearchParams(window.location.search).get('locale')?.toLowerCase()
      const scelto = d.locali.find((l) => voluto && l.nome.toLowerCase().includes(voluto)) ?? d.locali[0]
      if (scelto) setSedeId(String(scelto.id))
    }).catch((e) => setErroreAvvio(e.message || 'La prenotazione online non è disponibile in questo momento.'))
  }, [])

  const locale = useMemo(() => locali?.find((l) => String(l.id) === String(sedeId)) ?? null, [locali, sedeId])
  const troppi = locale && persone > locale.maxPersone

  useEffect(() => {
    if (!locale || !data) return
    setOra(''); setOrari(null); setAvvisoOrari(null)
    if (persone > locale.maxPersone) return
    let vivo = true
    api.get(`/prenota/disponibilita?sede=${locale.id}&data=${data}&persone=${persone}`)
      .then((d) => { if (vivo) setOrari(d.orari) })
      .catch((e) => { if (vivo) { setOrari([]); setAvvisoOrari({ testo: e.message }) } })
    return () => { vivo = false }
  }, [locale, data, persone])

  async function invia(e) {
    e.preventDefault()
    setErrore('')
    if (!ora) { setErrore('Scegli un orario.'); return }
    if (!privacy) { setErrore('Per prenotare serve il consenso al trattamento dei dati.'); return }
    setInvio(true)
    try {
      const r = await api.post('/prenota', { sedeId: locale.id, data, ora, persone, nome, telefono, note, privacy: true })
      setFatta(r)
      window.scrollTo(0, 0)
    } catch (e2) {
      setErrore(e2.dettagli?.[0]?.messaggio || e2.message || 'Richiesta non inviata.')
    }
    setInvio(false)
  }

  const testata = (
    <div className="onboarding-hero" style={{ paddingTop: 6 }}>
      <img src="/brand/logo.png" alt="Handmade Café" />
    </div>
  )

  if (erroreAvvio) return (
    <div className="schermo">{testata}
      <div className="card"><h1 style={{ fontSize: '1.4rem' }}>Prenota un tavolo</h1><p>{erroreAvvio}</p></div>
    </div>
  )
  if (!locali) return <div className="schermo">{testata}<p className="testo-secondario" style={{ textAlign: 'center' }}>Un attimo…</p></div>
  if (locali.length === 0) return (
    <div className="schermo">{testata}
      <div className="card"><h1 style={{ fontSize: '1.4rem' }}>Prenota un tavolo</h1><p>Al momento la prenotazione online non è attiva. Chiamaci o passa a trovarci.</p></div>
    </div>
  )

  if (fatta) return (
    <div className="schermo">{testata}
      <div className="card">
        <h1 style={{ fontSize: '1.5rem' }}>Manca solo un tocco</h1>
        <p style={{ marginTop: 0 }}>
          Abbiamo ricevuto la richiesta per <strong>{fatta.persone} {fatta.persone === 1 ? 'persona' : 'persone'}</strong>, <strong>{giornoLungo(fatta.data)} alle {fatta.ora}</strong>, da Handmade Café {fatta.locale}.
        </p>
        <p>Per confermarla inviaci il messaggio WhatsApp già pronto: serve a verificare il tuo numero.</p>
        <a className="btn btn-primario" href={fatta.whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', textAlign: 'center', display: 'block' }}>
          Conferma su WhatsApp
        </a>
        <p className="avviso-codice" style={{ marginTop: 14 }}>
          Codice della richiesta: <strong>{fatta.codice}</strong>. La prenotazione è valida quando ti rispondiamo che è confermata.
        </p>
        <p className="testo-secondario" style={{ fontSize: '0.88rem', marginBottom: 0 }}>
          Non hai WhatsApp su questo dispositivo? Aprilo sul telefono e scrivici il codice {fatta.codice}, oppure chiamaci.
        </p>
      </div>
      <button type="button" className="btn btn-secondario" onClick={() => { setFatta(null); setOra(''); setNote('') }}>Fai un'altra prenotazione</button>
    </div>
  )

  const liberi = (orari ?? []).filter((o) => o.disponibile)

  return (
    <div className="schermo">{testata}
      <h1 style={{ fontSize: '1.6rem', marginBottom: 4 }}>Prenota un tavolo</h1>
      <p className="testo-secondario" style={{ marginTop: 0 }}>Senza telefonare: scegli quando, poi confermi con un messaggio WhatsApp.</p>

      <form onSubmit={invia}>
        <div className="card">
          {locali.length > 1 && (
            <div className="campo">
              <label htmlFor="pr-locale">Locale</label>
              <select id="pr-locale" value={sedeId} onChange={(e) => setSedeId(e.target.value)}>
                {locali.map((l) => <option key={l.id} value={l.id}>Handmade Café {l.nome}</option>)}
              </select>
            </div>
          )}
          {locali.length === 1 && <p style={{ marginTop: 0, fontWeight: 600 }}>Handmade Café {locale?.nome}</p>}
          <div className="campo">
            <label htmlFor="pr-data">Giorno</label>
            <input id="pr-data" type="date" value={data} min={oggiISO()} max={piuGiorni(oggiISO(), locale?.giorniAvanti ?? 60)} onChange={(e) => e.target.value && setData(e.target.value)} required />
          </div>
          <div className="campo">
            <label htmlFor="pr-persone">Quante persone</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button type="button" className="btn btn-secondario" style={{ width: 56, flex: 'none', minHeight: 52, padding: 0, fontSize: '1.4rem' }} onClick={() => setPersone((n) => Math.max(1, n - 1))} aria-label="Una persona in meno">−</button>
              <input id="pr-persone" type="number" inputMode="numeric" min="1" max="50" value={persone} onChange={(e) => setPersone(Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 1)))} style={{ textAlign: 'center', fontWeight: 700, fontSize: '1.2rem', flex: 1, minWidth: 0 }} />
              <button type="button" className="btn btn-secondario" style={{ width: 56, flex: 'none', minHeight: 52, padding: 0, fontSize: '1.4rem' }} onClick={() => setPersone((n) => Math.min(50, n + 1))} aria-label="Una persona in più">+</button>
            </div>
          </div>

          {troppi ? (
            <p className="avviso-codice" style={{ marginBottom: 0 }}>
              Online si prenota fino a {locale.maxPersone} persone. Per un gruppo più numeroso o una festa chiamaci: prepariamo insieme la proposta.
              {locale.telefono && <> <a href={`tel:${locale.telefono.replace(/\s/g, '')}`} style={{ color: 'var(--terracotta)', fontWeight: 600 }}>Chiama {locale.telefono}</a></>}
            </p>
          ) : (
            <div className="campo" style={{ marginBottom: 0 }}>
              <label>Orario</label>
              {orari === null && <p className="testo-secondario" style={{ margin: 0 }}>Cerco gli orari…</p>}
              {avvisoOrari && <p className="avviso-codice" style={{ margin: 0 }}>{avvisoOrari.testo}</p>}
              {orari !== null && !avvisoOrari && liberi.length === 0 && (
                <p className="avviso-codice" style={{ margin: 0 }}>Per {giornoLungo(data)} non ci sono orari prenotabili online. Prova un altro giorno oppure chiamaci.</p>
              )}
              {orari !== null && orari.length > 0 && liberi.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                  {orari.map((o) => (
                    <button key={o.ora} type="button" disabled={!o.disponibile} aria-pressed={ora === o.ora} onClick={() => setOra(o.ora)}
                      className={`btn ${ora === o.ora ? 'btn-primario' : 'btn-secondario'}`}
                      style={{ padding: '0 4px', minHeight: 48, fontWeight: 600, opacity: o.disponibile ? 1 : 0.4, textDecoration: o.disponibile ? 'none' : 'line-through' }}>
                      {o.ora}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {!troppi && (
          <div className="card">
            <div className="campo">
              <label htmlFor="pr-nome">Nome e cognome</label>
              <input id="pr-nome" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" required minLength={2} maxLength={120} />
            </div>
            <div className="campo">
              <label htmlFor="pr-tel">Telefono (quello con WhatsApp)</label>
              <input id="pr-tel" type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} autoComplete="tel" required placeholder="333 1234567" />
            </div>
            <div className="campo">
              <label htmlFor="pr-note">Richieste (facoltativo)</label>
              <input id="pr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Seggiolone, allergie, tavolo fuori…" />
            </div>
            <label className="campo-checkbox">
              <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
              <span>Acconsento all'uso di nome e telefono per gestire questa prenotazione. <Link to="/privacy" style={{ color: 'var(--terracotta)' }}>Informativa privacy</Link></span>
            </label>
          </div>
        )}

        {errore && <p role="alert" style={{ color: 'var(--colore-errore)', fontWeight: 600 }}>{errore}</p>}
        {!troppi && (
          <button type="submit" className="btn btn-primario" disabled={invio || !ora}>
            {invio ? 'Invio…' : ora ? `Prenota per le ${ora}` : 'Scegli un orario'}
          </button>
        )}
      </form>
    </div>
  )
}
