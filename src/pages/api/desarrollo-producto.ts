import type { APIRoute } from 'astro';
import { z } from 'zod';
import { handleApiRoute, jsonResponse, ApiValidationError } from '@/lib/api-helpers';
import { hoyArgentina, mesDe } from '@/lib/calidad-sgc-mes';
import { corteDelMes, ETAPAS, type DesarrolloRespuesta } from '@/lib/desarrollo-producto';
import { puedeEditarDesarrollo, puedeValidarDesarrollo } from '@/lib/desarrollo-permisos';
import { getFabricadoPorDia } from '@/lib/odoo/desarrollo-producto';
import { borrarDesarrollo, guardarMejora, guardarProyecto, leerMejoras, leerProyectos, validarMejora } from '@/lib/supabase/desarrollo-producto';

export const prerender = false;

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha inválida').refine((f) => !Number.isNaN(Date.parse(f)), 'fecha inválida');
const pasada = fecha.refine((f) => f <= hoyArgentina(), 'no puede ser una fecha futura');

const proyecto = z
  .object({
    id: z.string().uuid(),
    nombre: z.string().trim().min(1, 'falta el nombre').max(200),
    responsable: z.string().trim().max(200),
    inicio: fecha,
    objetivo: fecha,
    etapas: z.object(Object.fromEntries(ETAPAS.map((e) => [e.id, pasada.optional()]))).strict(),
    cancelado: pasada.nullable(),
    notas: z.string().max(4000),
  })
  .refine((p) => p.objetivo > p.inicio, 'La fecha objetivo tiene que ser posterior al inicio');

const mejora = z
  .object({
    id: z.string().uuid(),
    descripcion: z.string().trim().min(1, 'falta qué se cambió').max(1000),
    tipo: z.enum(['mp', 'mo']),
    fecha,
    productos: z.array(z.object({ id: z.number().int().positive(), nombre: z.string().max(300) })).min(1, 'elegí al menos un producto').max(200),
    costoAntes: z.number().positive(),
    costoDespues: z.number().min(0),
    notas: z.string().max(4000),
  })
  .refine((m) => m.costoDespues < m.costoAntes, 'El costo de después tiene que ser menor que el de antes');

const cuerpo = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('proyecto'), datos: proyecto }),
  z.object({ accion: z.literal('mejora'), datos: mejora }),
  z.object({ accion: z.literal('validar'), id: z.string().uuid(), validar: z.boolean() }),
]);

const leerCuerpo = async <T,>(request: Request, esquema: z.ZodType<T>): Promise<T> => {
  const crudo = await request.json().catch(() => {
    throw new ApiValidationError('JSON inválido');
  });
  const r = esquema.safeParse(crudo);
  if (!r.success) throw new ApiValidationError(r.error.issues.slice(0, 3).map((i) => i.message).join('; '));
  return r.data;
};
const sinPermiso = (error: string) => jsonResponse({ ok: false, error }, { status: 403 });

// GET /api/desarrollo-producto?mes=AAAA-MM — proyectos, mejoras y unidades fabricadas del año de ese mes.
export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.usuario?.areasPermitidas.includes('comercial')) return sinPermiso('No autorizado');
  return handleApiRoute(async (): Promise<DesarrolloRespuesta> => {
    const hoy = hoyArgentina();
    const mes = url.searchParams.get('mes') || mesDe(hoy);
    const corte = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? corteDelMes(mes, hoy) : null;
    if (!corte) throw new ApiValidationError('Mes inválido');
    const [proyectos, mejoras] = await Promise.all([leerProyectos(), leerMejoras()]);
    const fabricado = await getFabricadoPorDia((mejoras ?? []).flatMap((m) => m.productos.map((p) => p.id)), Number(mes.slice(0, 4))).catch((err) => {
      console.error('[desarrollo-producto]', err);
      return null;
    });
    return { disponible: !!proyectos && !!mejoras, mes, corte, hoy, proyectos: proyectos ?? [], mejoras: mejoras ?? [], fabricado };
  });
};

// POST — { accion: 'proyecto' | 'mejora', datos } da de alta o edita; { accion: 'validar', id, validar } valida o saca la validación.
export const POST: APIRoute = async ({ locals, request }) => {
  const u = locals.usuario;
  if (!puedeEditarDesarrollo(u) && !puedeValidarDesarrollo(u)) return sinPermiso('Tu cuenta puede ver esta pestaña, pero no editarla');
  let falta: string | null = null;
  const res = await handleApiRoute(async () => {
    const b = await leerCuerpo(request, cuerpo);
    if (b.accion === 'validar') {
      if (!puedeValidarDesarrollo(u)) return void (falta = 'Tu cuenta no puede validar ahorros');
      return validarMejora(b.id, b.validar, u!.username);
    }
    if (!puedeEditarDesarrollo(u)) return void (falta = 'Tu cuenta no puede cargar proyectos ni mejoras');
    return b.accion === 'proyecto' ? guardarProyecto(b.datos, u!.username) : guardarMejora(b.datos, u!.username);
  });
  return falta ? sinPermiso(falta) : res;
};

// DELETE — { que: 'proyecto' | 'mejora', id }.
export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!puedeEditarDesarrollo(locals.usuario)) return sinPermiso('Tu cuenta no puede borrar');
  return handleApiRoute(async () => {
    const { que, id } = await leerCuerpo(request, z.object({ que: z.enum(['proyecto', 'mejora']), id: z.string().uuid() }));
    return borrarDesarrollo(que, id);
  });
};
