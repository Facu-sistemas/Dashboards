/** Cálculos puros de los indicadores que salen de Comercial > Salud de la Cartera (con test). */

/** Fecha de corte de un mes "YYYY-MM": su último día, o `hoy` si el mes todavía no terminó (igual que el mes en curso de la pestaña). */
export function corteDelMes(mes: string, hoy: string): string {
  const y = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  const fin = `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  return fin > hoy ? hoy : fin;
}

/** Primer día en que el historial de pedidos permite distinguir dormido de perdido: la 1ª compra del dataset + el umbral de dormido. */
export function inicioConHistorial(minDate: string, umbralDormido: number): string {
  return new Date(Date.parse(`${minDate}T00:00:00Z`) + umbralDormido * 86_400_000).toISOString().slice(0, 10);
}

/** Meta de clientes activos de la pestaña: promedio de los cierres de los meses anteriores, +10%. null si todavía no hay meses anteriores. */
export function metaClientesActivos(cierresAnteriores: number[]): { baseline: number; meta: number } | null {
  if (cierresAnteriores.length === 0) return null;
  const baseline = cierresAnteriores.reduce((a, b) => a + b, 0) / cierresAnteriores.length;
  return { baseline, meta: Math.round(baseline * 1.1) };
}
