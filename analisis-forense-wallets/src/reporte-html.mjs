// Informe HTML autocontenido de una wallet (sin librerías externas ni llamadas de red).
import { clasificarHistorial, CLASES } from './clasificar.mjs';
import { construirCiclos, resumirCiclos } from './ciclos.mjs';
import { reconstruirSaldo, compararConReal } from './saldo.mjs';
import { tamanos, salidas, horario, ritmo } from './perfil.mjs';
import { num, conSigno, pct, pctSigno, dur, corta, dia, horaMin, etiquetaZona } from './util.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function graficoSaldo(dias) {
  if (!dias.length) return '';
  const W = 720, H = 200, P = 30;
  const vals = dias.map((d) => d.fin);
  const min = Math.min(0, ...vals), max = Math.max(...vals, 0.01);
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(1, dias.length - 1);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const pts = dias.map((d, i) => `${x(i).toFixed(1)},${y(d.fin).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo de SOL al cierre de cada día">
<line x1="${P}" y1="${y(0)}" x2="${W - P}" y2="${y(0)}" class="eje"/>
<polyline points="${pts}" class="linea"/>
${dias.map((d, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(d.fin).toFixed(1)}" r="3" class="punto"><title>${d.dia}: ${num(d.fin, 2)} SOL</title></circle>`).join('')}
<text x="${P}" y="${H - 8}" class="et">${dias[0].dia}</text>
<text x="${W - P}" y="${H - 8}" class="et" text-anchor="end">${dias[dias.length - 1].dia}</text>
<text x="${P}" y="${y(max) - 6}" class="et">${num(max, 1)} SOL</text>
</svg>`;
}

function graficoHoras(local, zona) {
  const W = 720, H = 160, P = 24, max = Math.max(...local, 1);
  const bw = (W - 2 * P) / 24;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Operaciones por hora del día">
${local.map((v, h) => {
    const alto = (v / max) * (H - 2 * P);
    return `<rect x="${(P + h * bw + 2).toFixed(1)}" y="${(H - P - alto).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${alto.toFixed(1)}" class="${v ? 'barra' : 'vacia'}"><title>${String(h).padStart(2, '0')}:00 · ${v} transacciones</title></rect>
<text x="${(P + h * bw + bw / 2).toFixed(1)}" y="${H - 8}" class="et" text-anchor="middle">${h % 3 === 0 ? String(h).padStart(2, '0') : ''}</text>`;
  }).join('')}
</svg><p class="nota">Hora ${etiquetaZona(zona)}.</p>`;
}

