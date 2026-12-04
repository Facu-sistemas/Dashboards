import { getSupabaseAdminClient } from './admin';
import type { DatosPostulacion, EstadoPostulacion, TipoCv } from '@/lib/postulaciones';
import { CV_MAX_BYTES, RETENCION_MESES, TIPOS_CV, detectarTipoCv } from '@/lib/postulaciones';

/**
 * Postulaciones de "Trabajá con nosotros". Tabla `rrhh_postulaciones` y bucket privado `rrhh-cvs`: se crean a mano con
 * docs/rrhh-postulaciones.sql. RLS default-deny; solo se accede desde el servidor con la service role.
 */

const TABLA = 'rrhh_postulaciones';
const BUCKET = 'rrhh-cvs';

export interface Postulacion {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string | null;
  localidad: string;
  area: string;
  experiencia: string | null;
  cvNombre: string | null;
  tieneCv: boolean;
  estado: EstadoPostulacion;
  nota: string | null;
  revisadoPor: string | null;
  revisadoEn: string | null;
  creadaEn: string;
}

export interface ListadoPostulaciones {
  /** `false` si falta correr el SQL: la pestaña avisa en vez de romperse. */
  disponible: boolean;
  error: string | null;
  postulaciones: Postulacion[];
}

const RUTA_PENDIENTE = /^pendientes\/[0-9a-f-]{36}\.(pdf|docx|jpg|png)$/;

