import type { ProductividadPuestos, Sector } from './productividad-puestos';

/** Vista de sector: Planta junta todos. Código sin acceso a Odoo: lo usan el navegador y el Tablero central. */
export type VistaSector = 'planta' | Sector;

export interface OpcionesCalculo {
  /** Sumar las horas fichadas de los «Líder» (por defecto no). */
  conLideres?: boolean;
  /** Incluir órdenes con tiempo sospechoso en la lista de materiales (por defecto no). */
  conSospechosos?: boolean;
}

/**
 * Productividad = hs de producción ÷ hs fichadas, sumando los días ya terminados del mes (hoy no entra).
 * Es la MISMA cuenta que muestran las tarjetas de Producción > Productividad.
 */
export function calcularProductividad(data: ProductividadPuestos, vista: VistaSector, op: OpcionesCalculo = {}) {
  const en = (s: Sector) => vista === 'planta' || vista === s;
  const gente = data.personas.filter((p) => en(p.sector) && (op.conLideres || !p.lider));
  const prod = data.produccion.filter((f) => en(f.sector) && f.dia < data.hoy && (op.conSospechosos || !f.sospechoso)).reduce((s, f) => s + f.horas, 0);
  const fich = gente.reduce((s, p) => s + Object.entries(p.horas).reduce((t, [d, h]) => (d < data.hoy ? t + h : t), 0), 0);
  return { prod, fich, personas: gente.length, pct: fich > 0 ? (prod / fich) * 100 : null };
}
