// "Plan de ventas → compras de MP" (Comercial). Lleva con datos en vivo el motor de la planilla Presupuesto_MP_Escenarios:
//   · el plan (producción y ventas consensuadas) sale de la hoja del año del tablero Equipo de gestión de Odoo;
//   · stock, costo, proveedor y OC en camino, de las mismas lecturas que Compras > Descargas (materia prima y reventa);
//   · el consumo histórico, de los movimientos de las órdenes de fabricación (y de las salidas a clientes en reventa);
//   · lo que Compras carga a mano por insumo (método, driver, origen, múltiplos…) está en src/data/plan-compras-politica.json.
// Solo lectura (search_read / read_group). Las cuentas están en plan-compras-motor.ts (función pura, validada contra la planilla).
import { readGroup } from './client';
import { getFronteraCompany } from './reference';
import { withTtlCache } from '@/lib/cache';
import { getArgentinaTodayIso } from './oee';
import { getObjetivosGerencia } from './gerencia-objetivos';
import { getDiasHabiles } from './business-calendar';
import { getBaseInsumos, type InsumoBase } from './base-insumos';
import { ocsPendientes } from './aviso-quiebre-vivo';
import { indexar } from './presupuesto-mp-vivo';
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
import { getOcPendientes } from './rotacion-gasto-detalle';
import { calcularMotor, type EntradaInsumo, type PagoOcEnCamino, type ParametrosMotor, type PoliticaInsumo, type ProveedorPago } from '@/lib/plan-compras-motor';
import { POLITICA, type Clase, type CompraTipo, type Estado, type FilaInsumo, type OcImportacion, type Origen, type PlanComprasMp, type PlanMes } from '@/lib/plan-compras-mp-tipos';
import politicaJson from '@/data/plan-compras-politica.json';

export type { Clase, Estado, FilaInsumo, Origen, PlanComprasMp, PlanMes } from '@/lib/plan-compras-mp-tipos';

export const CACHE_PREFIX_PLAN_COMPRAS = 'plan-compras-mp';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CATEGORIA_REVENTA = 11;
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

/** Drivers del consumo por mes (hoja ABC, sección «Drivers»): el plan de cada mes llevado a la unidad en que se mide cada insumo. */
function armarDrivers(plan: PlanMes[]): Record<string, number[]> {
  const pm = POL.parametros;
  const f = (m: number) => plan[m]!.factor;
  const por = (fn: (p: PlanMes, m: number) => number) => plan.map((p, m) => fn(p, m));
  return {
    'Prod Colchones': por((p, m) => p.produccionColchones * f(m)),
    'Prod Sillones': por((p, m) => p.produccionSillones * f(m)),
    'Prod Total': por((p, m) => (p.produccionColchones + p.produccionSillones) * f(m)),
    Sommier: por((p, m) => p.ventasColchones * pm.pctSommier * f(m)),
    'Pocket x18': por((_, m) => (pm.pocket[m] ?? pm.pocket[pm.pocket.length - 1] ?? 0) * f(m)),
    EPS: por((_, m) => (pm.eps[m] ?? pm.eps[pm.eps.length - 1] ?? 0) * SEMANAS_POR_MES * f(m)),
    'Tela Living': por((p, m) => p.produccionSillones * pm.metrosTelaLiving * f(m)),
    Mes: por((_, m) => f(m)),
    'Sin proyección': por(() => 0),
  };
}

const r2 = (x: number) => Math.round(x * 100) / 100;

