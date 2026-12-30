// Término de pago de Odoo (ficha del proveedor u OC) → cómo lo usa el plan de compras.
// «Pago anticipado»: todo al emitir la OC. «Contado»: al llegar. «45 dias», «30/60 dias», «30, 60, 90 días»: promedio de los plazos desde la llegada.

export interface TerminoPago {
  anticipado: boolean;
  /** Días desde la llegada (0 si es contado o anticipado). */
  dias: number;
}

export function leerTerminoPago(nombre: string | null | undefined): TerminoPago | null {
  const n = (nombre ?? '').trim();
  if (!n) return null;
  if (/anticip/i.test(n)) return { anticipado: true, dias: 0 };
  const nums = [...n.matchAll(/\d+/g)].map((m) => Number(m[0])).filter((x) => x > 0 && x <= 400);
  if (nums.length) return { anticipado: false, dias: Math.round(nums.reduce((a, x) => a + x, 0) / nums.length) };
  if (/contado|immediate|inmediato/i.test(n)) return { anticipado: false, dias: 0 };
  return null;
}
