/**
 * Plazo pactado con el cliente, leído del NOMBRE del término de pago de la factura.
 *
 * En Odoo la definición contable de los términos no es confiable como plazo: "30 Days" y "15 Days" están definidos a
 * 20 días, y los de varias cuotas ("30, 60, 90, 120, 150 y 180 días") tienen una sola cuota a 20 días. El plazo que de
 * verdad se pactó está en el nombre, y así lo toma también el proyecto de Anto (promedio de los números del nombre).
 */

/** Cuotas (en días desde la factura) que dice el nombre del término: "30, 60 y 90 días" → [30, 60, 90]; "Immediate Payment" → [0]. Null si no se puede leer. */
export function cuotasDelTermino(nombre: string | null | undefined): number[] | null {
  const s = String(nombre ?? '').trim();
  if (!s) return null;
  const nums = [...s.matchAll(/\d+/g)].map((m) => Number(m[0])).filter((n) => n > 0 && n <= 720);
  if (nums.length) return nums;
  return /immediate|inmediat|contado|anticipad/i.test(s) ? [0] : null;
}

/** Plazo promedio de las cuotas del término, en días (null si el nombre no dice plazo). */
export function plazoDelTermino(nombre: string | null | undefined): number | null {
  const c = cuotasDelTermino(nombre);
  return c ? c.reduce((a, b) => a + b, 0) / c.length : null;
}

/** Nombre del término para mostrar: sin "(copia)" ni espacios de más. */
export const nombreTermino = (nombre: string) =>
  nombre
    .replace(/\s*\(copia\)/gi, '')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
