// Compras > Resumen: presupuesto de compras del mes contra lo recibido de proveedores en Odoo. Solo lectura en Odoo.
import { searchReadAll } from './client';
import { getFronteraCompany } from './reference';
import { getArgentinaTodayIso } from './oee';
import { getBaseInsumos } from './base-insumos';
import { getPlanComprasMp } from './plan-compras-mp';
import { indexar, plano } from './presupuesto-mp-vivo';
import { withTtlCache } from '@/lib/cache';
import { monthsBetween } from '@/lib/date';
import { leerEquivalencias } from '@/lib/supabase/presupuesto-mp-equivalencias';
import { leerEstadoPresupuestoMp } from '@/lib/supabase/presupuesto-mp-estado';
import { guardarFotoPresupuesto, leerFotosPresupuesto } from '@/lib/supabase/presupuesto-compras-fotos';
import snapshot from '@/data/presupuesto-mp.json';
import { cruzarMes, lineasDelLibro, lineasDelPlan, nombreCategoria, PRIMER_MES, recepcionesAlMesDePago, usaLibro, type ComprasResumen, type CondicionPagoInsumo, type MesResumen, type PresupuestoMes, type Recepcion, type TotalesMes } from '@/lib/compras-resumen-calc';
import type { PlanComprasMp } from '@/lib/plan-compras-mp-tipos';

export const CACHE_PREFIX_COMPRAS_RESUMEN = 'compras-resumen:';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CATEGORIAS = [14, 11]; // Materia Prima y Reventa
const AR_OFFSET_MS = -3 * 3_600_000;

const sinRaiz = (c: string) => c.split(' / ').slice(1).join(' / ') || c;

type Move = { id: number; product_id: [number, string]; product_uom: [number, string]; quantity: number; date: string; location_id: [number, string]; location_dest_id: [number, string] };
type Prod = { id: number; display_name: string; categ_id: [number, string] | false; standard_price: number; uom_id: [number, string] };

/** Remitos validados desde/hacia proveedores (las devoluciones restan), por producto y mes de Argentina, desde el primer mes con presupuesto. */
function getRecepciones(): Promise<Recepcion[]> {
  return withTtlCache(`${CACHE_PREFIX_COMPRAS_RESUMEN}recepciones`, CACHE_TTL_MS, async () => {
    const { companyId } = await getFronteraCompany();
    const leer = (campo: 'location_id' | 'location_dest_id') =>
      searchReadAll<Move>({
        model: 'stock.move',
        domain: [['state', '=', 'done'], ['company_id', '=', companyId], ['product_id.categ_id', 'child_of', CATEGORIAS], ['date', '>=', `${PRIMER_MES}-01 03:00:00`], [`${campo}.usage`, '=', 'supplier']] as never,
        fields: ['product_id', 'product_uom', 'quantity', 'date'],
      });
    const [entradas, devoluciones] = await Promise.all([leer('location_id'), leer('location_dest_id')]);
    const movs = [...entradas.map((m) => ({ m, signo: 1 })), ...devoluciones.map((m) => ({ m, signo: -1 }))];
    const ids = [...new Set(movs.map((x) => x.m.product_id[0]))];
    const productos = new Map<number, Prod>();
    for (let i = 0; i < ids.length; i += 500) {
      const ps = await searchReadAll<Prod>({ model: 'product.product', domain: [['id', 'in', ids.slice(i, i + 500)]], fields: ['display_name', 'categ_id', 'standard_price', 'uom_id'], context: { active_test: false } });
      for (const p of ps) productos.set(p.id, p);
    }
    const uomIds = [...new Set([...movs.map((x) => x.m.product_uom[0]), ...[...productos.values()].map((p) => p.uom_id[0])])];
    const uoms = await searchReadAll<{ id: number; factor: number }>({ model: 'uom.uom', domain: [['id', 'in', uomIds]], fields: ['factor'], context: { active_test: false } });
    const factor = new Map(uoms.map((u) => [u.id, u.factor || 1]));
    const acum = new Map<string, Recepcion>();
    for (const { m, signo } of movs) {
      const p = productos.get(m.product_id[0]);
      if (!p) continue;
      const mes = new Date(Date.parse(`${m.date.replace(' ', 'T')}Z`) + AR_OFFSET_MS).toISOString().slice(0, 7);
      const k = `${p.id}:${mes}`;
      const cat = p.categ_id ? p.categ_id[1] : '';
      const r = acum.get(k) ?? { id: p.id, nombre: p.display_name, categoria: sinRaiz(cat), reventa: /^reventa/i.test(cat), mes, u: 0, costo: p.standard_price };
      // Odoo: cantidad de referencia = cantidad / factor.
      r.u += signo * (m.product_uom[0] === p.uom_id[0] ? m.quantity : (m.quantity / (factor.get(m.product_uom[0]) ?? 1)) * (factor.get(p.uom_id[0]) ?? 1));
      acum.set(k, r);
    }
    return [...acum.values()];
  });
}

