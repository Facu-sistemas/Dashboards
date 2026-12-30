import { useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { TODAS_LAS_PESTANAS, haceCuanto, type UsoPestana } from '@/lib/admin-tipos';
import { Estado, FaltaSql, Tarjeta, botonCls, fechaHora } from './comunes';

function Inner() {
  const [dias, setDias] = useState(30);
  const q = useApiQuery<{ filas: UsoPestana[] | null }>(['admin-uso', dias], `/api/admin/panel?ver=uso&dias=${dias}`);
  if (!q.data) return <Estado cargando={q.isLoading} error={q.error} />;
  if (!q.data.filas) return <FaltaSql />;

  const porRuta = new Map(q.data.filas.map((f) => [f.ruta, f]));
  const filas = TODAS_LAS_PESTANAS.map((t) => ({ ...t, uso: porRuta.get(t.ruta) })).sort((a, b) => (b.uso?.visitas ?? 0) - (a.uso?.visitas ?? 0));
  const maximo = filas[0]?.uso?.visitas || 1;
  const sinUso = filas.filter((f) => !f.uso).length;

  return (
    <Tarjeta titulo="Uso por pestaña" ayuda="Veces que se abrió cada pestaña. No cuenta las cuentas dev ni lo que se mira con «Ver como».">
      <div className="flex flex-wrap items-center gap-2">
        {[7, 30, 90].map((n) => (
          <button key={n} type="button" aria-pressed={dias === n} onClick={() => setDias(n)} className={botonCls}>
            {n} días
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-500">{sinUso} de {filas.length} pestañas sin abrir en el período</span>
      </div>
      <div tabIndex={0} role="region" aria-label="Uso por pestaña" className="max-h-[70vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-900 text-left text-xs text-slate-400">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Pestaña</th>
              <th className="py-1.5 pr-3 text-right font-medium" title="Veces que se abrió o recargó la pestaña en el período">Visitas</th>
              <th className="py-1.5 pr-3 text-right font-medium" title="Cuentas distintas que la abrieron. Pasá el mouse por el número para ver cuáles.">Cuentas</th>
              <th className="py-1.5 pr-3 font-medium" title="Última vez que alguien la abrió, dentro del período">Última</th>
              <th className="w-1/4 py-1.5"><span className="sr-only">Proporción</span></th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.ruta} className={`border-t border-slate-800/60 ${f.uso ? 'text-slate-300' : 'text-slate-500'}`}>
                <td className="py-1.5 pr-3"><a href={`/${f.ruta}`} className="hover:text-brand-400">{f.area} › {f.nombre}</a></td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{(f.uso?.visitas ?? 0).toLocaleString('es-AR')}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums" title={f.uso?.cuentas.join(', ')}>{f.uso?.cuentas.length ?? 0}</td>
                <td className="whitespace-nowrap py-1.5 pr-3" title={f.uso && fechaHora(f.uso.ultima)}>{f.uso ? haceCuanto(f.uso.ultima) : 'Nadie'}</td>
                <td className="py-1.5">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-brand-500" style={{ width: `${((f.uso?.visitas ?? 0) / maximo) * 100}%` }} /></div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Tarjeta>
  );
}

export default function UsoAdmin() {
  return <QueryProvider><Inner /></QueryProvider>;
}
