import type { APIRoute } from 'astro';
import { CV_MAX_BYTES, extensionCvPermitida, limpiarNombreArchivo, pareceBot, validarPostulacion } from '@/lib/postulaciones';

/** Tope del cuerpo del pedido: los datos de una postulación entran en pocos KB. */
const MAX_CUERPO = 16 * 1024;
import { guardarPostulacion, prepararSubidaCv } from '@/lib/supabase/rrhh-postulaciones';

export const prerender = false;

/**
 * /api/postulaciones — PÚBLICO (sin sesión, ver PUBLIC_PATHS en middleware.ts). Recibe "Trabajá con nosotros" del sitio
 * fronteraliving.com y lo guarda para RRHH > Postulaciones. Solo Supabase; no toca Odoo.
 *
 * Va en JSON (no como formulario clásico) por dos motivos: Astro rechaza los formularios enviados desde otro dominio
 * (security.checkOrigin) y Vercel corta los pedidos de más de 4,5 MB. Por eso el CV no pasa por acá:
 *   1. { accion: 'subir-cv', nombre, tamano } → devuelve un link firmado de un solo uso para subir el archivo directo a
 *      Supabase Storage (carpeta pendientes/).
 *   2. { accion: 'enviar', ...campos, cvPath? } → valida, revisa que el archivo sea de verdad un PDF/Word/imagen y
 *      guarda la postulación.
 *
 * Solo se aceptan pedidos desde los orígenes del sitio (POSTULACIONES_ORIGENES, separados por coma).
 */

const ORIGENES = (
  import.meta.env.POSTULACIONES_ORIGENES ||
  'https://fronteraliving.com,https://www.fronteraliving.com,https://prueba.fronteraliving.com,http://localhost:4321,http://localhost:4381'
)
  .split(',')
  .map((o: string) => o.trim())
  .filter(Boolean);

// Límite simple por IP (en memoria de cada instancia; frena ráfagas, no es una barrera absoluta).
const VENTANA_MS = 10 * 60 * 1000;
const MAX_POR_VENTANA = 8;
const pedidos = new Map<string, number[]>();
function superaLimite(ip: string, ahora: number): boolean {
  const previos = (pedidos.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  previos.push(ahora);
  pedidos.set(ip, previos);
  if (pedidos.size > 5000) pedidos.clear();
  return previos.length > MAX_POR_VENTANA;
}

function cors(origen: string | null): Record<string, string> {
  if (!origen || !ORIGENES.includes(origen)) return {};
  return {
    'Access-Control-Allow-Origin': origen,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export const OPTIONS: APIRoute = ({ request }) => new Response(null, { status: 204, headers: cors(request.headers.get('origin')) });

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const origen = request.headers.get('origin');
  const responder = (status: number, cuerpo: Record<string, unknown>) =>
    new Response(JSON.stringify(cuerpo), {
      status,
      headers: { ...cors(origen), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });

  if (!origen || !ORIGENES.includes(origen)) return responder(403, { ok: false, errores: { general: 'Origen no permitido.' } });

  // Solo JSON y chico: los datos de una postulación entran en pocos KB (el CV no pasa por acá).
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return responder(415, { ok: false, errores: { general: 'Formato no admitido.' } });
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_CUERPO) {
    return responder(413, { ok: false, errores: { general: 'El formulario es demasiado largo.' } });
  }
  let campos: Record<string, unknown>;
  try {
    const texto = await request.text();
    if (texto.length > MAX_CUERPO) throw new Error();
    const body: unknown = JSON.parse(texto);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    campos = body as Record<string, unknown>;
  } catch {
    return responder(400, { ok: false, errores: { general: 'El formulario llegó incompleto.' } });
  }

  const ahora = Date.now();
  if (superaLimite(clientAddress ?? 'desconocida', ahora)) {
    return responder(429, { ok: false, errores: { general: 'Recibimos varios envíos seguidos. Probá de nuevo en unos minutos.' } });
  }

  try {
    if (campos.accion === 'subir-cv') {
      const nombre = limpiarNombreArchivo(campos.nombre) ?? '';
      const tamano = Number(campos.tamano);
      if (!Number.isFinite(tamano) || tamano <= 0 || tamano > CV_MAX_BYTES) {
        return responder(400, { ok: false, errores: { cv: 'El CV pesa más de 5 MB.' } });
      }
      const ext = extensionCvPermitida(nombre);
      if (!ext) return responder(400, { ok: false, errores: { cv: 'El CV tiene que ser PDF, Word (.docx) o una foto (JPG o PNG).' } });
      const subida = await prepararSubidaCv(ext);
      return responder(200, { ok: true, ...subida });
    }

    if (campos.accion === 'enviar') {
      // A un bot se le responde "ok" para que no reintente; no se guarda nada.
      if (pareceBot(campos, ahora)) return responder(200, { ok: true });
      const validacion = validarPostulacion(campos);
      if (!validacion.ok) return responder(400, { ok: false, errores: validacion.errores });
      const cvPath = typeof campos.cvPath === 'string' && campos.cvPath ? campos.cvPath : null;
      const cvNombre = limpiarNombreArchivo(campos.cvNombre);
      const resultado = await guardarPostulacion({ datos: validacion.datos, cvPendiente: cvPath, cvNombre, origen });
      if (!resultado.ok) return responder(400, { ok: false, errores: { cv: resultado.error } });
      return responder(200, { ok: true });
    }
  } catch (err) {
    console.error('[postulaciones]', err);
    return responder(500, { ok: false, errores: { general: 'No pudimos guardar tu postulación. Probá de nuevo más tarde.' } });
  }

  return responder(400, { ok: false, errores: { general: 'Pedido inválido.' } });
};
