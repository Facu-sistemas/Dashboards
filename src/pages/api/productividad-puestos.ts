import type { APIRoute } from 'astro';
import { getProductividadPuestos } from '@/lib/productividad-puestos';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import { handleApiRoute, jsonResponse } from '@/lib/api-helpers';
import { conGuardado } from '@/lib/gerencia-cache';

export const prerender = false;

// GET /api/productividad-puestos?mes=YYYY-MM — tiempo de producción vs. tiempo fichado. Solo dev o quien tenga el área Test (hay horas de personas).
export const GET: APIRoute = async (context) => {
  const u = context.locals.usuario;
  if (!u || (u.rol !== 'dev' && !u.areasPermitidas.includes('test'))) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  const pedido = context.url.searchParams.get('mes') ?? '';
  // «YYYY-MM» = un mes; «YYYY» = el año entero (evolutivo, trimestres y acumulado).
  const mes = /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(pedido) ? pedido : getArgentinaTodayIso().slice(0, 7);
  return handleApiRoute(() => conGuardado(context.url, `prod-puestos:${mes}`, () => getProductividadPuestos(mes)));
};
