#!/usr/bin/env node
// CLI de análisis forense on-chain de wallets de Solana. Solo lectura: nunca firma ni mueve fondos.
import fs from 'node:fs';
import path from 'node:path';
import { cargar, guardar } from '../src/datos.mjs';
import { zonaPorDefecto } from '../src/config.mjs';
import { descargarHistorial, saldoActual } from '../src/fuente-helius.mjs';
import { clasificarHistorial, CLASES } from '../src/clasificar.mjs';
import { construirCiclos, resumirCiclos } from '../src/ciclos.mjs';
import { reconstruirSaldo, compararConReal } from '../src/saldo.mjs';
import { tamanos, salidas, horario, ritmo } from '../src/perfil.mjs';
import { compararWallets } from '../src/cluster.mjs';
import { contabilidadGrupo } from '../src/grupo.mjs';
import { generarReporte } from '../src/reporte-html.mjs';
import {
  num, conSigno, pct, pctSigno, dur, corta, dia, horaMin, etiquetaZona, tabla, titulo, barra,
} from '../src/util.mjs';

const AYUDA = `
analisis-forense-wallets · análisis forense on-chain de wallets de Solana (solo lectura)

Uso: forense <subcomando> [argumentos] [--zona -5]

  descargar <wallet> --desde AAAA-MM-DD [--hasta AAAA-MM-DD] [--salida archivo.json]
        Baja el historial completo con la Helius Enhanced Transactions API (requiere HELIUS_API_KEY).
  clasificar <archivo.json> [--detalle N]
        Clasifica cada transacción: compra, venta, transferencia, fondeo, retiro...
  ciclos <archivo.json> [--top N]
        Ciclos compra → venta y resultado verificable (separa los tokens que entraron sin costo).
  saldo <archivo.json> [--inicial S] [--real S] [--en-linea]
        Reconstruye el saldo de SOL día a día y lo contrasta con el saldo real.
  perfil <archivo.json>
        Tamaños de posición, reglas de salida, horarios y zona horaria probable.
  cluster <base.json> <candidata.json> [...]
        ¿Mismo operador? Activos compartidos, separación temporal, firmante y enlaces directos.
  grupo <a.json> <b.json> [...]
        Contabilidad de grupo: mide varias wallets como una sola entidad.
  reporte <archivo.json> [--salida informe.html]
        Informe HTML autocontenido.

--zona: horas respecto a UTC para mostrar fechas (por defecto ${zonaPorDefecto()}, Bogotá; o FORENSE_ZONA).
`;

function argumentos(argv) {
  const pos = [], op = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) op[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) op[k] = argv[++i];
      else op[k] = true;
    } else pos.push(a);
  }
  return { pos, op };
}

const { pos, op } = argumentos(process.argv.slice(2));
const [cmd, ...args] = pos;
const ZONA = op.zona !== undefined ? Number(op.zona) : zonaPorDefecto();
const log = (...x) => console.log(...x);

function requerir(n, uso) {
  if (args.length < n) { console.error(`Uso: forense ${uso}`); process.exit(2); }
}

function encabezado(d) {
  const t = d.transacciones;
  log(`Wallet ${corta(d.wallet)}${d.etiqueta ? ` · ${d.etiqueta}` : ''} · ${t.length} transacciones` +
    (t.length ? ` · ${dia(t[0].t, ZONA)} a ${dia(t[t.length - 1].t, ZONA)} (${etiquetaZona(ZONA)})` : ''));
}

// ───────────────────────── subcomandos ─────────────────────────

async function cmdDescargar() {
  requerir(1, 'descargar <wallet> --desde AAAA-MM-DD [--hasta AAAA-MM-DD] [--salida archivo.json]');
  if (!op.desde) { console.error('Falta --desde AAAA-MM-DD'); process.exit(2); }
  const w = args[0];
  const salida = op.salida || path.join('datos', `${w.slice(0, 6)}_${op.desde}.json`);
  if (fs.existsSync(salida) && !op.sobrescribir) {
    console.error(`${salida} ya existe. Usa otra --salida o añade --sobrescribir.`);
    process.exit(2);
  }
  const d = await descargarHistorial(w, op.desde, op.hasta, {
    progreso: (p, n) => process.stderr.write(`  ${p} páginas, ${n} transacciones...\n`),
  });
  guardar(salida, d);
  log(`${d.transacciones.length} transacciones guardadas en ${salida}`);
}