const getLibro = () =>
  withTtlCache(`${CACHE_PREFIX_COMPRAS_RESUMEN}libro`, CACHE_TTL_MS, async () => {
    const [guardado, base, eq] = await Promise.all([leerEstadoPresupuestoMp(), getBaseInsumos('todo'), leerEquivalencias().catch(() => ({ mapa: new Map<string, number>() }))]);
    const porId = new Map(base.insumos.map((i) => [i.productId, i]));
    const porNombre = indexar(base.insumos);
    const cruzar = (sku: string) => {
      const e = eq.mapa.get(sku);
      // Mismo nombre en varios productos: si hay uno solo activo, es ese (igual que en el Plan).
      const activos = () => base.insumos.filter((x) => x.activo && plano(x.nombre) === plano(sku));
      const unico = (l: ReturnType<typeof activos>) => (l.length === 1 ? l[0] : undefined);
      const i = e !== undefined ? porId.get(e) : (porNombre(sku) ?? unico(activos()));
      return i ? { id: i.productId, categoria: sinRaiz(i.categoria) } : undefined;
    };
    return { libro: (guardado?.datos ?? snapshot) as unknown as Parameters<typeof lineasDelLibro>[0], cruzar };
  });

const getFotos = () => withTtlCache(`${CACHE_PREFIX_COMPRAS_RESUMEN}fotos`, CACHE_TTL_MS, leerFotosPresupuesto);

/**
 * Presupuesto del mes: hasta dic 2026, el libro aprobado; después, la foto del Plan guardada antes de que el mes empiece. Un mes
 * futuro muestra el Plan de hoy. Un mes empezado sin foto queda sin presupuesto: el Plan de hoy ya descuenta lo que se compró.
 */
async function presupuestoDe(mes: string, actual: string): Promise<PresupuestoMes> {
  if (usaLibro(mes)) {
    const { libro, cruzar } = await getLibro();
    const lineas = lineasDelLibro(libro, mes, cruzar);
    return lineas ? { origen: 'libro', lineas } : { origen: 'ninguno', lineas: [] };
  }
  if (mes > actual) {
    const lineas = lineasDelPlan(await getPlanComprasMp(), mes);
    return lineas ? { origen: 'plan', lineas } : { origen: 'ninguno', lineas: [] };
  }
  const foto = (await getFotos()).fotos.get(mes);
  return foto ? { origen: 'foto', tomadaEn: foto.tomadaEn, lineas: foto.lineas } : { origen: 'ninguno', lineas: [] };
}

const mesesDe = (dias: number) => Math.sign(dias) * Math.round(Math.abs(dias) / 30);
/** Condición de pago de cada insumo según el Plan de hoy: más = Frontera Living, menos = empresa Presupuesto (la misma que usa «Presupuesto ($)»). */
function condicionesDePago(plan: Pick<PlanComprasMp, 'filas'>): Map<number, CondicionPagoInsumo> {
  return new Map(plan.filas.map((f) => [f.productId, {
    leadMeses: mesesDe(f.leadTimeDias),
    pctMenos: f.pctMenos,
    mas: { pe: f.pctEmitir, mesesPago: mesesDe(f.diasPago) },
    menos: { pe: f.pctEmitirMenos ?? f.pctEmitir, mesesPago: mesesDe(f.diasPagoMenos ?? f.diasPago) },
  }]));
}

/** Lo comprado que se compara con el presupuesto del mes: en el mes en que se paga si el presupuesto es de pagos; si no, en el mes del remito. */
function compradoDelMes(p: PresupuestoMes, mes: string, recepciones: Recepcion[], alPago: Recepcion[]): Recepcion[] {
  return (p.lineas.some((l) => l.enPago) ? alPago : recepciones).filter((r) => r.mes === mes);
}

