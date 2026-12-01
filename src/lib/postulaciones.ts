/**
 * Postulaciones de "Trabajá con nosotros" (fronteraliving.com/trabaja-con-nosotros). Reemplaza al sistema viejo de
 * rrhh.fronteraliving.com (PHP 2011): el postulante manda sus datos y el CV una sola vez, sin cuenta, y RRHH los ve en
 * RRHH > Postulaciones. Acá van las reglas puras (validación del formulario y del archivo), con tests.
 */

/** Áreas de interés: las mismas del sistema viejo (tbl_areas_interes), en el mismo orden salvo "Otros" al final. */
export const AREAS_POSTULACION = [
  'Tapicería',
  'Carpintería',
  'Corte y costura',
  'Mantenimiento',
  'Diseño',
  'Calidad',
  'Administración',
  'Otros',
] as const;
export type AreaPostulacion = (typeof AREAS_POSTULACION)[number];

export const ESTADOS_POSTULACION = ['nueva', 'vista', 'contactada', 'descartada'] as const;
export type EstadoPostulacion = (typeof ESTADOS_POSTULACION)[number];

export const CV_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Cuánto se guarda cada postulación (datos y CV). Pasado ese plazo el cron diario la borra: no se acumulan CVs y no se
 * guardan datos personales más de lo necesario (Ley 25.326). Decisión del usuario 04/12/2026: 12 meses.
 */
export const RETENCION_MESES = 12;

/** Tipos de CV aceptados, reconocidos por los primeros bytes (no por la extensión que manda el navegador). */
export const TIPOS_CV = {
  pdf: { mime: 'application/pdf', ext: 'pdf' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' },
  doc: { mime: 'application/msword', ext: 'doc' },
  jpg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
} as const;
export type TipoCv = keyof typeof TIPOS_CV;

export function detectarTipoCv(bytes: Uint8Array, nombre: string): TipoCv | null {
  const empieza = (...firma: number[]) => firma.every((b, i) => bytes[i] === b);
  if (empieza(0x25, 0x50, 0x44, 0x46)) return 'pdf'; // %PDF
  if (empieza(0xff, 0xd8, 0xff)) return 'jpg';
  if (empieza(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (empieza(0xd0, 0xcf, 0x11, 0xe0)) return /\.doc$/i.test(nombre) ? 'doc' : null; // OLE (Word 97-2003)
  if (empieza(0x50, 0x4b, 0x03, 0x04)) return /\.docx$/i.test(nombre) ? 'docx' : null; // ZIP (Word moderno)
  return null;
}

/** Tipo esperado según la extensión del nombre del archivo (antes de subirlo). */
export function extensionCvPermitida(nombre: string): TipoCv | null {
  const ext = nombre.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === 'jpeg') return 'jpg';
  return ext && ext in TIPOS_CV ? (ext as TipoCv) : null;
}

export interface DatosPostulacion {
  nombre: string;
  apellido: string;
  telefono: string;
  email: string | null;
  localidad: string;
  area: AreaPostulacion;
  experiencia: string | null;
}

export type ResultadoValidacion = { ok: true; datos: DatosPostulacion } | { ok: false; errores: Record<string, string> };

const limpiar = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Valida los campos del formulario. `campos` es lo que llega del FormData (strings). Devuelve los datos normalizados o un
 * mensaje por campo, en palabras para el postulante.
 */
export function validarPostulacion(campos: Record<string, unknown>): ResultadoValidacion {
  const errores: Record<string, string> = {};
  const nombre = limpiar(campos.nombre, 80);
  const apellido = limpiar(campos.apellido, 80);
  const telefono = limpiar(campos.telefono, 40);
  const emailCrudo = limpiar(campos.email, 120);
  const localidad = limpiar(campos.localidad, 120);
  const area = limpiar(campos.area, 40);
  const experiencia = typeof campos.experiencia === 'string' ? campos.experiencia.trim().slice(0, 2000) : '';

  if (nombre.length < 2) errores.nombre = 'Escribí tu nombre.';
  if (apellido.length < 2) errores.apellido = 'Escribí tu apellido.';
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 7 || digitos.length > 15) errores.telefono = 'Escribí un teléfono con característica, por ejemplo 3564 445900.';
  if (emailCrudo && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailCrudo)) errores.email = 'El email no parece válido.';
  if (localidad.length < 2) errores.localidad = 'Escribí en qué ciudad vivís.';
  if (!(AREAS_POSTULACION as readonly string[]).includes(area)) errores.area = 'Elegí un área.';
  if (campos.consentimiento !== 'si') errores.consentimiento = 'Necesitamos tu autorización para guardar tus datos.';

  if (Object.keys(errores).length > 0) return { ok: false, errores };
  return {
    ok: true,
    datos: {
      nombre,
      apellido,
      telefono,
      email: emailCrudo ? emailCrudo.toLowerCase() : null,
      localidad,
      area: area as AreaPostulacion,
      experiencia: experiencia || null,
    },
  };
}

/** Señales de envío automático: el campo trampa lleno o un formulario completado en menos de 3 segundos. */
export function pareceBot(campos: Record<string, unknown>, ahoraMs: number): boolean {
  if (typeof campos.sitio_web === 'string' && campos.sitio_web.trim() !== '') return true;
  const t = Number(campos.t);
  if (!Number.isFinite(t) || t <= 0) return false; // sin JS no hay marca de tiempo: no se descarta por eso
  return ahoraMs - t < 3000;
}
