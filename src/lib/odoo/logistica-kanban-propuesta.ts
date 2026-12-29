import { searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { addDaysIso } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { getKanbanData } from './kanban';
import { getCoberturaKanban } from './logistica-kanban-cobertura';
import { CUPO_KANBAN } from './kanban-capacidad';
import { cobertura, filasExclusivos, type ClaseExclusividad, type ProductoClasificado } from '@/lib/kanban-cobertura';
import { calcularNiveles, leadDeReposicion, serieDiaria, type ReglaLead } from '@/lib/kanban-niveles';
import { cantidadSugerida, proponerKanban, type CandidatoKanban, type ResultadoPropuesta, type SugeridoFabricar } from '@/lib/kanban-propuesta';
import parametros from '@/data/kanban-parametros.json';

/**
 * Propuesta dinámica de SKU Kanban y cantidad sugerida a fabricar. Solo lectura: propone, no ejecuta ni toca el MTO ni la ficha de Odoo.
 * Universo = productos de Colchones con demanda o ya Kanban hoy. Los niveles se calculan igual para todos (percentil 95 de la demanda
 * pedida de 90 días, L supuesto): son PROPUESTOS y esperan la aprobación de Planificación. Siempre a la fecha de hoy.
 */

const ARG_UTC_OFFSET_H = 3;
const VENTANA = parametros.ventanaDias;
const TTL_MS = 5 * 60_000;
const sinCodigo = (n: string) => n.replace(/^\[[^\]]*\]\s*/, '').trim();

export interface PropuestaKanbanData extends ResultadoPropuesta {
  /** Escenario que además considera exclusivos. Los campos `filas` y `resumen` de arriba son el escenario "solo propios". */
  ampliado: ResultadoPropuesta;
  /** Kanban de hoy, con el mismo denominador total que los dos escenarios. */
  actual: { nSku: number; sumaMaximos: number; demandaCubierta: number; demandaTotal: number; coberturaTotalPct: number | null };
  corte: string;
  generado: string;
  parametros: { ventanaDias: number; percentil: number; leadDefectoDias: number; leadPorModelo: ReglaLead[]; objetivoCoberturaPct: number; cupo: number; semanasMinExclusivo: number };
  /** Cantidad sugerida a fabricar de cada producto Kanban actual (por id). */
  sugeridos: Record<number, SugeridoFabricar>;
  /** Clasificación de exclusividad de cada producto Kanban actual (por id), para las restricciones. */
  exclusivos: ProductoClasificado[];
}

