/**
 * Comercial > Desarrollo de producto: cálculo puro de los dos indicadores del Tablero central (COM-05 ahorro por mejoras y COM-06
 * productos nuevos). Lo usan la pestaña y los resolvers del tablero, para que los dos números coincidan siempre.
 */

/** Etapas de un producto nuevo y el avance que se alcanza al TERMINAR cada una. Provisorias (29/12/2026): se cambian solo acá. */
export const ETAPAS = [
  { id: 'diseno', nombre: 'Diseño', pct: 20 },
  { id: 'prototipo', nombre: 'Prototipo', pct: 40 },
  { id: 'costeo', nombre: 'Costeo y ficha en Odoo', pct: 60 },
  { id: 'prueba', nombre: 'Prueba de producción', pct: 80 },
  { id: 'lanzado', nombre: 'Lanzado', pct: 100 },
] as const;
export type EtapaId = (typeof ETAPAS)[number]['id'];

export interface Proyecto {
  id: string;
  nombre: string;
  responsable: string;
  /** AAAA-MM-DD */
  inicio: string;
  /** Fecha objetivo de lanzamiento. */
  objetivo: string;
  /** Fecha en que se terminó cada etapa. Sin fecha = no terminada. */
  etapas: Partial<Record<EtapaId, string>>;
  /** Fecha en que se canceló: desde ese día deja de contar. */
  cancelado: string | null;
  notas: string;
}

export interface ProductoMejora {
  id: number;
  nombre: string;
}

export interface Mejora {
  id: string;
  descripcion: string;
  tipo: 'mp' | 'mo';
  /** Desde qué día se fabrica con el cambio. */
  fecha: string;
  productos: ProductoMejora[];
  /** Costo por unidad antes y después, los dos con los mismos precios de insumos. */
  costoAntes: number;
  costoDespues: number;
  notas: string;
  cargadoPor: string;
  validadoPor: string | null;
  validadoEn: string | null;
}

/** Unidades fabricadas de un producto (product.template) en un día. */
export interface Fabricado {
  producto: number;
  fecha: string;
  cantidad: number;
}

/** Último día que se mira para un mes: hoy en el mes en curso, fin de mes en los pasados, null si todavía no empezó. */
export function corteDelMes(mes: string, hoy: string): string | null {
  const actual = hoy.slice(0, 7);
  if (mes > actual) return null;
  if (mes === actual) return hoy;
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
}

const DIA = 86_400_000;

/** Fecha en que debería terminar cada etapa: el plazo del proyecto repartido según el % de avance de la etapa. */
export function vencimientoEtapa(p: Pick<Proyecto, 'inicio' | 'objetivo'>, pct: number): string {
  const ini = Date.parse(p.inicio);
  const dias = (Date.parse(p.objetivo) - ini) / DIA;
  return new Date(ini + Math.round((dias * pct) / 100) * DIA).toISOString().slice(0, 10);
}

export type EstadoProyecto = 'sin_empezar' | 'en_termino' | 'atrasado' | 'lanzado' | 'cancelado';

export interface AvanceProyecto {
  /** % de la etapa más avanzada ya terminada a la fecha de corte. */
  real: number;
  /** % que debería tener: la última etapa cuyo vencimiento ya pasó. */
  esperado: number;
  /** real ÷ esperado × 100, con tope 100. null = no entra en el indicador. */
  cumplimiento: number | null;
  estado: EstadoProyecto;
}

export function avanceProyecto(p: Proyecto, corte: string): AvanceProyecto {
  const real = Math.max(0, ...ETAPAS.filter((e) => p.etapas[e.id] && p.etapas[e.id]! <= corte).map((e) => e.pct));
  const esperado = Math.max(0, ...ETAPAS.filter((e) => vencimientoEtapa(p, e.pct) <= corte).map((e) => e.pct));
  if (p.cancelado && p.cancelado <= corte) return { real, esperado, cumplimiento: null, estado: 'cancelado' };
  if (p.inicio > corte && real === 0) return { real, esperado: 0, cumplimiento: null, estado: 'sin_empezar' };
  // Sin etapas vencidas ni terminadas no hay nada para medir: si contara como 100%, cada proyecto que arranca inflaría el promedio.
  const cumplimiento = real === 0 && esperado === 0 ? null : esperado === 0 ? 100 : Math.min(100, (real / esperado) * 100);
  const lanzado = p.etapas.lanzado;
  if (lanzado && lanzado <= corte) {
    // Los lanzados cuentan durante el año en que salieron.
    return { real, esperado, cumplimiento: lanzado.slice(0, 4) === corte.slice(0, 4) ? 100 : null, estado: 'lanzado' };
  }
  return { real, esperado, cumplimiento, estado: real >= esperado ? 'en_termino' : 'atrasado' };
}

