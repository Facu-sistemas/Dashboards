import { useEffect, useRef, useState, type ReactNode } from 'react';

export const inputCls =
  'rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none';
export const botonCls =
  'rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:border-brand-500 aria-pressed:text-brand-400';
export const primarioCls =
  'self-start rounded bg-brand-500 px-4 py-1.5 text-sm font-medium text-slate-950 transition-colors hover:bg-brand-400 disabled:cursor-not-allowed disabled:opacity-40';

/** Llamada a la API de administración: tira el mensaje de error del servidor si algo falla. */
export async function llamar<T = unknown>(ruta: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(ruta, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string; data?: T } | null;
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? 'No se pudo completar la acción.');
  return json.data as T;
}

export const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

export function FaltaSql() {
  return (
    <p className="rounded border border-status-yellow/40 bg-status-yellow/10 p-3 text-sm text-status-yellow">
      Falta correr <code>docs/administracion-dev.sql</code> en Supabase (SQL Editor). Hasta entonces esta parte no guarda nada.
    </p>
  );
}

export function Estado({ cargando, error }: { cargando: boolean; error: unknown }) {
  if (cargando) return <p className="text-sm text-slate-400">Cargando…</p>;
  return (
    <p role="alert" className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">
      {error instanceof Error ? error.message : 'No se pudieron cargar los datos.'}
    </p>
  );
}

export function Tarjeta({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h2 className="text-sm font-medium text-slate-300" title={ayuda}>{titulo}</h2>
      {children}
    </section>
  );
}

/** Usuario y contraseña listos para pegar en un mensaje. El aviso de "Copiado" es también el que leen los lectores de pantalla. */
export function CopiarAcceso({ username, password }: { username: string; password: string }) {
  const [aviso, setAviso] = useState('');
  const reloj = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reloj.current), []);

  async function copiar() {
    clearTimeout(reloj.current);
    try {
      await navigator.clipboard.writeText(`Usuario: ${username}\nContraseña: ${password}\n${window.location.origin}`);
      setAviso('Copiado ✓');
    } catch {
      setAviso('No se pudo copiar');
    }
    reloj.current = setTimeout(() => setAviso(''), 2000);
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={copiar} className={botonCls} title="Copia usuario, contraseña y dirección de la web, listo para pegar en un mensaje">
        Copiar acceso
      </button>
      <span role="status" className="text-xs text-slate-400">{aviso}</span>
    </span>
  );
}

/** 10 caracteres al azar, sin los que se confunden al dictarla (0/o, 1/l/i). */
export function generarPassword(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => letras[n % letras.length]).join('');
}
