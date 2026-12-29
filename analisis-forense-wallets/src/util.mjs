// Utilidades compartidas: estadística básica, formato de números y fechas, tablas de consola.

export const suma = (a) => a.reduce((s, x) => s + x, 0);

export function mediana(a) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function percentil(a, p) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
}

const formatos = new Map();
function formato(d) {
  if (!formatos.has(d)) {
    formatos.set(d, new Intl.NumberFormat('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }));
  }
  return formatos.get(d);
}

/** Número con formato colombiano (1.234,56). */
export const num = (n, d = 2) => formato(d).format(Number.isFinite(n) ? n : 0);

/** Número con signo explícito (+1,20 / −0,35). */
export const conSigno = (n, d = 2) => {
  const cero = Math.abs(n) < 0.5 * 10 ** -d; // no imprimir "−0,00"
  return (cero ? '' : n > 0 ? '+' : '−') + num(cero ? 0 : Math.abs(n), d);
};

export const pct = (n, d = 0) => `${num(n * 100, d)} %`;
export const pctSigno = (n, d = 0) => `${conSigno(n * 100, d)} %`;

/** Duración legible a partir de segundos. */
export function dur(s) {
  if (!Number.isFinite(s)) return '—';
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${num(s / 60, 1)} min`;
  if (s < 172800) return `${num(s / 3600, 1)} h`;
  return `${num(s / 86400, 1)} d`;
}

/** Dirección acortada: nunca se imprime una dirección completa en los informes. */
export const corta = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || '—');

/** Fecha local (AAAA-MM-DD) para un desfase horario respecto a UTC, en horas. */
export const dia = (t, zona) => new Date((t + zona * 3600) * 1000).toISOString().slice(0, 10);
export const horaMin = (t, zona) => new Date((t + zona * 3600) * 1000).toISOString().slice(11, 16);
export const hora = (t, zona) => new Date((t + zona * 3600) * 1000).getUTCHours();

export const etiquetaZona = (z) => `UTC${z >= 0 ? '+' : '−'}${Math.abs(z)}`;

/**
 * Imprime una tabla alineada en consola.
 * columnas: [{ titulo, ancho?, der? }]; filas: arreglos de strings.
 */
export function tabla(columnas, filas) {
  const anchos = columnas.map((c, i) => Math.max(c.titulo.length, ...filas.map((f) => String(f[i]).length)));
  const linea = (f) => f.map((v, i) => (columnas[i].der ? String(v).padStart(anchos[i]) : String(v).padEnd(anchos[i]))).join('  ');
  const out = [linea(columnas.map((c) => c.titulo)), anchos.map((a) => '─'.repeat(a)).join('  '), ...filas.map(linea)];
  return out.join('\n');
}

export const titulo = (t) => `\n${t}\n${'═'.repeat(Math.min(78, t.length))}`;

export const barra = (v, max, ancho = 30) => '█'.repeat(max > 0 ? Math.round((v / max) * ancho) : 0);
