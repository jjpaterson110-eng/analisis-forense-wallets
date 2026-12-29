// Genera el dataset SINTÉTICO de la demo. Todas las direcciones, firmas y montos son inventados.
// Es determinista (semilla fija): siempre produce los mismos archivos y la misma salida.
//
// Escenarios que reproduce, a escala pequeña, los patrones de los casos reales del README:
//   Operador A  · wallet principal + segunda wallet que replica sus órdenes al segundo
//   Grupo B     · dos wallets y un "puente" que se transfieren tokens entre sí
//   Tercero C   · coincide mucho con el grupo B, pero sus transacciones las firma otra dirección
//   Wallet X    · no relacionada (control negativo)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardar } from '../src/datos.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'datos');

// ── aleatoriedad reproducible ──
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20260302);
const r = (a, b) => a + (b - a) * rnd();
const ri = (a, b) => Math.floor(r(a, b + 1));
const elegir = (arr) => arr[Math.floor(rnd() * arr.length)];
const r2 = (x) => Math.round(x * 100) / 100;

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const dir = (pref) => pref + Array.from({ length: 44 - pref.length }, () => B58[Math.floor(rnd() * 58)]).join('');

const T0 = Date.UTC(2026, 2, 2) / 1000; // 2 de marzo de 2026, 00:00 UTC
const DIA = 86400;
const COMISION = 0.00008;
let nFirma = 0;
const firma = () => `demo-${String(++nFirma).padStart(6, '0')}`;

const W = {
  A1: dir('DemoA1'), A2: dir('DemoA2'),
  B1: dir('DemoB1'), B2: dir('DemoB2'), B3: dir('DemoB3'),
  C1: dir('DemoC1'), X: dir('DemoX1'),
  EXCH: dir('DemoExch'), BOVA: dir('DemoBovA'), BOVB: dir('DemoBovB'),
  AIRDROP: dir('DemoAird'), EXT: dir('DemoFirm'),
};
const hist = new Map(Object.values(W).map((w) => [w, []]));
const nuevoMint = () => dir('DemoTk');

function tx(w, { t, sol, tokens = [], tipo = 'SWAP', firmante = w, contraparte = null, error = false, f = firma() }) {
  hist.get(w).push({ firma: f, t, tipo, programa: tipo === 'SWAP' ? 'DEX_SINTETICO' : 'SYSTEM_PROGRAM', error, firmante, sol: +sol.toFixed(9), tokens, contraparte });
  return f;
}

/** Transferencia de SOL entre dos wallets: aparece en el historial de ambas con la misma firma. */
function transferirSol(de, a, t, monto, firmante = de) {
  const f = firma();
  if (hist.has(de)) tx(de, { t, sol: -(monto + (firmante === de ? COMISION : 0)), tipo: 'TRANSFER', firmante, contraparte: a, f });
  if (hist.has(a)) tx(a, { t, sol: monto, tipo: 'TRANSFER', firmante, contraparte: de, f });
}

/** Transferencia de tokens sin precio entre dos wallets. */
function transferirTok(de, a, t, mint, q) {
  const f = firma();
  tx(de, { t, sol: -COMISION, tokens: [[mint, -q]], tipo: 'TRANSFER', contraparte: a, f });
  tx(a, { t, sol: 0, tokens: [[mint, q]], tipo: 'TRANSFER', firmante: de, contraparte: de, f });
}

// ── modelo de resultado de un activo ──
function desenlace(pGana) {
  if (rnd() < pGana) return { gana: true, pico: 1.3 + -Math.log(1 - rnd()) * 1.6 };
  return { gana: false, final: r(0.5, 0.97) };
}
/** Escalera de salida: primera venta del 40 % a 1,2x; el resto en tramos hacia el pico. */
function planVentas(o) {
  if (!o.gana) return [{ dt: ri(15, 300), frac: 1, mult: o.final }];
  const v = [{ dt: ri(55, 90), frac: 0.4, mult: 1.2 }];
  if (o.pico > 1.6) {
    v.push({ dt: v[0].dt + ri(60, 600), frac: 0.3, mult: (1.2 + o.pico) / 2 });
    v.push({ dt: v[1].dt + ri(120, 1800), frac: 0.3, mult: o.pico * 0.9 });
  } else v.push({ dt: v[0].dt + ri(60, 400), frac: 0.6, mult: o.pico * 0.95 });
  return v;
}