function cmdClasificar() {
  requerir(1, 'clasificar <archivo.json> [--detalle N]');
  const d = cargar(args[0]);
  encabezado(d);
  const { resumen, detalle } = clasificarHistorial(d.transacciones);
  const total = d.transacciones.length || 1;
  log(titulo('Clasificación por cambios de balance'));
  log(tabla(
    [{ titulo: 'Clase' }, { titulo: 'Tx', der: true }, { titulo: '%', der: true }, { titulo: 'SOL neto', der: true }],
    CLASES.filter((c) => resumen[c].n).map((c) => [c, resumen[c].n, pct(resumen[c].n / total, 1), conSigno(resumen[c].sol, 3)]),
  ));
  const n = Number(op.detalle || 0);
  if (n > 0) {
    log(titulo(`Primeras ${n} transacciones`));
    for (const { tx, clase } of detalle.slice(0, n)) {
      const toks = tx.tokens.map(([m, c]) => `${corta(m)} ${conSigno(c, 0)}`).join(', ');
      log(`${dia(tx.t, ZONA)} ${horaMin(tx.t, ZONA)}  ${clase.padEnd(22)} ${conSigno(tx.sol, 4).padStart(10)} SOL  ${toks}`);
    }
  }
}

function cmdCiclos() {
  requerir(1, 'ciclos <archivo.json> [--top N]');
  const d = cargar(args[0]);
  encabezado(d);
  const ciclos = construirCiclos(d.transacciones);
  const r = resumirCiclos(ciclos);
  log(titulo('Ciclos compra → venta'));
  log(`Ciclos detectados ............ ${r.total}  (cerrados con costo: ${r.pagados}, abiertos: ${r.abiertos}, sin costo: ${r.sinCosto})`);
  log(`Capital desplegado ........... ${num(r.desplegado, 2)} SOL`);
  log(`Acierto ...................... ${pct(r.acierto)}  (${r.ganadores} de ${r.pagados})`);
  log(`RESULTADO VERIFICABLE ........ ${conSigno(r.verificable, 2)} SOL  (ROI ${pctSigno(r.desplegado ? r.verificable / r.desplegado : 0, 1)})`);
  log(`Ingreso de tokens sin costo .. ${conSigno(r.ingresoSinCosto, 2)} SOL  ← excluido: no hay precio pagado que lo respalde`);
  log(`Resultado ingenuo ............ ${conSigno(r.ingenuo, 2)} SOL  (lo que reportaría quien mezcla ambos)`);
  if (r.incompletos) {
    log(`Ciclos con tokens transferidos fuera: ${r.incompletos} → aparentan ${conSigno(r.perdidaAparenteIncompletos, 2)} SOL.`);
    log('  Aviso: parte del valor salió hacia otra wallet. Si es del mismo operador, use "forense grupo".');
  }
  if (r.abiertos) log(`Posiciones abiertas: ${r.abiertos} (costo pendiente ${num(r.costoAbiertos, 2)} SOL, no incluido)`);
  const top = Number(op.top || 8);
  const cerrados = ciclos.filter((c) => c.conCosto && !c.abierto);
  const fila = (c) => [`${dia(c.inicio, ZONA)} ${horaMin(c.inicio, ZONA)}`, corta(c.mint), num(c.solPagado, 3), num(c.solCobrado, 3),
    conSigno(c.resultado, 3), pctSigno(c.roi), `${c.compras.length}/${c.ventas.length}`, dur(c.duracion), c.incompleto ? 'transferido' : ''];
  const cols = [{ titulo: 'Inicio' }, { titulo: 'Activo' }, { titulo: 'Pagado', der: true }, { titulo: 'Cobrado', der: true },
    { titulo: 'Resultado', der: true }, { titulo: 'ROI', der: true }, { titulo: 'C/V', der: true }, { titulo: 'Duración', der: true }, { titulo: 'Nota' }];
  log(titulo(`Mejores ${top}`));
  log(tabla(cols, cerrados.slice().sort((a, b) => b.resultado - a.resultado).slice(0, top).map(fila)));
  log(titulo(`Peores ${Math.min(top, 5)}`));
  log(tabla(cols, cerrados.slice().sort((a, b) => a.resultado - b.resultado).slice(0, Math.min(top, 5)).map(fila)));
}

