import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { jsonResponse } from '@/lib/api-helpers';
import { AREA_SLUGS, getArea } from '@/lib/areas.config';
import { registrarCambio, soloDev } from '@/lib/supabase/admin-panel';

export const prerender = false;

const areaSlugSchema = z.string().refine((s) => AREA_SLUGS.includes(s), { message: 'area_slug inválido' });

const sesionMaxMinutosSchema = z.number().int().positive().nullable();

const createSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'El usuario solo puede tener minúsculas, números y guiones'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
  nombreCompleto: z.string().trim().optional(),
  areas: z.array(areaSlugSchema),
  sesionMaxMinutos: sesionMaxMinutosSchema.optional(),
});

const toggleAreaSchema = z.object({
  type: z.literal('toggleArea'),
  userId: z.string().uuid(),
  areaSlug: areaSlugSchema,
  activo: z.boolean(),
});

const setSessionLimitSchema = z.object({
  type: z.literal('setSessionLimit'),
  userId: z.string().uuid(),
  sesionMaxMinutos: sesionMaxMinutosSchema,
});

const setAreasSchema = z.object({
  type: z.literal('setAreas'),
  userId: z.string().uuid(),
  areaSlugs: z.array(areaSlugSchema),
});

const setLiderSchema = z.object({
  type: z.literal('setLider'),
  userId: z.string().uuid(),
  esLider: z.boolean(),
});

const setPasswordSchema = z.object({
  type: z.literal('setPassword'),
  userId: z.string().uuid(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
});

const setSuspendidaSchema = z.object({
  type: z.literal('setSuspendida'),
  userId: z.string().uuid(),
  suspendida: z.boolean(),
});

const patchSchema = z.discriminatedUnion('type', [
  toggleAreaSchema,
  setAreasSchema,
  setSessionLimitSchema,
  setLiderSchema,
  setPasswordSchema,
  setSuspendidaSchema,
]);

const nombresAreas = (slugs: string[]) => slugs.map((s) => getArea(s)?.name ?? s).join(', ');

const deleteSchema = z.object({
  userId: z.string().uuid(),
});

// POST /api/admin/usuarios — crea una cuenta de área: usuario en Supabase Auth + perfiles + permisos_modulo.
export const POST: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return jsonResponse({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 });
  }

  const { username, password, nombreCompleto, areas, sesionMaxMinutos } = parsed.data;
  const email = `${username}@interno.com`;
  const admin = getSupabaseAdminClient();

  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (createError) {
    return jsonResponse({ ok: false, error: createError.message }, { status: 400 });
  }

  const { error: perfilError } = await admin.from('perfiles').insert({
    id: created.user.id,
    username,
    nombre_completo: nombreCompleto || null,
    rol: 'usuario',
    sesion_max_minutos: sesionMaxMinutos ?? null,
  });
  if (perfilError) {
    // Sin perfil no hay cuenta usable — no dejar un usuario de Auth huérfano.
    await admin.auth.admin.deleteUser(created.user.id);
    return jsonResponse({ ok: false, error: perfilError.message }, { status: 400 });
  }

  if (areas.length > 0) {
    const rows = areas.map((area_slug) => ({ user_id: created.user.id, area_slug, activo: true }));
    const { error: permisosError } = await admin.from('permisos_modulo').insert(rows);
    if (permisosError) {
      return jsonResponse({ ok: false, error: permisosError.message }, { status: 400 });
    }
  }

  await registrarCambio(context.locals.usuario!.username, 'Creó la cuenta', username, areas.length ? `Áreas: ${nombresAreas(areas)}` : 'Sin áreas');
  return jsonResponse({ ok: true, data: { id: created.user.id, username } });
};

