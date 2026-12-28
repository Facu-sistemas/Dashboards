/**
 * Cobertura de demanda del Kanban y exclusivos (spec Martín 24/12). Núcleo puro, sin Odoo.
 *  - Cobertura total = unidades pedidas de los SKU Kanban actuales ÷ unidades pedidas de TODOS los SKU de Colchones (incluye exclusivos).
 *  - Cobertura elegible = unidades pedidas de Kanban dentro del universo elegible ÷ unidades pedidas de todos los elegibles. El universo
 *    elegible deja afuera los exclusivos confirmados, los posibles exclusivos y los dudosos (sin historial suficiente).
 *  Nunca se mezclan los denominadores. Una clasificación manual prevalece sobre la inferencia.
 */

/** Unidades pedidas en 12 meses por debajo de las cuales no se infiere nada: queda "pendiente de clasificar". Parámetro a validar. */
export const MIN_UNIDADES_HISTORIAL = 20;
/** Concentración del cliente principal desde la cual se sugiere "posible exclusivo". Parámetro a validar. */
export const CONCENTRACION_EXCLUSIVO = 90;
export const VENTANA_DEMANDA_DIAS = 90;

export type ClaseExclusividad = 'propio' | 'exclusivo-confirmado' | 'posible-exclusivo' | 'pendiente';
export type OrigenClase = 'manual' | 'inferido';

export interface ClienteUnidades {
  id: number;
  nombre: string;
  unidades: number;
}

export interface ProductoDemanda {
  id: number;
  nombre: string;
  categoria: string;
  /** Política actual: Kanban = colchón sin la ruta MTO en Odoo. */
  kanban: boolean;
  /** Unidades pedidas confirmadas en la ventana móvil de 90 días (incluye la fecha de corte). */
  demanda90: number;
  /** Unidades pedidas confirmadas en 12 meses móviles, por cliente comercial raíz. */
  clientes12m: ClienteUnidades[];
}

export interface ReglaManual {
  patron: string;
  cliente: string;
  motivo: string;
}
export interface ClasificacionManual {
  confirmados: ReglaManual[];
  propios: ReglaManual[];
}

export interface ProductoClasificado extends ProductoDemanda {
  clase: ClaseExclusividad;
  origen: OrigenClase;
  motivo: string;
  demanda12m: number;
  nClientes12m: number;
  clientePrincipal: string | null;
  /** Participación (0–100) del cliente principal en las unidades de 12 meses. */
  concentracion: number | null;
  flujoDiario: number;
}

const coincide = (patron: string, nombre: string) => {
  try {
    return new RegExp(patron, 'i').test(nombre);
  } catch {
    return nombre.toLowerCase().includes(patron.toLowerCase());
  }
};

export function clasificarProducto(p: ProductoDemanda, manual: ClasificacionManual): ProductoClasificado {
  const clientes = [...p.clientes12m].filter((c) => c.unidades > 0).sort((a, b) => b.unidades - a.unidades);
  const demanda12m = clientes.reduce((a, c) => a + c.unidades, 0);
  const principal = clientes[0] ?? null;
  const concentracion = principal && demanda12m > 0 ? (principal.unidades / demanda12m) * 100 : null;
  const base = {
    ...p,
    demanda12m,
    nClientes12m: clientes.length,
    clientePrincipal: principal?.nombre ?? null,
    concentracion,
    flujoDiario: p.demanda90 / VENTANA_DEMANDA_DIAS,
  };
  const conf = manual.confirmados.find((r) => coincide(r.patron, p.nombre));
  if (conf) return { ...base, clase: 'exclusivo-confirmado', origen: 'manual', motivo: conf.motivo, clientePrincipal: principal?.nombre ?? conf.cliente };
  const prop = manual.propios.find((r) => coincide(r.patron, p.nombre));
  if (prop) return { ...base, clase: 'propio', origen: 'manual', motivo: prop.motivo };
  if (demanda12m < MIN_UNIDADES_HISTORIAL) return { ...base, clase: 'pendiente', origen: 'inferido', motivo: `Historial insuficiente: ${demanda12m} unidades en 12 meses (mínimo ${MIN_UNIDADES_HISTORIAL})` };
  if (clientes.length === 1 || (concentracion !== null && concentracion >= CONCENTRACION_EXCLUSIVO))
    return {
      ...base,
      clase: 'posible-exclusivo',
      origen: 'inferido',
      motivo: clientes.length === 1 ? 'Un solo cliente comercial en 12 meses' : `Un cliente concentra el ${concentracion!.toFixed(0)} % de las unidades de 12 meses`,
    };
  return { ...base, clase: 'propio', origen: 'inferido', motivo: `${clientes.length} clientes comerciales en 12 meses` };
}

export interface Cobertura {
  /** Unidades pedidas de los SKU Kanban actuales (90 d). */
  numTotal: number;
  /** Unidades pedidas de todos los SKU de Colchones (90 d). */
  denTotal: number;
  pctTotal: number | null;
  numElegible: number;
  denElegible: number;
  pctElegible: number | null;
  /** Unidades pedidas fuera del universo elegible y su proporción sobre el total. */
  excluidas: number;
  pctExcluidas: number | null;
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

export function cobertura(productos: ProductoClasificado[]): Cobertura {
  let numTotal = 0;
  let denTotal = 0;
  let numElegible = 0;
  let denElegible = 0;
  for (const p of productos) {
    denTotal += p.demanda90;
    if (p.kanban) numTotal += p.demanda90;
    if (p.clase === 'propio') {
      denElegible += p.demanda90;
      if (p.kanban) numElegible += p.demanda90;
    }
  }
  const excluidas = denTotal - denElegible;
  return { numTotal, denTotal, pctTotal: pct(numTotal, denTotal), numElegible, denElegible, pctElegible: pct(numElegible, denElegible), excluidas, pctExcluidas: pct(excluidas, denTotal) };
}

export const ETIQUETA_CLASE: Record<ClaseExclusividad, string> = {
  propio: 'Propio',
  'exclusivo-confirmado': 'Exclusivo confirmado',
  'posible-exclusivo': 'Posible exclusivo',
  pendiente: 'Pendiente de clasificar',
};

/** Acción sugerida para el cuadro de exclusivos. Nunca toca el MTO: solo recomienda revisar. */
export function accionExclusivo(p: ProductoClasificado): string {
  if (p.clase === 'exclusivo-confirmado') return p.kanban ? 'Revisar baja' : 'No sugerir alta';
  if (p.clase === 'posible-exclusivo') return p.kanban ? 'Validar' : 'No sugerir alta';
  return '';
}

/** Filas del cuadro de exclusivos: confirmados y probables, los de más demanda primero. */
export const filasExclusivos = (productos: ProductoClasificado[]) =>
  productos.filter((p) => p.clase === 'exclusivo-confirmado' || p.clase === 'posible-exclusivo').sort((a, b) => b.demanda90 - a.demanda90);
