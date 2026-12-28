/**
 * LOG 05 · Demora logística de despacho. Lógica pura, sin Odoo.
 *
 * Mide, por unidad física, los días corridos desde que la unidad tiene a la vez demanda confirmada y stock apto hasta su despacho a cliente:
 *   inicio = max(fecha de la demanda confirmada, fecha en que esa unidad estuvo disponible), días = fecha de despacho − inicio.
 * La disponibilidad de cada unidad se reconstruye por variante con una cola FIFO: la unidad que sale es la disponible más vieja. Lo que
 * entra después del despacho no puede abastecerlo. Lo que no se puede reconstruir queda "no calculable" con su motivo, nunca en cero.
 */

export const META_GENERAL_DIAS = 3.5;
export const META_KANBAN_DIAS = 3;
export const META_NO_KANBAN_DIAS = 4;
/** Más de estos días se marca como "demora extrema" (umbral de diagnóstico, no objetivo). */
export const UMBRAL_EXTREMA_DIAS = 60;

/** Tramos exclusivos de la tabla "Cómo se forma el promedio" (días, ambos extremos incluidos). */
export const TRAMOS_DIAS: { id: string; etiqueta: string; desde: number; hasta: number }[] = [
  { id: 't0', etiqueta: '0–3', desde: 0, hasta: 3 },
  { id: 't4', etiqueta: '4', desde: 4, hasta: 4 },
  { id: 't5', etiqueta: '5–10', desde: 5, hasta: 10 },
  { id: 't11', etiqueta: '11–15', desde: 11, hasta: 15 },
  { id: 't16', etiqueta: '16–30', desde: 16, hasta: 30 },
  { id: 't31', etiqueta: '31–60', desde: 31, hasta: 60 },
  { id: 't61', etiqueta: '>60', desde: 61, hasta: Infinity },
];

/** Meta de días según la política elegida. */
export const metaDias = (politica: 'todos' | 'kanban' | 'no-kanban'): number => (politica === 'kanban' ? META_KANBAN_DIAS : politica === 'no-kanban' ? META_NO_KANBAN_DIAS : META_GENERAL_DIAS);