/** Ciclo completo en una wallet: compra(s) y ventas. Devuelve el flujo neto de SOL. */
function ciclo(w, { mint, t, s, plan, precio, anadir = false, firmante = w, jitter = 0 }) {
  let tok = Math.round(s / precio);
  let neto = 0;
  tx(w, { t, sol: -(s + COMISION), tokens: [[mint, tok]], firmante }); neto -= s + COMISION;
  if (anadir && plan[0].dt > 50) { // solo añade si la primera venta llega después del añadido
    const s2 = r2(s * 0.5), tok2 = Math.round(s2 / (precio * 1.05));
    tx(w, { t: t + ri(10, 45), sol: -(s2 + COMISION), tokens: [[mint, tok2]], firmante }); neto -= s2 + COMISION;
    tok += tok2;
  }
  let resto = tok;
  plan.forEach((v, i) => {
    const q = i === plan.length - 1 ? resto : Math.round(tok * v.frac);
    resto -= q;
    const cobro = q * precio * v.mult - COMISION;
    tx(w, { t: t + v.dt + (jitter ? ri(0, jitter) : 0), sol: cobro, tokens: [[mint, -q]], firmante }); neto += cobro;
  });
  return neto;
}

/** Ventas de una posición recibida por transferencia (sin compra propia). */
function vender(w, { mint, t, tok, plan, precio }) {
  let resto = tok;
  plan.forEach((v, i) => {
    const q = i === plan.length - 1 ? resto : Math.round(tok * v.frac);
    resto -= q;
    tx(w, { t: t + v.dt, sol: q * precio * v.mult - COMISION, tokens: [[mint, -q]] });
  });
}

const momento = (d, horasProhibidas) => {
  for (;;) {
    const t = T0 + d * DIA + ri(0, DIA - 1);
    if (!horasProhibidas(new Date(t * 1000).getUTCHours())) return t;
  }
};

