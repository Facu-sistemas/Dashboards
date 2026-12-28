import type { CargaCosto } from './logistica-costos';

/**
 * Desglose del costo logístico por zona → cliente / carga (LOG-03). Función pura, sin consultas: parte de `porCarga` y no toca el índice vigente.
 *
 * Criterio de reparto (documentado y visible en la pantalla):
 *  - Por zona y por carga todo es exacto: cada carga cuenta una sola vez, en la zona que figura en la planilla REGISTRO DE CARGAS.
 *  - Por cliente, el costo ideal y los km ideales son exactos (salen de cada línea despachada). El costo real, los km, el flete a clientes y el
 *    ajuste de la carga son de TODO el camión: no hay distancia por cliente, así que se reparten en proporción a los m³ que el cliente
 *    tiene en la carga (aproximación). Una carga compartida reparte su costo entre sus clientes y suma una sola vez.
 *  - Carga sin remitos en Odoo (sin m³): va entera a una fila "Sin remitos en Odoo" para que los totales sigan cerrando.
 *  - Un cociente con denominador cero no se calcula (null); los totales dividen sumas, nunca promedian ratios.
 */

export const SIN_REMITOS = 'Sin remitos en Odoo';

export interface Montos {
  m3: number;
  km: number;
  costoReal: number;
  costoIdeal: number;
  fleteClientes: number;
  ajuste: number;
}

export interface FilaDesglose extends Montos {
  costoRealPorM3: number | null;
  kmPorM3: number | null;
  costoIdealPorM3: number | null;
  /** (costo ideal + ajuste) ÷ (costo real + flete a clientes) × 100: la metodología vigente. */
  indice: number | null;
  /** Costo ideal − costo real: positivo = ahorro frente al ideal, negativo = sobrecosto. */
  diferencia: number;
}

export interface ZonaDesglose extends FilaDesglose {
  zona: string;
  clientes: (FilaDesglose & { cliente: string })[];
  cargas: (FilaDesglose & { id: string; fecha: string; patente: string })[];
}

const vacio = (): Montos => ({ m3: 0, km: 0, costoReal: 0, costoIdeal: 0, fleteClientes: 0, ajuste: 0 });
const sumaEn = (a: Montos, b: Montos) => {
  a.m3 += b.m3;
  a.km += b.km;
  a.costoReal += b.costoReal;
  a.costoIdeal += b.costoIdeal;
  a.fleteClientes += b.fleteClientes;
  a.ajuste += b.ajuste;
};
const cociente = (a: number, b: number) => (b > 0 ? a / b : null);

export function conRatios(m: Montos): FilaDesglose {
  return {
    ...m,
    costoRealPorM3: cociente(m.costoReal, m.m3),
    kmPorM3: cociente(m.km, m.m3),
    costoIdealPorM3: cociente(m.costoIdeal, m.m3),
    indice: m.costoReal + m.fleteClientes > 0 ? ((m.costoIdeal + m.ajuste) / (m.costoReal + m.fleteClientes)) * 100 : null,
    diferencia: m.costoIdeal - m.costoReal,
  };
}

const montosDeCarga = (c: CargaCosto): Montos => ({ m3: c.m3, km: c.km, costoReal: c.costoReal, costoIdeal: c.costoIdeal, fleteClientes: c.fleteClientes, ajuste: c.ajuste });

export function desgloseZonas(cargas: CargaCosto[]): { zonas: ZonaDesglose[]; total: FilaDesglose } {
  type AcumZona = { m: Montos; clientes: Map<string, Montos>; cargas: ZonaDesglose['cargas'] };
  const porZona = new Map<string, AcumZona>();
  const total = vacio();
  for (const c of cargas) {
    const z: AcumZona = porZona.get(c.zona || 'Sin zona') ?? { m: vacio(), clientes: new Map(), cargas: [] };
    porZona.set(c.zona || 'Sin zona', z);
    const m = montosDeCarga(c);
    sumaEn(z.m, m);
    sumaEn(total, m);
    z.cargas.push({ id: c.id, fecha: c.fecha, patente: c.patente, ...conRatios(m) });
    // Por cliente: el ideal es exacto, lo demás se reparte por m³ (toda la carga si no hay remitos).
    const reparto = c.clientes.length && c.m3 > 0 ? c.clientes : [{ cliente: SIN_REMITOS, m3: 0, kmIdeal: 0, costoIdeal: c.costoIdeal }];
    for (const cl of reparto) {
      const s = c.clientes.length && c.m3 > 0 ? cl.m3 / c.m3 : 1;
      const f = z.clientes.get(cl.cliente) ?? vacio();
      z.clientes.set(cl.cliente, f);
      sumaEn(f, { m3: cl.m3, km: c.km * s, costoReal: c.costoReal * s, costoIdeal: cl.costoIdeal, fleteClientes: c.fleteClientes * s, ajuste: c.ajuste * s });
    }
  }
  const zonas = [...porZona.entries()]
    .map(([zona, z]) => ({
      zona,
      ...conRatios(z.m),
      clientes: [...z.clientes.entries()].map(([cliente, f]) => ({ cliente, ...conRatios(f) })).sort((a, b) => b.costoReal - a.costoReal),
      cargas: z.cargas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => b.costoReal - a.costoReal);
  return { zonas, total: conRatios(total) };
}