/** Días corridos entre dos fechas ISO (YYYY-MM-DD). */
export function diferenciaDias(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

export interface Llegada {
  fecha: string;
  cantidad: number;
  /** Momento exacto (UTC) del movimiento: desempata el orden de la cola dentro del mismo día. */
  t?: string;
}

export interface Salida {
  id: number;
  fecha: string;
  /** Momento exacto (UTC) del movimiento: desempata el orden dentro del mismo día. */
  t?: string;
  cantidad: number;
  /** Despacho a cliente (cuenta para el indicador). Falso = otra salida de stock (ajuste, scrap…): solo consume unidades de la cola. */
  aCliente: boolean;
  /** Fecha de la demanda confirmada que originó esta salida (confirmación del pedido). Null = no se pudo vincular a un pedido. */
  demanda: string | null;
}

export type MotivoNoCalculable = 'sin-pedido' | 'sin-stock-reconstruido' | 'disponibilidad-posterior' | 'inicio-posterior';

export const ETIQUETA_MOTIVO: Record<MotivoNoCalculable, string> = {
  'sin-pedido': 'El despacho no está vinculado a un pedido de venta (no se conoce la fecha de la demanda).',
  'sin-stock-reconstruido': 'No hay unidades disponibles en la reconstrucción de stock (saldo inicial o ingresos que no cierran).',
  'disponibilidad-posterior': 'Las unidades que quedaban en la cola ingresaron después del despacho.',
  'inicio-posterior': 'La demanda o la disponibilidad figuran posteriores al despacho.',
};

export interface Tramo {
  salida: number;
  cantidad: number;
  /** Fecha de inicio del reloj (null = no calculable). */
  inicio: string | null;
  /** Qué fijó el inicio: la demanda (había stock) o la disponibilidad (faltaba stock). */
  fuente: 'demanda' | 'disponibilidad' | null;
  dias: number | null;
  motivo?: MotivoNoCalculable;
  /** Auditoría: fecha de la demanda confirmada y fecha en que la unidad quedó disponible en el depósito apto (cuando se conocen). */
  demanda?: string | null;
  ingreso?: string | null;
}

interface Unidad {
  fecha: string;
  restante: number;
}

/**
 * Asigna a cada despacho a cliente las unidades disponibles más viejas (FIFO por variante) y calcula su inicio.
 * `stockInicial` entra a la cola con fecha `inicioHistoria`. Las salidas se procesan por fecha e id; las que no son a cliente
 * (ajustes, scrap) consumen unidades pero no generan tramos.
 */
export function asignarInicios(p: { stockInicial: number; inicioHistoria: string; llegadas: Llegada[]; salidas: Salida[] }): Tramo[] {
  return reconstruirCola(p).tramos;
}

/** Igual que `asignarInicios`, pero devuelve además las unidades que siguen en stock al final (las más nuevas, con su fecha de disponibilidad). */
export function reconstruirCola(p: { stockInicial: number; inicioHistoria: string; llegadas: Llegada[]; salidas: Salida[] }): { tramos: Tramo[]; restante: Llegada[] } {
  const cola: Unidad[] = [];
  if (p.stockInicial > 0) cola.push({ fecha: p.inicioHistoria, restante: p.stockInicial });
  for (const l of [...p.llegadas].filter((x) => x.cantidad > 0).sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.t ?? '').localeCompare(b.t ?? ''))) cola.push({ fecha: l.fecha, restante: l.cantidad });
  let frente = 0;
  const tramos: Tramo[] = [];

  for (const s of [...p.salidas].filter((x) => x.cantidad > 0).sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.t ?? '').localeCompare(b.t ?? '') || a.id - b.id)) {
    let falta = s.cantidad;
    while (falta > 1e-9) {
      while (frente < cola.length && cola[frente]!.restante <= 1e-9) frente++;
      const u = cola[frente];
      if (!u) {
        if (s.aCliente) tramos.push({ salida: s.id, cantidad: falta, inicio: null, fuente: null, dias: null, motivo: 'sin-stock-reconstruido' });
        break;
      }
      if (u.fecha > s.fecha) {
        if (s.aCliente) tramos.push({ salida: s.id, cantidad: falta, inicio: null, fuente: null, dias: null, motivo: 'disponibilidad-posterior' });
        break;
      }
      const q = Math.min(falta, u.restante);
      u.restante -= q;
      falta -= q;
      if (!s.aCliente) continue;
      if (s.demanda === null) {
        tramos.push({ salida: s.id, cantidad: q, inicio: null, fuente: null, dias: null, motivo: 'sin-pedido', demanda: null, ingreso: u.fecha });
        continue;
      }
      const porDemanda = s.demanda >= u.fecha;
      const inicio = porDemanda ? s.demanda : u.fecha;
      const dias = diferenciaDias(inicio, s.fecha);
      if (dias < 0) {
        tramos.push({ salida: s.id, cantidad: q, inicio, fuente: null, dias: null, motivo: 'inicio-posterior', demanda: s.demanda, ingreso: u.fecha });
        continue;
      }
      tramos.push({ salida: s.id, cantidad: q, inicio, fuente: porDemanda ? 'demanda' : 'disponibilidad', dias, demanda: s.demanda, ingreso: u.fecha });
    }
  }
  return { tramos, restante: cola.filter((u) => u.restante > 1e-9).map((u) => ({ fecha: u.fecha, cantidad: u.restante })) };
}

/** Unidades (cantidad × días) y sumas ponderadas de un conjunto de tramos calculables, más lo no calculable. */
export interface GrupoLog05 {
  /** Unidades despachadas elegibles (calculables o no). */
  despachadas: number;
  /** Unidades con inicio calculable. */
  calculables: number;
  /** Σ días × unidades. */
  s: number;
  /** Σ días² × unidades. */
  s2: number;
  min: number | null;
  max: number | null;
  /** Unidades calculables por tramo de días (mismo orden que TRAMOS_DIAS). */
  tramos: number[];
  /** Unidades calculables con más de UMBRAL_EXTREMA_DIAS. */
  extremas: number;
  /** Unidades no calculables por motivo. */
  noCalculables: Partial<Record<MotivoNoCalculable, number>>;
}

export const grupoVacio = (): GrupoLog05 => ({ despachadas: 0, calculables: 0, s: 0, s2: 0, min: null, max: null, tramos: TRAMOS_DIAS.map(() => 0), extremas: 0, noCalculables: {} });

const indiceTramo = (dias: number): number => TRAMOS_DIAS.findIndex((t) => dias >= t.desde && dias <= t.hasta);