async function cmdSaldo() {
  requerir(1, 'saldo <archivo.json> [--inicial S] [--real S] [--en-linea]');
  const d = cargar(args[0]);
  encabezado(d);
  const s = reconstruirSaldo(d.transacciones, { inicial: Number(op.inicial || 0), zona: ZONA });
  let real = op.real !== undefined ? Number(op.real) : d.control?.saldoReal;
  let fuenteReal = op.real !== undefined ? 'indicado con --real' : d.control?.fuente;
  if (op['en-linea']) { real = await saldoActual(d.wallet); fuenteReal = 'consulta getBalance (solo lectura)'; }
  log(titulo('Saldo de SOL reconstruido transacción a transacción'));
  log(tabla(
    [{ titulo: 'Día' }, { titulo: 'Inicio', der: true }, { titulo: 'Fondeos', der: true }, { titulo: 'Retiros', der: true },
      { titulo: 'Compras', der: true }, { titulo: 'Ventas', der: true }, { titulo: 'Cierre', der: true }, { titulo: 'Tx', der: true }],
    s.dias.map((x) => [x.dia, num(x.inicio, 2), x.fondeos ? `+${num(x.fondeos, 2)}` : '', x.retiros ? `−${num(x.retiros, 2)}` : '',
      num(x.compras, 2), num(x.ventas, 2), num(x.fin, 2), x.n]),
  ));
  log(`\nSaldo inicial supuesto ....... ${num(s.inicial, 2)} SOL`);
  log(`Saldo final reconstruido ..... ${num(s.final, 2)} SOL  (mínimo ${num(s.minimo, 2)}, máximo ${num(s.maximo, 2)})`);
  const c = compararConReal(s.final, real);
  if (c) {
    log(`Saldo real observado ......... ${num(c.real, 2)} SOL  (${fuenteReal || 'sin fuente'})`);
    log(`Diferencia ................... ${conSigno(c.dif, 2)} SOL  (${conSigno(c.difRel * 100, 2)} %)`);
    log(Math.abs(c.difRel) <= 0.01
      ? 'Control OK: la diferencia es menor al 1 %. El historial está completo y la clasificación no pierde dinero.'
      : 'Control NO cuadra: faltan transacciones, el saldo inicial no es 0 o hay movimientos fuera del rango.');
  } else log('Sin saldo real para contrastar: use --real S o --en-linea.');
  if (s.minimo < -0.01) log('Aviso: el saldo cae por debajo de 0; el saldo inicial no era 0 o falta historial anterior.');
}

