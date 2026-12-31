// "Plan de ventas → compras de MP" (Compras). Lleva con datos en vivo el motor de la planilla Presupuesto_MP_Escenarios:
//   · el plan (producción y ventas consensuadas) sale de la hoja del año del tablero Equipo de gestión de Odoo;
//   · stock, costo, proveedor y OC en camino, de las mismas lecturas que Compras > Descargas (materia prima y reventa);
//   · el consumo histórico, de los movimientos de las órdenes de fabricación (y de las salidas a clientes en reventa);
//   · lo que Compras carga a mano por insumo (método, driver, origen, múltiplos…) está en src/data/plan-compras-politica.json;
//   · la política (lead time, seguridad, ABC) y las excepciones por insumo se editan en la web (Supabase, ver plan-compras-politica.ts);
//   · el lead time, la cantidad mínima y el múltiplo se leen también de Odoo (proveedor y regla de reabastecimiento); cada insumo dice de dónde salió cada dato.
// Solo lectura (search_read / read_group). Las cuentas están en plan-compras-motor.ts (función pura, validada contra la planilla).
import { readGroup, searchRead, searchReadAll } from './client';
import { leerPreciosEditados } from '@/lib/supabase/plan-compras-precios';
import { getFronteraCompany } from './reference';
import { withTtlCache } from '@/lib/cache';
import { getArgentinaTodayIso } from './oee';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getBaseInsumos, type InsumoBase } from './base-insumos';
import { ocsPendientes } from './aviso-quiebre-vivo';
import { deudaDesdeExcel, DEUDA_EXCEL_FECHA, type DeudaInsumo } from '../deuda-proveedores-excel';
import { indexar, plano } from './presupuesto-mp-vivo';
import {
  CONSUMO_COLCHONES_CATEG_IDS,
  CONSUMO_LIVING_CATEG_IDS,
  consumoPorProducto,
  consumoPorProductoYMes,
  produccionHistorica,
  sugerirLinea,
} from './presupuesto-proyectado';
import { leerEquivalencias } from '@/lib/supabase/presupuesto-mp-equivalencias';
import { lastMonthKeys, monthBounds } from '@/lib/date';
import { getOcPendientes, type OcPendienteLinea } from './rotacion-gasto-detalle';
import { abastecimientoDe, calcularMotor, type EntradaInsumo, type PagoOcEnCamino, type ParametrosMotor, type PoliticaInsumo, type ProveedorPago } from '@/lib/plan-compras-motor';
import { POLITICA, type Clase, type CompraTipo, type Estado, type FilaInsumo, type Fuente, type OcIgnoradaLinea, type OcImportacion, type OcPendienteInsumo, type Origen, type ParametrosPolitica, type PrecioCompra, type ProveedorOdoo, type PlanComprasMp, type PlanMes } from '@/lib/plan-compras-mp-tipos';
import { leerPolitica, type PoliticaGuardada } from '@/lib/supabase/plan-compras-politica';
import { leerReglasOdoo } from './reglas-reabastecimiento';
import { esUnidadDiscreta, minMaxParaOdoo } from '@/lib/minmax-odoo';
import { getCumplimientoProveedores } from './cumplimiento-proveedores';
import { addDaysIso } from '@/lib/date';
import type { LeadTimeReal } from '@/lib/plan-compras-mp-tipos';
import politicaJson from '@/data/plan-compras-politica.json';
import ocIgnoradasJson from '@/data/plan-compras-oc-ignoradas.json';
import { leerTerminoPago } from '@/lib/termino-pago';
import { claveProveedor, leerCondicionesOc, type CondicionOc } from './condicion-oc';

export type { Clase, Estado, FilaInsumo, Origen, PlanComprasMp, PlanMes } from '@/lib/plan-compras-mp-tipos';

export const CACHE_PREFIX_PLAN_COMPRAS = 'plan-compras-mp';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CATEGORIA_REVENTA = 11;
/** Empresas de Odoo: Frontera Living factura (parte en más); Presupuesto es la parte en menos (sin factura). */
const EMPRESA_FL = 1;
const EMPRESA_PRESUPUESTO = 2;
/** Meses mostrados: el mes en curso y los 12 siguientes (en la planilla, dic 26 a dic 27). El motor usa uno más (ene del año siguiente). */
const MESES_HORIZONTE = 13;
const MESES_MOTOR = 14;
const SEMANAS_POR_MES = 52 / 12;