async function calcular(): Promise<PlanComprasMp> {
  const avisos: string[] = [];
  const hoy = getArgentinaTodayIso();
  const mesesMotor = mesesDelHorizonte(hoy, MESES_MOTOR);
  const { companyId } = await getFronteraCompany();

  const hoyD = new Date(`${hoy}T00:00:00Z`);
  const mesAnterior = new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth() - 1, 1));
  const historiaMeses = lastMonthKeys(POLITICA.mesesHistoria, mesAnterior);
  const desde = monthBounds(historiaMeses[0]!).start;
  const hastaExcl = monthBounds(historiaMeses[historiaMeses.length - 1]!).endExclusive;

  const [{ plan: planBase, diasQuedan }, base, consMes, consColch, consLiving, prod, ventasRev, eq] = await Promise.all([
    cargarPlan(mesesMotor.slice(0, MESES_HORIZONTE), hoy, avisos),
    getBaseInsumos('todo'),
    consumoPorProductoYMes(companyId, desde, hastaExcl),
    consumoPorProducto(companyId, desde, hastaExcl, CONSUMO_COLCHONES_CATEG_IDS),
    consumoPorProducto(companyId, desde, hastaExcl, CONSUMO_LIVING_CATEG_IDS),
    produccionHistorica(companyId, desde, hastaExcl),
    ventasReventaPorMes(companyId, desde, hastaExcl),
    leerEquivalencias().catch(() => ({ disponible: false, mapa: new Map<string, number>() })),
  ]);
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
    return porNombre(sku);
  };
  const politicaDe = new Map<number, PoliticaInsumo>();
  let sinCruce = 0;
  for (const p of POL.insumos) {
    const i = buscar(p.n);
    if (!i) { sinCruce++; continue; }
    if (!politicaDe.has(i.productId)) politicaDe.set(i.productId, p);
  }
  if (sinCruce) avisos.push(`${sinCruce} insumos de la política de la planilla no se encontraron en Odoo (archivados sin stock o con otro nombre): quedan afuera.`);

  const ids = base.insumos.map((i) => i.productId);
  const [ocs, ocLineas] = await Promise.all([ocsPendientes(ids), getOcPendientes(undefined, 'todo').catch((e) => { avisos.push(`No se pudo leer el detalle de las OC (plazos de pago): ${e instanceof Error ? e.message : e}`); return []; })]);

  // Pago de lo que ya está en camino (Datos AC, AD, AE): qué parte está pagada (anticipo), a cuántos días se paga y qué parte lleva IVA.
  const tablaProv = new Map(POL.proveedores.map((p) => [p.n.trim(), p]));
  const diasCondicion = new Map(POL.condiciones.map(([c, d]) => [c.trim(), d]));
  const primeroDelMes = `${hoy.slice(0, 7)}-01`;
  const acumOc = new Map<number, { enCamino: number; pagadas: number; porDias: number; conIva: number }>();
  const ocImportacion: OcImportacion[] = [];
  const costoDe = new Map(base.insumos.map((i) => [i.productId, i.costo]));
  for (const l of ocLineas) {
    if (l.pendiente <= 0) continue;
    if (!(l.recepcionProgramada || l.fechaPrevista >= primeroDelMes)) continue;
    const prov = tablaProv.get(l.proveedor.trim());
    const pagadaAntes = /anticip/i.test(l.condicionPago) || prov?.ant === 'Sí';
    const dias = pagadaAntes ? 0 : (diasCondicion.get(l.condicionPago.trim()) ?? 30);
    const esMas = (prov?.t ?? (l.moneda === 'USD' ? 'Importación' : '+')) === '+';
    const a = acumOc.get(l.productId) ?? { enCamino: 0, pagadas: 0, porDias: 0, conIva: 0 };
    const aPagar = pagadaAntes ? 0 : l.pendiente;
    a.enCamino += l.pendiente;
    a.pagadas += pagadaAntes ? l.pendiente : 0;
    a.porDias += aPagar * dias;
    a.conIva += esMas ? aPagar : 0;
    acumOc.set(l.productId, a);
    if ((prov?.t ?? '') === 'Importación' && l.fechaPrevista) {
      ocImportacion.push({ orden: l.orden, proveedor: l.proveedor, insumo: l.nombrePantalla, llegada: l.fechaPrevista, pendiente: l.pendiente, valor: l.pendiente * (costoDe.get(l.productId) ?? 0), condicion: l.condicionPago });
    }
  }
  ocImportacion.sort((a, b) => a.llegada.localeCompare(b.llegada));
  const ocPagoDe = (productId: number): PagoOcEnCamino => {
    const a = acumOc.get(productId);
    if (!a) return { pagada: 0, dias: 0, iva: 0 };
    const aPagar = a.enCamino - a.pagadas;
    return { pagada: a.enCamino > 0 ? a.pagadas / a.enCamino : 0, dias: aPagar > 0 ? a.porDias / aPagar : 0, iva: aPagar > 0 ? a.conIva / aPagar : 0 };
  };

  // Buckets de OC por llegar (Datos L, M, N, O): lo que vence en el mes en curso, en el +1, +2 y +3; lo vencido o más lejano cae en el 2.º mes.
  const bucketOc = (i: InsumoBase): [number, number, number, number] => {
    const lineas = ocs.get(i.productId) ?? [];
    const enMes = (m: number) => lineas.filter((o) => o.fecha && o.fecha >= hoy && o.fecha.slice(0, 7) === mesesMotor[m]).reduce((s, o) => s + o.u, 0);
    const AT = i.entrante;
    const [AU, AV, AW, AX] = [enMes(0), enMes(1), enMes(2), enMes(3)];
    const L = Math.min(AT, AU);
    const N = Math.min(AT - L - Math.min(AT - L, AV), AW);
    const O = Math.min(AT - L - Math.min(AT - L, AV) - N, AX);
    const M = AT - L - N - O;
    return [Math.max(0, L), Math.max(0, M), Math.max(0, N), Math.max(0, O)];
  };

  const consumoDe = (productId: number, esReventa: boolean, meses: string[]): number => {
    const porMes = esReventa ? ventasRev.get(productId) : consMes.get(productId);
    return meses.reduce((s, m) => s + (porMes?.get(m) ?? 0), 0);
  };

  const entradas: EntradaInsumo[] = [];
  const insumos: InsumoBase[] = [];
  const enPolitica: boolean[] = [];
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
    if (pol.ant) for (const a of pol.ant.split(' | ')) { const p = buscar(a.trim()); if (p && p.productId !== i.productId) hist += consumoDe(p.productId, esReventa, historiaMeses); }
    const nombreProv = pol.p ?? i.proveedores[0]?.nombre ?? '';
    entradas.push({ pol, costo: pol.ca && pol.ca > 0 ? pol.ca : i.costo, stock: i.disponible, ocLlegan: bucketOc(i), consumoHistorico: hist, proveedor: tablaProv.get(nombreProv.trim()), ocPago: ocPagoDe(i.productId) });
    insumos.push(i);
    enPolitica.push(!nueva);
  }

  const prm: ParametrosMotor = {
    drivers: armarDrivers(plan14),
    produccionHistorica: { colchones: prod.colchones, sillones: prod.living },
    mesesHistoria: historiaMeses.length,
    diasQuedan,
    semanasPorMes: SEMANAS_POR_MES,
    leadTimeDias: POLITICA.leadTimeDias as ParametrosMotor['leadTimeDias'],
    seguridadSemanas: POLITICA.seguridadSemanas as ParametrosMotor['seguridadSemanas'],
    claseAHasta: POLITICA.claseAHasta,
    claseBHasta: POLITICA.claseBHasta,
    pago: POL.pago,
  };
  const salidas = calcularMotor(entradas, prm);

  const filas: FilaInsumo[] = insumos.map((i, k) => {
    const e = entradas[k]!;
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
      else if (estado === 'Exceso') sobraPesos = Math.min(e.stock, e.stock + ocTotal - s.stockMaximoU) * e.costo;
    }
    const consumo12Pesos = s.consumo.slice(1, 13).reduce((a, v) => a + v, 0) * e.costo;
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
      enPolitica: enPolitica[k]!,
      metodo: e.pol.m ?? '',
      driver: e.pol.d ?? '',
      clase: s.clase as Clase,
      costo: e.costo,
      stock: e.stock,
      ocLlegan: e.ocLlegan.map(r2),
      ocEnCamino: ocTotal,
      consumoHistorico: e.consumoHistorico,
      coeficiente: s.coeficiente,
      consumo: s.consumo.slice(0, MESES_HORIZONTE).map(r2),
      compra: s.compra.slice(0, MESES_HORIZONTE).map(r2),
      ocEmitir: s.ocEmitir.map(r2),
      stockCierre: s.stockCierre.slice(0, MESES_HORIZONTE).map(r2),
      pago: s.pago.map((v) => Math.round(v)),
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
      minimo: s.puntoPedidoU,
      maximo: s.stockMaximoU,
      stockPesos,
      faltaPesos: estado.startsWith('Bajo seguridad') ? Math.max(0, s.seguridadU - e.stock) * e.costo : 0,
      sobraPesos,
      estado,
    };
  });

  filas.sort((a, b) => b.consumoHorizontePesos - a.consumoHorizontePesos || a.nombre.localeCompare(b.nombre, 'es'));
  return {
    generado: new Date().toISOString(),
    meses: planBase,
    historia: { meses: historiaMeses, produccionColchones: prod.colchones, produccionSillones: prod.living },
    filas,
    ocImportacion,
    politica: POLITICA,
    avisos,
  };
}

export async function getPlanComprasMp(): Promise<PlanComprasMp> {
  return withTtlCache(CACHE_PREFIX_PLAN_COMPRAS, CACHE_TTL_MS, calcular);
}
