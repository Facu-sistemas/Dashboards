import { useEffect } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { exigirJson } from '@/lib/respuesta-no-json';
import type { ApiEnvelope } from './types';

export async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  // Con un error del servidor, el layout comprueba ya mismo si es que la base dejó de responder (ver BaseLayout).
  if (res.status >= 500) window.dispatchEvent(new Event('fl-error-servidor'));
  // Sesión vencida (el middleware redirige a /login) o ruta inexistente: llega HTML, no JSON.
  exigirJson(res);
  const body = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !body.ok || body.data === undefined) {
    throw new Error(body.error ?? `Request to ${path} failed`);
  }
  return body.data;
}

/** Prefijo de las respuestas que se guardan en el navegador para pintar al instante la próxima vez (ver `persistir`). */
export const PREFIJO_LOCAL = 'fl-q:';
const VIGENCIA_LOCAL_MS = 24 * 60 * 60_000;
const MAX_LOCAL_BYTES = 600_000;

/** Descarta lo guardado en el navegador (al forzar la sincronización o al cerrar sesión). */
export function borrarCacheLocal(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIJO_LOCAL)) localStorage.removeItem(k);
  } catch {
    /* sin localStorage */
  }
}

/**
 * Shared fetch-on-filter-change hook backing every table/chart in the dashboard.
 *
 * `persistir` (por defecto, las rutas de Logística salvo el avance de carga en vivo): la última respuesta se guarda en el navegador (24 hs) y, al abrir la pestaña, se
 * muestra al instante mientras se vuelve a pedir por detrás. Se carga después de montar y no en el render para no desfasar el HTML del servidor.
 */
export function useApiQuery<T>(queryKey: QueryKey, path: string, options?: { enabled?: boolean; persistir?: boolean; guardado?: boolean }) {
  const client = useQueryClient();
  const persistir = options?.persistir ?? (path.startsWith('/api/logistica-') && !/^\/api\/logistica-(carga(\?|$)|sync)/.test(path));
  const q = useQuery<T>({
    queryKey,
    queryFn: () => fetchJson<T>(path),
    placeholderData: (prev) => prev,
    enabled: options?.enabled ?? true,
  });

  useEffect(() => {
    if (!persistir || client.getQueryData(queryKey) !== undefined) return;
    try {
      const raw = localStorage.getItem(PREFIJO_LOCAL + path);
      if (!raw) return;
      const { data, t } = JSON.parse(raw) as { data: T; t: number };
      if (Date.now() - t > VIGENCIA_LOCAL_MS) return localStorage.removeItem(PREFIJO_LOCAL + path);
      client.setQueryData(queryKey, data, { updatedAt: t });
    } catch {
      /* dato guardado ilegible: se pide de nuevo */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, persistir]);

  useEffect(() => {
    if (!persistir || q.data === undefined || q.isPlaceholderData || !q.dataUpdatedAt) return;
    try {
      const txt = JSON.stringify({ data: q.data, t: q.dataUpdatedAt });
      if (txt.length > MAX_LOCAL_BYTES) return;
      try {
        localStorage.setItem(PREFIJO_LOCAL + path, txt);
      } catch {
        // Sin lugar: se vacía lo guardado y se reintenta una vez.
        borrarCacheLocal();
        localStorage.setItem(PREFIJO_LOCAL + path, txt);
      }
    } catch {
      /* no se pudo guardar: no pasa nada */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.dataUpdatedAt, path, persistir]);

  // `guardado`: mientras se calcula en vivo, se pinta lo último que quedó guardado en el servidor (ver conGuardado).
  const conGuardado = !!options?.guardado && (options.enabled ?? true);
  useEffect(() => {
    if (!conGuardado || client.getQueryData(queryKey) !== undefined) return;
    fetchJson<{ guardado: { datos: T; t: number } | null }>(`${path}${path.includes('?') ? '&' : '?'}guardado=1`)
      .then(({ guardado }) => {
        // Si el dato en vivo llegó antes, no se pisa.
        if (guardado && client.getQueryData(queryKey) === undefined) client.setQueryData(queryKey, guardado.datos, { updatedAt: guardado.t });
      })
      .catch(() => {
        /* sin dato guardado: se espera el cálculo en vivo */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, conGuardado]);

  return q;
}
