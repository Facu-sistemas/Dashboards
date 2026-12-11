import type { EmpleadoVacacionesRow } from '@/lib/odoo/rrhh-vacaciones';
import { formatAntiguedad, formatDias, formatFechaHora, formatFechaIso, formatHoras, formatWage } from './format';

interface Props {
  row: EmpleadoVacacionesRow;
  today: string;
}

interface Pieza {
  name: string;
  desde: string;
  hasta: string | null;
  total: number;
  usado: number;
}

/** Reparte las licencias entre las asignaciones igual que `saldoVigente` (la que vence antes y cubre la fecha, primero). */
function repartir(row: EmpleadoVacacionesRow): { piezas: Pieza[]; sinCubrir: number } {
  const piezas = row.asignaciones
    .map((a) => ({ name: a.name, desde: a.dateFrom ? a.dateFrom.slice(0, 10) : '0000-00-00', hasta: a.dateTo ? a.dateTo.slice(0, 10) : null, total: a.numberOfDays, usado: 0 }))
    .sort((a, b) => (a.hasta ?? '9999-99-99').localeCompare(b.hasta ?? '9999-99-99') || a.desde.localeCompare(b.desde));
  let sinCubrir = 0;
  for (const l of [...row.licenciasTomadas].sort((a, b) => a.dateFrom.localeCompare(b.dateFrom))) {
    const dia = l.dateFrom.slice(0, 10);
    let falta = l.numberOfDays;
    for (const p of piezas) {
      if (falta <= 0) break;
      const resto = p.total - p.usado;
      if (p.desde > dia || (p.hasta ?? '9999-99-99') < dia || resto <= 0) continue;
      const usa = Math.min(resto, falta);
      p.usado += usa;
      falta -= usa;
    }
    sinCubrir += Math.max(0, falta);
  }
  return { piezas: piezas.sort((a, b) => b.desde.localeCompare(a.desde)), sinCubrir };
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 text-sm text-slate-200">{value}</p>
    </div>
  );
}

export default function EmpleadoDetalle({ row, today }: Props) {
  const { piezas, sinCubrir } = repartir(row);
  const hoy = today.slice(0, 10);
  const anioPasado = String(Number(today.slice(0, 4)) - 1);
  const licenciasAnioPasado = row.licenciasTomadas.filter((l) => l.dateFrom.startsWith(anioPasado));

  return (
    <div className="border-t border-slate-800 bg-slate-950/60 p-4">
      <div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Contrato</h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Puesto" value={row.puesto ?? '—'} />
              <Field label="Antigüedad" value={formatAntiguedad(row.fechaIngreso, today)} />
              <Field label="Categoría de convenio" value={row.categoriaConvenio ?? '—'} />
              <Field label="Jornada" value={row.jornada ? `${row.jornada}${row.horasSemanales ? ` (${row.horasSemanales} hs/sem)` : ''}` : '—'} />
              {row.contrato ? (
                <>
                  <Field label="Salario (hr.contract)" value={formatWage(row.contrato.wage)} />
                  <Field label="Contrato desde" value={formatFechaIso(row.contrato.dateStart)} />
                </>
              ) : (
                <div className="col-span-2">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Contrato formal (hr.contract)</p>
                  <p className="mt-0.5 text-sm text-slate-500">Sin contrato cargado en Odoo para este empleado.</p>
                </div>
              )}
            </div>
          </section>

          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Horas cargadas</h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mes en curso (fichadas)" value={formatHoras(row.horasCargadasMes)} />
              <Field label="Total histórico (fichadas)" value={formatHoras(row.horasCargadasTotal)} />
              <Field
                label="Saldo banco de horas"
                value={
                  <span className={row.bancoHorasSaldo < 0 ? 'text-red-400' : undefined}>{formatHoras(row.bancoHorasSaldo)}</span>
                }
              />
            </div>
          </section>

          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Vacaciones — detalle</h4>
            <div className="flex flex-col gap-3 text-xs">
              <div className="rounded-lg border border-brand-500/30 bg-brand-500/5 p-3">
                <p className="mb-1 font-medium text-brand-300">Tomadas en {anioPasado} (año pasado)</p>
                {licenciasAnioPasado.length === 0 ? (
                  <p className="text-slate-400">No tomó vacaciones en {anioPasado}. Revisar antes de asignar.</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {licenciasAnioPasado.map((l, i) => (
                      <li key={i} className="flex justify-between gap-2 text-slate-200">
                        <span>
                          {formatFechaHora(l.dateFrom)} → {formatFechaHora(l.dateTo)}
                        </span>
                        <span className="shrink-0 text-slate-400">{formatDias(l.numberOfDays)} d</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-lg border border-slate-800 p-3">
                <p className="mb-1 flex justify-between font-medium text-slate-300">
                  <span>Saldo por asignación</span>
                  <span className={row.vacacionesSaldo < 0 ? 'text-red-400' : 'text-slate-100'} title="Mismo saldo que la columna Saldo de la lista.">
                    Saldo: {formatDias(row.vacacionesSaldo)} d
                  </span>
                </p>
                {row.asignaciones.length === 0 ? (
                  <p className="text-slate-600">Sin asignaciones cargadas.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {piezas.map((p, i) => {
                      const resto = p.total - p.usado;
                      const vencida = p.hasta !== null && p.hasta < hoy;
                      return (
                        <li key={i} className={`flex justify-between gap-2 ${vencida ? 'text-slate-500' : 'text-slate-300'}`} title={p.name}>
                          <span>
                            {p.desde === '0000-00-00' ? 'Sin fecha' : formatFechaIso(p.desde)}: asignados {formatDias(p.total)} d
                            {p.hasta ? ` · vence ${formatFechaIso(p.hasta)}` : ''}
                            {vencida ? ' (vencida)' : ''}
                          </span>
                          <span className="shrink-0 text-slate-400">
                            − {formatDias(p.usado)} usados = <span className={resto < 0 ? 'text-red-400' : 'text-slate-100'}>{formatDias(resto)} d</span>
                          </span>
                        </li>
                      );
                    })}
                    {sinCubrir > 0 && (
                      <li className="flex justify-between gap-2 text-red-400">
                        <span>Licencias sin asignación que las cubra</span>
                        <span className="shrink-0">− {formatDias(sinCubrir)} d</span>
                      </li>
                    )}
                  </ul>
                )}
              </div>
              <div>
                <p className="mb-1 text-slate-500">Licencias tomadas ({row.licenciasTomadas.length})</p>
                {row.licenciasTomadas.length === 0 ? (
                  <p className="text-slate-600">Sin licencias de vacaciones tomadas.</p>
                ) : (
                  <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto">
                    {row.licenciasTomadas.map((l, i) => (
                      <li key={i} className="flex justify-between gap-2 text-slate-300">
                        <span>
                          {formatFechaHora(l.dateFrom)} → {formatFechaHora(l.dateTo)}
                        </span>
                        <span className="shrink-0 text-slate-400">{formatDias(l.numberOfDays)} d</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
