import type { APIRoute } from 'astro';
import { getRrhhRotacion } from '@/lib/odoo/rrhh-rotacion';
import { ApiValidationError, handleApiRoute, jsonResponse } from '@/lib/api-helpers';

export const prerender = false;

// GET /api/rrhh-rotacion?year=YYYY  (solo lectura de Odoo). Trae nombres y motivos de baja: solo para quien tiene el área RRHH.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('rrhh')) return jsonResponse({ ok: false, error: 'Sin permiso para RRHH.' }, { status: 403 });
  return handleApiRoute(() => {
    const anio = Number(url.searchParams.get('year'));
    if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) throw new ApiValidationError('Parámetro year inválido');
    return getRrhhRotacion(anio);
  });
};