// PATCH /api/admin/usuarios — acciones sobre un usuario existente: togglear (upsert) el permiso de un
// área, fijar el conjunto completo de áreas de una vez, o fijar/quitar su límite de sesión.
export const PATCH: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonResponse({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 });
  }

  const admin = getSupabaseAdminClient();
  const { data: cuenta } = await admin.from('perfiles').select('username, rol').eq('id', parsed.data.userId).maybeSingle();
  if (!cuenta) return jsonResponse({ ok: false, error: 'La cuenta no existe' }, { status: 404 });
  const registrar = (accion: string, detalle = '') => registrarCambio(context.locals.usuario!.username, accion, cuenta.username, detalle);

  if (parsed.data.type === 'setPassword' || parsed.data.type === 'setSuspendida') {
    // Igual que al borrar: una cuenta dev no se toca desde acá, para no quedarse afuera del panel.
    if (cuenta.rol === 'dev') return jsonResponse({ ok: false, error: 'No se puede hacer con una cuenta dev' }, { status: 400 });
    const cambio =
      parsed.data.type === 'setPassword'
        ? { password: parsed.data.password }
        : { ban_duration: parsed.data.suspendida ? '876000h' : 'none' }; // 876000 h = 100 años
    const { error } = await admin.auth.admin.updateUserById(parsed.data.userId, cambio);
    if (error) return jsonResponse({ ok: false, error: error.message }, { status: 400 });
    await registrar(parsed.data.type === 'setPassword' ? 'Cambió la contraseña' : parsed.data.suspendida ? 'Suspendió la cuenta' : 'Reactivó la cuenta');
    return jsonResponse({ ok: true });
  }

  if (parsed.data.type === 'toggleArea') {
    const { error } = await admin
      .from('permisos_modulo')
      .upsert(
        { user_id: parsed.data.userId, area_slug: parsed.data.areaSlug, activo: parsed.data.activo },
        { onConflict: 'user_id,area_slug' }
      );
    if (error) {
      return jsonResponse({ ok: false, error: error.message }, { status: 400 });
    }
    await registrar(parsed.data.activo ? 'Dio acceso' : 'Sacó acceso', nombresAreas([parsed.data.areaSlug]));
    return jsonResponse({ ok: true });
  }

  if (parsed.data.type === 'setAreas') {
    // Fija el conjunto completo de áreas de una sola vez: todas las áreas del config quedan activas o no
    // según estén en la lista (así "Ninguna" también desactiva las que ya existían en la tabla).
    const habilitadas = new Set(parsed.data.areaSlugs);
    const { data: previas } = await admin.from('permisos_modulo').select('area_slug').eq('user_id', parsed.data.userId).eq('activo', true);
    const antes = new Set((previas ?? []).map((p) => p.area_slug as string));
    const rows = AREA_SLUGS.map((area_slug) => ({ user_id: parsed.data.userId, area_slug, activo: habilitadas.has(area_slug) }));
    const { error } = await admin.from('permisos_modulo').upsert(rows, { onConflict: 'user_id,area_slug' });
    if (error) {
      return jsonResponse({ ok: false, error: error.message }, { status: 400 });
    }
    const sumadas = AREA_SLUGS.filter((s) => habilitadas.has(s) && !antes.has(s));
    const sacadas = AREA_SLUGS.filter((s) => !habilitadas.has(s) && antes.has(s));
    if (sumadas.length) await registrar('Dio acceso', nombresAreas(sumadas));
    if (sacadas.length) await registrar('Sacó acceso', nombresAreas(sacadas));
    return jsonResponse({ ok: true });
  }

  if (parsed.data.type === 'setLider') {
    // Marca la cuenta como Líder: puede ver RRHH > Solicitudes y dar el segundo check. Requiere haber corrido docs/rrhh-solicitudes-doble-aprobacion.sql.
    const { error } = await admin.from('perfiles').update({ es_lider: parsed.data.esLider }).eq('id', parsed.data.userId);
    if (error) {
      return jsonResponse({ ok: false, error: error.message }, { status: 400 });
    }
    await registrar(parsed.data.esLider ? 'Marcó como líder' : 'Sacó la marca de líder');
    return jsonResponse({ ok: true });
  }

  const { error } = await admin
    .from('perfiles')
    .update({ sesion_max_minutos: parsed.data.sesionMaxMinutos })
    .eq('id', parsed.data.userId);
  if (error) {
    return jsonResponse({ ok: false, error: error.message }, { status: 400 });
  }
  await registrar('Cambió el límite de sesión', parsed.data.sesionMaxMinutos ? `${parsed.data.sesionMaxMinutos} minutos` : 'Sin límite');
  return jsonResponse({ ok: true });
};

// DELETE /api/admin/usuarios — borra la cuenta de Supabase Auth; perfiles y
// permisos_modulo caen solos por el "on delete cascade" del esquema.
export const DELETE: APIRoute = async (context) => {
  const denied = soloDev(context);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido' }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonResponse({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 });
  }

  const admin = getSupabaseAdminClient();

  // Nunca borrar una cuenta dev desde acá — evita quedarse sin nadie que
  // pueda entrar a este mismo panel.
  const { data: target } = await admin.from('perfiles').select('username, rol').eq('id', parsed.data.userId).single();
  if (target?.rol === 'dev') {
    return jsonResponse({ ok: false, error: 'No se puede borrar una cuenta dev desde acá' }, { status: 400 });
  }

  const { error } = await admin.auth.admin.deleteUser(parsed.data.userId);
  if (error) {
    return jsonResponse({ ok: false, error: error.message }, { status: 400 });
  }
  await registrarCambio(context.locals.usuario!.username, 'Borró la cuenta', target?.username ?? parsed.data.userId);
  return jsonResponse({ ok: true });
};