export function generarReporte(datos, { zona = -5, real } = {}) {
  const txs = datos.transacciones;
  const { resumen } = clasificarHistorial(txs);
  const ciclos = construirCiclos(txs);
  const r = resumirCiclos(ciclos);
  const saldo = reconstruirSaldo(txs, { zona });
  const control = compararConReal(saldo.final, real ?? datos.control?.saldoReal);
  const tam = tamanos(ciclos, saldo);
  const sal = salidas(ciclos);
  const hor = horario(txs, zona);
  const rit = ritmo(ciclos);
  const top = ciclos.filter((c) => c.conCosto && !c.abierto).sort((a, b) => b.resultado - a.resultado).slice(0, 10);
  const kpi = (v, t) => `<div class="kpi"><b>${v}</b><span>${t}</span></div>`;
  const inf = hor.inferencia;

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Informe forense ${esc(corta(datos.wallet))}</title>
<style>
:root{--fondo:#f7f7f5;--panel:#fff;--texto:#1d232a;--suave:#5b6470;--borde:#dfe2e6;--acento:#1f5fae;--pos:#1f7a4d;--neg:#b23b3b}
@media (prefers-color-scheme:dark){:root{--fondo:#14171b;--panel:#1c2026;--texto:#e7eaee;--suave:#9aa4b1;--borde:#2c323a;--acento:#6aa5ec;--pos:#5cc290;--neg:#e07a7a}}
*{box-sizing:border-box}body{margin:0;background:var(--fondo);color:var(--texto);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:880px;margin:0 auto;padding:24px 16px 48px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px}
.sub{color:var(--suave);margin:0 0 20px}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.kpi{background:var(--panel);border:1px solid var(--borde);border-radius:8px;padding:12px}.kpi b{display:block;font-size:20px}.kpi span{color:var(--suave);font-size:13px}
.panel{background:var(--panel);border:1px solid var(--borde);border-radius:8px;padding:12px;overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:6px 8px;border-bottom:1px solid var(--borde);text-align:left}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.pos{color:var(--pos)}.neg{color:var(--neg)}svg{width:100%;height:auto}.eje{stroke:var(--borde)}.linea{fill:none;stroke:var(--acento);stroke-width:2}
.punto{fill:var(--acento)}.barra{fill:var(--acento)}.vacia{fill:var(--borde)}.et{fill:var(--suave);font-size:11px}.nota{color:var(--suave);font-size:13px;margin:6px 0 0}
ul{padding-left:20px}code{font-size:13px}
</style></head><body><main>
<h1>Informe forense on-chain · ${esc(corta(datos.wallet))}</h1>
<p class="sub">${esc(datos.etiqueta || '')} · ${txs.length} transacciones · ${txs.length ? `${dia(txs[0].t, zona)} a ${dia(txs[txs.length - 1].t, zona)}` : ''} · fuente: ${esc(datos.fuente || 'sin dato')}</p>
<div class="kpis">
${kpi(`${conSigno(r.verificable, 2)} SOL`, 'resultado verificable (solo con costo pagado)')}
${kpi(pct(r.acierto), `acierto en ${r.pagados} ciclos cerrados`)}
${kpi(`${num(r.ingresoSinCosto, 2)} SOL`, 'ingreso de tokens sin costo (excluido)')}
${kpi(`${num(saldo.final, 2)} SOL`, control ? `saldo reconstruido · real ${num(control.real, 2)} (${conSigno(control.difRel * 100, 1)} %)` : 'saldo reconstruido')}
</div>
<h2>Clasificación de transacciones</h2>
<div class="panel"><table><tr><th>Clase</th><th class="n">Transacciones</th><th class="n">SOL neto</th></tr>
${CLASES.filter((c) => resumen[c].n).map((c) => `<tr><td>${c}</td><td class="n">${resumen[c].n}</td><td class="n">${conSigno(resumen[c].sol, 3)}</td></tr>`).join('')}
</table></div>
<h2>Saldo de SOL reconstruido, al cierre de cada día</h2>
<div class="panel">${graficoSaldo(saldo.dias)}</div>
<h2>Perfil de comportamiento</h2>
<div class="panel"><ul>
<li>Tamaño de la primera compra: mediana <b>${num(tam.mediana, 2)} SOL</b> (p25–p75: ${num(tam.p25, 2)}–${num(tam.p75, 2)}), máximo ${num(tam.maximo, 2)}.</li>
<li>Regla de tamaño: cada entrada equivale al <b>${pct(tam.fraccionSaldo, 1)}</b> del saldo disponible (p25–p75: ${pct(tam.fraccionP25, 1)}–${pct(tam.fraccionP75, 1)}).</li>
<li>Primera venta de las ganadoras: a <b>${num(sal.primeraMultiplo, 2)}x</b>, vende el ${pct(sal.primeraPct)} de la posición, a los ${dur(sal.primeraTras)}.</li>
<li>Pérdida mediana por perdedora: <b>${pctSigno(sal.roiPerdedor)}</b>; duración mediana ${dur(sal.duracionPerdedor)} (ganadoras: ${dur(sal.duracionGanador)}).</li>
<li>Ritmo: ${num(rit.operacionesPorDia, 1)} operaciones por día; ${rit.segundosConVarias} segundos con varias compras simultáneas.</li>
<li>Horario: ${inf ? `ventana sin actividad de ${inf.largo} h (${String(inf.ventanaUtc[0]).padStart(2, '0')}:00–${String(inf.ventanaUtc[1]).padStart(2, '0')}:59 UTC). Si es su noche, zona probable <b>${etiquetaZona(inf.zona)}</b> (${esc(inf.region)}).` : 'sin ventana de descanso clara.'}</li>
</ul></div>
<h2>Actividad por hora</h2>
<div class="panel">${graficoHoras(hor.local, zona)}</div>
<h2>Diez mejores ciclos verificables</h2>
<div class="panel"><table><tr><th>Inicio</th><th>Activo</th><th class="n">Pagado</th><th class="n">Cobrado</th><th class="n">Resultado</th><th class="n">Compras/ventas</th><th class="n">Duración</th></tr>
${top.map((c) => `<tr><td>${dia(c.inicio, zona)} ${horaMin(c.inicio, zona)}</td><td><code>${esc(corta(c.mint))}</code></td><td class="n">${num(c.solPagado, 3)}</td><td class="n">${num(c.solCobrado, 3)}</td><td class="n ${c.resultado >= 0 ? 'pos' : 'neg'}">${conSigno(c.resultado, 3)}</td><td class="n">${c.compras.length}/${c.ventas.length}</td><td class="n">${dur(c.duracion)}</td></tr>`).join('')}
</table></div>
<p class="nota">Generado por analisis-forense-wallets a partir de datos públicos de la blockchain. Direcciones acortadas. Hipótesis de zona horaria basada solo en patrones de actividad: no identifica a nadie.</p>
</main></body></html>`;
}
