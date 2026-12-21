import type { APIRoute } from 'astro';
import { searchRead } from '@/lib/odoo/client';

export const prerender = false;

/** Tipo de imagen por los primeros bytes (Odoo guarda la foto de la ficha como base64 sin decir el formato). */
function tipoImagen(b: Buffer): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49) return 'image/webp';
  return 'image/png';
}

// GET /api/dotacion-foto?id=123 — foto de la ficha del empleado en Odoo (hr.employee.image_128), solo lectura.
// Sin foto responde 404 y la pantalla muestra las iniciales. Solo para quien tenga acceso al área Producción.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('manufactura')) return new Response('No autorizado', { status: 403 });
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return new Response('Id inválido', { status: 400 });

  try {
    const rows = await searchRead<{ id: number; image_128: string | false }>({
      model: 'hr.employee',
      domain: [['id', '=', id]],
      fields: ['image_128'],
      limit: 1,
    });
    const b64 = rows[0]?.image_128;
    if (!b64) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=3600' } });
    const buf = Buffer.from(b64, 'base64');
    // Si la ficha no tiene foto, Odoo devuelve un dibujo genérico en SVG: se trata como «sin foto» y la pantalla muestra las iniciales.
    if (buf[0] === 0x3c) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=3600' } });
    return new Response(buf, {
      headers: { 'Content-Type': tipoImagen(buf), 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (e) {
    console.error('[dotacion-foto]', (e as Error).message);
    return new Response('No se pudo leer la foto', { status: 502 });
  }
};
