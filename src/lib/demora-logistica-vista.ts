import { agregarTramo, grupoVacio, type GrupoLog05, type Histograma, type MotivoNoCalculable } from './demora-logistica';

/**
 * Armado de la vista de LOG 05 a partir de los registros (producto × zona × día): filtros, agrupación y sumas. Lógica pura: los filtros
 * se aplican sobre unidades ya asignadas (la reconstrucción FIFO se hizo antes, por variante, sin mirar zona, política ni categoría).
 */

export type FamiliaLog05 = 'colchones' | 'sillones' | 'reventa';
export interface ProductoVista {
  id: number;
  nombre: string;
  categoria: string;
  familia: FamiliaLog05;
  kanban: boolean;
}
export interface RegistroVista {
  f: string;
  p: number;
  z: number;
  d: number;
  h: Record<number, number>;
  nc: Partial<Record<MotivoNoCalculable, number>>;
}

export interface FiltrosLog05 {
  politica: 'todos' | 'kanban' | 'no-kanban';
  familia: FamiliaLog05 | 'todas';
  /** -1 = todas; 0 = sin región. */
  zona: number;
  /** 0 = todos. */
  producto: number;
}
export const FILTROS_VACIOS: FiltrosLog05 = { politica: 'todos', familia: 'todas', zona: -1, producto: 0 };

export const pasaProducto = (p: ProductoVista, f: Pick<FiltrosLog05, 'politica' | 'familia' | 'producto'>): boolean =>
  (f.politica === 'todos' || (f.politica === 'kanban') === p.kanban) && (f.familia === 'todas' || f.familia === p.familia) && (f.producto === 0 || f.producto === p.id);

export interface Resumen {
  grupo: GrupoLog05;
  hist: Histograma;
}

export function resumirRegistros(registros: RegistroVista[]): Resumen {
  const grupo = grupoVacio();
  const hist: Histograma = {};
  for (const r of registros) {
    for (const [d, c] of Object.entries(r.h)) {
      const dias = Number(d);
      agregarTramo(grupo, { cantidad: c, dias });
      hist[dias] = (hist[dias] ?? 0) + c;
    }
    for (const [m, c] of Object.entries(r.nc)) agregarTramo(grupo, { cantidad: c ?? 0, dias: null, motivo: m as MotivoNoCalculable });
  }
  return { grupo, hist };
}

/** Registros que pasan los filtros de producto y de zona. */
export function filtrar(registros: RegistroVista[], productos: Map<number, ProductoVista>, f: FiltrosLog05): RegistroVista[] {
  return registros.filter((r) => {
    const p = productos.get(r.p);
    return !!p && pasaProducto(p, f) && (f.zona === -1 || f.zona === r.z);
  });
}

/** Lunes (ISO) de la semana de una fecha YYYY-MM-DD. */
export function lunesDe(fecha: string): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export type Granularidad = 'dia' | 'semana' | 'mes';

/** Claves de agrupación del evolutivo: día, semana (lunes–domingo) o mes calendario, por fecha de despacho. */
export function claveGranularidad(fecha: string, g: Granularidad): string {
  return g === 'dia' ? fecha : g === 'semana' ? lunesDe(fecha) : fecha.slice(0, 7);
}

export function agruparPor(registros: RegistroVista[], clave: (r: RegistroVista) => string): Map<string, RegistroVista[]> {
  const m = new Map<string, RegistroVista[]>();
  for (const r of registros) {
    const k = clave(r);
    const l = m.get(k) ?? [];
    l.push(r);
    m.set(k, l);
  }
  return m;
}
