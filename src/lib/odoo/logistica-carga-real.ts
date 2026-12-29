import { searchReadAll, searchReadPorLotes } from './client';
import { withTtlCache } from '@/lib/cache';
import { monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { numeroAR } from './rentabilidad/planilla-google';
import { fechaIso, GID_PLANILLA, leerPestanaPlanilla } from './logistica-planilla';
import { getFacturacionGerencia } from './facturacion-gerencia';

/**
 * Eficiencia de carga REAL de camiones (la del Power BI de logística): m³ efectivamente despachados en cada camión ÷ la
 * capacidad máxima de ese camión. Reemplaza al cálculo "m³ preparados vs objetivo de facturación" como eficiencia oficial.
 *
 * Qué camión llevó qué remito NO está en Odoo (transportista, lote y orden de carga vienen vacíos en los remitos), así que
 * la planilla "REGISTRO DE CARGAS" de logística es la fuente de las cargas. Se lee (solo lectura) por export CSV, es pública
 * con el enlace, igual que las otras planillas del proyecto. Pestañas que se usan:
 *  - CARGAS: una fila por camión (ID de carga, fecha, zona, patente).
 *  - PedidosPorCarga: ID de carga → remito (el nombre del picking en Odoo: "WH/OUT/…" o "0051-…").
 *  - AJUSTES CARGAS: m³ que se suman o restan a una carga (ahorro de camión, ingreso de terceros).
 *  - CAMIONES: capacidad máxima (m³) por patente.
 *
 * Cuenta de cada camión (idéntica a la medida "Volumen Cargado Real" de Power BI):
 *   m³ = Σ cantidad hecha × volumen del producto, de los remitos de la carga con destino Partners/Customers en estado
 *        Hecho, + los MTS3 de AJUSTES CARGAS de esa carga.
 *   % del camión = m³ ÷ capacidad de su patente. Eficiencia del mes = Σ m³ ÷ Σ capacidad de los camiones del mes (por
 *   la fecha de la carga). Validado contra Power BI: cargas del 1 al 9/12/2026 = 1.796,90 m³ en 21 camiones = 93,98 %.
 */

const DESTINO = 'Partners/Customers';
const MES_ABIERTO_TTL_MS = 2 * 60_000;
const MES_CERRADO_TTL_MS = 6 * 60 * 60_000;
const CHUNK = 400;

export interface CargaCamion {
  id: string;
  fecha: string;
  zona: string;
  patente: string;
  m3: number;
  /** m³ de AJUSTES CARGAS ya incluidos en `m3`. */
  ajusteM3: number;
  capacidad: number | null;
  /** m³ ÷ capacidad × 100; null si la patente no tiene capacidad cargada. */
  pct: number | null;
  /** Remitos que la planilla asigna a la carga. */
  remitos: number;
  /** Remitos de la carga que Odoo no devuelve como entregados a clientes y hechos (todavía sin validar, devoluciones, etc.). */
  remitosSinDespachar: number;
}

export interface CargaRealMes {
  mes: string;
  /** Mes todavía no ocurrido. */
  futuro: boolean;
  camiones: number;
  m3: number;
  capacidad: number;
  /** Σ m³ ÷ Σ capacidad × 100; null si no hay camiones con capacidad en el mes. */
  pct: number | null;
  porCarga: CargaCamion[];
  /** Patentes de camiones del mes sin capacidad en la pestaña CAMIONES (suman m³ pero no capacidad). */
  sinCapacidad: string[];
}

interface MoveRow extends Record<string, unknown> {
  product_id: [number, string];
  quantity: number;
  picking_id: [number, string];
}
interface ProductRow extends Record<string, unknown> {
  id: number;
  volume: number;
}

/** m³ despachados a clientes por remito (nombre del picking), solo de los remitos pedidos. */
async function m3PorRemito(remitos: string[]): Promise<Map<string, number>> {
  const moves = await searchReadPorLotes<MoveRow>(
    { model: 'stock.move', domain: [['state', '=', 'done'], ['location_dest_id.complete_name', '=', DESTINO]], fields: ['product_id', 'quantity', 'picking_id'] },
    'picking_id.name',
    remitos,
    CHUNK
  );
  const productIds = [...new Set(moves.map((m) => m.product_id[0]))];
  const products = productIds.length
    ? await searchReadAll<ProductRow>({
        model: 'product.product',
        domain: [['id', 'in', productIds]],
        fields: ['volume'],
        context: { active_test: false },
      })
    : [];
  const volumen = new Map(products.map((p) => [p.id, p.volume || 0]));
  const out = new Map<string, number>();
  for (const m of moves) out.set(m.picking_id[1], (out.get(m.picking_id[1]) ?? 0) + m.quantity * (volumen.get(m.product_id[0]) ?? 0));
  return out;
}

export function getCargaRealMes(mes: string): Promise<CargaRealMes> {
  const cerrado = mes < getArgentinaTodayIso().slice(0, 7);
  return withTtlCache(`logistica:carga-real:${mes}`, cerrado ? MES_CERRADO_TTL_MS : MES_ABIERTO_TTL_MS, () => compute(mes));
}

async function compute(mes: string): Promise<CargaRealMes> {
  if (mes > getArgentinaTodayIso().slice(0, 7)) {
    return { mes, futuro: true, camiones: 0, m3: 0, capacidad: 0, pct: null, porCarga: [], sinCapacidad: [] };
  }
  const { start, endExclusive } = monthBounds(mes);
  const [cargasRows, pedidosRows, ajustesRows, camionesRows] = await Promise.all([
    leerPestanaPlanilla(GID_PLANILLA.cargas),
    leerPestanaPlanilla(GID_PLANILLA.pedidos),
    leerPestanaPlanilla(GID_PLANILLA.ajustes),
    leerPestanaPlanilla(GID_PLANILLA.camiones),
  ]);

  const cargas = cargasRows
    .map((r) => ({ id: r['ID Carga'] ?? '', fecha: fechaIso(r['Fecha']), zona: r['Zona'] ?? '', patente: r['Patente'] ?? '' }))
    .filter((c): c is { id: string; fecha: string; zona: string; patente: string } => !!c.id && !!c.fecha && c.fecha >= start && c.fecha < endExclusive);
  const ids = new Set(cargas.map((c) => c.id));

  const remitosPorCarga = new Map<string, string[]>();
  for (const p of pedidosRows) {
    const id = p['ID Carga'];
    const remito = p['Remito'];
    if (!id || !remito || !ids.has(id)) continue;
    (remitosPorCarga.get(id) ?? remitosPorCarga.set(id, []).get(id)!).push(remito);
  }
  const ajustePorCarga = new Map<string, number>();
  for (const a of ajustesRows) {
    const id = a['ID Carga'];
    if (id && ids.has(id)) ajustePorCarga.set(id, (ajustePorCarga.get(id) ?? 0) + (numeroAR(a['MTS3']) ?? 0));
  }
  const capacidadPorPatente = new Map<string, number>();
  for (const c of camionesRows) {
    const cap = numeroAR(c['Capacidad Max.']);
    if (c['Patente'] && cap) capacidadPorPatente.set(c['Patente'].toUpperCase(), cap);
  }

  const m3Remito = await m3PorRemito([...new Set([...remitosPorCarga.values()].flat())]);

  const sinCapacidad = new Set<string>();
  const porCarga: CargaCamion[] = cargas
    .map((c) => {
      const remitos = remitosPorCarga.get(c.id) ?? [];
      const ajusteM3 = ajustePorCarga.get(c.id) ?? 0;
      const m3 = remitos.reduce((a, r) => a + (m3Remito.get(r) ?? 0), 0) + ajusteM3;
      const capacidad = capacidadPorPatente.get(c.patente.toUpperCase()) ?? null;
      if (capacidad === null) sinCapacidad.add(c.patente || '(sin patente)');
      return {
        ...c,
        m3,
        ajusteM3,
        capacidad,
        pct: capacidad ? (m3 / capacidad) * 100 : null,
        remitos: remitos.length,
        remitosSinDespachar: remitos.filter((r) => !m3Remito.has(r)).length,
      };
    })
    .sort((a, b) => (a.fecha === b.fecha ? a.id.localeCompare(b.id) : a.fecha.localeCompare(b.fecha)));

  const m3 = porCarga.reduce((a, c) => a + c.m3, 0);
  const capacidad = porCarga.reduce((a, c) => a + (c.capacidad ?? 0), 0);
  return { mes, futuro: false, camiones: porCarga.length, m3, capacidad, pct: capacidad > 0 ? (m3 / capacidad) * 100 : null, porCarga, sinCapacidad: [...sinCapacidad] };
}

/** Eficiencia de carga de un período (meses de un mismo año): suma m³ y capacidad de todos los camiones, más la facturación en unidades para el seguimiento. */
export interface CargaRealPeriodo {
  year: number;
  /** Índices de mes (0-11) del período, ambos incluidos. */
  desde: number;
  hasta: number;
  camiones: number;
  m3: number;
  capacidad: number;
  pct: number | null;
  porCarga: CargaCamion[];
  sinCapacidad: string[];
  facturacion: {
    colchones: { real: number; objetivo: number };
    sillonesUE: { real: number; objetivo: number };
  };
}

export async function getCargaRealPeriodo(year: number, desde: number, hasta: number): Promise<CargaRealPeriodo> {
  const hoyMes = getArgentinaTodayIso().slice(0, 7);
  const meses: string[] = [];
  for (let i = desde; i <= hasta; i++) {
    const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (mes <= hoyMes) meses.push(mes);
  }
  const resultados: CargaRealMes[] = [];
  for (let i = 0; i < meses.length; i += 3) resultados.push(...(await Promise.all(meses.slice(i, i + 3).map(getCargaRealMes))));
  const fact = await getFacturacionGerencia(year);
  const suma = (arr: number[] | undefined) => {
    let t = 0;
    for (let i = desde; i <= hasta; i++) t += arr?.[i] ?? 0;
    return t;
  };
  const porCarga = resultados.flatMap((r) => r.porCarga);
  const m3 = porCarga.reduce((a, c) => a + c.m3, 0);
  const capacidad = porCarga.reduce((a, c) => a + (c.capacidad ?? 0), 0);
  return {
    year,
    desde,
    hasta,
    camiones: porCarga.length,
    m3,
    capacidad,
    pct: capacidad > 0 ? (m3 / capacidad) * 100 : null,
    porCarga,
    sinCapacidad: [...new Set(resultados.flatMap((r) => r.sinCapacidad))],
    facturacion: {
      colchones: { real: suma(fact.real.colchonesCant), objetivo: suma(fact.objetivo.colchones) },
      sillonesUE: { real: suma(fact.real.sillonesUE), objetivo: suma(fact.objetivo.sillones) },
    },
  };
}

/** Un punto de la tendencia de eficiencia de carga (LOG 07): un mes, con numerador y denominador de las mismas cargas. */
export interface EficienciaMesPunto {
  mes: string;
  /** Mes en curso: todavía incompleto. */
  parcial: boolean;
  cargas: number;
  m3: number;
  capacidad: number;
  /** Cargas con capacidad conocida (las únicas que entran en el % y en la capacidad). */
  cargasConCapacidad: number;
  /** Σ m³ ÷ Σ capacidad × 100 de las cargas con capacidad; null si el mes no tiene cargas (sin dato, no 0 %). */
  pct: number | null;
  sinCapacidad: string[];
}

export interface EficienciaDoceMeses {
  corte: string;
  objetivo: number;
  meses: EficienciaMesPunto[];
}

export const OBJETIVO_EFICIENCIA_CARGA = 95;

/**
 * Eficiencia mensual de los últimos 12 meses móviles (incluye el mes en curso, parcial).
 * Eficiencia = 100 × Σ m³ de las cargas del mes ÷ Σ capacidad del camión de cada carga (cada viaje cuenta una vez).
 * Una carga sin capacidad conocida no suma m³ al porcentaje (para que numerador y denominador sean de las mismas cargas) y se informa en `sinCapacidad`.
 */
export async function getEficienciaCarga12Meses(): Promise<EficienciaDoceMeses> {
  const hoy = getArgentinaTodayIso();
  const y = Number(hoy.slice(0, 4));
  const m = Number(hoy.slice(5, 7));
  const meses: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i;
    meses.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`);
  }
  const res: CargaRealMes[] = [];
  for (let i = 0; i < meses.length; i += 3) res.push(...(await Promise.all(meses.slice(i, i + 3).map(getCargaRealMes))));
  return {
    corte: hoy,
    objetivo: OBJETIVO_EFICIENCIA_CARGA,
    meses: res.map((r) => {
      const conCap = r.porCarga.filter((c) => c.capacidad !== null);
      const m3Cap = conCap.reduce((a, c) => a + c.m3, 0);
      const capacidad = conCap.reduce((a, c) => a + (c.capacidad ?? 0), 0);
      return {
        mes: r.mes,
        parcial: r.mes === hoy.slice(0, 7),
        cargas: r.porCarga.length,
        m3: r.m3,
        capacidad,
        cargasConCapacidad: conCap.length,
        pct: capacidad > 0 ? (m3Cap / capacidad) * 100 : null,
        sinCapacidad: r.sinCapacidad,
      };
    }),
  };
}
