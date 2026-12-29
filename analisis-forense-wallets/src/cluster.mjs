// Detección de clústeres: ¿estas wallets las opera la misma persona?
//
// Tres evidencias independientes, de más débil a más fuerte:
//   1. Activos compartidos: % de los activos que compró la candidata que también compró la base.
//   2. Separación temporal: segundos entre la compra de la base y la de la candidata (0 s = misma orden partida).
//   3. Firmante y enlaces directos: quién firma las transacciones de la candidata y si hay
//      fondeos o transferencias directas entre ambas.
//
// Lección aprendida en un caso real: coincidencia alta y 0 s de separación NO prueban mismo dueño.
// Un tercero que firma y reparte en lote a varias wallets produce la misma huella. Por eso el
// veredicto exige revisar el firmante antes de atribuir.
import { clasificarHistorial } from './clasificar.mjs';
import { mediana } from './util.mjs';

/** Primera compra pagada de cada activo. */
export function primerasCompras(txs) {
  const { patas } = clasificarHistorial(txs);
  const m = new Map();
  for (const p of patas) if (p.clase === 'COMPRA' && (!m.has(p.mint) || p.t < m.get(p.mint))) m.set(p.mint, p.t);
  return m;
}

function firmantes(datos) {
  const conteo = new Map();
  for (const tx of datos.transacciones) if (tx.firmante) conteo.set(tx.firmante, (conteo.get(tx.firmante) || 0) + 1);
  const total = [...conteo.values()].reduce((s, v) => s + v, 0);
  const propio = conteo.get(datos.wallet) || 0;
  const externos = [...conteo].filter(([k]) => k !== datos.wallet).sort((a, b) => b[1] - a[1]);
  return { total, propio: total ? propio / total : 0, principalExterno: externos[0] ?? null };
}

function enlacesDirectos(datos, otra) {
  let n = 0, solRecibido = 0, solEnviado = 0, tokens = 0;
  for (const tx of datos.transacciones) {
    if (tx.contraparte !== otra && tx.firmante !== otra) continue;
    n++;
    if (!tx.tokens.length && tx.sol > 0) solRecibido += tx.sol;
    if (!tx.tokens.length && tx.sol < 0) solEnviado += -tx.sol;
    if (tx.tokens.length) tokens++;
  }
  return { n, solRecibido, solEnviado, tokens };
}

export function compararWallets(base, cand) {
  const bBase = primerasCompras(base.transacciones);
  const bCand = primerasCompras(cand.transacciones);
  const comunes = [...bCand.keys()].filter((m) => bBase.has(m));
  const sep = comunes.map((m) => Math.abs(bCand.get(m) - bBase.get(m)));
  const f = firmantes(cand);
  const enlaces = enlacesDirectos(cand, base.wallet);
  const saldoNeto = cand.transacciones.reduce((s, t) => s + t.sol, 0);
  const transfTokens = cand.transacciones.filter((t) => t.tokens.length && Math.abs(t.sol) < 0.003).length;
  const r = {
    candidata: cand.wallet,
    nombre: cand.nombre,
    comprasCandidata: bCand.size,
    comunes: comunes.length,
    pctCoincidencia: bCand.size ? comunes.length / bCand.size : 0,
    separacionMediana: sep.length ? mediana(sep) : null,
    dentro60s: sep.filter((s) => s <= 60).length,
    firmantePropio: f.propio,
    firmanteExterno: f.principalExterno,
    enlaces,
    saldoNeto,
    transfTokens,
  };
  r.veredicto = veredicto(r);
  return r;
}

function veredicto(r) {
  const externo = r.firmanteExterno && r.firmantePropio < 0.5;
  if (r.comprasCandidata === 0 && r.transfTokens > 0) {
    return { nivel: 'PUENTE', texto: 'No compra nada: solo recibe y reenvía tokens. Incluir en el grupo si el resto de la evidencia lo respalda.' };
  }
  if (externo) {
    return { nivel: 'REVISAR FIRMANTE', texto: `El ${Math.round((1 - r.firmantePropio) * 100)} % de sus transacciones las firma otra dirección. La coincidencia puede venir de un tercero que opera en lote: no atribuir sin más evidencia.` };
  }
  const fuerte = r.comunes >= 10 && r.pctCoincidencia >= 0.8 && r.separacionMediana !== null && r.separacionMediana <= 5;
  const media = r.comunes >= 10 && r.pctCoincidencia >= 0.25 && r.separacionMediana !== null && r.separacionMediana <= 60;
  if (fuerte && r.enlaces.n > 0) return { nivel: 'MISMO OPERADOR', texto: 'Coincidencia casi total, mismas órdenes al segundo y enlaces directos con la base.' };
  if (fuerte) return { nivel: 'MISMO OPERADOR (probable)', texto: 'Coincidencia casi total y mismas órdenes al segundo; falta un enlace directo de fondos.' };
  if (media) return { nivel: 'RELACIONADA', texto: 'Comparte buena parte de los activos con poca separación: misma estrategia o mismo origen de señales.' };
  return { nivel: 'SIN EVIDENCIA', texto: 'Coincidencia baja o separación grande.' };
}
