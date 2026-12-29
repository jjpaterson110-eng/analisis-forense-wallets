// Contabilidad de grupo: medir varias wallets del mismo operador como UNA sola entidad.
//
// Problema: si la wallet 1 compra un activo y se lo transfiere a la wallet 2, que lo vende,
// medidas por separado la 1 muestra una pérdida del 100 % y la 2 un ingreso sin costo
// (que la regla de verificabilidad excluye). El resultado individual queda sesgado a la baja.
//
// Solución: por cada activo, sumar el SOL pagado y el SOL cobrado a través de TODAS las wallets.
// Las transferencias internas no mueven SOL, así que se cancelan solas.
// Control independiente: variación de SOL del grupo menos los fondeos y retiros externos.
import { clasificarHistorial, clasificarTx } from './clasificar.mjs';
import { construirCiclos, resumirCiclos } from './ciclos.mjs';
import { mediana, suma } from './util.mjs';

export function contabilidadGrupo(lista) {
  const miembros = new Set(lista.map((d) => d.wallet));
  const individual = [];
  const activos = new Map();
  let internas = 0, externasEntrada = 0, externasSalida = 0, variacionSol = 0, cajaExterna = 0;

  for (const d of lista) {
    const r = resumirCiclos(construirCiclos(d.transacciones));
    individual.push({ nombre: d.nombre, wallet: d.wallet, tx: d.transacciones.length, ...r });
    const { patas } = clasificarHistorial(d.transacciones);
    for (const p of patas) {
      if (!activos.has(p.mint)) activos.set(p.mint, { mint: p.mint, pagado: 0, cobrado: 0, t0: p.t, wallets: new Set() });
      const a = activos.get(p.mint);
      a.t0 = Math.min(a.t0, p.t);
      if (p.clase === 'COMPRA') { a.pagado += -p.sol; a.wallets.add(d.nombre); }
      if (p.clase === 'VENTA') { a.cobrado += p.sol; a.wallets.add(d.nombre); }
      if (p.clase === 'TRANSFERENCIA_ENTRADA' || p.clase === 'TRANSFERENCIA_SALIDA') {
        if (miembros.has(p.contraparte)) internas++;
        else if (p.clase === 'TRANSFERENCIA_ENTRADA') externasEntrada++;
        else externasSalida++;
      }
    }
    for (const tx of d.transacciones) {
      variacionSol += tx.sol;
      const { clase } = clasificarTx(tx);
      // fondeos y retiros con terceros: dinero que entra o sale del grupo, no resultado
      if ((clase === 'FONDEO' || clase === 'RETIRO') && !miembros.has(tx.contraparte)) cajaExterna += tx.sol;
    }
  }

  const todos = [...activos.values()].map((a) => ({ ...a, resultado: a.cobrado - a.pagado, wallets: a.wallets.size }));
  const conCosto = todos.filter((a) => a.pagado > 0.003);
  const sinCosto = todos.filter((a) => a.pagado <= 0.003 && a.cobrado > 0);
  const ganadores = conCosto.filter((a) => a.resultado > 0);
  const grupo = {
    activos: conCosto.length,
    desplegado: suma(conCosto.map((a) => a.pagado)),
    resultado: suma(conCosto.map((a) => a.resultado)),
    acierto: conCosto.length ? ganadores.length / conCosto.length : 0,
    tamanoMediano: mediana(conCosto.map((a) => a.pagado)),
    multiWallet: conCosto.filter((a) => a.wallets > 1).length,
    ingresoSinCosto: suma(sinCosto.map((a) => a.cobrado)),
    top: conCosto.slice().sort((a, b) => b.resultado - a.resultado),
  };
  grupo.roi = grupo.desplegado ? grupo.resultado / grupo.desplegado : 0;

  return {
    individual,
    sumaIndividual: suma(individual.map((i) => i.verificable)),
    grupo,
    transferencias: { internas, externasEntrada, externasSalida },
    control: { variacionSol, cajaExterna, resultadoImplicito: variacionSol - cajaExterna },
  };
}
