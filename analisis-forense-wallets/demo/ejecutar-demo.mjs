// Demo offline: genera el dataset sintético y ejecuta todos los subcomandos de análisis.
// No necesita API key ni conexión a internet.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(RAIZ, 'bin', 'forense.mjs');
const D = (f) => `demo/datos/${f}.json`; // rutas relativas con "/" funcionan en Windows, macOS y Linux

function correr(titulo, script, args = []) {
  console.log(`\n\n████ ${titulo}`);
  console.log(`$ node ${path.relative(RAIZ, script).replace(/\\/g, '/')} ${args.join(' ')}`.trimEnd());
  const r = spawnSync(process.execPath, [script, ...args], { cwd: RAIZ, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`Falló: ${titulo}`); process.exit(r.status ?? 1); }
}

correr('0 · Generar dataset sintético', path.join(RAIZ, 'demo', 'generar-datos.mjs'));
correr('1 · Clasificar transacciones (Operador A)', CLI, ['clasificar', D('operador-a-principal'), '--detalle', '8']);
correr('2 · Ciclos y resultado verificable (Operador A)', CLI, ['ciclos', D('operador-a-principal'), '--top', '5']);
correr('3 · Reconstrucción del saldo (Operador A)', CLI, ['saldo', D('operador-a-principal')]);
correr('4 · Perfil de comportamiento (Operador A)', CLI, ['perfil', D('operador-a-principal')]);
correr('5a · Clúster: ¿la segunda wallet es del Operador A?', CLI, ['cluster', D('operador-a-principal'), D('operador-a-secundaria'), D('wallet-x')]);
correr('5b · Clúster alrededor del Grupo B', CLI, ['cluster', D('grupo-b-1'), D('grupo-b-2'), D('grupo-b-puente'), D('tercero-c'), D('wallet-x')]);
correr('6 · Contabilidad de grupo (Grupo B)', CLI, ['grupo', D('grupo-b-1'), D('grupo-b-2'), D('grupo-b-puente')]);
correr('7 · Informe HTML (Operador A)', CLI, ['reporte', D('operador-a-principal'), '--salida', 'demo/salida/informe-operador-a.html']);
console.log('\nDemo completa. Abre demo/salida/informe-operador-a.html en el navegador.');
