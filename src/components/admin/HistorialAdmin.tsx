import { useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import type { CambioHistorial } from '@/lib/admin-tipos';
import { Estado, FaltaSql, Tarjeta, fechaHora, inputCls } from './comunes';

function Inner() {
  const q = useApiQuery<{ filas: CambioHistorial[] | null }>(['admin-historial'], '/api/admin/panel?ver=historial');
  const [busqueda, setBusqueda] = useState('');
  if (!q.data) return <Estado cargando={q.isLoading} error={q.error} />;
  if (!q.data.filas) return <FaltaSql />;
  const texto = busqueda.trim().toLowerCase();
  const filas = q.data.filas.filter((f) => !texto || `${f.actor} ${f.accion} ${f.cuenta} ${f.detalle}`.toLowerCase().includes(texto));
  return (
    <Tarjeta titulo="Historial de cambios" ayuda="Cada cambio hecho desde Administración en cuentas, permisos, carteles y mantenimiento. Se muestran los últimos 300.">
      <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por cuenta, acción o área…" aria-label="Buscar en el historial" className={inputCls} />
      {filas.length === 0 ? (
        <p className="text-sm text-slate-500">{texto ? 'Ningún cambio coincide.' : 'Todavía no hay cambios: se registran a partir de ahora.'}</p>
      ) : (
        <div tabIndex={0} role="region" aria-label="Historial de cambios" className="max-h-[70vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900 text-left text-xs text-slate-400">
              <tr>
                <th className="py-1.5 pr-3 font-medium" title="Hora de Argentina">Cuándo</th>
                <th className="py-1.5 pr-3 font-medium" title="Cuenta dev que hizo el cambio">Quién</th>
                <th className="py-1.5 pr-3 font-medium" title="Acción hecha desde Administración">Qué hizo</th>
                <th className="py-1.5 pr-3 font-medium" title="Cuenta afectada">Cuenta</th>
                <th className="py-1.5 font-medium" title="Áreas, minutos o texto del cambio">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} className="border-t border-slate-800/60 align-top text-slate-300">
                  <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">{fechaHora(f.en)}</td>
                  <td className="py-1.5 pr-3">{f.actor}</td>
                  <td className="py-1.5 pr-3">{f.accion}</td>
                  <td className="py-1.5 pr-3 font-medium text-slate-200">{f.cuenta || '—'}</td>
                  <td className="py-1.5 text-slate-400">{f.detalle || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}

export default function HistorialAdmin() {
  return <QueryProvider><Inner /></QueryProvider>;
}
