// Reconstrucción del saldo de SOL transacción a transacción.
// Sirve de control independiente: si el saldo reconstruido coincide con el saldo real observado,
// el historial está completo y la clasificación no perdió dinero por el camino.
import { clasificarTx } from './clasificar.mjs';
import { dia } from './util.mjs';

export function reconstruirSaldo(txs, { inicial = 0, zona = 0 } = {}) {
  let saldo = inicial;
  let minimo = inicial, maximo = inicial;
  const dias = new Map();
  const serie = [];
  for (const tx of txs) {
    const d = dia(tx.t, zona);
    if (!dias.has(d)) dias.set(d, { dia: d, inicio: saldo, fin: saldo, n: 0, fondeos: 0, retiros: 0, compras: 0, ventas: 0, comisiones: 0 });
    const x = dias.get(d);
    const { clase } = clasificarTx(tx);
    saldo += tx.sol;
    x.fin = saldo;
    x.n++;
    if (clase === 'FONDEO') x.fondeos += tx.sol;
    else if (clase === 'RETIRO') x.retiros += -tx.sol;
    else if (clase === 'COMPRA') x.compras += -tx.sol;
    else if (clase === 'VENTA') x.ventas += tx.sol;
    else if (tx.sol < 0) x.comisiones += -tx.sol;
    minimo = Math.min(minimo, saldo);
    maximo = Math.max(maximo, saldo);
    serie.push({ t: tx.t, saldo });
  }
  return { inicial, final: saldo, minimo, maximo, dias: [...dias.values()], serie };
}

/** Saldo justo antes de cada instante: útil para medir el tamaño de posición como % del saldo. */
export function saldoAntesDe(serie, inicial = 0) {
  return (t) => {
    let lo = 0, hi = serie.length - 1, r = inicial;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (serie[m].t < t) { r = serie[m].saldo; lo = m + 1; } else hi = m - 1;
    }
    return r;
  };
}

export function compararConReal(final, real) {
  if (!Number.isFinite(real)) return null;
  const dif = final - real;
  return { real, dif, difRel: real !== 0 ? dif / real : 0 };
}
