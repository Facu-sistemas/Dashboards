import type { LineaCumplimiento } from '@/lib/odoo/cumplimiento-proveedores';

/** Mismo criterio que la tab Compras > Cumplimiento proveedores (sin tolerancia de días). */
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export interface ProveedorIndice {
  proveedor: string;
  lineas: number;
  /** % de líneas con 1.ª recepción el día prometido o antes (las vencidas sin entregar cuentan como no cumplidas). */
  pctPlazo: number;
  /** Promedio por línea de min(recibido neto / prometido, 1) × 100. */
  pctCantidad: number;
  /** Índice parcial: plazo 25 % y cantidad 15 % de la ponderación V3, reescalado sobre ese 40 %. */
  indice: number;
}

export const PESO_PLAZO = 0.25;
export const PESO_CANTIDAD = 0.15;

/** `hoy`: una línea que vence hoy (o después) y todavía no llegó sigue en plazo, no se evalúa (igual que la pestaña). */
export function indicePorProveedor(lineas: LineaCumplimiento[], hoy?: string): ProveedorIndice[] {
  const por = new Map<string, LineaCumplimiento[]>();
  const evaluables = hoy ? lineas.filter((l) => l.recepciones.length > 0 || l.fechaPrometida < hoy) : lineas;
  for (const l of evaluables) por.set(l.proveedor, [...(por.get(l.proveedor) ?? []), l]);
  return [...por.entries()].map(([proveedor, ls]) => {
    let aTiempo = 0;
    let sumCant = 0;
    for (const l of ls) {
      const primera = l.recepciones[0]?.fecha;
      if (primera && diasEntre(l.fechaPrometida, primera) <= 0) aTiempo++;
      sumCant += Math.min(((l.recibido - l.devuelto) / l.prometido) * 100, 100);
    }
    const pctPlazo = (aTiempo / ls.length) * 100;
    const pctCantidad = sumCant / ls.length;
    const indice = (PESO_PLAZO * pctPlazo + PESO_CANTIDAD * pctCantidad) / (PESO_PLAZO + PESO_CANTIDAD);
    return { proveedor, lineas: ls.length, pctPlazo, pctCantidad, indice };
  });
}

/** Promedio simple del índice de cada proveedor (como dice la fórmula del catálogo). */
export function indiceGeneral(provs: ProveedorIndice[]): number | null {
  return provs.length ? provs.reduce((s, p) => s + p.indice, 0) / provs.length : null;
}

/** Cortes del semáforo por proveedor (índice en %): rojo menos de 70, amarillo de 70 a menos de 80, verde de 80 para arriba. */
export const PROV_VERDE_DESDE = 80;
export const PROV_AMARILLO_DESDE = 70;

export function contarPorSemaforo(provs: ProveedorIndice[]): { rojo: number; amarillo: number; verde: number } {
  const c = { rojo: 0, amarillo: 0, verde: 0 };
  for (const p of provs) c[p.indice >= PROV_VERDE_DESDE ? 'verde' : p.indice >= PROV_AMARILLO_DESDE ? 'amarillo' : 'rojo']++;
  return c;
}
