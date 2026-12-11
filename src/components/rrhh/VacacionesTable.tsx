import { useState } from 'react';
import type { EmpleadoVacacionesRow } from '@/lib/odoo/rrhh-vacaciones';
import EmpleadoDetalle from './EmpleadoDetalle';
import { formatDias, formatFechaIso } from './format';

interface Props {
  rows: EmpleadoVacacionesRow[];
  today: string;
}

// Misma grilla en el encabezado y en cada fila para que las columnas alineen.
const GRID = 'grid grid-cols-[minmax(0,2fr)_minmax(0,2.4fr)_5.5rem_4.5rem_4.5rem_4.5rem_8.5rem] items-center gap-x-4';

function AnomaliaBadge({ row }: { row: EmpleadoVacacionesRow }) {
  if (row.anomalia === 'negativo') {
    return <span className="inline-block whitespace-nowrap rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-400">Saldo negativo</span>;
  }
  if (row.anomalia === 'alto') {
    return <span className="inline-block whitespace-nowrap rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-400">Acumulación alta</span>;
  }
  return null;
}

export default function VacacionesTable({ rows, today }: Props) {
  const [expandedId, setExpandedId] = useState<number | null>(null);

  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-500">Sin empleados que coincidan con el filtro.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-[860px] flex-col gap-2">
        <div className={`${GRID} px-4 text-xs uppercase tracking-wide text-slate-500`}>
          <span title="Empleados activos de Odoo. Clic en la fila para ver contrato, horas y el detalle de vacaciones.">Empleado</span>
          <span title="Departamento del empleado en Odoo.">Departamento</span>
          <span title="Fecha de ingreso cargada en Odoo; define la antigüedad.">Ingreso</span>
          <span className="text-right" title="Días de vacaciones asignados con asignaciones validadas en Odoo (suma de todas las vigentes).">Asignados</span>
          <span className="text-right" title="Días de licencias de vacaciones validadas en Odoo.">Tomados</span>
          <span className="text-right" title="Asignados − tomados. Rojo: saldo negativo. Amarillo: acumulación alta.">Saldo</span>
          <span title="Anomalía detectada en el saldo de vacaciones (negativo o acumulación alta).">Estado</span>
        </div>
        {rows.map((row) => {
          const expanded = expandedId === row.id;
          const saldoColor = row.vacacionesSaldo < 0 ? 'text-red-400' : row.anomalia === 'alto' ? 'text-amber-400' : 'text-slate-200';
          return (
            <div key={row.id} className={`overflow-hidden rounded-lg border bg-slate-950/40 ${expanded ? 'border-brand-500/50' : 'border-slate-800 hover:border-slate-700'}`}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : row.id)}
                className={`${GRID} w-full px-4 py-2.5 text-left text-sm transition-colors hover:bg-slate-900/60`}
              >
                <span className="min-w-0 truncate text-slate-100">
                  {row.nombre}
                  {row.enLicenciaActualmente && (
                    <span className="ml-2 inline-block rounded-full bg-brand-500/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-400">de licencia</span>
                  )}
                </span>
                <span className="min-w-0 truncate text-slate-400" title={row.departamento ?? undefined}>{row.departamento ?? '—'}</span>
                <span className="text-slate-400">{formatFechaIso(row.fechaIngreso)}</span>
                <span className="text-right text-slate-300">{formatDias(row.vacacionesAsignadas)}</span>
                <span className="text-right text-slate-300">{formatDias(row.vacacionesTomadas)}</span>
                <span className={`text-right font-semibold ${saldoColor}`}>{formatDias(row.vacacionesSaldo)}</span>
                <span>
                  <AnomaliaBadge row={row} />
                </span>
              </button>
              {expanded && <EmpleadoDetalle row={row} today={today} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
