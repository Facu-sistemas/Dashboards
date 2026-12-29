import { useMemo, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import CabeceraPeriodo, { dentroDelLimite } from '@/components/gerencia/CabeceraPeriodo';
import { resumenCabeceraIndicador } from '@/components/gerencia/cabecera-indicador';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import RotacionAnual from './RotacionAnual';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { acumularRotacion, MOTIVOS_BAJA, MOTIVOS_FUERA_DEL_INDICE, ULTIMO_MES_HISTORICO, type MesRotacion } from '@/lib/rrhh-rotacion';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import type { MovimientoRotacion, RrhhRotacionResult } from '@/lib/odoo/rrhh-rotacion';
import { formatFechaIso } from './format';
import { ThOrden, ordenarFilas, useOrden } from './ordenar';

const IND = INDICADORES.find((i) => i.id === 'rotacion-personal')!;
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);

const FUENTE: Record<MesRotacion['fuente'], { label: string; clase: string; ayuda: string }> = {
  rrhh: { label: 'RRHH', clase: 'border border-slate-700 text-slate-300', ayuda: 'Dato fijo que pasó RRHH.' },
  odoo: { label: 'Odoo', clase: 'border border-[rgb(var(--status-green))] text-[rgb(var(--status-green))]', ayuda: 'Calculado con las fechas de ingreso y de baja de los empleados en Odoo.' },
};

function Kpi({ label, tip, valor, sub, color }: { label: string; tip: string; valor: string; sub?: string; color?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">
        <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
          {label}
        </Tip>
      </p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${color ?? 'text-slate-100'}`}>{valor}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function Th({ children, tip, izq }: { children: string; tip: string; izq?: boolean }) {
  return (
    <th className={`px-1.5 py-2 font-medium ${izq ? 'text-left' : 'text-right'}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">
        {children}
      </Tip>
    </th>
  );
}

