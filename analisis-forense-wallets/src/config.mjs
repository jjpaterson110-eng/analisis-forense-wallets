// Configuración: solo variables de entorno. Nunca se escribe una clave en el código ni en los datos.
import fs from 'node:fs';
import path from 'node:path';

let cargado = false;

/** Lee un archivo .env del directorio actual (si existe) sin sobrescribir variables ya definidas. */
function cargarDotEnv() {
  if (cargado) return;
  cargado = true;
  const archivo = path.join(process.cwd(), '.env');
  if (!fs.existsSync(archivo)) return;
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || linea.trim().startsWith('#')) continue;
    const valor = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = valor;
  }
}

/** Clave de la Helius API. Solo se necesita para descargar datos; el análisis funciona sin ella. */
export function claveHelius() {
  cargarDotEnv();
  const k = (process.env.HELIUS_API_KEY || '').trim();
  if (!k || k.startsWith('tu-')) {
    throw new Error(
      'Falta HELIUS_API_KEY. Copia .env.example a .env y pon tu clave, o defínela en el entorno. ' +
        'Los subcomandos de análisis y la demo no la necesitan.'
    );
  }
  return k;
}

/** Desfase horario por defecto para mostrar fechas (horas respecto a UTC). Bogotá = −5. */
export function zonaPorDefecto() {
  cargarDotEnv();
  const z = Number(process.env.FORENSE_ZONA ?? -5);
  return Number.isFinite(z) ? z : -5;
}
