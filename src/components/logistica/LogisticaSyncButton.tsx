import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { borrarCacheLocal } from '@/components/dashboard/useApiQuery';

/**
 * "Forzar sincronización" de Logística: el servidor descarta lo que guardó de Odoo y de la planilla de cargas (memoria y meses cerrados
 * guardados en Supabase), se borra lo guardado en el navegador y se vuelven a pedir todas las consultas de Logística. Tarda: recalcula todo.
 */
export default function LogisticaSyncButton() {
  const client = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sincronizar() {
    setSincronizando(true);
    setError(null);
    try {
      const res = await fetch('/api/logistica-sync?refresh=1', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('No se pudo sincronizar con Odoo.');
      borrarCacheLocal();
      await client.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? '').startsWith('logistica') });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      {error && <span className="text-xs text-red-400">{error}</span>}
      <button
        type="button"
        onClick={sincronizar}
        disabled={sincronizando}
        title="Descarta lo guardado de Odoo y de la planilla de cargas (también los meses cerrados) y recalcula todo desde cero. Tarda: usalo si corrigieron algo en Odoo o en la planilla y no se ve."
        className="flex items-center gap-1.5 whitespace-nowrap rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} aria-hidden="true">
          <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
          <path d="M16 16h5v5" />
        </svg>
        {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
      </button>
    </span>
  );
}