export interface ResumenProyectos {
  /** Promedio del cumplimiento de los proyectos medibles (%). null = ninguno medible. */
  valor: number | null;
  medidos: number;
  atrasados: number;
  enCurso: number;
  lanzadosAnio: number;
}

export function resumenProyectos(proyectos: Proyecto[], corte: string): ResumenProyectos {
  const av = proyectos.map((p) => ({ p, a: avanceProyecto(p, corte) }));
  const medidos = av.flatMap(({ a }) => (a.cumplimiento == null ? [] : [a.cumplimiento]));
  return {
    valor: medidos.length ? medidos.reduce((s, v) => s + v, 0) / medidos.length : null,
    medidos: medidos.length,
    atrasados: av.filter(({ a }) => a.estado === 'atrasado').length,
    enCurso: av.filter(({ a }) => a.estado === 'atrasado' || a.estado === 'en_termino').length,
    lanzadosAnio: av.filter(({ p, a }) => a.estado === 'lanzado' && p.etapas.lanzado!.slice(0, 4) === corte.slice(0, 4)).length,
  };
}

/** Ahorro de una mejora en el año del corte: unidades fabricadas desde el cambio (y desde el 1 de enero) × ahorro por unidad. */
export function ahorroMejora(m: Mejora, fabricado: Fabricado[], corte: string): { unidades: number; ahorro: number } {
  const enero = `${corte.slice(0, 4)}-01-01`;
  const desde = m.fecha > enero ? m.fecha : enero;
  const ids = new Set(m.productos.map((p) => p.id));
  const unidades = fabricado.reduce((s, f) => (ids.has(f.producto) && f.fecha >= desde && f.fecha <= corte ? s + f.cantidad : s), 0);
  return { unidades, ahorro: unidades * (m.costoAntes - m.costoDespues) };
}

export interface ResumenMejoras {
  /** $ de las mejoras validadas que ya empezaron. null = no hay ninguna. */
  validado: number | null;
  pendiente: number;
  validadas: number;
  pendientes: number;
}

export function resumenMejoras(mejoras: Mejora[], fabricado: Fabricado[], corte: string): ResumenMejoras {
  const vigentes = mejoras.filter((m) => m.fecha <= corte);
  const val = vigentes.filter((m) => m.validadoPor);
  const pend = vigentes.filter((m) => !m.validadoPor);
  const suma = (l: Mejora[]) => l.reduce((s, m) => s + ahorroMejora(m, fabricado, corte).ahorro, 0);
  return { validado: val.length ? suma(val) : null, pendiente: suma(pend), validadas: val.length, pendientes: pend.length };
}

/** ¿Cambió algo que mueve el ahorro? Si es así, la validación anterior ya no vale. */
export function cambiaElAhorro(a: Mejora, b: Pick<Mejora, 'tipo' | 'fecha' | 'productos' | 'costoAntes' | 'costoDespues'>): boolean {
  const ids = (l: ProductoMejora[]) => l.map((p) => p.id).sort((x, y) => x - y).join();
  return a.tipo !== b.tipo || a.fecha !== b.fecha || a.costoAntes !== b.costoAntes || a.costoDespues !== b.costoDespues || ids(a.productos) !== ids(b.productos);
}

/** Lo que devuelve GET /api/desarrollo-producto. */
export interface DesarrolloRespuesta {
  disponible: boolean;
  mes: string;
  corte: string;
  hoy: string;
  proyectos: Proyecto[];
  mejoras: Mejora[];
  /** null = Odoo no respondió: no se puede calcular el ahorro. */
  fabricado: Fabricado[] | null;
}