async function calcular(): Promise<PropuestaKanbanData> {
  const hoy = getArgentinaTodayIso();
  const [cob, kd] = await Promise.all([getCoberturaKanban(hoy), getKanbanData()]);
  const claseDe = new Map<number, ProductoClasificado>(cob.productos.map((p) => [p.id, p]));
  const kanbanPor = new Map(kd.productos.map((p) => [p.id, p]));
  const noKanban = cob.productos.filter((p) => !p.kanban && !kanbanPor.has(p.id) && p.demanda90 > 0);

  // Serie diaria de pedidos de todos los candidatos: niveles de los que no son Kanban (los Kanban ya la traen de kanban.ts) y regularidad de todos.
  const ids = [...noKanban, ...kd.productos].map((p) => p.id);
  const limite = addDaysIso(hoy, -(VENTANA - 1));
  const lineas = await searchReadPorLotes<{ id: number; product_id: [number, string]; product_uom_qty: number; order_id: [number, string] } & Record<string, unknown>>(
    { model: 'sale.order.line', domain: [['order_id.state', 'in', ['sale', 'done']], ['order_id.date_order', '>=', `${limite} 0${ARG_UTC_OFFSET_H}:00:00`]], fields: ['product_id', 'product_uom_qty', 'order_id'] },
    'product_id',
    ids,
    800
  );
  const fechas = new Map<number, string>();
  const arDia = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - ARG_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);
  for (const o of await searchReadPorLotes<{ id: number; date_order: string } & Record<string, unknown>>({ model: 'sale.order', fields: ['date_order'] }, 'id', [...new Set(lineas.map((l) => l.order_id[0]))], 800)) fechas.set(o.id, arDia(o.date_order));
  const porDia = new Map<number, Map<string, number>>();
  for (const l of lineas) {
    const d = fechas.get(l.order_id[0]);
    if (!d || d < limite || d > hoy) continue;
    const m = porDia.get(l.product_id[0]) ?? new Map<string, number>();
    m.set(d, (m.get(d) ?? 0) + (Number(l.product_uom_qty) || 0));
    porDia.set(l.product_id[0], m);
  }
  const stocks = await searchReadPorLotes<{ id: number; qty_available: number; outgoing_qty: number } & Record<string, unknown>>({ model: 'product.product', fields: ['qty_available', 'outgoing_qty'], context: { active_test: false } }, 'id', ids, 400);
  const stockDe = new Map(stocks.map((s) => [s.id, s]));
  const reglas = parametros.leadPorModelo as ReglaLead[];

  const decisiones = parametros.mantenerPorDecision.map((d) => ({ re: new RegExp(d.patron, 'i'), motivo: d.motivo }));
  const extras = (id: number, nombre: string, c: ProductoClasificado | undefined) => {
    const dias = [...(porDia.get(id) ?? new Map<string, number>())].filter(([, u]) => u > 0).map(([iso]) => iso);
    // 90 días = 13 semanas contadas hacia atrás desde hoy.
    const semanas = new Set(dias.map((iso) => Math.floor((Date.parse(hoy) - Date.parse(iso)) / (7 * 86_400_000))));
    return { concentracion: c?.concentracion ?? null, diasConDemanda: dias.length, semanasConDemanda: semanas.size, decision: decisiones.find((d) => d.re.test(nombre))?.motivo ?? null };
  };
  const candidatos: CandidatoKanban[] = [];
  for (const p of kd.productos) {
    const c = claseDe.get(p.id);
    candidatos.push({
      id: p.id,
      nombre: p.nombre,
      categoria: p.categoria.replace(/^All\s*\/\s*/i, '').trim(),
      kanban: true,
      clase: c?.clase ?? 'pendiente',
      demanda90: p.demanda90,
      nClientes12m: c?.nClientes12m ?? 0,
      clientePrincipal: c?.clientePrincipal ?? null,
      stock: p.stock,
      posicion: p.pronostico,
      leadDias: p.leadTotal,
      leadOrigen: p.leadOrigen,
      niveles: { conNivel: p.estado !== 'Sin nivel', demandaMedia: p.demandaDiaria, seguridad: p.stockSeguridad, puntoPedido: p.puntoPedido, maximo: p.nivelMaximo },
      ...extras(p.id, p.nombre, c),
    });
  }
  for (const p of noKanban) {
    const lead = leadDeReposicion(p.nombre, reglas, parametros.leadDefectoDias);
    const s = stockDe.get(p.id);
    candidatos.push({
      id: p.id,
      nombre: sinCodigo(p.nombre),
      categoria: p.categoria,
      kanban: false,
      clase: p.clase,
      demanda90: p.demanda90,
      nClientes12m: p.nClientes12m,
      clientePrincipal: p.clientePrincipal,
      stock: s?.qty_available ?? 0,
      posicion: (s?.qty_available ?? 0) - (s?.outgoing_qty ?? 0),
      leadDias: lead.dias,
      leadOrigen: lead.origen,
      niveles: calcularNiveles(serieDiaria(porDia.get(p.id) ?? new Map(), hoy, VENTANA, (iso, n) => addDaysIso(iso, -n)), lead.dias, parametros.percentil),
      ...extras(p.id, p.nombre, p),
    });
  }

  // Mismo denominador que la tarjeta "Cobertura 90 d": toda la demanda de Colchones.
  const demandaTotal = cobertura(cob.productos).denTotal;
  const opts = { cupo: CUPO_KANBAN, objetivoCoberturaPct: parametros.coberturaElegibleObjetivo, demandaTotal, semanasMinExclusivo: parametros.semanasMinExclusivo };
  const res = proponerKanban(candidatos, { ...opts, escenario: 'propios' });
  const ampliado = proponerKanban(candidatos, { ...opts, escenario: 'ampliado' });
  const hoyKanban = candidatos.filter((c) => c.kanban);
  const cubiertaHoy = hoyKanban.reduce((a, c) => a + c.demanda90, 0);
  const sugeridos: Record<number, SugeridoFabricar> = {};
  for (const p of kd.productos) sugeridos[p.id] = cantidadSugerida({ estado: p.estado, posicion: p.pronostico, maximo: p.nivelMaximo, clase: (claseDe.get(p.id)?.clase ?? null) as ClaseExclusividad | null });
  return {
    ...res,
    ampliado,
    actual: {
      nSku: hoyKanban.length,
      sumaMaximos: hoyKanban.reduce((a, c) => a + (c.niveles.conNivel ? c.niveles.maximo : 0), 0),
      demandaCubierta: cubiertaHoy,
      demandaTotal,
      coberturaTotalPct: demandaTotal > 0 ? (cubiertaHoy / demandaTotal) * 100 : null,
    },
    corte: hoy,
    generado: new Date().toISOString(),
    parametros: { ventanaDias: VENTANA, percentil: parametros.percentil, leadDefectoDias: parametros.leadDefectoDias, leadPorModelo: reglas, objetivoCoberturaPct: parametros.coberturaElegibleObjetivo, cupo: CUPO_KANBAN, semanasMinExclusivo: parametros.semanasMinExclusivo },
    sugeridos,
    exclusivos: filasExclusivos(cob.productos),
  };
}

export const getPropuestaKanban = () => withTtlCache('logistica-kanban-propuesta-v2', TTL_MS, calcular);
