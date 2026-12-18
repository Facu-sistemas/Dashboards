/**
 * Las 4 gerencias del Tablero central y los planes analíticos de Odoo (las "áreas" del presupuesto) que cada una reúne.
 * Recursos Humanos, Finanzas, Gastos generales y Directorio no están acá a propósito: ya están dentro de Administración.
 */
export interface Gerencia {
  clave: string;
  nombre: string;
  areas: string[];
}

export const GERENCIAS: Gerencia[] = [
  { clave: 'COMERCIAL', nombre: 'Comercial', areas: ['COMERCIAL', 'DISEÑO'] },
  { clave: 'PRODUCCION', nombre: 'Producción', areas: ['PRODUCCION'] },
  { clave: 'LOGISTICA', nombre: 'Logística', areas: ['LOGISTICA'] },
  { clave: 'ADMINISTRACION', nombre: 'Administración', areas: ['ADMINISTRACION', 'COMPRAS'] },
];

/** Reparte las áreas en gerencias. Las que no están en el mapa quedan en `sinGerencia` para que el total no pierda plata en silencio. */
export function agruparPorGerencia<T extends { clave: string }>(areas: T[]): { gerencia: Gerencia; areas: T[] }[] & { sinGerencia?: T[] } {
  const grupos = GERENCIAS.map((gerencia) => ({ gerencia, areas: areas.filter((a) => gerencia.areas.includes(a.clave)) }));
  const sueltas = areas.filter((a) => !GERENCIAS.some((g) => g.areas.includes(a.clave)));
  return Object.assign(grupos, { sinGerencia: sueltas });
}
