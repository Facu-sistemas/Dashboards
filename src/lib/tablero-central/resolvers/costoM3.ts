import { getCostoM3Mes } from '@/lib/odoo/logistica-costos';
import { fmtNum, fmtPesos } from './calculos-comercial';
import type { Resolver } from './tipos';

/**
 * Índice de costo por m³ (ideal ÷ real, %): el del Power BI de logística. (Costo ideal + ajustes) ÷ (costo real + fletes a clientes) de
 * las cargas del mes. 100 % = el camión costó lo que habría costado lleno y con el recorrido tipo de su zona. Detalle por carga en
 * Logística > Costos logísticos.
 */
export const costoM3: Resolver = async ({ mes }) => {
  const r = await getCostoM3Mes(mes);
  if (r.futuro) return { valor: null, detalle: 'El mes todavía no ocurrió' };
  if (r.indice === null) return { valor: null, detalle: 'No hay cargas con costo real en la planilla de cargas para el mes' };
  const aviso = r.sinTarifa.length ? ` · Sin tarifa vigente: ${r.sinTarifa.join(', ')}` : '';
  const dif = r.costoIdeal + r.ajustes - r.costoReal - r.fleteClientes;
  return {
    valor: r.indice,
    secundario: {
      etiqueta: 'Diferencia',
      texto: `$${(dif / 1_000_000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`,
      ayuda: 'Costo ideal + ajustes − costo real − fletes a clientes, de las cargas del mes. Negativo = el costo real superó al ideal.',
    },
    detalle: `Costo ideal ${fmtPesos(r.costoIdeal)} (${fmtNum(r.kmIdeal)} km ideales) + ajustes ${fmtPesos(r.ajustes)} ÷ costo real ${fmtPesos(r.costoReal)} (${fmtNum(r.km)} km) + fletes a clientes ${fmtPesos(r.fleteClientes)}, de ${r.camiones} camiones${aviso}`,
  };
};
