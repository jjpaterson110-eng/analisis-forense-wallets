// Formato de datos normalizado. Todo el análisis trabaja sobre este formato, venga de Helius o del dataset sintético.
//
// {
//   "wallet": "<dirección>",
//   "etiqueta": "texto libre opcional",
//   "fuente": "helius-enhanced-transactions" | "sintetico",
//   "desde": "AAAA-MM-DD", "hasta": "AAAA-MM-DD",
//   "control": { "saldoReal": 12.34, "fuente": "..." }      // opcional: saldo observado por otra vía
//   "transacciones": [
//     { "firma": "...", "t": 1767225600, "tipo": "SWAP", "programa": "...", "error": false,
//       "firmante": "<quien paga la comisión y firma>",
//       "sol": -1.2345,                      // cambio neto de SOL de la wallet (incluye comisiones)
//       "tokens": [["<mint>", 1500000.0]],   // cambio neto de cada token para la wallet
//       "contraparte": "<dirección>" | null  // principal contraparte en transferencias sin precio
//     }
//   ]
// }
import fs from 'node:fs';
import path from 'node:path';

export function cargar(archivo) {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (e) {
    throw new Error(`No pude leer ${archivo}: ${e.message}`);
  }
  if (!j || typeof j.wallet !== 'string' || !Array.isArray(j.transacciones)) {
    throw new Error(`${archivo} no tiene el formato esperado (wallet + transacciones).`);
  }
  for (const [i, tx] of j.transacciones.entries()) {
    if (typeof tx.t !== 'number' || typeof tx.sol !== 'number' || !Array.isArray(tx.tokens)) {
      throw new Error(`${archivo}: transacción #${i} incompleta (requiere t, sol y tokens).`);
    }
  }
  j.transacciones.sort((a, b) => a.t - b.t);
  j.nombre = j.etiqueta || path.basename(archivo, '.json');
  return j;
}

export function guardar(archivo, datos) {
  fs.mkdirSync(path.dirname(path.resolve(archivo)), { recursive: true });
  const { transacciones, ...cabecera } = datos;
  const cuerpo = transacciones.map((t) => JSON.stringify(t)).join(',\n');
  const cab = JSON.stringify(cabecera, null, 2).replace(/\n}$/, '');
  fs.writeFileSync(archivo, `${cab},\n  "transacciones": [\n${cuerpo}\n]\n}\n`);
}