// ═══════════════ Operador A ═══════════════
// Duerme de 15:00 a 21:59 UTC. Arriesga ~10 % del saldo por entrada. Segunda wallet desde el día 6.
{
  const inactivo = (h) => h >= 15 && h <= 21;
  const eventos = [];
  for (let d = 0; d < 14; d++) for (let k = ri(6, 9); k > 0; k--) eventos.push({ t: momento(d, inactivo), tipo: 'ciclo' });
  eventos.push({ t: T0 + 3600, tipo: 'fondeo', monto: 8 });
  eventos.push({ t: T0 + 4 * DIA + 12 * 3600, tipo: 'fondeo', monto: 5 });
  eventos.push({ t: T0 + 6 * DIA + 2 * 3600, tipo: 'abreA2' });
  eventos.push({ t: T0 + 8 * DIA + 3 * 3600, tipo: 'boveda' });
  eventos.push({ t: T0 + 12 * DIA + 3 * 3600, tipo: 'boveda' });
  for (const d of [2, 7, 11]) eventos.push({ t: T0 + d * DIA + 23 * 3600, tipo: 'airdrop' });
  for (const d of [3, 9, 13]) eventos.push({ t: T0 + d * DIA + 6 * 3600 + 17, tipo: 'fallida' });
  eventos.sort((a, b) => a.t - b.t);

  let s1 = 0, s2 = 0, a2Activa = false, propiaA2 = false;
  for (const e of eventos) {
    if (e.tipo === 'fondeo') { transferirSol(W.EXCH, W.A1, e.t, e.monto, W.EXCH); s1 += e.monto; }
    else if (e.tipo === 'abreA2') { transferirSol(W.A1, W.A2, e.t, 3); s1 -= 3; s2 += 3; a2Activa = true; }
    else if (e.tipo === 'boveda') { const m = r2(s1 * 0.4); transferirSol(W.A1, W.BOVA, e.t, m); s1 -= m; }
    else if (e.tipo === 'fallida') tx(W.A1, { t: e.t, sol: -COMISION, error: true });
    else if (e.tipo === 'airdrop') {
      const m = nuevoMint(), q = ri(1e5, 9e5);
      tx(W.A1, { t: e.t, sol: 0, tokens: [[m, q]], tipo: 'TRANSFER', firmante: W.AIRDROP, contraparte: W.AIRDROP });
      const cobro = r(0.3, 1.2);
      tx(W.A1, { t: e.t + ri(3600, 7200), sol: cobro, tokens: [[m, -q]] }); s1 += cobro;
    } else {
      if (s1 < 0.5) continue; // sin saldo todavía: no opera
      const mint = nuevoMint(), plan = planVentas(desenlace(0.34)), precio = r(1e-7, 1e-5);
      const s = Math.max(0.05, r2(s1 * 0.1 * r(0.9, 1.1)));
      s1 += ciclo(W.A1, { mint, t: e.t, s, plan, precio, anadir: rnd() < 0.2 });
      if (a2Activa && rnd() < 0.92 && s2 > 0.5) {
        const sA2 = Math.max(0.05, r2(s2 * 0.1 * r(0.9, 1.1)));
        s2 += ciclo(W.A2, { mint, t: e.t + (rnd() < 0.8 ? 0 : ri(1, 2)), s: sA2, plan, precio, jitter: 1 });
      }
      if (a2Activa && !propiaA2 && e.t > T0 + 10 * DIA) { // una sola operación propia de la segunda wallet
        propiaA2 = true;
        s2 += ciclo(W.A2, { mint: nuevoMint(), t: e.t + 900, s: r2(s2 * 0.1), plan: planVentas(desenlace(0.34)), precio: r(1e-7, 1e-5) });
      }
    }
  }
}

