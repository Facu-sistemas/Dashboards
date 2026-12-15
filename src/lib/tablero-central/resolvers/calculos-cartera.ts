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

/** Meta de clientes activos del mes "YYYY-MM", de las metas por año del tablero de Odoo. null si ese mes no tiene meta cargada. */
export function metaDelMes(metas: Record<string, (number | null)[]>, mes: string): number | null {
  return metas[mes.slice(0, 4)]?.[Number(mes.slice(5, 7)) - 1] ?? null;
}

/** Cumplimiento en % entero, truncado como en la pestaña: 99,6% se muestra 99%, no 100%. */
export function cumplimiento(valor: number, meta: number): number {
  return Math.floor((valor / meta) * 100 + 1e-9);
}
