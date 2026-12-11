import { searchReadAll } from './client';
import { withTtlCache } from '@/lib/cache';
import { monthBounds } from '@/lib/date';
import { getArgentinaTodayIso } from './oee';
import { numeroAR } from './rentabilidad/planilla-google';
import { parseCsv } from '@/lib/rrhh-sheet';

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

const SHEET_ID = '1S1MWqVv5pXdlEqaCT085xIBWUc_arDQpXxlOYMLtvyQ';
const GID = { cargas: '0', pedidos: '1416148520', ajustes: '485396458', camiones: '1550715869' } as const;
const DESTINO = 'Partners/Customers';
const SHEET_TTL_MS = 5 * 60_000;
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

async function leerPestana(gid: string): Promise<Record<string, string>[]> {
  return withTtlCache(`logistica:carga-real:sheet:${gid}`, SHEET_TTL_MS, async () => {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`);
    if (!res.ok) throw new Error(`No se pudo leer la planilla de cargas (Google respondió ${res.status}). ¿Sigue compartida con "cualquiera con el enlace"?`);
    const text = await res.text();
    if (text.trimStart().startsWith('<')) throw new Error('Google no devolvió datos de la planilla de cargas: revisá que siga compartida con "cualquiera con el enlace".');
    const [head, ...rows] = parseCsv(text);
    const cols = (head ?? []).map((h) => h.trim());
    return rows
      .filter((r) => r.some((c) => c.trim() !== ''))
      .map((r) => Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? '').trim()]).filter(([c]) => c !== '')));
  });
}

/** "10/12/2026" → "2026-12-10"; null si no es una fecha. */
function fechaIso(s: string | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s ?? '').trim());
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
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
  const moves: MoveRow[] = [];
  for (let i = 0; i < remitos.length; i += CHUNK) {
    moves.push(
      ...(await searchReadAll<MoveRow>({
        model: 'stock.move',
        domain: [
          ['picking_id.name', 'in', remitos.slice(i, i + CHUNK)],
          ['state', '=', 'done'],
          ['location_dest_id.complete_name', '=', DESTINO],
        ],
        fields: ['product_id', 'quantity', 'picking_id'],
      }))
    );
  }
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
    leerPestana(GID.cargas),
    leerPestana(GID.pedidos),
    leerPestana(GID.ajustes),
    leerPestana(GID.camiones),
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