// ═══════════════ Grupo B + Tercero C + Wallet X ═══════════════
// Grupo B opera de 13:00 a 03:59 UTC. Tamaños fijos (2/3/5/10 SOL). Parte de las posiciones
// se mueven entre sus wallets antes de venderse, directamente o a través del puente B3.
{
  const inactivo = (h) => h >= 4 && h <= 12;
  transferirSol(W.EXCH, W.B1, T0 + 2 * 3600, 150, W.EXCH);
  transferirSol(W.B1, W.B2, T0 + 3 * 3600, 50);
  transferirSol(W.B1, W.B3, T0 + 3 * 3600 + 60, 0.05);
  transferirSol(W.EXT, W.C1, T0 + 2 * 3600, 30, W.EXT);
  transferirSol(W.EXCH, W.X, T0 + 5 * 3600, 20, W.EXCH);
  transferirSol(W.B1, W.BOVB, T0 + 10 * DIA + 14 * 3600, 60);

  const tiempos = [];
  for (let d = 0; d < 13; d++) for (let k = ri(8, 11); k > 0; k--) tiempos.push(momento(d, inactivo));
  tiempos.sort((a, b) => a - b);
  const mintsB = [];
  for (const t of tiempos) {
    const mint = nuevoMint(), plan = planVentas(desenlace(0.33)), precio = r(1e-7, 1e-5);
    const s = elegir([2, 3, 5, 5, 5, 5, 10]);
    mintsB.push({ mint, t, plan, precio });
    const p = rnd();
    if (p < 0.4) ciclo(W.B1, { mint, t, s, plan, precio });
    else if (p < 0.6) { // co-compra al mismo segundo, cada una vende lo suyo
      ciclo(W.B1, { mint, t, s, plan, precio });
      ciclo(W.B2, { mint, t, s, plan, precio, jitter: 2 });
    } else if (p < 0.75) { // co-compra; B2 consolida en B1 y B1 vende todo
      const tok1 = Math.round(s / precio), tok2 = Math.round(s / precio);
      tx(W.B1, { t, sol: -(s + COMISION), tokens: [[mint, tok1]] });
      tx(W.B2, { t, sol: -(s + COMISION), tokens: [[mint, tok2]] });
      transferirTok(W.B2, W.B1, t + ri(20, 50), mint, tok2);
      vender(W.B1, { mint, t, tok: tok1 + tok2, plan, precio });
    } else if (p < 0.95) { // B1 compra, pasa por el puente B3 y vende B2
      const tok = Math.round(s / precio), t1 = t + ri(20, 45);
      tx(W.B1, { t, sol: -(s + COMISION), tokens: [[mint, tok]] });
      transferirTok(W.B1, W.B3, t1, mint, tok);
      transferirTok(W.B3, W.B2, t1 + ri(2, 8), mint, tok);
      vender(W.B2, { mint, t, tok, plan: plan.map((v) => ({ ...v, dt: Math.max(v.dt, t1 - t + 15) })), precio });
    } else ciclo(W.B2, { mint, t, s, plan, precio });
    // el tercero C entra en muchos de los mismos activos, casi al mismo segundo, con otro firmante
    if (rnd() < 0.45) ciclo(W.C1, { mint, t: t + ri(0, 3), s: r2(r(0.5, 2)), plan, precio, firmante: W.EXT, jitter: 3 });
  }
  for (let k = 0; k < 40; k++) {
    const t = momento(ri(0, 12), inactivo);
    ciclo(W.C1, { mint: nuevoMint(), t, s: r2(r(0.5, 2)), plan: planVentas(desenlace(0.3)), precio: r(1e-7, 1e-5), firmante: W.EXT });
  }
  for (let k = 0; k < 90; k++) {
    const t = momento(ri(0, 12), () => false);
    ciclo(W.X, { mint: nuevoMint(), t, s: r2(r(0.2, 1)), plan: planVentas(desenlace(0.3)), precio: r(1e-7, 1e-5) });
  }
  for (const m of [mintsB[5], mintsB[40], mintsB[77], mintsB[110]].filter(Boolean)) {
    ciclo(W.X, { mint: m.mint, t: m.t + ri(3600, 20000), s: 0.4, plan: m.plan, precio: m.precio * 1.3 });
  }
}

// ═══════════════ escritura ═══════════════
const ARCHIVOS = [
  ['operador-a-principal', W.A1, 'Operador A · wallet principal'],
  ['operador-a-secundaria', W.A2, 'Operador A · segunda wallet'],
  ['grupo-b-1', W.B1, 'Grupo B · wallet 1'],
  ['grupo-b-2', W.B2, 'Grupo B · wallet 2'],
  ['grupo-b-puente', W.B3, 'Grupo B · puente'],
  ['tercero-c', W.C1, 'Tercero C · firmante externo'],
  ['wallet-x', W.X, 'Wallet X · no relacionada'],
];
for (const [archivo, w, etiqueta] of ARCHIVOS) {
  const txs = hist.get(w).sort((a, b) => a.t - b.t || a.firma.localeCompare(b.firma));
  const datos = {
    wallet: w, etiqueta, fuente: 'sintetico',
    desde: new Date(txs[0].t * 1000).toISOString().slice(0, 10),
    hasta: new Date(txs[txs.length - 1].t * 1000).toISOString().slice(0, 10),
  };
  if (w === W.A1) {
    // saldo "real" observado por otra vía; difiere un 0,41 % (rentas de cuentas de token no capturadas)
    const final = txs.reduce((s, t) => s + t.sol, 0);
    datos.control = { saldoReal: r2(final * (1 - 0.0041)), fuente: 'observación independiente simulada' };
  }
  guardar(path.join(DIR, `${archivo}.json`), { ...datos, transacciones: txs });
  console.log(`  ${archivo}.json  ${String(txs.length).padStart(4)} transacciones`);
}