/** Presupuesto contra compra real de un mes (la cuenta de la tarjeta del Tablero central). */
export async function cumplimientoCompras(mes: string): Promise<{ origen: PresupuestoMes['origen']; totales: TotalesMes } | null> {
  if (mes < PRIMER_MES) return null;
  const [p, rec, plan] = await Promise.all([presupuestoDe(mes, getArgentinaTodayIso().slice(0, 7)), getRecepciones(), getPlanComprasMp()]);
  const cond = condicionesDePago(plan);
  return { origen: p.origen, totales: cruzarMes(p, compradoDelMes(p, mes, rec, recepcionesAlMesDePago(rec, (id) => cond.get(id)))).totales };
}

export async function getComprasResumen(mesPedido?: string): Promise<ComprasResumen> {
  const actual = getArgentinaTodayIso().slice(0, 7);
  const [plan, recepciones, { disponible }] = await Promise.all([getPlanComprasMp(), getRecepciones(), getFotos()]);
  const lista = monthsBetween(PRIMER_MES, plan.meses[plan.meses.length - 1]?.mes ?? actual);
  const mes = mesPedido && lista.includes(mesPedido) ? mesPedido : actual;
  const cond = condicionesDePago(plan);
  const alPago = recepcionesAlMesDePago(recepciones, (id) => cond.get(id));
  const cruces = await Promise.all(
    lista.map(async (m) => {
      const p = await presupuestoDe(m, actual);
      const c = cruzarMes(p, compradoDelMes(p, m, recepciones, alPago));
      const base: MesResumen['base'] = p.lineas.some((l) => l.enPago) ? 'pago' : 'llegada';
      const resumen: MesResumen = { mes: m, estado: m < actual ? 'cerrado' : m === actual ? 'en curso' : 'futuro', origen: p.origen, tomadaEn: p.tomadaEn, base, ...c.totales };
      return { resumen, categorias: c.categorias, precio: new Map(p.lineas.map((l) => [l.id, l.precio])) };
    }),
  );
  const elegido = cruces.find((c) => c.resumen.mes === mes)!;

  // Stock e inmovilizado de hoy: la misma suma que «Inventario por categoría».
  const inv = new Map<string, { stock: number; inmovilizado: number }>();
  for (const f of plan.filas) {
    const k = nombreCategoria(f.categoria, f.tipo === 'Reventa');
    const x = inv.get(k) ?? { stock: 0, inmovilizado: 0 };
    x.stock += f.stockPesos || 0;
    x.inmovilizado += f.sobraPesos || 0;
    inv.set(k, x);
  }
  const categorias = elegido.categorias.map((c) => ({ ...c, ...(inv.get(c.nombre) ?? { stock: 0, inmovilizado: 0 }) }));
  // Categorías sin presupuesto ni compra en el mes, pero con stock: se listan igual para que el inmovilizado sume el total.
  for (const [nombre, x] of inv) if (x.stock > 0 && !categorias.some((c) => c.nombre === nombre)) categorias.push({ nombre, insumos: [], presupuesto: 0, real: 0, ...x });

  // Al precio del presupuesto, igual que lo recibido.
  const i0 = plan.meses.findIndex((m) => m.mes === actual);
  // En los meses por pago no se suma «lo que falta llegar»: lo que llega no es lo que se paga.
  const porLlegar =
    mes === actual && i0 >= 0 && elegido.resumen.base === 'llegada'
      ? plan.filas.filter((f) => elegido.resumen.origen !== 'libro' || f.tipo !== 'Reventa').reduce((s, f) => s + (f.ocLlegan[i0] ?? 0) * (elegido.precio.get(f.productId) || f.precioPrincipal.precioArs || f.costo), 0)
      : null;
  return {
    mes,
    mesActual: actual,
    meses: cruces.map((c) => c.resumen),
    detalle: elegido.resumen,
    categorias,
    stock: [...inv.values()].reduce((s, x) => s + x.stock, 0),
    inmovilizado: [...inv.values()].reduce((s, x) => s + x.inmovilizado, 0),
    porLlegar,
    fotosDisponible: disponible,
  };
}

/** Cron nocturno: pisa la foto del mes siguiente con el Plan de esta noche. Cuando el mes empieza deja de pisarse y queda fija. */
export async function fotografiarPresupuestoSiguiente(): Promise<string | null> {
  const actual = getArgentinaTodayIso().slice(0, 7);
  const plan = await getPlanComprasMp();
  const siguiente = plan.meses.find((m) => m.mes > actual)?.mes;
  const lineas = siguiente ? lineasDelPlan(plan, siguiente) : null;
  if (!siguiente || !lineas?.length) return null;
  await guardarFotoPresupuesto(siguiente, lineas);
  return siguiente;
}
