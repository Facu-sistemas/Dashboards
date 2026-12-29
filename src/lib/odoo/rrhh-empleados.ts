import type { OdooDomainLeaf } from './types';

/** Frontera Living S.A. Los de la empresa "Presupuesto" son viajantes externos (Bermúdez, Orpianesi…) y no cuentan. */
export const COMPANIA_FL = 1;

/**
 * Activos en Odoo que ya no son empleados: siguen trabajando tercerizados y no se archivan porque los usan las rutinas de cobranzas y
 * comisiones. Por id de `hr.employee`.
 */
export const TERCERIZADOS: ReadonlyMap<number, string> = new Map([
  [1336, 'Miranda Mario'], // viajante, jubilado el 19/04/2024 (RRHH, 29/12/2026)
]);

/** Empleados de Frontera Living, activos y archivados. */
export const EMPLEADOS_FL: OdooDomainLeaf[] = [
  ['company_id', '=', COMPANIA_FL],
  ['id', 'not in', [...TERCERIZADOS.keys()]],
];

/** A quiénes muestra todo RRHH: los externos y los tercerizados no aparecen en ninguna pestaña (RRHH, 29/12/2026). */
export const EMPLEADOS_ACTIVOS_FL: OdooDomainLeaf[] = [['active', '=', true], ...EMPLEADOS_FL];
