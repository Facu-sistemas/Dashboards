/**
 * Memoria corta de "quién es" cada sesión, para que el middleware no repita los viajes a Supabase en cada pedido (las
 * pantallas que consultan solas y el Tablero central mandan decenas de pedidos seguidos con la misma sesión, y cada viaje
 * gasta CPU activa del plan de Vercel). La clave son las cookies de sesión completas: otra cookie, otra entrada.
 *
 * Costo asumido: un cambio de permisos, una cuenta borrada o una sesión revocada puede tardar hasta SESION_TTL_MS en
 * notarse. Por eso las rutas de administración no la usan (ver middleware.ts).
 */
export const SESION_TTL_MS = 60_000;
/** supabase-js renueva el token cuando le quedan menos de 90 s: desde antes de ese punto no se usa la memoria. */
const MARGEN_RENOVACION_MS = 120_000;
const MAX_ENTRADAS = 500;

interface Entrada<T> {
  valor: T;
  venceEn: number;
}

const memoria = new Map<string, Entrada<unknown>>();

/** Cookies de sesión de Supabase (sb-...) del header, en orden estable. null si no hay ninguna. */
export function claveSesion(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const partes = cookieHeader
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.startsWith('sb-'))
    .sort();
  return partes.length ? partes.join(';') : null;
}

export function leerSesion<T>(clave: string, ahora = Date.now()): T | undefined {
  const e = memoria.get(clave);
  if (!e) return undefined;
  if (e.venceEn <= ahora) {
    memoria.delete(clave);
    return undefined;
  }
  return e.valor as T;
}

/** `tokenVenceEn`: vencimiento del token en ms epoch. Si está por renovarse no se guarda nada. */
export function guardarSesion<T>(clave: string, valor: T, tokenVenceEn: number, ahora = Date.now()): void {
  const venceEn = Math.min(ahora + SESION_TTL_MS, tokenVenceEn - MARGEN_RENOVACION_MS);
  if (!(venceEn > ahora)) return;
  if (memoria.size >= MAX_ENTRADAS) {
    for (const [k, e] of memoria) if (e.venceEn <= ahora) memoria.delete(k);
    if (memoria.size >= MAX_ENTRADAS) memoria.clear();
  }
  memoria.set(clave, { valor, venceEn });
}

export function olvidarSesion(clave: string | null): void {
  if (clave) memoria.delete(clave);
}