export function agregarTramo(g: GrupoLog05, t: Pick<Tramo, 'cantidad' | 'dias' | 'motivo'>): void {
  g.despachadas += t.cantidad;
  if (t.dias === null) {
    const m = t.motivo ?? 'sin-stock-reconstruido';
    g.noCalculables[m] = (g.noCalculables[m] ?? 0) + t.cantidad;
    return;
  }
  g.calculables += t.cantidad;
  g.s += t.dias * t.cantidad;
  g.s2 += t.dias * t.dias * t.cantidad;
  g.min = g.min === null ? t.dias : Math.min(g.min, t.dias);
  g.max = g.max === null ? t.dias : Math.max(g.max, t.dias);
  g.tramos[indiceTramo(t.dias)]! += t.cantidad;
  if (t.dias > UMBRAL_EXTREMA_DIAS) g.extremas += t.cantidad;
}

/** Suma de grupos: el promedio sale de unidad-días y unidades, nunca de promediar promedios. */
export function sumarGrupos(grupos: GrupoLog05[]): GrupoLog05 {
  const out = grupoVacio();
  for (const g of grupos) {
    out.despachadas += g.despachadas;
    out.calculables += g.calculables;
    out.s += g.s;
    out.s2 += g.s2;
    out.extremas += g.extremas;
    if (g.min !== null) out.min = out.min === null ? g.min : Math.min(out.min, g.min);
    if (g.max !== null) out.max = out.max === null ? g.max : Math.max(out.max, g.max);
    g.tramos.forEach((v, i) => (out.tramos[i]! += v));
    for (const [k, v] of Object.entries(g.noCalculables)) out.noCalculables[k as MotivoNoCalculable] = (out.noCalculables[k as MotivoNoCalculable] ?? 0) + (v ?? 0);
  }
  return out;
}

export interface EstadisticaLog05 {
  despachadas: number;
  calculables: number;
  noCalculables: number;
  /** Null = "Sin datos calculables" (nunca 0 días). */
  promedio: number | null;
  desvio: number | null;
  minimo: number | null;
  maximo: number | null;
  /** Calculables ÷ despachadas elegibles, en %. */
  cobertura: number | null;
  extremas: number;
  /** % de cada tramo sobre las unidades calculables. */
  distribucion: number[];
}

export function estadisticas(g: GrupoLog05): EstadisticaLog05 {
  const promedio = g.calculables > 0 ? g.s / g.calculables : null;
  return {
    despachadas: g.despachadas,
    calculables: g.calculables,
    noCalculables: g.despachadas - g.calculables,
    promedio,
    desvio: promedio === null ? null : Math.sqrt(Math.max(0, g.s2 / g.calculables - promedio * promedio)),
    minimo: g.min,
    maximo: g.max,
    cobertura: g.despachadas > 0 ? (g.calculables / g.despachadas) * 100 : null,
    extremas: g.extremas,
    distribucion: g.tramos.map((v) => (g.calculables > 0 ? (v / g.calculables) * 100 : 0)),
  };
}

/** Percentil (0–1) ponderado por unidades: la menor demora cuyo acumulado de unidades alcanza p del total. */
export function percentilPonderado(lineas: { dias: number; cant: number }[], p: number): number | null {
  const validas = lineas.filter((l) => l.cant > 0);
  const total = validas.reduce((a, l) => a + l.cant, 0);
  if (!(total > 0)) return null;
  const meta = p * total;
  let acum = 0;
  for (const l of [...validas].sort((a, b) => a.dias - b.dias)) {
    acum += l.cant;
    if (acum >= meta - 1e-9) return l.dias;
  }
  return null;
}

/** Histograma por día entero (días → unidades), alcanza para calcular percentiles de cualquier filtro sin guardar cada tramo. */
export type Histograma = Record<number, number>;

export function percentilDeHistograma(h: Histograma, p: number): number | null {
  return percentilPonderado(Object.entries(h).map(([d, c]) => ({ dias: Number(d), cant: c })), p);
}

/** % de unidades calculables con demora ≤ meta, desde el histograma. */
export function dentroDeMeta(h: Histograma, meta: number): number | null {
  let total = 0;
  let ok = 0;
  for (const [d, c] of Object.entries(h)) {
    total += c;
    if (Number(d) <= meta + 1e-9) ok += c;
  }
  return total > 0 ? (ok / total) * 100 : null;
}

/** Semáforo de LOG 05: verde si la media cumple la meta (≤), rojo si la supera; sin amarillo. */
export const cumpleMeta = (promedio: number | null, meta: number): 'cumple' | 'no-cumple' | 'sin-dato' => (promedio === null ? 'sin-dato' : promedio <= meta + 1e-9 ? 'cumple' : 'no-cumple');
