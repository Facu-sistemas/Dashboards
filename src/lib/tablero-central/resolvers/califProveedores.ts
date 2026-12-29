import type { Resolver } from './tipos';
import { getCumplimientoProveedores } from '@/lib/odoo/cumplimiento-proveedores';
import { contarPorSemaforo, indiceGeneral, indicePorProveedor } from './califProveedoresCalc';
import { addDaysIso, monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';

/**
 * Calificación de proveedores (%), índice PARCIAL. El índice V3 pondera calidad 30 + plazo 25 + precio 20 + cantidad 15 +
 * servicio 10. Hoy Odoo solo permite medir plazo (% de líneas de OC con 1.ª recepción en la fecha prometida) y cantidad
 * (recibido neto de devoluciones / prometido, tope 100 %): son el 40 % del índice y se reescalan a 100. Calidad, precio y
 * servicio NO están. Se calcula por proveedor y se promedia (promedio simple). Líneas de OC cuya fecha prometida cae en el
 * mes y ya venció. Solo lectura de Odoo (tab Compras > Cumplimiento proveedores).
 */
export const califProveedores: Resolver = async ({ mes }) => {
  const { start, endExclusive } = monthBounds(mes);
  if (start > getArgentinaTodayIso()) return { valor: null, detalle: 'El mes todavía no empezó.' };
  const data = await getCumplimientoProveedores(start, addDaysIso(endExclusive, -1));
  if (data.lineas.length === 0) return { valor: null, detalle: 'Sin líneas de OC con fecha prometida vencida en el mes.' };
  const provs = indicePorProveedor(data.lineas, data.hoy);
  const valor = indiceGeneral(provs);
  const bandas = contarPorSemaforo(provs);
  const n = provs.reduce((s, p) => s + p.lineas, 0);
  const pl = (provs.reduce((s, p) => s + p.pctPlazo * p.lineas, 0) / n).toFixed(1);
  const ca = (provs.reduce((s, p) => s + p.pctCantidad * p.lineas, 0) / n).toFixed(1);
  return {
    valor,
    secundario: {
      etiqueta: 'Proveedores',
      texto: `${bandas.rojo} / ${bandas.amarillo} / ${bandas.verde}`,
      semaforos: bandas,
      ayuda: 'Cantidad de proveedores según su índice del mes: rojo menos de 70%, amarillo de 70% a 79%, verde 80% o más.',
    },
    detalle:
      `${provs.length} proveedores (${bandas.rojo} en rojo, menos de 70%; ${bandas.amarillo} en amarillo, 70 a 79%; ${bandas.verde} en verde, 80% o más), ${n} líneas de OC: ${pl}% a tiempo y ${ca}% de la cantidad. Índice parcial: solo plazo (25) y cantidad (15) ` +
      `reescalados sobre 40; faltan calidad, precio y servicio.`,
  };
};