const MESES_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const etiquetaMes = (k: string) => `${MESES_ES[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;

interface PoliticaArchivo {
  parametros: { pocket: number[]; eps: number[]; pctSommier: number; metrosTelaLiving: number };
  proveedores: (ProveedorPago & { n: string; o: string; ant?: string })[];
  condiciones: [string, number][];
  pago: ParametrosMotor['pago'];
  insumos: PoliticaInsumo[];
}
const POL = politicaJson as unknown as PoliticaArchivo;

function mesesDelHorizonte(hoy: string, n: number): string[] {
  const y = Number(hoy.slice(0, 4));
  const m = Number(hoy.slice(5, 7)) - 1;
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m + i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

function origenDe(paises: string[]): Origen {
  const p = paises.join('|').toLowerCase();
  if (/china/.test(p)) return 'China';
  if (/brasil|brazil/.test(p)) return 'Brasil';
  return 'Local';
}

/** Salidas a clientes por producto y mes (reventa): el "consumo" de un insumo que no se fabrica. */
async function ventasReventaPorMes(companyId: number, start: string, endExclusive: string): Promise<Map<number, Map<string, number>>> {
  const groups = (await readGroup({
    model: 'stock.move',
    domain: [
      ['state', '=', 'done'],
      ['company_id', '=', companyId],
      ['location_dest_id.usage', '=', 'customer'],
      ['product_id.categ_id', 'child_of', CATEGORIA_REVENTA],
      ['date', '>=', start],
      ['date', '<', endExclusive],
    ] as never,
    fields: ['product_qty'],
    groupBy: ['product_id', 'date:month'],
    lazy: false,
  })) as unknown as { product_id: [number, string] | false; product_qty: number; __range?: Record<string, { from: string | false }> }[];
  const map = new Map<number, Map<string, number>>();
  for (const g of groups) {
    const from = g.__range?.['date:month']?.from;
    if (!g.product_id || !from) continue;
    const m = map.get(g.product_id[0]) ?? new Map<string, number>();
    m.set(from.slice(0, 7), (m.get(from.slice(0, 7)) ?? 0) + g.product_qty);
    map.set(g.product_id[0], m);
  }
  return map;
}

async function cargarPlan(meses: string[], hoy: string, avisos: string[]): Promise<{ plan: PlanMes[]; diasQuedan: number }> {
  const anios = [...new Set(meses.map((m) => Number(m.slice(0, 4))))];
  const objetivos = new Map<number, Awaited<ReturnType<typeof getObjetivosGerencia>> | null>();
  const dias = new Map<number, Awaited<ReturnType<typeof getDiasHabiles>> | null>();
  for (const a of [...new Set([...anios, anios[0]! - 1])]) {
    objetivos.set(a, await getObjetivosGerencia(a).catch((e) => { if (anios.includes(a)) avisos.push(`No se pudo leer la hoja ${a} de Equipo de gestión: ${e instanceof Error ? e.message : e}`); return null; }));
    if (anios.includes(a)) dias.set(a, await getDiasHabiles(a).catch(() => null));
  }
  // Un año futuro cuya producción es igual a la del año anterior es la hoja duplicada sin cargar: el plan nuevo todavía no está en Odoo.
  for (const a of anios) {
    const o = objetivos.get(a);
    const ant = objetivos.get(a - 1);
    if (!o || !ant || a <= Number(hoy.slice(0, 4))) continue;
    const igual = (x: number[], y: number[]) => x.every((v, i) => Math.abs(v - (y[i] ?? 0)) <= 2);
    if (igual(o.produccion.colchones, ant.produccion.colchones) && igual(o.produccion.sillones, ant.produccion.sillones)) {
      avisos.push(`La hoja ${a} de Equipo de gestión tiene la misma producción que la ${a - 1}: parece la hoja duplicada, con el plan ${a} todavía sin cargar. Cuando Comercial lo cargue en Odoo, este tab lo toma solo.`);
    }
  }
  const mesHoy = hoy.slice(0, 7);
  const plan = meses.map((mes) => {
    const a = Number(mes.slice(0, 4));
    const i = Number(mes.slice(5, 7)) - 1;
    const o = objetivos.get(a);
    const d = dias.get(a);
    let factor = 1;
    if (mes === mesHoy && d) {
      const total = d.diasTotal[i] || 1;
      factor = Math.max(total - (d.diasTranscurridos[i] ?? 0), 0) / total;
    }
    const conPlan = !!o && (o.produccion.colchones[i] ?? 0) + (o.produccion.sillones[i] ?? 0) > 0;
    return {
      mes,
      etiqueta: etiquetaMes(mes),
      factor,
      produccionColchones: o?.produccion.colchones[i] ?? 0,
      produccionSillones: o?.produccion.sillones[i] ?? 0,
      ventasColchones: o?.ventas.colchones[i] ?? 0,
      conPlan,
    };
  });
  // Días que quedan del mes en curso (la planilla los toma de la fecha de corte).
  const finMes = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).getUTCDate();
  return { plan, diasQuedan: finMes - Number(hoy.slice(8, 10)) };
}

/** Drivers del consumo por mes (hoja ABC, sección «Drivers»): el plan de cada mes llevado a la unidad en que se mide cada insumo.
 *  Pocket, EPS, % de sommier y metros de tela living salen de la política (editable en la web; arranca con los valores de la planilla). */
function armarDrivers(plan: PlanMes[], P: ParametrosPolitica): Record<string, number[]> {
  const f = (m: number) => plan[m]!.factor;
  const por = (fn: (p: PlanMes, m: number) => number) => plan.map((p, m) => fn(p, m));
  return {
    'Prod Colchones': por((p, m) => p.produccionColchones * f(m)),
    'Prod Sillones': por((p, m) => p.produccionSillones * f(m)),
    'Prod Total': por((p, m) => (p.produccionColchones + p.produccionSillones) * f(m)),
    Sommier: por((p, m) => p.ventasColchones * P.pctSommier * f(m)),
    'Pocket x18': por((_, m) => P.pocketPorMes * f(m)),
    EPS: por((_, m) => P.epsPorSemana * SEMANAS_POR_MES * f(m)),
    'Tela Living': por((p, m) => p.produccionSillones * P.metrosTelaPorSillon * f(m)),
    Mes: por((_, m) => f(m)),
    'Sin proyección': por(() => 0),
  };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** En Odoo la moneda de la empresa figura como «ARG»; lo único en dólares es USD. */
const esUsd = (moneda: string) => moneda.trim().toUpperCase() === 'USD';
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const fmt = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('es-AR') : (Math.round(x * 100) / 100).toLocaleString('es-AR'));
const ESTADOS_EXPORTABLES = ['Bajo', 'En rango', 'Exceso'];
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const percentil = (v: number[], p: number) => { const o = [...v].sort((x, y) => x - y); return o[Math.min(o.length - 1, Math.ceil(p * o.length) - 1)] ?? 0; };

/** Plazo real por producto (nombre en pantalla): días desde la confirmación de la OC hasta el primer remito, por línea de OC recibida. */
async function plazosReales(hoy: string, avisos: string[]): Promise<{ desde: string; porNombre: Map<string, { proveedor: string; dias: number }[]> }> {
  const desde = addDaysIso(hoy, -365);
  const porNombre = new Map<string, { proveedor: string; dias: number }[]>();
  try {
    const c = await getCumplimientoProveedores(desde);
    for (const l of c.lineas) {
      const primera = l.recepciones.map((r) => r.fecha).sort()[0];
      if (!primera || !l.fechaPedido) continue;
      const d = diasEntre(l.fechaPedido, primera);
      if (d < 0 || d > 400) continue;
      const k = l.producto.trim();
      const arr = porNombre.get(k) ?? [];
      arr.push({ proveedor: l.proveedor.trim().toLowerCase(), dias: d });
      porNombre.set(k, arr);
    }
  } catch (e) {
    avisos.push(`No se pudo medir el plazo real de entrega (recepciones de OC): ${e instanceof Error ? e.message : e}`);
  }
  return { desde, porNombre };
}

/** Plan editado a mano (escenario): reemplaza producción y ventas de cada mes del horizonte. No se guarda en Odoo. */
export interface PlanEditado {
  produccionColchones: number[];
  produccionSillones: number[];
  ventasColchones: number[];
}

/** Lecturas de Odoo que no dependen del plan: se guardan unos minutos para que recalcular un escenario no vuelva a leer todo. Los avisos se guardan con el dato. */
async function conCache<T>(clave: string, avisos: string[], fn: (av: string[]) => Promise<T>): Promise<T> {
  const r = await withTtlCache(`${CACHE_PREFIX_PLAN_COMPRAS}:datos:${clave}`, CACHE_TTL_MS, async () => {
    const av: string[] = [];
    return { v: await fn(av), av };
  });
  avisos.push(...r.av);
  return r.v;
}

async function calcular(editado?: PlanEditado): Promise<PlanComprasMp> {
  const avisos: string[] = [];
  const hoy = getArgentinaTodayIso();
  const mesesMotor = mesesDelHorizonte(hoy, MESES_MOTOR);
  const { companyId } = await getFronteraCompany();

  const politica: PoliticaGuardada = await leerPolitica().catch(() => ({ tablaDisponible: false, parametros: POLITICA, editada: false, actualizadoPor: null, actualizadoEn: null, excepciones: [] }));
  if (!politica.tablaDisponible) avisos.push('Falta crear las tablas de la política en Supabase (docs/plan-compras-politica.sql): se usa la política de arranque y no se puede editar.');
  const P = politica.parametros;
  const excDe = new Map(politica.excepciones.map((x) => [x.productId, x]));

  const hoyD = new Date(`${hoy}T00:00:00Z`);
  const mesAnterior = new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth() - 1, 1));
  const historiaMeses = lastMonthKeys(P.mesesHistoria, mesAnterior);
  const desde = monthBounds(historiaMeses[0]!).start;
  const hastaExcl = monthBounds(historiaMeses[historiaMeses.length - 1]!).endExclusive;

  const rango = `${hoy}:${desde}:${hastaExcl}`;
  const [{ plan: planOdoo, diasQuedan }, base, consMes, consColch, consLiving, prod, ventasRev, eq] = await Promise.all([
    conCache(`plan:${rango}`, avisos, (av) => cargarPlan(mesesMotor.slice(0, MESES_HORIZONTE), hoy, av)),
    getBaseInsumos('todo'),
    conCache(`consumo-mes:${rango}`, avisos, () => consumoPorProductoYMes(companyId, desde, hastaExcl)),
    conCache(`consumo-colch:${rango}`, avisos, () => consumoPorProducto(companyId, desde, hastaExcl, CONSUMO_COLCHONES_CATEG_IDS)),
    conCache(`consumo-living:${rango}`, avisos, () => consumoPorProducto(companyId, desde, hastaExcl, CONSUMO_LIVING_CATEG_IDS)),
    conCache(`prod-hist2:${rango}`, avisos, () => produccionHistorica(companyId, desde, hastaExcl)),
    conCache(`ventas-rev:${rango}`, avisos, () => ventasReventaPorMes(companyId, desde, hastaExcl)),
    leerEquivalencias().catch(() => ({ disponible: false, mapa: new Map<string, number>() })),
  ]);
  // Escenario: el plan editado a mano reemplaza al de Odoo mes a mes (lo que no viene, queda como en Odoo).
  const planBase: PlanMes[] = editado
    ? planOdoo.map((m, i) => {
        const pc = editado.produccionColchones[i] ?? m.produccionColchones;
        const ps = editado.produccionSillones[i] ?? m.produccionSillones;
        const vc = editado.ventasColchones[i] ?? m.ventasColchones;
        return { ...m, produccionColchones: pc, produccionSillones: ps, ventasColchones: vc, conPlan: pc + ps > 0 };
      })
    : planOdoo;
  if (editado) avisos.push('Escenario: estos números usan el plan de producción editado a mano en esta pantalla, no el de Equipo de gestión en Odoo.');
  const sinPlan = planBase.filter((p) => !p.conPlan).map((p) => p.etiqueta);
  if (sinPlan.length) avisos.push(`Sin plan cargado en Odoo para: ${sinPlan.join(', ')}. Esos meses no suman consumo.`);
  // Mes 14 (ene del año siguiente): repite el último, como la planilla.
  const ultimo = planBase[planBase.length - 1]!;
  const plan14: PlanMes[] = [...planBase, { ...ultimo, mes: mesesMotor[MESES_MOTOR - 1]!, etiqueta: etiquetaMes(mesesMotor[MESES_MOTOR - 1]!), factor: 1 }];

  // Cruce de la política (por nombre o por la equivalencia confirmada por Compras) con los productos de Odoo.
  const porId = new Map(base.insumos.map((i) => [i.productId, i]));
  const porNombre = indexar(base.insumos);
  const buscar = (sku: string): InsumoBase | undefined => {
    const e = eq.mapa.get(sku);
    if (e !== undefined) return e > 0 ? porId.get(e) : undefined;
    const i = porNombre(sku);
    if (i) return i;
    // Mismo nombre en varios productos (ej. uno archivado con stock y su copia activa): si hay uno solo activo, es ese.
    const activos = base.insumos.filter((x) => x.activo && plano(x.nombre) === plano(sku));
    return activos.length === 1 ? activos[0] : undefined;
  };
  const politicaDe = new Map<number, PoliticaInsumo>();
  const sinCruce: PlanComprasMp['sinCruce'] = [];
  for (const p of POL.insumos) {
    const i = buscar(p.n);
    if (!i) {
      // Por qué no cruzó: o no hay ningún producto con ese nombre, o hay varios y no se puede saber cuál es.
      const iguales = eq.mapa.has(p.n) ? [] : base.insumos.filter((x) => plano(x.nombre) === plano(p.n)).map((x) => x.productId);
      sinCruce.push({ nombre: p.n.trim(), categoria: p.c ?? '', origen: p.o ?? '', metodo: p.m ?? '', repetidoEnOdoo: iguales.length > 1 ? iguales : [] });
      continue;
    }
    // Copia: el cálculo le pisa campos (lote, mínimo, lead time de la excepción u Odoo) y no tiene que tocar la copia de la planilla que queda en memoria.
    if (!politicaDe.has(i.productId)) politicaDe.set(i.productId, { ...p });
  }

  const ids = base.insumos.map((i) => i.productId);
  const idsClave = `${ids.length}:${ids.reduce((x, y) => (x * 31 + y) % 1_000_000_007, 7)}`;
  const [ocs, reglas, plazos, ocLineasTodas] = await Promise.all([conCache(`ocs:${idsClave}`, avisos, () => ocsPendientes(ids)), leerReglasOdoo(ids).catch((e) => { avisos.push(`No se pudieron leer las reglas de reabastecimiento de Odoo: ${e instanceof Error ? e.message : e}`); return new Map(); }), conCache(`plazos:${hoy}`, avisos, (av) => plazosReales(hoy, av)), getOcPendientes(undefined, 'todo').catch((e) => { avisos.push(`No se pudo leer el detalle de las OC (plazos de pago): ${e instanceof Error ? e.message : e}`); return []; })]);

  // OC vencidas que Compras pidió ignorar (Excel «OC Vencidas»): se saca toda línea de esas OC con fecha prevista ya pasada.
  // No cuentan como «por llegar» ni para el pago ni el precio; lo que tienen en remito abierto se descuenta del entrante de Odoo.
  const listaIgnorar = new Set(ocIgnoradasJson.ocs.map((o) => o.oc.trim()));
  const costoIgn = new Map(base.insumos.map((i) => [i.productId, i.costo]));
  const ocLineas: OcPendienteLinea[] = [];
  const lineasIgnoradas: OcIgnoradaLinea[] = [];
  const ignoradoEnRemito = new Map<number, number>();
  for (const l of ocLineasTodas) {
    const vencida = !l.fechaPrevista || l.fechaPrevista < hoy;
    if (!(listaIgnorar.has(l.orden.trim()) && vencida && l.pendiente > 0)) { ocLineas.push(l); continue; }
    lineasIgnoradas.push({ orden: l.orden, proveedor: l.proveedor, insumo: l.nombrePantalla, fechaPrevista: l.fechaPrevista, pendiente: l.pendiente, valor: l.pendiente * (costoIgn.get(l.productId) ?? 0), remito: l.remitoAbierto });
    if (l.remitoAbierto) ignoradoEnRemito.set(l.productId, (ignoradoEnRemito.get(l.productId) ?? 0) + l.pendiente);
  }
  lineasIgnoradas.sort((a, b) => a.orden.localeCompare(b.orden) || a.insumo.localeCompare(b.insumo, 'es'));
  const conSaldo = new Set(lineasIgnoradas.map((l) => l.orden.trim()));
  const sinSaldo = [...listaIgnorar].filter((o) => !conSaldo.has(o));

  // Condición «sobre la OC» de la ficha del proveedor en Odoo (importadores: un % al emitir la OC y el resto antes de la llegada). Manda sobre el término de pago.
  const condOcDe = await leerCondicionesOc().catch((e: unknown) => {
    avisos.push(`No se pudo leer «Pago sobre la OC» de los proveedores en Odoo: ${e instanceof Error ? e.message : e}. Se usa el término de pago.`);
    return new Map<string, CondicionOc>();
  });
  // Pago de lo que ya está en camino (Datos AC, AD, AE): qué parte está pagada (anticipo), a cuántos días se paga y qué parte lleva IVA.
  const tablaProv = new Map(POL.proveedores.map((p) => [p.n.trim(), p]));
  const diasCondicion = new Map(POL.condiciones.map(([c, d]) => [c.trim(), d]));
  const primeroDelMes = `${hoy.slice(0, 7)}-01`;
  const acumOc = new Map<number, { enCamino: number; pagadas: number; porDias: number; conIva: number }>();
  const ocImportacion: OcImportacion[] = [];
  const costoDe = new Map(base.insumos.map((i) => [i.productId, i.costo]));
  // Para el presupuesto, cada OC se paga con la condición de la ficha de su proveedor (se resuelve más abajo, cuando se leen los términos de las dos empresas).
  const lineasOcPresu: { productId: number; aPagar: number; proveedor: string; diasOc: number; sobreOc: boolean; fecha: string }[] = [];
  for (const l of ocLineas) {
    if (l.pendiente <= 0) continue;
    if (!(l.recepcionProgramada || l.fechaPrevista >= primeroDelMes)) continue;
    const prov = tablaProv.get(l.proveedor.trim());
    // Las OC con pago anticipado ya no se dan por pagadas: se pagan en el mes en que llegan (pedido de Compras, 30/12/2026).
    // Las demás, a los días de su término de pago desde la llegada.
    // Con condición sobre la OC: el % de la OC ya se pagó al emitirla; el resto, los días antes de la llegada.
    const cOc = condOcDe.get(claveProveedor(l.proveedor));
    const tOc = leerTerminoPago(l.condicionPago);
    const fracPagada = cOc ? cOc.pctOc / 100 : 0;
    const dias = cOc ? -cOc.diasAntesLlegada : tOc?.anticipado ? 0 : (diasCondicion.get(l.condicionPago.trim()) ?? tOc?.dias ?? 30);
    const esMas = (prov?.t ?? (l.moneda === 'USD' ? 'Importación' : '+')) === '+';
    const a = acumOc.get(l.productId) ?? { enCamino: 0, pagadas: 0, porDias: 0, conIva: 0 };
    const aPagar = l.pendiente * (1 - fracPagada);
    a.enCamino += l.pendiente;
    a.pagadas += l.pendiente * fracPagada;
    a.porDias += aPagar * dias;
    a.conIva += esMas ? aPagar : 0;
    acumOc.set(l.productId, a);
    lineasOcPresu.push({ productId: l.productId, aPagar, proveedor: l.proveedor, diasOc: dias, sobreOc: !!cOc, fecha: l.fechaPrevista });
    if ((prov?.t ?? '') === 'Importación' && l.fechaPrevista) {
      ocImportacion.push({ orden: l.orden, proveedor: l.proveedor, insumo: l.nombrePantalla, llegada: l.fechaPrevista, pendiente: l.pendiente, valor: l.pendiente * (costoDe.get(l.productId) ?? 0), condicion: l.condicionPago });
    }
  }
  ocImportacion.sort((a, b) => a.llegada.localeCompare(b.llegada));

  // Precios de compra: tipo de cambio de Odoo, precios editados en la web y precio real de las OC en camino.
  // % en menos (sin factura) de cada proveedor: campo «Porcentaje» de la ficha del proveedor en Odoo (pestaña Ventas y compras).
  const pctMenosProv = await searchReadAll<{ id: number; name: string; x_studio_porcentaje_1: number }>({ model: 'res.partner', domain: [['x_studio_porcentaje_1', '!=', 0]], fields: ['name', 'x_studio_porcentaje_1'], context: { active_test: false } })
    .then((r) => r.filter((p) => typeof p.name === 'string').map((p) => [p.name.trim().toLowerCase(), p.x_studio_porcentaje_1, p.name] as [string, number, string]))
    .catch((e: unknown) => { avisos.push(`No se pudo leer el % en menos de los proveedores (campo Porcentaje de Odoo): ${e instanceof Error ? e.message : e}. Todo se cuenta en más.`); return [] as [string, number, string][]; });
  const pctMenosDe = new Map(pctMenosProv.map(([k, v, n]) => [k, { pct: Math.min(1, Math.max(0, v / 100)), valor: v, nombre: n }]));
  const pctDeInsumo: { pct: number; detalle: string }[] = [];
  // Término de pago de cada proveedor en Odoo (ficha del proveedor, pestaña Ventas y compras): manda sobre la hoja Proveedores de la planilla.
  // (El término es un campo por compañía: en Odoo no se puede buscar «distinto de vacío», se busca por la lista de términos.)
  // El término es distinto en cada empresa: el de Frontera Living (id 1) es la condición de la parte en más; el de Presupuesto (id 2), la de la parte en menos.
  const leerTerminos = (empresa: number) => searchReadAll<{ id: number; name: string }>({ model: 'account.payment.term', domain: [], fields: ['name'], context: { active_test: false } })
    .then((ts) => searchReadAll<{ id: number; name: string; property_supplier_payment_term_id: [number, string] | false }>({ model: 'res.partner', domain: [['property_supplier_payment_term_id', 'in', ts.map((t) => t.id)]], fields: ['name', 'property_supplier_payment_term_id'], context: { active_test: false, allowed_company_ids: [empresa] } }))
    .then((r) => new Map(r.filter((p) => p.property_supplier_payment_term_id && typeof p.name === 'string' && p.name.trim()).map((p) => [p.name.trim().toLowerCase(), { termino: (p.property_supplier_payment_term_id as [number, string])[1], nombre: p.name }])));
  const [terminoProv, terminoProvMenos] = await Promise.all([
    leerTerminos(EMPRESA_FL).catch((e: unknown) => { avisos.push(`No se pudo leer el término de pago de los proveedores en Odoo: ${e instanceof Error ? e.message : e}. Se usa la condición cargada por Compras para cada proveedor.`); return new Map<string, { termino: string; nombre: string }>(); }),
    leerTerminos(EMPRESA_PRESUPUESTO).catch((e: unknown) => { avisos.push(`No se pudo leer el término de pago de los proveedores en la empresa Presupuesto de Odoo: ${e instanceof Error ? e.message : e}. La parte en menos usa el mismo término que la de más.`); return new Map<string, { termino: string; nombre: string }>(); }),
  ]);
  const condicionMenosDeInsumo: string[] = [];
  const condicionDeInsumo: string[] = [];
  const [tipoCambioUsd, preciosEd] = await Promise.all([
    conCache(`usd:${hoy}`, avisos, async (av) => {
      const r = await searchRead<{ id: number; inverse_rate: number }>({ model: 'res.currency', domain: [['name', '=', 'USD']], fields: ['inverse_rate'], limit: 1 }).catch(() => []);
      const tc = Number(r[0]?.inverse_rate) || 0;
      if (!tc) av.push('No se pudo leer el tipo de cambio del dólar en Odoo: los precios en USD no se pueden pasar a pesos y se usa el costo.');
      return tc;
    }),
    leerPreciosEditados().catch(() => ({ disponible: false, precios: [] })),
  ]);
  if (!preciosEd.disponible) avisos.push('Falta crear la tabla de precios editados en Supabase (docs/plan-compras-precios.sql): se usan los precios de Odoo y no se pueden editar.');
  const edDe = new Map(preciosEd.precios.map((x) => [`${x.productId}:${x.rol}`, x]));
  const aArs = (precio: number, moneda: string) => (esUsd(moneda) ? precio * tipoCambioUsd : precio);
  const acumPrecioOc = new Map<number, { u: number; pesos: number }>();
  const acumPrecioOcMes = new Map<number, { u: number; pesos: number }[]>();
  for (const l of ocLineas) {
    if (l.pendiente <= 0 || !(l.precioUnitario > 0)) continue;
    if (esUsd(l.moneda) && !tipoCambioUsd) continue;
    const porUnidad = l.precioUnitario / (l.factorUnidad > 0 ? l.factorUnidad : 1);
    const a = acumPrecioOc.get(l.productId) ?? { u: 0, pesos: 0 };
    a.u += l.pendiente;
    a.pesos += l.pendiente * aArs(porUnidad, l.moneda);
    acumPrecioOc.set(l.productId, a);
    const idx = l.fechaPrevista && l.fechaPrevista >= hoy ? mesesMotor.slice(0, 4).indexOf(l.fechaPrevista.slice(0, 7)) : -1;
    const porMes = acumPrecioOcMes.get(l.productId) ?? [0, 1, 2, 3].map(() => ({ u: 0, pesos: 0 }));
    const b = porMes[idx >= 0 ? idx : 1]!;
    b.u += l.pendiente;
    b.pesos += l.pendiente * aArs(porUnidad, l.moneda);
    acumPrecioOcMes.set(l.productId, porMes);
  }

  // Lista de OC pendientes por insumo, para el detalle (todas las que tienen saldo, también las vencidas).
  const ocListaPor = new Map<number, OcPendienteInsumo[]>();
  for (const l of ocLineas) {
    if (l.pendiente <= 0) continue;
    const arr = ocListaPor.get(l.productId) ?? [];
    arr.push({ orden: l.orden, proveedor: l.proveedor, pctMenos: pctMenosDe.get(l.proveedor.trim().toLowerCase())?.pct ?? 0, pendiente: l.pendiente, pedida: l.pedida, llegada: l.fechaPrevista, remito: l.remitoAbierto, remitoFecha: l.recepcionProgramada });
    ocListaPor.set(l.productId, arr);
  }
  for (const arr of ocListaPor.values()) arr.sort((a, b) => (a.llegada || '9').localeCompare(b.llegada || '9'));
  // Días de la condición de la ficha del proveedor en una empresa (anticipado → al llegar, como las OC ya emitidas). undefined si no tiene.
  const diasFicha = (mapa: Map<string, { termino: string; nombre: string }>, proveedor: string): number | undefined => {
    const hit = mapa.get(proveedor.trim().toLowerCase());
    const t = hit ? leerTerminoPago(hit.termino) : null;
    return t ? (t.anticipado ? 0 : t.dias) : undefined;
  };
  const acumOcPresu = new Map<number, { aPagar: number; porDias: number; porDiasMenos: number }>();
  // Por mes de llegada (mismos 4 meses que «OC por llegar»): los días de la ficha de los proveedores de las OC de ese mes,
  // ponderados por lo que cada OC aporta a la parte (en más: lo que no va en menos; en menos: el % en menos de su proveedor).
  const mesOc = (fecha: string) => (fecha && fecha >= hoy ? ([0, 2, 3].find((m) => fecha.slice(0, 7) === mesesMotor[m]) ?? 1) : 1);
  const acumOcPresuMes = new Map<number, { wMas: number[]; dMas: number[]; wMenos: number[]; dMenos: number[] }>();
  for (const l of lineasOcPresu) {
    const mas = l.sobreOc ? l.diasOc : (diasFicha(terminoProv, l.proveedor) ?? l.diasOc);
    const menos = l.sobreOc ? l.diasOc : (diasFicha(terminoProvMenos, l.proveedor) ?? mas);
    const a = acumOcPresu.get(l.productId) ?? { aPagar: 0, porDias: 0, porDiasMenos: 0 };
    a.aPagar += l.aPagar; a.porDias += l.aPagar * mas; a.porDiasMenos += l.aPagar * menos;
    acumOcPresu.set(l.productId, a);
    const pct = pctMenosDe.get(l.proveedor.trim().toLowerCase())?.pct ?? 0;
    const m = mesOc(l.fecha);
    const am = acumOcPresuMes.get(l.productId) ?? { wMas: [0, 0, 0, 0], dMas: [0, 0, 0, 0], wMenos: [0, 0, 0, 0], dMenos: [0, 0, 0, 0] };
    am.wMas[m]! += l.aPagar * (1 - pct); am.dMas[m]! += l.aPagar * (1 - pct) * mas;
    am.wMenos[m]! += l.aPagar * pct; am.dMenos[m]! += l.aPagar * pct * menos;
    acumOcPresuMes.set(l.productId, am);
  }
  const ocPagoDe = (productId: number): PagoOcEnCamino => {
    const a = acumOc.get(productId);
    if (!a) return { pagada: 0, dias: 0, iva: 0 };
    const aPagar = a.enCamino - a.pagadas;
    const ap = acumOcPresu.get(productId);
    const diasPresu = ap && ap.aPagar > 0 ? ap.porDias / ap.aPagar : undefined;
    const diasPresuMenos = ap && ap.aPagar > 0 ? ap.porDiasMenos / ap.aPagar : undefined;
    const am = acumOcPresuMes.get(productId);
    const diasPresuMes = am ? am.wMas.map((w, m) => (w > 0 ? am.dMas[m]! / w : undefined)) : undefined;
    const diasPresuMenosMes = am ? am.wMenos.map((w, m) => (w > 0 ? am.dMenos[m]! / w : undefined)) : undefined;
    return { pagada: a.enCamino > 0 ? a.pagadas / a.enCamino : 0, dias: aPagar > 0 ? a.porDias / aPagar : 0, iva: aPagar > 0 ? a.conIva / aPagar : 0, diasPresu, diasPresuMenos, diasPresuMes, diasPresuMenosMes };
  };

  // Buckets de OC por llegar (Datos L, M, N, O): lo que vence en el mes en curso, en el +1, +2 y +3; lo vencido o más lejano cae en el 2.º mes.
  const bucketOc = (i: InsumoBase): [number, number, number, number] => {
    const lineas = (ocs.get(i.productId) ?? []).filter((o) => !(listaIgnorar.has(o.orden.trim()) && (!o.fecha || o.fecha < hoy)));
    const enMes = (m: number) => lineas.filter((o) => o.fecha && o.fecha >= hoy && o.fecha.slice(0, 7) === mesesMotor[m]).reduce((s, o) => s + o.u, 0);
    // Entrante de Odoo menos lo que está en remitos abiertos de OC vencidas ignoradas.
    const AT = Math.max(0, i.entrante - (ignoradoEnRemito.get(i.productId) ?? 0));
    const [AU, AV, AW, AX] = [enMes(0), enMes(1), enMes(2), enMes(3)];
    const L = Math.min(AT, AU);
    const N = Math.min(AT - L - Math.min(AT - L, AV), AW);
    const O = Math.min(AT - L - Math.min(AT - L, AV) - N, AX);
    const M = AT - L - N - O;
    return [Math.max(0, L), Math.max(0, M), Math.max(0, N), Math.max(0, O)];
  };

  // Parte en menos de las OC ya emitidas (pedido de Compras 31/12): cada OC con el % de SU proveedor (campo «Porcentaje» de la ficha en Odoo),
  // no con el del proveedor principal del insumo. Por mes de llegada, ponderado por unidades si llegan OC de varios proveedores; redondeado para arriba.
  const provDeOrden = new Map(ocLineasTodas.map((l) => [l.orden.trim(), l.proveedor]));
  const pctDeOrden = (orden: string): number => {
    const p = provDeOrden.get(orden.trim());
    return (p ? pctMenosDe.get(p.trim().toLowerCase())?.pct : undefined) ?? 0;
  };
  const ocLleganMenosDe = (i: InsumoBase, buckets: number[], pctInsumo: number): number[] => {
    const lineas = (ocs.get(i.productId) ?? []).filter((o) => !(listaIgnorar.has(o.orden.trim()) && (!o.fecha || o.fecha < hoy)));
    const mesDe = (o: { fecha?: string | null }) => (o.fecha && o.fecha >= hoy ? ([0, 2, 3].find((m) => o.fecha!.slice(0, 7) === mesesMotor[m]) ?? 1) : 1);
    const ponderado = (ls: typeof lineas): number | undefined => {
      const tu = ls.reduce((s, o) => s + o.u, 0);
      return tu > 0 ? ls.reduce((s, o) => s + o.u * pctDeOrden(o.orden), 0) / tu : undefined;
    };
    const general = ponderado(lineas) ?? pctInsumo;
    return buckets.map((b, m) => {
      const w = ponderado(lineas.filter((o) => mesDe(o) === m)) ?? general;
      return w <= 0 ? 0 : w >= 1 ? b : Math.min(b, Math.ceil(b * w - 1e-9));
    });
  };

  const consumoDe = (productId: number, esReventa: boolean, meses: string[]): number => {
    const porMes = esReventa ? ventasRev.get(productId) : consMes.get(productId);
    return meses.reduce((s, m) => s + (porMes?.get(m) ?? 0), 0);
  };

  // Insumos nuevos: menos de 3 meses con movimiento en la historia y la primera entrada de stock (de un proveedor) hace menos de 2 meses,
  // o nunca entró. Se marcan «Nuevo» solos: sin clase ABC y sin el coeficiente de la planilla.
  const minMesesHist = Math.min(3, historiaMeses.length);
  const pocosMeses = base.insumos.filter((i) => historiaMeses.filter((m) => consumoDe(i.productId, /reventa/i.test(i.categoria), [m]) > 0).length < minMesesHist).map((i) => i.productId);
  const limiteNuevo = addDaysIso(hoy, -60);
  const primeraEntrada = await conCache(`primera-entrada:${hoy}:${pocosMeses.length}`, avisos, async (av) => {
    const m = new Map<number, string>();
    if (!pocosMeses.length) return [...m];
    try {
      const movs = await searchReadAll<{ id: number; product_id: [number, string] | false; date: string }>({ model: 'stock.move', domain: [['product_id', 'in', pocosMeses], ['state', '=', 'done'], ['location_id.usage', '=', 'supplier']], fields: ['product_id', 'date'] });
      for (const mv of movs) {
        if (!mv.product_id) continue;
        const d = mv.date.slice(0, 10);
        const prev = m.get(mv.product_id[0]);
        if (!prev || d < prev) m.set(mv.product_id[0], d);
      }
    } catch (e) {
      av.push(`No se pudo leer la primera entrada de stock de los insumos sin historia: ${e instanceof Error ? e.message : e}. No se marcan como nuevos.`);
      return null;
    }
    return [...m];
  }).then((r) => (r ? new Map(r) : null));
  // Nuevo = primera entrada de un proveedor hace menos de 2 meses, o nunca entró, no tiene stock y nunca se movió.
  // (Uno viejo con poco movimiento, o que entró por ajuste, no es nuevo: su coeficiente se calcula con Odoo.)
  const esNuevoDe = (productId: number, mesesConConsumo: number, stock: number): { nuevo: boolean; desde: string | null } => {
    if (!primeraEntrada || !pocosMeses.includes(productId) || mesesConConsumo >= minMesesHist) return { nuevo: false, desde: null };
    const d = primeraEntrada.get(productId) ?? null;
    return { nuevo: d !== null ? d >= limiteNuevo : stock <= 0 && mesesConConsumo === 0, desde: d };
  };
  const nuevoInfo: { nuevo: boolean; desde: string | null; mesesConConsumo: number }[] = [];

  const entradas: EntradaInsumo[] = [];
  const insumos: InsumoBase[] = [];
  const enPolitica: boolean[] = [];
  /** De dónde salió cada dato que se resolvió antes del motor (lead time, múltiplo, mínimo, coeficiente manual). */
  const precios: { p: PrecioCompra; r: PrecioCompra | null; lista: ProveedorOdoo[]; oc: number; ocMes: number[] }[] = [];
  const previas: { leadTime: Fuente; multiplo: Fuente; minimoCompra: Fuente; mu: number; mi: number; cmPlanilla: number }[] = [];
  for (const i of base.insumos) {
    const esReventa = /reventa/i.test(i.categoria);
    let pol = politicaDe.get(i.productId);
    const nueva = !pol;
    if (!pol) {
      // Insumo de Odoo que la planilla no tiene: entra como «Nuevo», con el origen del proveedor y la línea deducida de las órdenes que lo consumen.
      const linea = sugerirLinea(consColch.get(i.productId) ?? 0, consLiving.get(i.productId) ?? 0);
      pol = { n: i.nombre, c: i.categoria.split(' / ').pop() ?? '', o: origenDe(i.proveedores.map((p) => p.pais)), h: 'Sí', m: 'Nuevo', d: esReventa ? 'Mes' : linea === 'colchones' ? 'Prod Colchones' : linea === 'living' ? 'Prod Sillones' : 'Prod Total' };
    }
    // El código anterior suma su historial (lo mismo que hace la planilla con «Código anterior»).
    let hist = consumoDe(i.productId, esReventa, historiaMeses);
    const histMeses = historiaMeses.map((m) => consumoDe(i.productId, esReventa, [m]));
    if (pol.ant) for (const a of pol.ant.split(' | ')) { const p = buscar(a.trim()); if (p && p.productId !== i.productId) { hist += consumoDe(p.productId, esReventa, historiaMeses); historiaMeses.forEach((m, j) => { histMeses[j]! += consumoDe(p.productId, esReventa, [m]); }); } }
    const nombreProv = pol.p ?? i.proveedores[0]?.nombre ?? '';
    // Datos por insumo: excepción de la web > Odoo > planilla > política. Se copia la fila para no tocar la planilla en memoria.
    pol = { ...pol };
    const exc = excDe.get(i.productId);
    const provOdoo = i.proveedores.find((p) => p.nombre.trim().toLowerCase() === nombreProv.trim().toLowerCase()) ?? i.proveedores[0];
    const regla = reglas.get(i.productId);
    const abastBase = abastecimientoDe(pol);
    const motivoExc = exc ? ` Motivo: «${exc.motivo}» (${exc.actualizadoPor ?? ''}).` : '';

    const ltRefs = `Odoo: ${provOdoo ? `${fmt(provOdoo.delay)} días («Plazo de entrega» del proveedor ${provOdoo.nombre})` : 'sin proveedor cargado'} · Cargado por Compras: ${num(pol.lt) > 0 ? `${fmt(pol.lt!)} días` : 'sin dato propio'} · Política ${abastBase}: ${fmt(P.leadTimeDias[abastBase])} días.`;
    let leadTime: Fuente;
    // Orden (pedido de Compras 31/12/2026): excepción > «Plazo de entrega» del proveedor en Odoo (si es > 0) > lead time propio de la planilla > política por origen.
    if (exc?.leadTimeDias != null) { pol.lt = exc.leadTimeDias; leadTime = { de: 'Excepción', detalle: `${fmt(exc.leadTimeDias)} días, cargados como excepción.${motivoExc} ${ltRefs}` }; }
    else if (provOdoo && provOdoo.delay > 0) { pol.lt = provOdoo.delay; leadTime = { de: 'Odoo', detalle: `${fmt(provOdoo.delay)} días: «Plazo de entrega» de ${provOdoo.nombre} en la ficha del producto (pestaña Compra). ${ltRefs}` }; }
    else if (num(pol.lt) > 0) leadTime = { de: 'Calculado', detalle: `${fmt(pol.lt!)} días: Odoo no tiene plazo de entrega para ${provOdoo?.nombre ?? 'el proveedor'}; se usa el lead time propio del insumo cargado por Compras. ${ltRefs}` };
    else { pol.lt = undefined; leadTime = { de: 'Política', detalle: `${fmt(P.leadTimeDias[abastBase])} días: lead time de la política para ${abastBase} (Odoo no tiene plazo de entrega > 0 ni el insumo un lead time propio). ${ltRefs}` }; }

    const muRefs = `Odoo: ${regla ? `múltiplo ${fmt(regla.multiplo)} en la regla de reabastecimiento` : 'sin regla de reabastecimiento'} · Cargado por Compras: ${num(pol.mu) > 0 ? fmt(pol.mu!) : 'sin múltiplo'}.`;
    let multiplo: Fuente;
    if (exc?.multiplo != null) { pol.mu = exc.multiplo; multiplo = { de: 'Excepción', detalle: `De a ${fmt(exc.multiplo)}, cargado como excepción.${motivoExc} ${muRefs}` }; }
    else if (regla && regla.multiplo > 1) { pol.mu = regla.multiplo; multiplo = { de: 'Odoo', detalle: `De a ${fmt(regla.multiplo)}: «Múltiplo de cantidad» de la regla de reabastecimiento en Odoo. ${muRefs}` }; }
    else if (num(pol.mu) > 0) multiplo = { de: 'Calculado', detalle: `De a ${fmt(pol.mu!)}: múltiplo cargado por Compras para el insumo (en Odoo la regla tiene múltiplo 1; al mandar el mín/máx a Odoo se manda también este múltiplo). ${muRefs}` };
    else multiplo = { de: 'Política', detalle: `Sin múltiplo: se compra lo justo. ${muRefs}` };

    // El mínimo por compra ya no se toma de la planilla (pedido del 31/12/2026): la excepción de la web o la «Cantidad mínima» del proveedor en Odoo.
    const miPlanilla = num(pol.mi);
    const miRefs = `Odoo: ${provOdoo ? `cantidad mínima ${fmt(provOdoo.minQty)} en el proveedor ${provOdoo.nombre}` : 'sin proveedor'}${miPlanilla > 0 ? ` · Antes se usaba ${fmt(miPlanilla)} cargado a mano (ya no se usa).` : '.'}`;
    let minimoCompra: Fuente;
    if (exc?.minimoCompra != null) { pol.mi = exc.minimoCompra; minimoCompra = { de: 'Excepción', detalle: `Mínimo ${fmt(exc.minimoCompra)} por compra, cargado como excepción.${motivoExc} ${miRefs}` }; }
    else if (provOdoo && provOdoo.minQty > 1) { pol.mi = provOdoo.minQty; minimoCompra = { de: 'Odoo', detalle: `Mínimo ${fmt(provOdoo.minQty)} por compra: «Cantidad mínima» del proveedor ${provOdoo.nombre} en Odoo. ${miRefs}` }; }
    else { pol.mi = undefined; minimoCompra = { de: 'Política', detalle: `Sin mínimo por compra: ni excepción ni «Cantidad mínima» mayor que 1 en el proveedor en Odoo (ficha del producto › Compra). ${miRefs}` }; }

    // El coeficiente ya no se toma de la planilla (pedido del 30/12/2026): lo calcula el motor con el consumo real de Odoo.
    // Un insumo nuevo, sin historia suficiente, se marca «Nuevo»: con driver «Mes» usa el promedio de los meses que sí tuvo movimiento.
    const mesesConConsumo = histMeses.filter((v) => v > 0).length;
    const nv = esNuevoDe(i.productId, mesesConConsumo, i.disponible);
    const metodoFijo = ['Discontinuado', 'Consignado', 'Continuidad', 'Agotar stock'].includes(pol.m ?? '');
    const esNuevo = nv.nuevo && !metodoFijo;
    nuevoInfo.push({ nuevo: esNuevo, desde: nv.desde, mesesConConsumo });
    if (esNuevo) pol.m = 'Nuevo';
    pol.cm = esNuevo && (pol.d ?? '') === 'Mes' && mesesConConsumo > 0 ? hist / mesesConConsumo : undefined;
    const cmPlanilla = 0;
    if (exc?.coeficiente != null) pol.cm = exc.coeficiente;
    if (exc?.seguridadSemanas != null) pol.sg = exc.seguridadSemanas;
    if (exc?.claseFija) pol.cf = exc.claseFija;
    previas.push({ leadTime, multiplo, minimoCompra, mu: num(pol.mu), mi: num(pol.mi), cmPlanilla });
    const costoBase = pol.ca && pol.ca > 0 ? pol.ca : i.costo;
    // Precio: el costo del producto en Odoo (el de la planilla si lo tiene). Se puede editar en la web, en pesos o en dólares
    // (los dólares se pasan a pesos con el dólar de Odoo). El respaldo local usa el mismo costo.
    const provOdooLista: ProveedorOdoo[] = i.proveedores.map((x) => ({ proveedor: x.nombre, precio: x.precio, moneda: esUsd(x.moneda) ? 'USD' : 'ARS', plazo: x.delay }));
    const odooPrin: PrecioCompra['odoo'] = { precio: costoBase, moneda: 'ARS', detalle: pol.ca && pol.ca > 0 ? 'Costo cargado por Compras.' : 'Costo del producto en Odoo.' };
    const ed = edDe.get(`${i.productId}:principal`);
    const precioP: PrecioCompra = ed && (ed.moneda === 'ARS' || tipoCambioUsd)
      ? { proveedor: ed.proveedor || nombreProv, precio: ed.precio, moneda: ed.moneda, precioArs: aArs(ed.precio, ed.moneda), de: 'Editado', odoo: odooPrin, editado: { por: ed.actualizadoPor, en: ed.actualizadoEn, motivo: ed.motivo } }
      : { proveedor: nombreProv, precio: costoBase, moneda: 'ARS', precioArs: costoBase, de: 'Costo Odoo', odoo: odooPrin, editado: null };
    const precioR: PrecioCompra | null = null;
    const oc = acumPrecioOc.get(i.productId);
    const ocMes = acumPrecioOcMes.get(i.productId);
    const precioOcPromedio = oc && oc.u > 0 ? oc.pesos / oc.u : precioP.precioArs;
    precios.push({ p: precioP, r: precioR, lista: provOdooLista, oc: precioOcPromedio, ocMes: [0, 1, 2, 3].map((m) => (ocMes && ocMes[m]!.u > 0 ? ocMes[m]!.pesos / ocMes[m]!.u : precioOcPromedio)) });
    {
      const cands = [nombreProv, provOdoo?.nombre ?? ''].filter(Boolean);
      const hit = cands.map((c) => pctMenosDe.get(c.trim().toLowerCase())).find(Boolean);
      pctDeInsumo.push(hit
        ? { pct: hit.pct, detalle: `${hit.valor.toLocaleString('es-AR')} % en menos: campo «Porcentaje» de la ficha de ${hit.nombre} en Odoo (Ventas y compras). El resto, ${(100 - Math.min(100, hit.valor)).toLocaleString('es-AR')} %, va en más.` }
        : { pct: 0, detalle: `Sin % en la ficha del proveedor${nombreProv ? ` (${nombreProv})` : ''} en Odoo: todo va en más.` });
    }
    // Condición de pago de las compras nuevas: el término de la ficha del proveedor en Odoo; si no tiene, la hoja Proveedores de la planilla; si tampoco, el defecto por origen.
    let provPago: ProveedorPago | undefined = tablaProv.get(nombreProv.trim());
    let provPagoMenos: ProveedorPago | undefined;
    {
      const cands = [nombreProv, provOdoo?.nombre ?? ''].filter(Boolean);
      const hitT = cands.map((c) => terminoProv.get(c.trim().toLowerCase())).find(Boolean);
      const t = hitT ? leerTerminoPago(hitT.termino) : null;
      const hitC = cands.map((c) => condOcDe.get(claveProveedor(c))).find(Boolean);
      if (hitC) {
        provPago = { ...(provPago ?? {}), dias: -hitC.diasAntesLlegada, pe: hitC.pctOc / 100 };
        const resto = 100 - hitC.pctOc;
        condicionDeInsumo.push(`«Pago sobre la OC» de la ficha de ${hitC.proveedor} en Odoo: ${hitC.pctOc.toLocaleString('es-AR')} % al emitir la OC y el ${resto.toLocaleString('es-AR')} % ${hitC.diasAntesLlegada > 0 ? `${hitC.diasAntesLlegada} días antes de la llegada (cuando sale del puerto)` : 'al llegar'}.${hitT ? ` (El término de pago «${hitT.termino}» no se usa.)` : ''}`);
      } else if (hitT && t) {
        provPago = { ...(provPago ?? {}), dias: t.dias, pe: t.anticipado ? 1 : 0 };
        condicionDeInsumo.push(`«${hitT.termino}» de la ficha de ${hitT.nombre} en Odoo → ${t.anticipado ? 'todo al emitir la OC' : t.dias === 0 ? 'al llegar' : `a ${t.dias} días de la llegada`}.`);
      } else if (provPago) {
        condicionDeInsumo.push(`${hitT ? `El término «${hitT.termino}» de Odoo no se pudo leer; ` : 'Sin término de pago en la ficha del proveedor en Odoo; '}se usa la condición cargada por Compras para el proveedor.`);
      } else {
        condicionDeInsumo.push('Sin término de pago en Odoo ni cargado por Compras: se usa el defecto por origen.');
      }
      // Parte en menos: el término del proveedor en la empresa Presupuesto. «Pago sobre la OC» vale para las dos partes.
      const hitM = hitC ? undefined : cands.map((c) => terminoProvMenos.get(c.trim().toLowerCase())).find(Boolean);
      const tm = hitM ? leerTerminoPago(hitM.termino) : null;
      if (hitM && tm) {
        provPagoMenos = { dias: tm.dias, pe: tm.anticipado ? 1 : 0 };
        condicionMenosDeInsumo.push(`«${hitM.termino}» de la ficha de ${hitM.nombre} en la empresa Presupuesto de Odoo → ${tm.anticipado ? 'todo al emitir la OC' : tm.dias === 0 ? 'al llegar' : `a ${tm.dias} días de la llegada`}.`);
      } else {
        condicionMenosDeInsumo.push(hitC ? 'La misma que en más («Pago sobre la OC» vale para las dos partes).' : `${hitM ? `El término «${hitM.termino}» de la empresa Presupuesto no se pudo leer` : 'Sin término de pago en la empresa Presupuesto de Odoo'}: se usa el mismo que en más.`);
      }
    }
    const bucketsOc = bucketOc(i);
    entradas.push({ nuevo: esNuevo, unidadEntera: esUnidadDiscreta(i.unidad ?? ''), pctMenos: pctDeInsumo[pctDeInsumo.length - 1]!.pct, pol, costo: costoBase, stock: i.disponible, ocLlegan: bucketsOc, ocLleganMenos: ocLleganMenosDe(i, bucketsOc, pctDeInsumo[pctDeInsumo.length - 1]!.pct), consumoHistorico: hist, consumoHistoricoMeses: histMeses, proveedor: provPago, proveedorMenos: provPagoMenos, ocPago: ocPagoDe(i.productId), precioPrincipal: precioP.precioArs, precioRespaldo: costoBase, precioOc: oc && oc.u > 0 ? oc.pesos / oc.u : precioP.precioArs });
    insumos.push(i);
    enPolitica.push(!nueva);
  }

  const prm: ParametrosMotor = {
    drivers: armarDrivers(plan14, P),
    produccionHistorica: { colchones: prod.colchones, sillones: prod.living },
    mesesHistoria: historiaMeses.length,
    diasQuedan,
    semanasPorMes: SEMANAS_POR_MES,
    leadTimeDias: P.leadTimeDias,
    seguridadSemanas: P.seguridadSemanas,
    claseAHasta: P.claseAHasta,
    claseBHasta: P.claseBHasta,
    pago: POL.pago,
  };
  const salidas = calcularMotor(entradas, prm);
  // % acumulado del ABC (para explicar la clase): lo que suman los insumos con consumo proyectado ($) mayor o igual, sobre el total.
  const totalHorizonte = salidas.reduce((a, s) => a + (s.clase === 'Nuevo' ? 0 : s.consumoHorizontePesos), 0);
  const pctAcum = salidas.map((s) => (s.clase !== 'Nuevo' && s.consumoHorizontePesos > 0 && totalHorizonte > 0 ? salidas.reduce((a, w) => (w.clase !== 'Nuevo' && w.consumoHorizontePesos >= s.consumoHorizontePesos ? a + w.consumoHorizontePesos : a), 0) / totalHorizonte : 0));
  const etiqHorizonte = `${etiquetaMes(mesesMotor[0]!)} a ${etiquetaMes(mesesMotor[MESES_HORIZONTE - 1]!)}`;
  const etiqMesSig = etiquetaMes(mesesMotor[1]!);
  const etiqHistoria = `${etiquetaMes(historiaMeses[0]!)} a ${etiquetaMes(historiaMeses[historiaMeses.length - 1]!)}`;

  // Lo que se debe a los proveedores: tal cual los Excel «Pagos por mes» de Compras (datos fijos, no se lee Odoo), por insumo y mes de pago:
  // + Frontera Living, − Presupuesto. Lo que no es materia prima va a «Otros».
  const { porInsumo: deuda, otros: deudaOtros } = deudaDesdeExcel(new Set(insumos.map((i) => i.productId)), mesesMotor);
  const redDeuda = (d: DeudaInsumo) => ({ mas: d.mas.map((v) => Math.round(v)), menos: d.menos.map((v) => Math.round(v)), facturas: d.facturas.map((x) => ({ ...x, importe: Math.round(x.importe) })) });

  const filas: FilaInsumo[] = insumos.map((i, k) => {
    const e = entradas[k]!;
    const dd = deuda.get(i.productId);
    const s = salidas[k]!;
    const esReventa = /reventa/i.test(i.categoria);
    const origen: Origen = e.pol.o === 'China' ? 'China' : e.pol.o === 'Brasil' ? 'Brasil' : 'Local';
    const proveedor = e.pol.p ?? i.proveedores[0]?.nombre ?? '';
    const compraTipo = s.compraTipo as CompraTipo;
    const ocTotal = e.ocLlegan.reduce((a, v) => a + v, 0);
    const stockPesos = e.stock * e.costo;
    const consumo3m = consumoDe(i.productId, esReventa, historiaMeses.slice(-3));
    const estado = s.estado as Estado;
    // Capital inmovilizado (hoja ABC, «HE»): sin consumo, todo el stock; con política pero sin movimiento hace 3 meses, todo el stock; exceso, lo que pasa del máximo.
    let sobraPesos = 0;
    if (e.stock > 0 && e.costo > 0) {
      if (estado.startsWith('Sin consumo')) sobraPesos = stockPesos;
      else if ((estado.startsWith('Bajo') || estado === 'En rango' || estado === 'Exceso') && consumo3m <= 0) sobraPesos = stockPesos;
      // Solo el stock físico que ya pasa el máximo. Lo que sobra por OC en camino todavía no está en el depósito: no es capital inmovilizado
      // (el insumo igual queda en «Exceso» por posición, para que se vea que se pidió de más).
      else if (estado === 'Exceso') sobraPesos = Math.max(0, e.stock - s.stockMaximoU) * e.costo;
    }
    const consumo12Pesos = s.consumo.slice(1, 13).reduce((a, v) => a + v, 0) * e.costo;
    const exc = excDe.get(i.productId) ?? null;
    const pv = previas[k]!;
    const motivoExc = exc ? ` Motivo: «${exc.motivo}» (${exc.actualizadoPor ?? ''}).` : '';
    const pct = Math.round(pctAcum[k]! * 1000) / 10;
    const ni = nuevoInfo[k]!;
    const claseCalc = ni.nuevo ? 'Nuevo' : s.consumoHorizontePesos <= 0 ? 'Sin consumo' : pctAcum[k]! <= P.claseAHasta ? 'A' : pctAcum[k]! <= P.claseBHasta ? 'B' : 'C';
    const claseDet = ni.nuevo
      ? `Nuevo: sin clase ABC. ${ni.desde ? `Entró por primera vez a stock el ${ni.desde.split('-').reverse().join('/')}` : 'Nunca entró a stock'} y tiene movimiento en ${ni.mesesConConsumo} de los ${historiaMeses.length} meses de ${etiqHistoria}. No entra al ranking ABC hasta tener movimiento en ${minMesesHist} meses o 2 meses desde su primera entrada. Seguridad: la de clase C.`
      : s.consumoHorizontePesos <= 0
      ? `Sin consumo proyectado de ${etiqHorizonte}.`
      : `Consumo proyectado de ${etiqHorizonte}: $${fmt(s.consumoHorizontePesos)}. Ordenando todos los insumos de mayor a menor, hasta este se junta el ${pct.toLocaleString('es-AR')} % del total → ${claseCalc} (A hasta el ${Math.round(P.claseAHasta * 100)} %, B hasta el ${Math.round(P.claseBHasta * 100)} %, C el resto). El consumo proyectado sale del coeficiente de ${etiqHistoria} × el plan de cada mes, así que la clase se mueve sola cuando cierra un mes o cambia el plan.`;
    const clase: Fuente = exc?.claseFija && s.consumoHorizontePesos > 0 ? { de: 'Excepción', detalle: `Clase ${exc.claseFija} fija, cargada como excepción.${motivoExc} Calculada sería: ${claseDet}` } : { de: 'Calculado', detalle: claseDet };
    const segBase = s.clase === 'Sin consumo' || e.pol.h === 'No' ? null : P.seguridadSemanas[s.abastecimiento][(s.clase === 'Nuevo' ? 'C' : s.clase) as 'A' | 'B' | 'C'];
    const seguridad: Fuente = s.seguridadSem === 0 && segBase === null
      ? { de: 'Política', detalle: e.pol.h === 'No' ? 'Cero: el insumo no se repone («Se compra» = No en la política del insumo).' : 'Cero: no tiene consumo proyectado.' }
      : exc?.seguridadSemanas != null
        ? { de: 'Excepción', detalle: `${fmt(s.seguridadSem)} semanas, cargadas como excepción.${motivoExc} La política diría ${segBase ?? 0} (${s.abastecimiento}, clase ${s.clase}). En unidades: ${fmt(s.seguridadU)}.` }
        : { de: 'Política', detalle: `${fmt(s.seguridadSem)} semanas: matriz de la política para ${s.abastecimiento}, clase ${s.clase}. En unidades = semanas × consumo semanal (${fmt(s.consumoSemanal)} u, consumo de ${etiqMesSig} ÷ 4,33) = ${fmt(s.seguridadU)}.` };
    const coeficiente: Fuente = exc?.coeficiente != null
      ? { de: 'Excepción', detalle: `${s.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 })} por unidad del driver, cargado como excepción.${motivoExc}` }
      : pv.cmPlanilla > 0
        ? { de: 'Calculado', detalle: `${s.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 })}: cargado a mano por Compras, copiado a la web el 22/12/2026. Se usa porque el insumo todavía no tiene historia en Odoo (${etiqHistoria}: ${fmt(e.consumoHistorico)} en total); cuando tenga consumo en 3 de los últimos ${historiaMeses.length} meses se calcula solo. Para cambiarlo: botón «Ajustar» de Mín/máx a Odoo (coeficiente).` }
        : { de: 'Calculado', detalle: `Consumo de ${etiqHistoria} en Odoo (${fmt(e.consumoHistorico)} u) ÷ ${e.pol.d === 'Mes' ? `${historiaMeses.length} meses` : `driver «${e.pol.d ?? ''}» de esos meses`} = ${s.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 })} por ${e.pol.d === 'Mes' ? 'mes' : 'unidad'}. El 1.º de cada mes entra el mes que cerró y sale el más viejo.` };
    // Lo que va a la regla de Odoo: el lote mínimo sube el máximo (Odoo no tiene «lote mínimo») y se redondea para arriba al múltiplo o al entero.
    // El estado (Exceso) y el inmovilizado siguen midiendo contra punto de pedido + 1 mes (s.stockMaximoU), no contra el máximo inflado por el lote.
    const mm = minMaxParaOdoo({ minCalc: s.puntoPedidoU, maxCalc: s.stockMaximoU, minFijo: exc?.minFijo ?? null, maxFijo: exc?.maxFijo ?? null, multiplo: pv.mu, lote: pv.mi, unidad: i.unidad });
    const minimo = mm.minimo;
    const maximo = mm.maximo;
    const minMaxLote = mm.porLote ? ` Lote mínimo de compra ${fmt(pv.mi)} (${pv.minimoCompra.de}): el máximo sube a mínimo + lote = ${fmt((exc?.minFijo ?? s.puntoPedidoU) + pv.mi)}, para que cuando el stock baje del mínimo Odoo pida al menos el lote.` : '';
    const minMaxRedondeo = mm.redondeo === 'multiplo' ? ` Redondeado para arriba al múltiplo de ${fmt(pv.mu)} (${pv.multiplo.de}).` : mm.redondeo === 'entero' ? ` Redondeado para arriba al entero (se compra por ${i.unidad.toLowerCase()}).` : '';
    const minMaxCalc = `Mínimo = punto de pedido = (lead time ${fmt(s.leadDias)} días ÷ 7 + seguridad ${fmt(s.seguridadSem)} sem) × consumo semanal ${fmt(s.consumoSemanal)} u = ${fmt(s.puntoPedidoU)}. Máximo = mínimo + 1 mes de consumo (${etiqMesSig}: ${fmt(s.consumo[1] ?? 0)} u) = ${fmt(s.stockMaximoU)}.${minMaxLote}${minMaxRedondeo} A Odoo va ${fmt(minimo)} / ${fmt(maximo)}.`;
    const minMax: Fuente = exc && (exc.minFijo != null || exc.maxFijo != null)
      ? { de: 'Excepción', detalle: `${exc.minFijo != null ? `Mínimo fijo ${fmt(exc.minFijo)}. ` : ''}${exc.maxFijo != null ? `Máximo fijo ${fmt(exc.maxFijo)}. ` : ''}Cargado como excepción.${motivoExc} Calculado sería: ${minMaxCalc}` }
      : { de: 'Calculado', detalle: minMaxCalc };
    const regla = reglas.get(i.productId) ?? null;
    // Se mide con el proveedor principal del insumo (el plazo de China no se mezcla con el de un proveedor local); si no tiene compras, con todos.
    const todas = plazos.porNombre.get(i.nombre.trim()) ?? [];
    const delProv = todas.filter((x) => x.proveedor === proveedor.trim().toLowerCase());
    const conProv = delProv.length > 0;
    const reales = (conProv ? delProv : todas).map((x) => x.dias);
    let leadTimeReal: LeadTimeReal | null = null;
    if (reales.length) {
      const p80 = percentil(reales, 0.8);
      leadTimeReal = { n: reales.length, mediana: percentil(reales, 0.5), p80, max: Math.max(...reales), tarde: reales.filter((d) => d > s.leadDias).length, masLento: p80 > s.leadDias * 1.2 && p80 - s.leadDias >= 3, desde: plazos.desde };
    }
    const realTxt = leadTimeReal
      ? ` Plazo REAL en Odoo (confirmación de la OC → primer remito, ${leadTimeReal.n} OC del último año${conProv ? ` de ${proveedor}` : ', todos los proveedores'}): mediana ${leadTimeReal.mediana} días, 8 de cada 10 llegaron en ${leadTimeReal.p80} días o menos, la más lenta ${leadTimeReal.max}. Con ${fmt(s.leadDias)} días llegaron tarde ${leadTimeReal.tarde} de ${leadTimeReal.n}.${leadTimeReal.masLento ? ' ⚠ Llega más tarde de lo que supone el plan: conviene cargar una excepción con el plazo real.' : ''}`
      : ' Sin compras recibidas en el último año para medir el plazo real.';
    pv.leadTime = { ...pv.leadTime, detalle: pv.leadTime.detalle + realTxt };
    let motivoNoExportable = '';
    if (exc?.noExportar) motivoNoExportable = `Excepción: no se manda a Odoo.${motivoExc}`;
    else if (!ESTADOS_EXPORTABLES.some((p) => estado.startsWith(p))) motivoNoExportable = `Estado «${estado}»: sin política de reposición.`;
    else if (!(maximo > 0)) motivoNoExportable = 'Mínimo y máximo en cero.';
    else if (!regla) motivoNoExportable = 'No tiene regla de reabastecimiento en Odoo: crearla primero en Odoo (Inventario › Operaciones › Reabastecimiento).';
    let motivoInmovilizado = '';
    if (sobraPesos > 0) {
      if (estado.startsWith('Sin consumo')) motivoInmovilizado = e.pol.m === 'Discontinuado' ? 'Línea discontinuada' : consumo3m <= 0 ? 'Sin movimiento 3+ meses' : 'Exceso que no se absorbe en un año';
      else if (consumo3m <= 0) motivoInmovilizado = 'Sin movimiento 3+ meses';
      else motivoInmovilizado = sobraPesos > consumo12Pesos ? 'Exceso que no se absorbe en un año' : 'Se absorbe consumiendo';
    }
    return {
      productId: i.productId,
      nombre: i.nombre,
      categoria: i.categoria.split(' / ').slice(1).join(' / ') || i.categoria,
      tipo: esReventa ? 'Reventa' : 'Materia Prima',
      origen,
      abastecimiento: s.abastecimiento,
      proveedor,
      compraTipo,
      pctMenos: pctDeInsumo[k]!.pct,
      pctMenosDetalle: pctDeInsumo[k]!.detalle,
      condicionPago: condicionDeInsumo[k]!,
      condicionPagoMenos: condicionMenosDeInsumo[k]!,
      diasPagoMenos: s.diasPagoMenos,
      pctEmitirMenos: s.pctEmitirMenos,
      enPolitica: enPolitica[k]!,
      metodo: e.pol.m ?? '',
      driver: e.pol.d ?? '',
      clase: s.clase as Clase,
      costo: e.costo,
      unidad: i.unidad,
      stock: e.stock,
      ocLlegan: e.ocLlegan.map(r2),
      ocEnCamino: ocTotal,
      ocLista: ocListaPor.get(i.productId) ?? [],
      precioPrincipal: precios[k]!.p,
      precioRespaldo: precios[k]!.r,
      proveedoresOdoo: precios[k]!.lista,
      compraPesos: s.compra.slice(0, MESES_HORIZONTE).map((c, m) => Math.round((c - (s.respaldo[m] ?? 0)) * precios[k]!.p.precioArs + (s.respaldo[m] ?? 0) * (precios[k]!.r?.precioArs ?? e.costo))),
      ocEmitirPesos: s.ocEmitirPrincipal.map((u, m) => Math.round(u * precios[k]!.p.precioArs + (s.ocEmitirRespaldo[m] ?? 0) * (precios[k]!.r?.precioArs ?? e.costo))),
      // Al costo del producto en Odoo, no al precio de la OC (pedido de Compras 31/12).
      ocLleganPesos: e.ocLlegan.map((u) => Math.round(u * e.costo)),
      consumoHistorico: e.consumoHistorico,
      consumoHistoricoMeses: (e.consumoHistoricoMeses ?? []).map(r2),
      coeficiente: s.coeficiente,
      consumo: s.consumo.slice(0, MESES_HORIZONTE).map(r2),
      compra: s.compra.slice(0, MESES_HORIZONTE).map(r2),
      ocEmitir: s.ocEmitir.map(r2),
      stockCierre: s.stockCierre.slice(0, MESES_HORIZONTE).map(r2),
      pago: s.pago.map((v) => Math.round(v)),
      pagoMas: s.pagoMas.map((v) => Math.round(v)),
      pagoMenos: s.pagoMenos.map((v) => Math.round(v)),
      presupuesto: s.presupuesto.slice(0, MESES_HORIZONTE).map(r2),
      presupuestoCierre: s.presupuestoCierre.slice(0, MESES_HORIZONTE).map(r2),
      presupuestoSeguridad: s.presupuestoSeguridad.slice(0, MESES_HORIZONTE).map(r2),
      presupuestoPagoMas: s.presupuestoPagoMas.map((v) => Math.round(v)),
      presupuestoPagoMenos: s.presupuestoPagoMenos.map((v) => Math.round(v)),
      presupuestoPagoOc: s.presupuestoPagoOc.map((v) => Math.round(v)),
      presupuestoPagoSinIva: s.presupuestoPagoSinIva.map((v) => Math.round(v)),
      presupuestoPagoOcSinIva: s.presupuestoPagoOcSinIva.map((v) => Math.round(v)),
      presupuestoOcUMas: s.presupuestoOcUMas.map((v) => Math.round(v * 1000) / 1000),
      presupuestoOcUMenos: s.presupuestoOcUMenos.map((v) => Math.round(v * 1000) / 1000),
      ...(dd ? (({ mas, menos, facturas }) => ({ deudaMas: mas, deudaMenos: menos, deudaFacturas: facturas }))(redDeuda(dd)) : {}),
      presupuestoUMenos: s.presupuestoUMenos.map(r2),
      ocLleganMenos: s.ocLleganMenos.map(r2),
      respaldo: s.respaldo.slice(0, MESES_HORIZONTE).map(r2),
      mesesCubiertos: s.mesesCubiertos,
      alertaQuiebre: s.alertaQuiebre,
      motivoInmovilizado,
      diasPago: s.diasPago,
      pctEmitir: s.pctEmitir,
      consumoHorizontePesos: s.consumoHorizontePesos,
      leadTimeDias: s.leadDias,
      seguridadSemanas: s.seguridadSem,
      seguridadU: s.seguridadU,
      puntoPedidoU: s.puntoPedidoU,
      minimo,
      maximo,
      multiplo: pv.mu,
      minimoCompra: pv.mi,
      fuentes: { leadTime: pv.leadTime, seguridad, clase, multiplo: pv.multiplo, minimoCompra: pv.minimoCompra, coeficiente, minMax },
      excepcion: exc,
      reglaOdoo: regla,
      leadTimeReal,
      exportable: !motivoNoExportable,
      motivoNoExportable,
      stockPesos,
      faltaPesos: estado.startsWith('Bajo seguridad') ? Math.max(0, s.seguridadU - e.stock) * e.costo : 0,
      sobraPesos,
      estado,
    };
  });

  filas.sort((a, b) => b.consumoHorizontePesos - a.consumoHorizontePesos || a.nombre.localeCompare(b.nombre, 'es'));
  return {
    generado: new Date().toISOString(),
    ocIgnoradas: { fuente: ocIgnoradasJson.fuente, motivo: ocIgnoradasJson.motivo, lineas: lineasIgnoradas, sinSaldo, totalLista: listaIgnorar.size },
    meses: planBase,
    historia: { meses: historiaMeses, produccionColchones: prod.colchones, produccionSillones: prod.living, colchonesPorMes: historiaMeses.map((m) => prod.porMes?.[m]?.colchones ?? 0), sillonesPorMes: historiaMeses.map((m) => prod.porMes?.[m]?.living ?? 0) },
    filas,
    ocImportacion,
    politica: P,
    politicaOrigen: { editada: politica.editada, actualizadoPor: politica.actualizadoPor, actualizadoEn: politica.actualizadoEn, tablaDisponible: politica.tablaDisponible },
    excepciones: politica.excepciones,
    tipoCambioUsd,
    deudaOtros: redDeuda(deudaOtros),
    deudaFecha: DEUDA_EXCEL_FECHA,
    preciosEditablesDisponible: preciosEd.disponible,
    avisos,
    sinCruce,
  };
}

export async function getPlanComprasMp(editado?: PlanEditado): Promise<PlanComprasMp> {
  if (!editado) return withTtlCache(`${CACHE_PREFIX_PLAN_COMPRAS}:resultado`, CACHE_TTL_MS, () => calcular());
  // Escenario: no se guarda el resultado (cada edición es distinta); las lecturas de Odoo sí salen de la caché.
  return calcular(editado);
}
