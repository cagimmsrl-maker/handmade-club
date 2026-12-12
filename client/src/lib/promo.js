// Etichette testuali delle promozioni, condivise da cliente, operatore e admin.

const GIORNI = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab']

export function etichettaTipo(p) {
  switch (p.tipo) {
    // Se la promo indica su cosa vale (campo "prodotto"), lo sconto non è su
    // tutto lo scontrino: si scrive su cosa, così non nasce la discussione in cassa.
    case 'sconto_percentuale':
      return p.prodotto
        ? `-${formatNumero(p.valore)}% su ${p.prodotto.charAt(0).toLowerCase()}${p.prodotto.slice(1)}`
        : `-${formatNumero(p.valore)}% sullo scontrino`
    case 'prezzo_fisso': return `${p.prodotto} a € ${formatNumero(p.valore)}`
    case 'omaggio': return `${p.prodotto} in omaggio`
    default: return null
  }
}

export function etichettaValidita(p) {
  const parti = []
  const dal = formatData(p.validoDal)
  const al = formatData(p.validoAl)
  parti.push(dal === al ? `il ${dal}` : `dal ${dal} al ${al}`)
  if (p.giorniSettimana && p.giorniSettimana.length > 0 && p.giorniSettimana.length < 7) {
    parti.push(p.giorniSettimana.map((g) => GIORNI[g]).join(', '))
  }
  // Fascia che scavalca la mezzanotte e finisce nelle prime ore (es. 18:00–04:00):
  // per il cliente è "fino alla chiusura", l'ora esatta non gli dice niente.
  if (p.oraInizio && p.oraFine) {
    const finoAChiusura = p.oraFine < p.oraInizio && p.oraFine <= '06:00'
    parti.push(finoAChiusura ? `dalle ${p.oraInizio} alla chiusura` : `${p.oraInizio}–${p.oraFine}`)
  }
  if (p.sedeNome) parti.push(`solo ${p.sedeNome}`)
  return parti.join(' · ')
}

function formatData(iso) {
  const [a, m, g] = String(iso).slice(0, 10).split('-')
  return `${g}/${m}/${a}`
}
function formatNumero(n) {
  if (n == null) return ''
  return Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(2).replace('.', ',')
}