function Inner() {
  const [anio, setAnio] = useState(() => new Date().getFullYear());
  const [per, setPer] = useState(periodoActual);
  const [tipo, setTipo] = useState<'baja' | 'alta'>('baja');
  const { orden, alternar } = useOrden();
  usePeriodoGerenciaDeUrl(setAnio, setPer);
  const q = useApiQuery<RrhhRotacionResult>(['rrhh-rotacion', anio], `/api/rrhh-rotacion?year=${anio}`);
  const d = q.data;

  const hoyAnio = new Date().getFullYear();
  const nMeses = anio < hoyAnio ? 12 : anio === hoyAnio ? new Date().getMonth() + 1 : 0;
  const idxs = idxsForPeriodo(per, nMeses);
  const serie = d?.serie ?? [];
  const hasta = idxs.length ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const delPeriodo = acumularRotacion(idxs.map((i) => serie[i] ?? null));
  const delAnio = acumularRotacion(serie.slice(0, hasta + 1));
  const cab = resumenCabeceraIndicador(
    IND,
    IND.objetivo,
    Array.from({ length: 12 }, (_, i) => ({ valor: serie[i]?.indice ?? null, enCurso: !!serie[i]?.enCurso })),
    nMeses,
    idxs,
  );
  const nombre = per === 'ACU' ? `enero a ${MESES[hasta]!.toLowerCase()}` : per.startsWith('M') ? MESES[hasta]!.toLowerCase() : `Q${per.slice(1)}`;
  const esMes = per.startsWith('M');
  const ultimo = serie[hasta] ?? null;
  const primero = idxs.length ? (serie[idxs[0]!] ?? null) : null;

  const claves = new Set(idxs.map((i) => `${anio}-${String(i + 1).padStart(2, '0')}`));
  const movimientos = useMemo(
    () =>
      ordenarFilas<MovimientoRotacion>(
        (d?.movimientos ?? []).filter((m) => m.tipo === tipo && claves.has(m.fecha.slice(0, 7))),
        orden,
        { nombre: (m) => m.nombre, sector: (m) => m.sector, fecha: (m) => m.fecha, motivo: (m) => m.motivo },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, tipo, orden, per, anio],
  );

  return (
    <div className="space-y-5">
      <CabeceraPeriodo
        titulo="Rotación de personal"
        anio={anio}
        onAnioChange={setAnio}
        aniosExtra={d?.anios}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador="Rotación mensual"
        {...cab}
        valores={{
          limite: IND.objetivo,
          meses: Array.from({ length: 12 }, (_, i) => {
            const m = serie[i];
            return { valor: m?.indice ?? null, detalle: m ? `${m.bajasIndice} bajas ÷ ${n1.format(m.promedio)} personas` : '' };
          }),
        }}
      />
      <div className="flex justify-end">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>

      {q.isError && <p className="rounded border border-rose-900 bg-rose-950/40 p-3 text-sm text-rose-300">No se pudieron leer los datos de rotación. {q.error instanceof Error ? q.error.message : ''}</p>}
      {!d && !q.isError && <p className="text-sm text-slate-500">Cargando…</p>}

      {d && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label={`Rotación ${nombre}`}
              tip={`Bajas del período, sin jubilaciones ni pases de pasante a efectivo, ÷ dotación promedio × 100.${esMes ? '' : ' En un período de varios meses, la dotación promedio es el promedio de las dotaciones promedio de cada mes.'}${esMes ? `\n\nObjetivo del Tablero central: hasta ${pct(IND.objetivo)} por mes.` : ''}`}
              valor={pct(delPeriodo?.indice)}
              sub={delPeriodo ? `${delPeriodo.bajasIndice} bajas ÷ ${n1.format(delPeriodo.promedio)} personas` : 'Sin datos'}
              color={esMes && delPeriodo?.indice != null ? (dentroDelLimite(delPeriodo.indice, IND.objetivo) ? 'text-[rgb(var(--status-green))]' : 'text-[rgb(var(--status-red))]') : undefined}
            />
            <Kpi
              label={hasta === 11 ? `Anual ${anio}` : `Acumulado ${anio}`}
              tip="Bajas desde enero hasta el último mes del período, sin jubilaciones ni pases a efectivo, ÷ dotación promedio de esos meses × 100. En diciembre es el índice anual. No es la suma ni el promedio de los índices mensuales."
              valor={pct(delAnio?.indice)}
              sub={delAnio ? `${delAnio.bajasIndice} bajas ÷ ${n1.format(delAnio.promedio)} personas` : 'Sin datos'}
            />
            <Kpi
              label="Altas y bajas"
              tip="Ingresos y egresos del período. Las bajas son todas, incluidas las jubilaciones y los pases a efectivo, que no cuentan en el índice."
              valor={delPeriodo ? `+${delPeriodo.altas} / −${delPeriodo.bajas}` : '—'}
              sub={primero && ultimo ? `de ${primero.dotInicio} a ${ultimo.dotFin} personas` : undefined}
            />
            <Kpi
              label="Activos hoy"
              tip={`Empleados activos en Odoo de la empresa Frontera Living S.A. No sale del reloj de fichadas y no incluye a los externos de la empresa Presupuesto ni a los tercerizados (${d.tercerizados.join(', ')}).${d.sinIngreso.length ? `\n\nSin fecha de ingreso en Odoo (se asumen presentes desde siempre): ${d.sinIngreso.join(', ')}.` : ''}`}
              valor={String(d.activosHoy)}
              sub={d.sinIngreso.length ? `${d.sinIngreso.length} sin fecha de ingreso` : undefined}
            />
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-normal uppercase text-slate-500">
                <tr>
                  <Th izq tip="Tocá un mes para verlo arriba.">Mes</Th>
                  <Th tip="Personas al cierre del mes anterior. Los 4 dueños tienen fecha de alta en enero de 2025, pero se cuentan desde enero de 2023 por decisión de Gastón.">Inicio</Th>
                  <Th tip="Ingresos del mes, por fecha de ingreso.">Altas</Th>
                  <Th tip="Todas las salidas del mes, por fecha de baja (el último día trabajado).">Bajas</Th>
                  {MOTIVOS_BAJA.map((m) => (
                    <Th key={m} tip={`${m === 'Otras' ? 'Bajas por otras causas o sin motivo cargado.' : m === 'Voluntaria' ? 'Renuncias y abandonos de trabajo.' : m === 'Despido' ? 'Con y sin causa.' : m === 'Pase a efectivo' ? 'Pasantes que pasaron a relación de dependencia.' : `Bajas del mes con motivo «${m}».`}${MOTIVOS_FUERA_DEL_INDICE.includes(m) ? ' Se muestra, pero no cuenta en el índice.' : ''}`}>
                      {m}
                    </Th>
                  ))}
                  <Th tip="Bajas − jubilaciones − pases a efectivo.">Bajas para índice</Th>
                  <Th tip="Inicio + altas − bajas. En el mes en curso, a hoy.">Final</Th>
                  <Th tip="(Inicio + final) ÷ 2.">Promedio</Th>
                  <Th tip="Bajas para índice ÷ promedio × 100.">Índice</Th>
                  <Th tip="Bajas para índice de enero a este mes ÷ promedio de las dotaciones promedio de esos meses × 100. Arranca de cero cada enero; en diciembre es el índice anual.">Acumulado</Th>
                  <Th izq tip="RRHH = dato fijo de la planilla de Juan (hasta diciembre de 2026, con datos al 24/12). Odoo = calculado.">Fuente</Th>
                </tr>
              </thead>
              <tbody>
                {serie.map((m, i) => {
                  if (!m) return null;
                  const f = FUENTE[m.fuente];
                  return (
                    <tr key={m.mes} className={`border-t border-slate-800 tabular-nums ${i === 11 ? 'border-t-2 border-t-slate-500 font-semibold' : ''} ${idxs.includes(i) ? 'bg-slate-800/50' : ''}`}>
                      <td className="whitespace-nowrap px-1.5 py-2">
                        <button type="button" onClick={() => setPer(`M${i}`)} className="text-slate-100 hover:text-brand-400 hover:underline">
                          {MESES[i]}
                        </button>
                        {m.enCurso && <span className="text-xs text-slate-500"> (en curso)</span>}
                      </td>
                      <td className="px-1.5 py-2 text-right text-slate-300">{m.dotInicio}</td>
                      <td className="px-1.5 py-2 text-right text-slate-300">{m.altas}</td>
                      <td className="px-1.5 py-2 text-right font-medium text-slate-100">{m.bajas}</td>
                      {MOTIVOS_BAJA.map((mo) => (
                        <td key={mo} className="px-1.5 py-2 text-right text-slate-400">
                          {m.motivos[mo] ?? <span className="text-slate-600">—</span>}
                        </td>
                      ))}
                      <td className="px-1.5 py-2 text-right font-medium text-slate-100">{m.bajasIndice}</td>
                      <td className="px-1.5 py-2 text-right text-slate-300">{m.dotFin}</td>
                      <td className="px-1.5 py-2 text-right text-slate-300">{n1.format(m.promedio)}</td>
                      <td className={`px-1.5 py-2 text-right font-semibold ${dentroDelLimite(m.indice, IND.objetivo) ? 'text-[rgb(var(--status-green))]' : 'text-[rgb(var(--status-red))]'}`}>{pct(m.indice)}</td>
                      <td className="px-1.5 py-2 text-right text-slate-300">{pct(acumularRotacion(serie.slice(0, i + 1))?.indice)}</td>
                      <td className="px-1.5 py-2">
                        <Tip text={f.ayuda} className={`inline-block cursor-help rounded px-1.5 py-0.5 text-xs ${f.clase}`}>
                          {f.label}
                        </Tip>
                      </td>
                    </tr>
                  );
                })}
                {serie.every((m) => !m) && (
                  <tr>
                    <td colSpan={18} className="px-3 py-6 text-center text-slate-500">
                      No hay datos de {anio}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <h3 className="text-sm font-medium text-slate-300">
                <Tip text="Personas con fecha de ingreso o de baja en el período elegido, según Odoo. Hasta diciembre de 2026 la tabla de arriba es el dato fijo de RRHH y puede no coincidir: Odoo no tiene todas las fechas." className="cursor-help border-b border-dotted border-slate-600">
                  Quiénes, {nombre} {anio}
                </Tip>
              </h3>
              <span className="inline-flex overflow-hidden rounded border border-slate-700 text-xs font-medium" role="group" aria-label="Movimiento">
                {(['baja', 'alta'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)} className={`px-3 py-1 ${tipo === t ? 'bg-brand-500 text-white' : 'text-slate-300 hover:text-slate-100'}`}>
                    {t === 'baja' ? 'Bajas' : 'Altas'}
                  </button>
                ))}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <ThOrden col="nombre" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title="Nombre en Odoo.">Empleado</ThOrden>
                    <ThOrden col="sector" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title="Departamento del empleado en Odoo.">Sector</ThOrden>
                    <ThOrden col="fecha" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title={tipo === 'baja' ? 'Fecha de salida cargada al archivar.' : 'Fecha de ingreso.'}>{tipo === 'baja' ? 'Fecha de baja' : 'Fecha de ingreso'}</ThOrden>
                    {tipo === 'baja' && <ThOrden col="motivo" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title="Motivo de salida elegido al archivar.">Motivo</ThOrden>}
                  </tr>
                </thead>
                <tbody>
                  {movimientos.map((m) => (
                    <tr key={m.id} className="border-t border-slate-800">
                      <td className="px-3 py-2 text-slate-100">{m.nombre}</td>
                      <td className="px-3 py-2 text-slate-400">{m.sector}</td>
                      <td className="px-3 py-2 tabular-nums text-slate-300">{formatFechaIso(m.fecha)}</td>
                      {tipo === 'baja' && <td className="px-3 py-2 text-slate-300">{m.motivo ?? 'Sin motivo'}</td>}
                    </tr>
                  ))}
                  {movimientos.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                        No hay {tipo === 'baja' ? 'bajas' : 'altas'} en Odoo en este período.{anio <= Number(ULTIMO_MES_HISTORICO.slice(0, 4)) - 1 && ' Los legajos se cargaron en Odoo a mediados de 2025: antes de eso no hay detalle por persona.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {d.excluidos.length > 0 && (
            <p className="text-xs text-slate-500">
              No se cuentan {d.excluidos.length} fichas archivadas de Odoo que parecen de prueba (sin fecha de ingreso ni departamento, o sin fecha de baja): {d.excluidos.join(', ')}.
            </p>
          )}

          <RotacionAnual anual={d.anual} limiteMensual={IND.objetivo} anio={anio} onElegir={setAnio} />
        </>
      )}
    </div>
  );
}

export default function RotacionApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
