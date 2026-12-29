import { Fragment } from 'react';
import Tip from '@/components/shared/Tip';
import type { EmpleadoVacacionesRow } from '@/lib/odoo/rrhh-vacaciones';
import { formatDias, formatHoras } from './format';
import type { paretoBanco } from './resumen-utils';

interface Props {
  pareto: ReturnType<typeof paretoBanco<EmpleadoVacacionesRow>>;
  onCerrar: () => void;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const sector = (d: string | null) => d?.split(' / ').pop() ?? 'Sin sector';

/** Pareto de horas a favor. Barras horizontales con el acumulado en columna: se leen los nombres y no hace falta un segundo eje. */
export default function ParetoBanco({ pareto, onCerrar }: Props) {
  const { filas, total, dentro } = pareto;
  const max = filas[0]?.horas ?? 1;
  const th = (texto: string, tip: string, clase = '') => (
    <th className={`sticky top-0 z-10 bg-slate-900 px-3 py-2 font-medium ${clase}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">
        {texto}
      </Tip>
    </th>
  );
  return (
    <section id="pareto-banco" aria-label="Pareto de banco de horas" className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Quiénes tienen más horas a favor</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {filas.length === 0
              ? 'Nadie tiene horas a favor.'
              : `${dentro} de ${filas.length} personas juntan el 80% de las ${formatHoras(Math.round(total))} a favor. Saldo actual, todos los sectores.`}
          </p>
        </div>
        <button type="button" onClick={onCerrar} className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-brand-500">
          Cerrar
        </button>
      </div>
      {filas.length > 0 && (
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                {th('#', 'Puesto de mayor a menor.', 'w-10 text-right')}
                {th('Empleado', 'Personas con saldo a favor. No incluye a los marcados «Ignorar» ni «Reporte perfecto» en Administración.')}
                {th('Horas a favor', 'Saldo actual del banco de horas en Odoo.', 'w-1/2')}
                {th('Acumulado', 'Parte de todas las horas a favor que suman esta persona y las de arriba.', 'text-right')}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <Fragment key={f.row.id}>
                  {i === dentro && (
                    <tr>
                      <td colSpan={4} className="border-y border-dashed border-slate-500 px-3 py-1 text-xs text-slate-400">
                        Hasta acá, el 80%. Los {filas.length - dentro} que siguen suman el resto.
                      </td>
                    </tr>
                  )}
                  <tr
                    className="hover:bg-slate-800/50"
                    title={`${f.row.nombre} (${sector(f.row.departamento)}): ${formatHoras(f.horas)} a favor, ${((f.horas / total) * 100).toFixed(1).replace('.', ',')}% del total`}
                  >
                    <td className="px-3 py-1 text-right text-xs tabular-nums text-slate-500">{i + 1}</td>
                    <td className="px-3 py-1">
                      <span className="text-slate-100">{f.row.nombre}</span> <span className="text-xs text-slate-500">{sector(f.row.departamento)}</span>
                    </td>
                    <td className="px-3 py-1">
                      <div className="flex items-center gap-2">
                        <span className="w-14 shrink-0 text-right tabular-nums text-slate-200">{f.horas < 0.05 ? '<0,1' : formatDias(f.horas)}</span>
                        <span className="h-3 flex-1">
                          <span className={`block h-full rounded-r ${f.dentro ? 'bg-brand-500' : 'bg-slate-600'}`} style={{ width: `${Math.max(0.5, (f.horas / max) * 100)}%` }} />
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-1 text-right tabular-nums text-slate-400">{pct(f.acumulado)}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