function cmdPerfil() {
  requerir(1, 'perfil <archivo.json>');
  const d = cargar(args[0]);
  encabezado(d);
  const ciclos = construirCiclos(d.transacciones);
  const saldo = reconstruirSaldo(d.transacciones, { zona: ZONA });
  const t = tamanos(ciclos, saldo), s = salidas(ciclos), h = horario(d.transacciones, ZONA), r = ritmo(ciclos);
  log(titulo('Tamaño de posición'));
  log(`Primera compra: mediana ${num(t.mediana, 2)} SOL · p25–p75 ${num(t.p25, 2)}–${num(t.p75, 2)} · máximo ${num(t.maximo, 2)}`);
  log(`Como fracción del saldo disponible: mediana ${pct(t.fraccionSaldo, 1)} · p25–p75 ${pct(t.fraccionP25, 1)}–${pct(t.fraccionP75, 1)}`);
  if (t.repetidos.length && t.repetidos[0][1] >= Math.max(3, t.n * 0.1)) {
    log(`Montos fijos más repetidos: ${t.repetidos.map(([k, v]) => `${num(Number(k), 2)} SOL (${v})`).join(' · ')}`);
  } else log('Sin montos fijos: el tamaño se ajusta en cada operación (regla proporcional al saldo).');
  log(`Añade compras sobre la misma posición en el ${pct(t.pctAnade)} de los casos`);
  log(titulo('Reglas de salida'));
  log(`Ganadores ${s.ganadores} · perdedores ${s.perdedores}`);
  log(`Primera venta de una ganadora: ${num(s.primeraMultiplo, 2)}x, vende el ${pct(s.primeraPct)}, a los ${dur(s.primeraTras)} (medianas)`);
  log(`Ventas por ganadora: mediana ${s.ventasPorGanador} · ${Object.entries(s.tramos).map(([k, v]) => `${k}: ${v}`).join(' · ')}`);
  log(`Múltiplo máximo alcanzado: ${Object.entries(s.colas).map(([k, v]) => `${k}: ${v}`).join(' · ')}`);
  log(`ROI mediano: ganadoras ${pctSigno(s.roiGanador)} · perdedoras ${pctSigno(s.roiPerdedor)}`);
  log(`Duración mediana: ganadoras ${dur(s.duracionGanador)} · perdedoras ${dur(s.duracionPerdedor)}`);
  log(`Los 5 mejores ciclos explican el ${pct(s.concentracionTop5)} del resultado`);
  log(titulo(`Horario de actividad (${etiquetaZona(ZONA)})`));
  const max = Math.max(...h.local);
  for (let i = 0; i < 24; i++) log(`${String(i).padStart(2, '0')}:00 ${String(h.local[i]).padStart(5)}  ${barra(h.local[i], max, 40)}`);
  log(`\nHoras con actividad: ${h.horasActivas} de 24 · ${num(r.operacionesPorDia, 1)} operaciones por día · hueco mediano entre operaciones ${dur(r.huecoMediano)}`);
  log(`Segundos con varias compras simultáneas: ${r.segundosConVarias} (máximo ${r.maxSimultaneas} a la vez)`);
  if (h.inferencia) {
    const i = h.inferencia;
    log(`\nVentana sin actividad: ${String(i.ventanaUtc[0]).padStart(2, '0')}:00–${String(i.ventanaUtc[1]).padStart(2, '0')}:59 UTC (${i.largo} h).`);
    log(`Hipótesis: si esa ventana es su noche, opera desde ${etiquetaZona(i.zona)} (rango ${etiquetaZona(i.rango[0])} a ${etiquetaZona(i.rango[1])}): ${i.region}.`);
    log('Es una inferencia estadística sobre patrones de actividad, no una identificación.');
  } else {
    log('\nSin ventana de descanso clara: patrón compatible con automatización o con varios operadores por turnos.');
  }
}

function cmdCluster() {
  requerir(2, 'cluster <base.json> <candidata.json> [...]');
  const base = cargar(args[0]);
  log(`Base: ${corta(base.wallet)} · ${base.nombre}`);
  const res = args.slice(1).map((a) => compararWallets(base, cargar(a)));
  log(titulo('Evidencia de clúster'));
  log(tabla(
    [{ titulo: 'Candidata' }, { titulo: 'Compras', der: true }, { titulo: 'Comunes', der: true }, { titulo: 'Coinc.', der: true },
      { titulo: 'Separación', der: true }, { titulo: '≤ 60 s', der: true }, { titulo: 'Firma propia', der: true }, { titulo: 'Enlaces', der: true }, { titulo: 'Veredicto' }],
    res.map((r) => [`${corta(r.candidata)} ${r.nombre}`, r.comprasCandidata, r.comunes, pct(r.pctCoincidencia),
      r.separacionMediana === null ? '—' : dur(r.separacionMediana), r.dentro60s, pct(r.firmantePropio), r.enlaces.n, r.veredicto.nivel]),
  ));
  log('');
  for (const r of res) {
    log(`• ${corta(r.candidata)} → ${r.veredicto.nivel}. ${r.veredicto.texto}`);
    if (r.firmanteExterno && r.firmantePropio < 0.5) log(`    firmante principal: ${corta(r.firmanteExterno[0])} (${r.firmanteExterno[1]} tx)`);
    if (r.enlaces.n) log(`    enlaces con la base: ${r.enlaces.n} tx (SOL recibido ${num(r.enlaces.solRecibido, 2)}, enviado ${num(r.enlaces.solEnviado, 2)}, con tokens ${r.enlaces.tokens})`);
  }
  log('\nCoinc. = % de los activos comprados por la candidata que también compró la base. Separación = mediana entre ambas compras.');
}

