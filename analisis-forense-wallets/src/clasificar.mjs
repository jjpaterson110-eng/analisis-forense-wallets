// Clasificación de cada transacción a partir de los cambios de balance de la wallet.
// No depende de etiquetas del proveedor: si mañana cambia la fuente de datos, la lógica sigue igual.
//
//   COMPRA                  entra un token y sale SOL       (hay precio pagado)
//   VENTA                   sale un token y entra SOL       (hay precio cobrado)
//   TRANSFERENCIA_ENTRADA   entra un token sin pagar SOL    (regalo, airdrop o envío de otra wallet)
//   TRANSFERENCIA_SALIDA    sale un token sin cobrar SOL    (envío a otra wallet)
//   FONDEO                  entra SOL sin tokens            (depósito desde fuera)
//   RETIRO                  sale SOL sin tokens             (envío de SOL hacia fuera)
//   MIXTA                   varios tokens con sentidos distintos en la misma transacción
//   OTRA                    solo comisiones o rentas pequeñas
//   FALLIDA                 la transacción falló (solo cuenta su comisión en el saldo)

/** Por debajo de este monto, un movimiento de SOL se trata como comisión o renta, no como precio. */
export const UMBRAL_PRECIO = 0.003;
/** Por debajo de este monto, un movimiento de SOL sin tokens no se considera fondeo ni retiro. */
export const UMBRAL_CAJA = 0.01;

export const CLASES = [
  'COMPRA', 'VENTA', 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA_SALIDA',
  'FONDEO', 'RETIRO', 'MIXTA', 'OTRA', 'FALLIDA',
];

/**
 * Devuelve la clase de la transacción y sus "patas": una por token, con la parte proporcional
 * del SOL de la transacción (si una transacción mueve dos tokens, el SOL se reparte entre ambos).
 */
export function clasificarTx(tx, { umbralPrecio = UMBRAL_PRECIO, umbralCaja = UMBRAL_CAJA } = {}) {
  if (tx.error) return { clase: 'FALLIDA', patas: [] };
  const toks = tx.tokens.filter(([, c]) => Math.abs(c) > 1e-9);
  if (!toks.length) {
    if (tx.sol >= umbralCaja) return { clase: 'FONDEO', patas: [] };
    if (tx.sol <= -umbralCaja) return { clase: 'RETIRO', patas: [] };
    return { clase: 'OTRA', patas: [] };
  }
  const parte = tx.sol / toks.length;
  const patas = toks.map(([mint, cant]) => {
    let clase;
    if (cant > 0) clase = parte <= -umbralPrecio ? 'COMPRA' : 'TRANSFERENCIA_ENTRADA';
    else clase = parte >= umbralPrecio ? 'VENTA' : 'TRANSFERENCIA_SALIDA';
    return { t: tx.t, firma: tx.firma, mint, cant, sol: parte, clase, contraparte: tx.contraparte ?? null };
  });
  const clases = new Set(patas.map((p) => p.clase));
  return { clase: clases.size === 1 ? patas[0].clase : 'MIXTA', patas };
}

/** Clasifica todo el historial y devuelve conteos, SOL movido por clase y la lista de patas. */
export function clasificarHistorial(txs, opciones) {
  const resumen = Object.fromEntries(CLASES.map((c) => [c, { n: 0, sol: 0 }]));
  const patas = [];
  const detalle = [];
  for (const tx of txs) {
    const r = clasificarTx(tx, opciones);
    resumen[r.clase].n++;
    resumen[r.clase].sol += tx.sol;
    patas.push(...r.patas);
    detalle.push({ tx, clase: r.clase });
  }
  return { resumen, patas, detalle };
}
