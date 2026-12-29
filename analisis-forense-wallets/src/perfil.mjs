// Perfil de comportamiento: cómo dimensiona, cómo sale y a qué horas opera.
// El horario permite formular una hipótesis de zona horaria: la ventana larga sin actividad
// suele ser la noche del operador.
import { mediana, percentil, suma, hora } from './util.mjs';
import { saldoAntesDe } from './saldo.mjs';

/** Centro supuesto del descanso nocturno, en hora local del operador. */
const CENTRO_NOCHE_LOCAL = 2;

const REGIONES = [
  [-10, -8, 'Pacífico de EE. UU. / Hawái'],
  [-7, -6, 'Norteamérica central / México'],
  [-5, -4, 'Colombia, Perú, Ecuador, costa este de EE. UU., Caribe'],
  [-3, -2, 'Brasil, Argentina, Chile'],
  [-1, 1, 'Reino Unido, Portugal, África occidental'],
  [2, 3, 'Europa central y oriental, Turquía, África oriental'],
  [4, 5, 'Golfo Pérsico, Asia central'],
  [6, 6, 'Bangladés, Asia central'],
  [7, 8, 'Sudeste asiático, China, Singapur, Hong Kong'],
  [9, 9, 'Japón, Corea'],
  [10, 12, 'Australia oriental, Nueva Zelanda'],
];
const region = (z) => REGIONES.find(([a, b]) => z >= a && z <= b)?.[2] ?? 'sin referencia';
const normalizarZona = (z) => ((((z + 12) % 24) + 24) % 24) - 12;

export function tamanos(ciclos, saldo) {
  const pagados = ciclos.filter((c) => c.conCosto && c.compras.length);
  const primeras = pagados.map((c) => c.compras[0].sol);
  const antes = saldoAntesDe(saldo.serie, saldo.inicial);
  const fraccion = pagados
    .map((c) => ({ s: c.compras[0].sol, b: antes(c.compras[0].t) }))
    .filter((x) => x.b > 0.05)
    .map((x) => x.s / x.b);
  const exactos = new Map();
  for (const v of primeras) { const k = v.toFixed(2); exactos.set(k, (exactos.get(k) || 0) + 1); }
  const conAnadido = pagados.filter((c) => c.compras.length > 1);
  return {
    n: pagados.length,
    mediana: mediana(primeras),
    p25: percentil(primeras, 25),
    p75: percentil(primeras, 75),
    maximo: primeras.length ? Math.max(...primeras) : 0,
    fraccionSaldo: mediana(fraccion),
    fraccionP25: percentil(fraccion, 25),
    fraccionP75: percentil(fraccion, 75),
    repetidos: [...exactos].sort((a, b) => b[1] - a[1]).slice(0, 5),
    pctAnade: pagados.length ? conAnadido.length / pagados.length : 0,
  };
}

export function salidas(ciclos) {
  const cerrados = ciclos.filter((c) => c.conCosto && !c.abierto && !c.incompleto);
  const gan = cerrados.filter((c) => c.resultado > 0);
  const per = cerrados.filter((c) => c.resultado <= 0);
  const primera = gan.map((c) => c.ventas[0]).filter(Boolean);
  const tramos = { '1 venta': 0, '2-3 ventas': 0, '4+ ventas': 0 };
  for (const c of gan) tramos[c.ventas.length <= 1 ? '1 venta' : c.ventas.length <= 3 ? '2-3 ventas' : '4+ ventas']++;
  const colas = { '< 1,5x': 0, '1,5-3x': 0, '3-5x': 0, '≥ 5x': 0 };
  for (const c of gan) { const m = c.multiploMax; colas[m < 1.5 ? '< 1,5x' : m < 3 ? '1,5-3x' : m < 5 ? '3-5x' : '≥ 5x']++; }
  const ordenados = gan.slice().sort((a, b) => b.resultado - a.resultado);
  const totalGan = suma(cerrados.map((c) => c.resultado));
  return {
    ganadores: gan.length,
    perdedores: per.length,
    primeraMultiplo: mediana(primera.map((v) => v.multiplo)),
    primeraPct: mediana(primera.map((v) => v.pctVendido)),
    primeraTras: mediana(primera.map((v) => v.tras)),
    ventasPorGanador: mediana(gan.map((c) => c.ventas.length)),
    tramos,
    colas,
    roiGanador: mediana(gan.map((c) => c.roi)),
    roiPerdedor: mediana(per.map((c) => c.roi)),
    duracionGanador: mediana(gan.map((c) => c.duracion)),
    duracionPerdedor: mediana(per.map((c) => c.duracion)),
    concentracionTop5: totalGan !== 0 ? suma(ordenados.slice(0, 5).map((c) => c.resultado)) / totalGan : 0,
  };
}

/**
 * Histograma de actividad por hora y ventana inactiva más larga (circular, en UTC).
 * Si existe una ventana de ≥ 4 h casi sin actividad, se toma como la noche del operador.
 */
export function horario(txs, zona) {
  const operativas = txs.filter((t) => !t.error && t.tokens.length);
  const utc = new Array(24).fill(0);
  for (const t of operativas) utc[hora(t.t, 0)]++;
  const local = utc.map((_, h) => utc[(((h - zona) % 24) + 24) % 24]);
  const max = Math.max(...utc);
  const umbral = Math.max(0, Math.floor(max * 0.03));
  let mejor = { ini: 0, largo: 0 };
  for (let ini = 0; ini < 24; ini++) {
    let largo = 0;
    while (largo < 24 && utc[(ini + largo) % 24] <= umbral) largo++;
    if (largo > mejor.largo) mejor = { ini, largo };
  }
  const horasActivas = utc.filter((v) => v > umbral).length;
  let inferencia = null;
  if (mejor.largo >= 4 && mejor.largo < 24) {
    const centroUtc = (mejor.ini + (mejor.largo - 1) / 2) % 24;
    const z = normalizarZona(Math.round(CENTRO_NOCHE_LOCAL - centroUtc));
    inferencia = {
      zona: z,
      rango: [normalizarZona(z - 1), normalizarZona(z + 1)],
      region: region(z),
      ventanaUtc: [mejor.ini, (mejor.ini + mejor.largo - 1) % 24],
      largo: mejor.largo,
    };
  }
  return { utc, local, horasActivas, inferencia, total: operativas.length };
}

/** Ritmo: separación entre operaciones y compras simultáneas (indicio de automatización). */
export function ritmo(ciclos) {
  const inicios = ciclos.filter((c) => c.conCosto).map((c) => c.inicio).sort((a, b) => a - b);
  const huecos = [];
  for (let i = 1; i < inicios.length; i++) huecos.push(inicios[i] - inicios[i - 1]);
  const porSegundo = new Map();
  for (const t of inicios) porSegundo.set(t, (porSegundo.get(t) || 0) + 1);
  const simultaneos = [...porSegundo.values()].filter((v) => v > 1);
  const dias = new Set(inicios.map((t) => Math.floor(t / 86400))).size;
  return {
    huecoMediano: mediana(huecos),
    segundosConVarias: simultaneos.length,
    maxSimultaneas: simultaneos.length ? Math.max(...simultaneos) : 1,
    operacionesPorDia: dias ? inicios.length / dias : 0,
  };
}