function cmdGrupo() {
  requerir(2, 'grupo <a.json> <b.json> [...]');
  const lista = args.map(cargar);
  const g = contabilidadGrupo(lista);
  log(titulo('Medición wallet por wallet (regla verificable aplicada a cada una)'));
  log(tabla(
    [{ titulo: 'Wallet' }, { titulo: 'Tx', der: true }, { titulo: 'Verificable', der: true }, { titulo: 'Sin costo', der: true },
      { titulo: 'Ciclos con transferencia', der: true }, { titulo: 'Acierto', der: true }],
    g.individual.map((i) => [`${corta(i.wallet)} ${i.nombre}`, i.tx, conSigno(i.verificable, 2), num(i.ingresoSinCosto, 2), i.incompletos, pct(i.acierto)]),
  ));
  log(`\nSuma wallet por wallet: ${conSigno(g.sumaIndividual, 2)} SOL  ← distorsionado por las transferencias internas`);
  log(titulo('Contabilidad de grupo (una sola entidad)'));
  log(`Activos con costo pagado ..... ${g.grupo.activos}  (operados desde más de una wallet: ${g.grupo.multiWallet})`);
  log(`Capital desplegado ........... ${num(g.grupo.desplegado, 2)} SOL · tamaño mediano ${num(g.grupo.tamanoMediano, 2)} SOL`);
  log(`RESULTADO DEL GRUPO .......... ${conSigno(g.grupo.resultado, 2)} SOL  (ROI ${pctSigno(g.grupo.roi, 1)})`);
  log(`Acierto ...................... ${pct(g.grupo.acierto)}`);
  log(`Ingreso sin costo (externo) .. ${num(g.grupo.ingresoSinCosto, 2)} SOL  (excluido)`);
  log(`Movimientos de tokens entre wallets del grupo: ${g.transferencias.internas} · con terceros: entrada ${g.transferencias.externasEntrada}, salida ${g.transferencias.externasSalida}`);
  log(titulo('Control independiente'));
  log(`Variación de SOL del grupo ... ${conSigno(g.control.variacionSol, 2)} SOL`);
  log(`Fondeos/retiros con terceros . ${conSigno(g.control.cajaExterna, 2)} SOL`);
  log(`Resultado implícito .......... ${conSigno(g.control.resultadoImplicito, 2)} SOL  (incluye comisiones e ingresos sin costo)`);
  const brecha = g.control.resultadoImplicito - (g.grupo.resultado + g.grupo.ingresoSinCosto);
  log(`Brecha frente al grupo ....... ${conSigno(brecha, 2)} SOL  ${Math.abs(brecha) < Math.max(0.5, Math.abs(g.grupo.desplegado) * 0.005) ? '→ cuadra' : '→ revisar: falta historial o hay posiciones abiertas'}`);
  log(titulo('Mejores 5 activos del grupo'));
  log(tabla(
    [{ titulo: 'Inicio' }, { titulo: 'Activo' }, { titulo: 'Pagado', der: true }, { titulo: 'Cobrado', der: true }, { titulo: 'Resultado', der: true }, { titulo: 'Wallets', der: true }],
    g.grupo.top.slice(0, 5).map((a) => [`${dia(a.t0, ZONA)} ${horaMin(a.t0, ZONA)}`, corta(a.mint), num(a.pagado, 2), num(a.cobrado, 2), conSigno(a.resultado, 2), a.wallets]),
  ));
}

function cmdReporte() {
  requerir(1, 'reporte <archivo.json> [--salida informe.html]');
  const d = cargar(args[0]);
  const salida = op.salida || `informe-${d.wallet.slice(0, 6)}.html`;
  fs.mkdirSync(path.dirname(path.resolve(salida)), { recursive: true });
  fs.writeFileSync(salida, generarReporte(d, { zona: ZONA, real: op.real !== undefined ? Number(op.real) : undefined }));
  log(`Informe escrito en ${salida}`);
}

const COMANDOS = {
  descargar: cmdDescargar, clasificar: cmdClasificar, ciclos: cmdCiclos, saldo: cmdSaldo,
  perfil: cmdPerfil, cluster: cmdCluster, grupo: cmdGrupo, reporte: cmdReporte,
};

if (!cmd || op.ayuda || op.help || !COMANDOS[cmd]) {
  log(AYUDA);
  process.exit(cmd && !COMANDOS[cmd] ? 2 : 0);
}
try {
  await COMANDOS[cmd]();
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
