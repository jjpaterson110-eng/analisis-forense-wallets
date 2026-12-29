// Pruebas sobre el dataset sintético: cada capacidad debe detectar el patrón que la demo planta.
// Ejecutar con: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargar } from '../src/datos.mjs';
import { clasificarTx, clasificarHistorial } from '../src/clasificar.mjs';
import { construirCiclos, resumirCiclos } from '../src/ciclos.mjs';
import { reconstruirSaldo } from '../src/saldo.mjs';
import { tamanos, horario } from '../src/perfil.mjs';
import { compararWallets } from '../src/cluster.mjs';
import { contabilidadGrupo } from '../src/grupo.mjs';
import { normalizar, WSOL } from '../src/fuente-helius.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [path.join(RAIZ, 'demo', 'generar-datos.mjs')], { stdio: 'ignore' });
const d = (f) => cargar(path.join(RAIZ, 'demo', 'datos', `${f}.json`));

test('normaliza una transacción enhanced de Helius (sin red)', () => {
  const w = 'WalletDePrueba1111111111111111111111111111';
  const otra = 'OtraWalletDePrueba11111111111111111111111';
  const n = normalizar({
    signature: 'firma-de-prueba', timestamp: 1767225600, type: 'SWAP', source: 'PRUEBA', feePayer: w,
    accountData: [
      { account: w, nativeBalanceChange: -5000, tokenBalanceChanges: [
        { userAccount: w, mint: WSOL, rawTokenAmount: { tokenAmount: '-1500000000', decimals: 9 } },
        { userAccount: w, mint: 'MintDePrueba', rawTokenAmount: { tokenAmount: '250000', decimals: 3 } },
      ] },
      { account: otra, nativeBalanceChange: 0, tokenBalanceChanges: [] },
    ],
    nativeTransfers: [], tokenTransfers: [{ fromUserAccount: otra, toUserAccount: w, mint: 'MintDePrueba' }],
  }, w);
  assert.equal(n.sol, -1.500005); // SOL nativo + wSOL
  assert.deepEqual(n.tokens, [['MintDePrueba', 250]]);
  assert.equal(n.firmante, w);
  assert.equal(n.contraparte, otra);
  assert.equal(clasificarTx(n).clase, 'COMPRA');
});

test('clasifica por cambios de balance', () => {
  const base = { t: 0, error: false };
  assert.equal(clasificarTx({ ...base, sol: -1, tokens: [['m', 100]] }).clase, 'COMPRA');
  assert.equal(clasificarTx({ ...base, sol: 1.2, tokens: [['m', -100]] }).clase, 'VENTA');
  assert.equal(clasificarTx({ ...base, sol: -0.00008, tokens: [['m', 100]] }).clase, 'TRANSFERENCIA_ENTRADA');
  assert.equal(clasificarTx({ ...base, sol: -0.00008, tokens: [['m', -100]] }).clase, 'TRANSFERENCIA_SALIDA');
  assert.equal(clasificarTx({ ...base, sol: 5, tokens: [] }).clase, 'FONDEO');
  assert.equal(clasificarTx({ ...base, sol: -5, tokens: [] }).clase, 'RETIRO');
  assert.equal(clasificarTx({ ...base, error: true, sol: -0.00008, tokens: [] }).clase, 'FALLIDA');
});

test('separa los tokens sin costo del resultado verificable', () => {
  const r = resumirCiclos(construirCiclos(d('operador-a-principal').transacciones));
  assert.ok(r.ingresoSinCosto > 0, 'la demo planta tres entregas gratuitas');
  assert.equal(r.sinCosto, 3);
  assert.ok(Math.abs(r.ingenuo - r.verificable - r.ingresoSinCosto) < 1e-9);
});

test('el saldo reconstruido cuadra con el control', () => {
  const a = d('operador-a-principal');
  const s = reconstruirSaldo(a.transacciones);
  assert.ok(Math.abs(s.final - a.control.saldoReal) / a.control.saldoReal < 0.01);
  assert.ok(s.minimo >= -1e-6, 'el saldo nunca debe ser negativo');
  assert.ok(Math.abs(s.final - a.transacciones.reduce((x, t) => x + t.sol, 0)) < 1e-9);
});

test('perfil: regla de tamaño ~10 % y zona horaria UTC+8', () => {
  const a = d('operador-a-principal');
  const c = construirCiclos(a.transacciones);
  const t = tamanos(c, reconstruirSaldo(a.transacciones));
  assert.ok(t.fraccionSaldo > 0.08 && t.fraccionSaldo < 0.12);
  assert.equal(horario(a.transacciones, -5).inferencia.zona, 8);
});

test('clúster: segunda wallet = mismo operador; tercero = revisar firmante', () => {
  const a2 = compararWallets(d('operador-a-principal'), d('operador-a-secundaria'));
  assert.ok(a2.pctCoincidencia >= 0.95);
  assert.equal(a2.separacionMediana, 0);
  assert.equal(a2.veredicto.nivel, 'MISMO OPERADOR');
  const b1 = d('grupo-b-1');
  assert.equal(compararWallets(b1, d('tercero-c')).veredicto.nivel, 'REVISAR FIRMANTE');
  assert.equal(compararWallets(b1, d('grupo-b-puente')).veredicto.nivel, 'PUENTE');
  assert.equal(compararWallets(b1, d('wallet-x')).veredicto.nivel, 'SIN EVIDENCIA');
});

test('grupo: la suma individual distorsiona y el grupo cuadra con el control', () => {
  const g = contabilidadGrupo(['grupo-b-1', 'grupo-b-2', 'grupo-b-puente'].map(d));
  assert.ok(g.sumaIndividual < 0 && g.grupo.resultado > 0);
  assert.ok(Math.abs(g.control.resultadoImplicito - g.grupo.resultado - g.grupo.ingresoSinCosto) < 0.01);
  const { resumen } = clasificarHistorial(d('grupo-b-puente').transacciones);
  assert.equal(resumen.COMPRA.n, 0);
});
