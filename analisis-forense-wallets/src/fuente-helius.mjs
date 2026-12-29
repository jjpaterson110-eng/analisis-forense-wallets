// Descarga de solo lectura del historial de una wallet con la Helius Enhanced Transactions API.
// No firma, no envía transacciones y no mueve fondos: solo consulta datos públicos de la blockchain.
import { claveHelius } from './config.mjs';

const BASE = 'https://api.helius.xyz/v0';
const RPC = 'https://mainnet.helius-rpc.com/';
export const WSOL = 'So11111111111111111111111111111111111111112';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function pedir(url, opciones) {
  for (let intento = 0; intento < 6; intento++) {
    const r = await fetch(url, opciones);
    if (r.ok) return r.json();
    if (r.status === 429 || r.status >= 500) {
      await espera(1200 * (intento + 1)); // límite de tasa: reintento con espera creciente
      continue;
    }
    throw new Error(`Helius respondió HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  throw new Error('Helius mantiene el límite de tasa; intenta más tarde.');
}

async function pagina(wallet, antes) {
  const u = new URL(`${BASE}/addresses/${wallet}/transactions`);
  u.searchParams.set('api-key', claveHelius());
  u.searchParams.set('limit', '100');
  if (antes) u.searchParams.set('before', antes);
  return pedir(u);
}

/**
 * Convierte una transacción "enhanced" de Helius al formato normalizado:
 * cambio neto de SOL y de cada token PARA ESTA WALLET, quién firmó y la contraparte principal.
 * El SOL envuelto (wSOL) se suma al SOL nativo: económicamente es lo mismo.
 */
export function normalizar(tx, wallet) {
  let sol = 0;
  const tokens = new Map();
  for (const cuenta of tx.accountData || []) {
    if (cuenta.account === wallet) sol += (cuenta.nativeBalanceChange || 0) / 1e9;
    for (const t of cuenta.tokenBalanceChanges || []) {
      if (t.userAccount !== wallet) continue;
      const dec = t.rawTokenAmount?.decimals ?? 0;
      const cant = Number(t.rawTokenAmount?.tokenAmount || 0) / 10 ** dec;
      if (t.mint === WSOL) sol += cant;
      else tokens.set(t.mint, (tokens.get(t.mint) || 0) + cant);
    }
  }
  // contraparte: quien más SOL o tokens intercambió con la wallet en esta transacción
  const pesos = new Map();
  const anotar = (otra, peso) => { if (otra && otra !== wallet) pesos.set(otra, (pesos.get(otra) || 0) + peso); };
  for (const n of tx.nativeTransfers || []) {
    if (n.fromUserAccount === wallet) anotar(n.toUserAccount, n.amount / 1e9);
    if (n.toUserAccount === wallet) anotar(n.fromUserAccount, n.amount / 1e9);
  }
  for (const t of tx.tokenTransfers || []) {
    if (t.mint === WSOL) continue;
    if (t.fromUserAccount === wallet) anotar(t.toUserAccount, 1);
    if (t.toUserAccount === wallet) anotar(t.fromUserAccount, 1);
  }
  const contraparte = [...pesos].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    firma: tx.signature,
    t: tx.timestamp,
    tipo: tx.type,
    programa: tx.source,
    error: !!tx.transactionError,
    firmante: tx.feePayer ?? null,
    sol: +sol.toFixed(9),
    tokens: [...tokens].filter(([, v]) => Math.abs(v) > 1e-9),
    contraparte,
  };
}

/** Recorre el historial hacia atrás, de 100 en 100, hasta cubrir el rango pedido. */
export async function descargarHistorial(wallet, desde, hasta, { progreso = () => {} } = {}) {
  const t0 = Math.floor(new Date(`${desde}T00:00:00Z`).getTime() / 1000);
  const t1 = hasta ? Math.floor(new Date(`${hasta}T23:59:59Z`).getTime() / 1000) : Math.floor(Date.now() / 1000);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) throw new Error('Fechas inválidas: usa AAAA-MM-DD.');
  const out = [];
  let antes = null, paginas = 0;
  while (true) {
    const p = await pagina(wallet, antes);
    paginas++;
    if (!p.length) break;
    let masVieja = Infinity;
    for (const tx of p) {
      masVieja = Math.min(masVieja, tx.timestamp);
      if (tx.timestamp < t0 || tx.timestamp > t1) continue;
      const n = normalizar(tx, wallet);
      if (!n.tokens.length && Math.abs(n.sol) < 1e-7) continue; // no afecta a esta wallet
      out.push(n);
    }
    antes = p[p.length - 1].signature;
    if (masVieja < t0) break;
    if (paginas % 10 === 0) progreso(paginas, out.length);
    await espera(120);
  }
  out.sort((a, b) => a.t - b.t);
  return { wallet, fuente: 'helius-enhanced-transactions', desde, hasta: hasta || new Date().toISOString().slice(0, 10), transacciones: out };
}

/** Saldo actual de SOL (consulta de solo lectura), para validar la reconstrucción. */
export async function saldoActual(wallet) {
  const u = new URL(RPC);
  u.searchParams.set('api-key', claveHelius());
  const j = await pedir(u, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [wallet] }),
  });
  return j.result.value / 1e9;
}