/** Paso 1: link firmado de un solo uso para que el navegador suba el CV directo a Storage (carpeta pendientes/). */
export async function prepararSubidaCv(tipo: TipoCv): Promise<{ cvPath: string; subirUrl: string }> {
  const supabase = getSupabaseAdminClient();
  const cvPath = `pendientes/${crypto.randomUUID()}.${TIPOS_CV[tipo].ext}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(cvPath);
  if (error || !data) throw new Error(`No se pudo preparar la subida: ${error?.message}`);
  return { cvPath, subirUrl: data.signedUrl };
}

/**
 * Paso 2: guarda la postulación. Si trae un CV ya subido a pendientes/, revisa que sea de verdad lo que dice ser (por
 * los primeros bytes) y lo mueve a su carpeta final (aaaa/mm/id.ext). Si no pasa la revisión, lo borra.
 */
export async function guardarPostulacion(input: {
  datos: DatosPostulacion;
  cvPendiente: string | null;
  cvNombre: string | null;
  origen: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = getSupabaseAdminClient();
  const id = crypto.randomUUID();
  let cvPath: string | null = null;
  let cvTipo: TipoCv | null = null;

  if (input.cvPendiente) {
    const m = input.cvPendiente.match(RUTA_PENDIENTE);
    if (!m) return { ok: false, error: 'No encontramos el CV que subiste. Probá adjuntarlo de nuevo.' };
    const { data: blob, error } = await supabase.storage.from(BUCKET).download(input.cvPendiente);
    if (error || !blob) return { ok: false, error: 'No encontramos el CV que subiste. Probá adjuntarlo de nuevo.' };
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extEsperada = m[1] as TipoCv;
    const tipo = detectarTipoCv(bytes, `cv.${extEsperada}`);
    if (bytes.length > CV_MAX_BYTES || tipo !== extEsperada) {
      await supabase.storage.from(BUCKET).remove([input.cvPendiente]);
      return { ok: false, error: 'El archivo no es un PDF, Word o foto válido.' };
    }
    const mes = new Date().toISOString().slice(0, 7).replace('-', '/'); // aaaa/mm
    cvPath = `${mes}/${id}.${TIPOS_CV[tipo].ext}`;
    const movido = await supabase.storage.from(BUCKET).move(input.cvPendiente, cvPath);
    if (movido.error) throw new Error(`No se pudo mover el CV: ${movido.error.message}`);
    cvTipo = tipo;
  }

  const { error } = await supabase.from(TABLA).insert({
    id,
    nombre: input.datos.nombre,
    apellido: input.datos.apellido,
    telefono: input.datos.telefono,
    email: input.datos.email,
    localidad: input.datos.localidad,
    area: input.datos.area,
    experiencia: input.datos.experiencia,
    cv_path: cvPath,
    cv_nombre: cvPath ? (input.cvNombre ?? '').slice(0, 200) || null : null,
    cv_tipo: cvTipo ? TIPOS_CV[cvTipo].mime : null,
    consentimiento_en: new Date().toISOString(),
    origen: input.origen,
  });
  if (error) {
    if (cvPath) await supabase.storage.from(BUCKET).remove([cvPath]); // no dejar el CV huérfano
    throw new Error(`No se pudo guardar la postulación: ${error.message}`);
  }
  return { ok: true };
}

export async function listarPostulaciones(): Promise<ListadoPostulaciones> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from(TABLA)
    .select('id,nombre,apellido,telefono,email,localidad,area,experiencia,cv_path,cv_nombre,estado,nota,revisado_por,revisado_en,created_at')
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) return { disponible: false, error: error.message, postulaciones: [] };
  return {
    disponible: true,
    error: null,
    postulaciones: (data ?? []).map((r) => ({
      id: r.id,
      nombre: r.nombre,
      apellido: r.apellido,
      telefono: r.telefono,
      email: r.email,
      localidad: r.localidad,
      area: r.area,
      experiencia: r.experiencia,
      cvNombre: r.cv_nombre,
      tieneCv: Boolean(r.cv_path),
      estado: r.estado,
      nota: r.nota,
      revisadoPor: r.revisado_por,
      revisadoEn: r.revisado_en,
      creadaEn: r.created_at,
    })),
  };
}

/** Borra una postulación a pedido de RRHH: primero su CV de Storage y después la fila. No tiene vuelta atrás. */
export async function borrarPostulacion(id: string): Promise<boolean> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from(TABLA).select('cv_path').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  if (data.cv_path) {
    const borrado = await supabase.storage.from(BUCKET).remove([data.cv_path]);
    if (borrado.error) throw new Error(`No se pudo borrar el CV: ${borrado.error.message}`);
  }
  const { error: errFila } = await supabase.from(TABLA).delete().eq('id', id);
  if (errFila) throw new Error(errFila.message);
  return true;
}

export async function actualizarPostulacion(id: string, cambios: { estado?: EstadoPostulacion; nota?: string | null }, usuario: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase
    .from(TABLA)
    .update({ ...cambios, revisado_por: usuario, revisado_en: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * Limpieza diaria (cron): borra las postulaciones con más de RETENCION_MESES meses (fila y CV) y los CVs que quedaron en
 * pendientes/ hace más de un día (alguien adjuntó y no terminó de enviar).
 */
export async function limpiarPostulacionesViejas(ahora = new Date()): Promise<{ postulaciones: number; pendientes: number }> {
  const supabase = getSupabaseAdminClient();
  const limite = new Date(ahora);
  limite.setMonth(limite.getMonth() - RETENCION_MESES);

  let postulaciones = 0;
  for (;;) {
    const { data, error } = await supabase.from(TABLA).select('id,cv_path').lt('created_at', limite.toISOString()).limit(200);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    const archivos = data.map((r) => r.cv_path).filter((p): p is string => Boolean(p));
    if (archivos.length) {
      const borrado = await supabase.storage.from(BUCKET).remove(archivos);
      if (borrado.error) throw new Error(`No se pudieron borrar los CVs: ${borrado.error.message}`);
    }
    const ids = data.map((r) => r.id);
    const { error: errFilas } = await supabase.from(TABLA).delete().in('id', ids);
    if (errFilas) throw new Error(errFilas.message);
    postulaciones += ids.length;
    if (data.length < 200) break;
  }

  const ayer = ahora.getTime() - 24 * 60 * 60 * 1000;
  const { data: colgados } = await supabase.storage.from(BUCKET).list('pendientes', { limit: 1000 });
  const viejos = (colgados ?? []).filter((f) => f.created_at && Date.parse(f.created_at) < ayer).map((f) => `pendientes/${f.name}`);
  if (viejos.length) await supabase.storage.from(BUCKET).remove(viejos);

  return { postulaciones, pendientes: viejos.length };
}

/** Link firmado al CV, válido 5 minutos. */
export async function linkCv(id: string): Promise<string | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from(TABLA).select('cv_path').eq('id', id).maybeSingle();
  if (error || !data?.cv_path) return null;
  const firmado = await supabase.storage.from(BUCKET).createSignedUrl(data.cv_path, 300);
  return firmado.data?.signedUrl ?? null;
}
