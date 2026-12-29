// Ciclos compra → venta por activo, con resultado VERIFICABLE.
//
// Regla central: solo cuenta como resultado lo que tiene un costo pagado en SOL.
// Los tokens que entran gratis (airdrop, transferencia de otra wallet) no tienen costo observable:
// lo que se cobra al venderlos se separa como "ingreso sin costo", porque inflaría el resultado.
// Los tokens que salen sin cobro (transferencia a otra wallet) dejan el ciclo INCOMPLETO:
// en esta wallet parecen una pérdida total, aunque el valor sigue en otra parte (ver grupo.mjs).
import { clasificarHistorial } from './clasificar.mjs';

/** Un ciclo se cierra cuando queda ≤ 2 % de lo que entró. */
const RESTO_CIERRE = 0.02;

function nuevoCiclo(mint, t) {
  return {
    mint, inicio: t, fin: t, saldoTok: 0,
    solPagado: 0, tokPagado: 0, tokGratis: 0,
    solCobrado: 0, solCobradoSinCosto: 0,
    tokTransferidoFuera: 0,
    compras: [], ventas: [], entradasGratis: 0, salidasSinCobro: 0,
  };
}

export function construirCiclos(txs, opciones) {
  const { patas } = clasificarHistorial(txs, opciones);
  const porMint = new Map();
  for (const p of patas) {
    if (!porMint.has(p.mint)) porMint.set(p.mint, []);
    porMint.get(p.mint).push(p);
  }
  const ciclos = [];
  for (const [mint, lista] of porMint) {
    lista.sort((a, b) => a.t - b.t);
    let c = null;
    for (const p of lista) {
      if (!c) c = nuevoCiclo(mint, p.t);
      c.fin = p.t;
      if (p.cant > 0) {
        c.saldoTok += p.cant;
        if (p.clase === 'COMPRA') {
          c.solPagado += -p.sol;
          c.tokPagado += p.cant;
          c.compras.push({ t: p.t, sol: -p.sol, tok: p.cant });
        } else {
          c.tokGratis += p.cant;
          c.entradasGratis++;
        }
        continue;
      }
      const q = -p.cant;
      const entro = c.tokPagado + c.tokGratis;
      if (p.clase === 'VENTA') {
        // la venta se atribuye en proporción a los tokens pagados y a los gratuitos
        const fPagado = entro > 0 ? c.tokPagado / entro : 0;
        c.solCobrado += p.sol * fPagado;
        c.solCobradoSinCosto += p.sol * (1 - fPagado);
        const costoMedio = c.tokPagado > 0 ? c.solPagado / c.tokPagado : 0;
        const precio = q > 0 ? p.sol / q : 0;
        c.ventas.push({
          t: p.t, sol: p.sol, pctVendido: entro > 0 ? q / entro : 0,
          multiplo: costoMedio > 0 ? precio / costoMedio : 0, tras: p.t - c.inicio,
        });
      } else {
        c.tokTransferidoFuera += q;
        c.salidasSinCobro++;
      }
      c.saldoTok -= q;
      if (c.saldoTok <= entro * RESTO_CIERRE) {
        ciclos.push(c);
        c = null;
      }
    }
    if (c) { c.abierto = true; ciclos.push(c); }
  }
  return ciclos.map(cerrar).sort((a, b) => a.inicio - b.inicio);
}

function cerrar(c) {
  const conCosto = c.solPagado > 0;
  const resultado = conCosto ? c.solCobrado - c.solPagado : 0;
  return {
    ...c,
    conCosto,
    incompleto: c.tokTransferidoFuera > 0,
    resultado,                                   // verificable: solo lo pagado
    roi: conCosto ? resultado / c.solPagado : 0,
    duracion: (c.ventas.length ? c.ventas[c.ventas.length - 1].t : c.fin) - c.inicio,
    multiploMax: c.ventas.length ? Math.max(...c.ventas.map((v) => v.multiplo)) : 0,
  };
}

/** Resumen del historial: resultado verificable vs el resultado "ingenuo" que mezcla lo gratuito. */
export function resumirCiclos(ciclos) {
  const pagados = ciclos.filter((c) => c.conCosto && !c.abierto);
  const ganadores = pagados.filter((c) => c.resultado > 0);
  const sinCosto = ciclos.filter((c) => !c.conCosto);
  const incompletos = pagados.filter((c) => c.incompleto);
  const abiertos = ciclos.filter((c) => c.abierto && c.conCosto);
  const s = (a, f) => a.reduce((x, c) => x + f(c), 0);
  const verificable = s(pagados, (c) => c.resultado);
  const ingresoSinCosto = s(ciclos, (c) => c.solCobradoSinCosto);
  return {
    total: ciclos.length,
    pagados: pagados.length,
    ganadores: ganadores.length,
    acierto: pagados.length ? ganadores.length / pagados.length : 0,
    desplegado: s(pagados, (c) => c.solPagado),
    verificable,
    ingresoSinCosto,
    ingenuo: verificable + ingresoSinCosto,
    sinCosto: sinCosto.length,
    incompletos: incompletos.length,
    perdidaAparenteIncompletos: s(incompletos, (c) => c.resultado),
    abiertos: abiertos.length,
    costoAbiertos: s(abiertos, (c) => c.solPagado - c.solCobrado),
  };
}
