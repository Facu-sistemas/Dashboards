import { getSupabaseAdminClient } from './admin';
import { cambiaElAhorro, type Mejora, type Proyecto } from '@/lib/desarrollo-producto';

/** Tablas creadas a mano con docs/desarrollo-producto.sql. Si todavía no existen, la lectura devuelve `disponible: false`. */
const PROYECTOS = 'desarrollo_proyectos';
const MEJORAS = 'desarrollo_mejoras';
const FALTA_TABLA = new Set(['PGRST205', '42P01']);

type Fila = Record<string, unknown>;

const aMejora = (r: Fila): Mejora => ({
  id: r.id as string,
  descripcion: r.descripcion as string,
  tipo: r.tipo as Mejora['tipo'],
  fecha: r.fecha as string,
  productos: (r.productos as Mejora['productos']) ?? [],
  costoAntes: Number(r.costo_antes),
  costoDespues: Number(r.costo_despues),
  notas: (r.notas as string) ?? '',
  cargadoPor: (r.cargado_por as string) ?? '',
  validadoPor: (r.validado_por as string | null) ?? null,
  validadoEn: (r.validado_en as string | null) ?? null,
});

const aProyecto = (r: Fila): Proyecto => ({
  id: r.id as string,
  nombre: r.nombre as string,
  responsable: (r.responsable as string) ?? '',
  inicio: r.inicio as string,
  objetivo: r.objetivo as string,
  etapas: (r.etapas as Proyecto['etapas']) ?? {},
  cancelado: (r.cancelado as string | null) ?? null,
  notas: (r.notas as string) ?? '',
});

async function leer<T>(tabla: string, orden: string, aFila: (r: Fila) => T): Promise<T[] | null> {
  const { data, error } = await getSupabaseAdminClient().from(tabla).select('*').order(orden, { ascending: true }).limit(1000);
  if (error) {
    if (FALTA_TABLA.has(error.code)) return null;
    throw new Error(`${tabla}: ${error.message}`);
  }
  return ((data ?? []) as Fila[]).map(aFila);
}

/** null = la tabla todavía no existe. */
export const leerProyectos = () => leer(PROYECTOS, 'objetivo', aProyecto);
export const leerMejoras = () => leer(MEJORAS, 'fecha', aMejora);

export async function guardarProyecto(p: Proyecto, usuario: string) {
  const { error } = await getSupabaseAdminClient().from(PROYECTOS).upsert({ ...p, actualizado_por: usuario, actualizado_en: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return { id: p.id };
}

/** Alta o edición. Si cambia algo que mueve el ahorro, la mejora vuelve a quedar pendiente de validación. */
export async function guardarMejora(m: Omit<Mejora, 'cargadoPor' | 'validadoPor' | 'validadoEn'>, usuario: string) {
  const db = getSupabaseAdminClient();
  const { data, error: e1 } = await db.from(MEJORAS).select('*').eq('id', m.id).maybeSingle();
  if (e1) throw new Error(e1.message);
  const antes = data ? aMejora(data as Fila) : null;
  const sigueValidada = !!antes?.validadoPor && !cambiaElAhorro(antes, m);
  const { error } = await db.from(MEJORAS).upsert({
    id: m.id,
    descripcion: m.descripcion,
    tipo: m.tipo,
    fecha: m.fecha,
    productos: m.productos,
    costo_antes: m.costoAntes,
    costo_despues: m.costoDespues,
    notas: m.notas,
    cargado_por: antes?.cargadoPor || usuario,
    validado_por: sigueValidada ? antes!.validadoPor : null,
    validado_en: sigueValidada ? antes!.validadoEn : null,
    actualizado_por: usuario,
    actualizado_en: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return { id: m.id };
}

export async function validarMejora(id: string, validar: boolean, usuario: string) {
  const { error } = await getSupabaseAdminClient()
    .from(MEJORAS)
    .update({ validado_por: validar ? usuario : null, validado_en: validar ? new Date().toISOString() : null })
    .eq('id', id);
  if (error) throw new Error(error.message);
  return { id };
}

export async function borrarDesarrollo(que: 'proyecto' | 'mejora', id: string) {
  const { error } = await getSupabaseAdminClient().from(que === 'proyecto' ? PROYECTOS : MEJORAS).delete().eq('id', id);
  if (error) throw new Error(error.message);
  return { id };
}
