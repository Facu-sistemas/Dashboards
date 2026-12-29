import { useMemo, useState } from 'react';
import type { DehydratedState } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import DiasHabilesStrip from '@/components/gerencia/DiasHabilesStrip';
import EmpleadoCard from './EmpleadoCard';
import ParetoBanco from './ParetoBanco';
import { formatDias, formatFechaIso, formatHoras } from './format';
import { buildConvenioColors, convenioDe, cumplimiento, paretoBanco, resumirPorConvenio } from './resumen-utils';
import { addDaysIso, monthBounds } from '@/lib/date';
import { RRHH_VACACIONES_QUERY_KEY } from '@/lib/rrhh-vacaciones-ssr';
import { DIAS_ENFERMEDAD_LARGA, grupoDeMotivo, resumirAusentismo } from '@/lib/rrhh-ausentismo';
import type { RrhhAusentismoResult } from '@/lib/odoo/rrhh-ausentismo';
import type { EmpleadoVacacionesRow, RrhhVacacionesResult } from '@/lib/odoo/rrhh-vacaciones';

interface Props {
  /** Fecha de hoy (ISO) calculada en el servidor, para no depender de la zona horaria del navegador. */
  hoy: string;
  dehydratedState?: DehydratedState;
}

type Orden = 'banco-desc' | 'banco-asc' | 'horas-desc' | 'cumplimiento-asc' | 'nombre' | 'estado-fichaje';

/** Mismo criterio que el punto del avatar: fichado (0), sin fichar (1), sin datos biométricos (2). */
function rangoFichaje(r: EmpleadoVacacionesRow): number {
  if (!r.tieneBiometricos) return 2;
  return r.fichado ? 0 : 1;
}

const ORDEN_OPTIONS: { value: Orden; label: string }[] = [
  { value: 'banco-desc', label: 'Más horas a favor' },
  { value: 'banco-asc', label: 'Más horas en contra' },
  { value: 'horas-desc', label: 'Más horas cargadas (30 d)' },
  { value: 'cumplimiento-asc', label: 'Menor cumplimiento' },
  { value: 'nombre', label: 'Nombre (A-Z)' },
  { value: 'estado-fichaje', label: 'Estado de fichaje' },
];

function Kpi({ label, value, hint, tone, tip, href, onClick, abierto }: { label: string; value: string; hint?: string; tone?: string; tip?: string; href?: string; onClick?: () => void; abierto?: boolean }) {
  const Caja = href ? 'a' : onClick ? 'button' : 'div';
  const boton = onClick ? { type: 'button' as const, onClick, 'aria-expanded': abierto, 'aria-controls': 'pareto-banco', style: { textTransform: 'none', letterSpacing: 'normal' } as const } : {};
  return (
    <Caja
      href={href}
      {...boton}
      className={`block rounded-lg border bg-slate-900 p-4 text-left ${abierto ? 'border-brand-500' : 'border-slate-800'} ${href || onClick ? 'transition hover:border-brand-500' : ''}`}
    >
      <p className="text-xs uppercase tracking-wide text-slate-500">
        {tip ? (
          <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
            {label}
          </Tip>
        ) : (
          label
        )}
      </p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? 'text-slate-100'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </Caja>
  );
}

/**
 * Ausentismo del mes: la misma consulta y el mismo cálculo que la tarjeta «Mes» de RRHH > Ausentismo (comparte la cache), para que
 * los dos números coincidan siempre. Como allá, el mes es el del último día cerrado: el día 1 todavía muestra el mes anterior.
 */
function KpiAusentismo({ hoy }: { hoy: string }) {
  const mes = addDaysIso(hoy, -1).slice(0, 7);
  const desde = `${mes}-01`;
  const hasta = addDaysIso(monthBounds(mes).endExclusive, -1);
  const q = useApiQuery<RrhhAusentismoResult>(['rrhh-ausentismo', desde, hasta], `/api/rrhh-ausentismo?desde=${desde}&hasta=${hasta}`);
  const r = q.data ? resumirAusentismo(q.data.base, q.data.eventos, desde, hasta) : null;
  const v = r?.ausentismo ?? null;
  const controlable = r && r.baseHs > 0 ? q.data!.eventos.filter((e) => e.fecha >= desde && e.fecha <= hasta && grupoDeMotivo(e.motivo) === 'controlable').reduce((s, e) => s + e.horas, 0) / r.baseHs : 0;
  const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',')}%`;
  return (
    <Kpi
      label="Ausentismo"
      value={q.isLoading ? '…' : v === null ? '—' : pct(v)}
      hint={q.isError ? 'No se pudo cargar' : v === null ? (q.isLoading ? 'Cargando' : 'Sin datos') : `Controlable ${pct(controlable)}`}
      tone={v === null ? undefined : v > 0.05 ? 'text-rose-400' : v > 0.03 ? 'text-amber-400' : 'text-emerald-400'}
      href="/rrhh/ausentismo"
      tip={`Horas ausentes ÷ horas en las que se podía asistir en el mes${q.data ? `, medido hasta el ${formatFechaIso(q.data.hasta)}` : ''}. Es el mismo número que la tarjeta «Mes» de la pestaña Ausentismo.${r && v !== null ? `\n\n${formatHoras(Math.round(r.ausentesHs))} ausentes de ${formatHoras(Math.round(r.baseHs))}, sobre ${q.data!.empleadosEvaluados} personas que fichan. Presentismo ${pct(1 - v)}.\n\nControlable ${pct(controlable)}: enfermedad corta, sin goce, faltas, tardanzas y salidas anticipadas. Inevitable ${pct(v - controlable)}: accidente, maternidad y enfermedad de ${DIAS_ENFERMEDAD_LARGA} días o más.` : ''}\n\nCuenta enfermedad, accidente, maternidad, permisos sin goce, días sin fichar, llegadas tarde y salidas anticipadas. No cuenta vacaciones, banco de horas ni trámites.\n\nTocá la tarjeta para ver el detalle.`}
    />
  );
}

function ResumenInner({ hoy }: { hoy: string }) {
  const query = useApiQuery<RrhhVacacionesResult>(RRHH_VACACIONES_QUERY_KEY, '/api/rrhh-vacaciones');
  const [convenio, setConvenio] = useState('');
  const [departamento, setDepartamento] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [orden, setOrden] = useState<Orden>('banco-desc');

  const data = query.data;
  // "Ignorar" no aparece en el Resumen (sigue apareciendo en Vacaciones). "Reporte perfecto" aparece, pero sus horas no
  // entran en los KPIs ni en el orden por horas: de esas personas solo importa si están fichadas.
  const allRows = useMemo(() => (data?.rows ?? []).filter((r) => r.estadoResumen !== 'ignorar'), [data]);
  // El total de activos es el de Odoo para Frontera Living, estén o no en las tarjetas de abajo (los "Ignorar" también cuentan).
  const activos = useMemo(() => (data?.rows ?? []).filter((r) => r.activo && r.esFronteraLiving), [data]);
  const sinTarjeta = activos.filter((r) => r.estadoResumen === 'ignorar').map((r) => r.nombre);
  const externosConTarjeta = allRows.filter((r) => !r.esFronteraLiving).map((r) => r.nombre);
  const conHoras = useMemo(() => allRows.filter((r) => r.estadoResumen !== 'reporte_perfecto'), [allRows]);

  const colors = useMemo(() => buildConvenioColors(allRows), [allRows]);
  const convenios = useMemo(() => resumirPorConvenio(allRows), [allRows]);
  const departamentos = useMemo(
    () => [...new Set(allRows.map((r) => r.departamento).filter((d): d is string => Boolean(d)))].sort((a, b) => a.localeCompare(b, 'es')),
    [allRows]
  );
  const maxAbsBanco = useMemo(() => Math.max(0, ...conHoras.map((r) => Math.abs(r.bancoHorasSaldo))), [conHoras]);

  const pareto = useMemo(() => paretoBanco(conHoras), [conHoras]);
  const [verPareto, setVerPareto] = useState(false);

  const kpis = useMemo(() => {
    let aFavor = 0;
    let enContra = 0;
    let conSaldoPositivo = 0;
    let conSaldoNegativo = 0;
    // La licencia se cuenta sobre todos los activos; el resto de los KPIs, solo sobre quienes sí controlan horas.
    const deLicencia = activos.filter((r) => r.enLicenciaActualmente).length;
    for (const r of conHoras) {
      if (r.bancoHorasSaldo > 0) {
        aFavor += r.bancoHorasSaldo;
        conSaldoPositivo += 1;
      } else if (r.bancoHorasSaldo < 0) {
        enContra += -r.bancoHorasSaldo;
        conSaldoNegativo += 1;
      }
    }
    return {
      aFavor,
      enContra,
      conSaldoPositivo,
      conSaldoNegativo,
      deLicencia,
    };
  }, [activos, conHoras]);

  const rows = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtered = allRows.filter((r) => {
      if (convenio && convenioDe(r) !== convenio) return false;
      if (departamento && r.departamento !== departamento) return false;
      if (q && !r.nombre.toLowerCase().includes(q)) return false;
      return true;
    });
    // Para "reporte perfecto" las horas no cuentan: valen 0 y quedan al final al ordenar por cumplimiento.
    const perfecto = (r: (typeof filtered)[number]) => r.estadoResumen === 'reporte_perfecto';
    const banco = (r: (typeof filtered)[number]) => (perfecto(r) ? 0 : r.bancoHorasSaldo);
    const horas30 = (r: (typeof filtered)[number]) => (perfecto(r) ? 0 : r.horasCargadasMes);
    const cump = (r: (typeof filtered)[number]) => (perfecto(r) ? Infinity : cumplimiento(r) ?? Infinity);
    const sorters: Record<Orden, (a: (typeof filtered)[number], b: (typeof filtered)[number]) => number> = {
      'banco-desc': (a, b) => banco(b) - banco(a),
      'banco-asc': (a, b) => banco(a) - banco(b),
      'horas-desc': (a, b) => horas30(b) - horas30(a),
      'cumplimiento-asc': (a, b) => cump(a) - cump(b),
      nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
      'estado-fichaje': (a, b) => rangoFichaje(a) - rangoFichaje(b) || a.nombre.localeCompare(b.nombre, 'es'),
    };
    return filtered.sort(sorters[orden]);
  }, [allRows, convenio, departamento, busqueda, orden]);

  const selectClass =
    'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 focus:border-brand-500 focus:outline-none';

  return (
    <div className="flex flex-col gap-6">
      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {data && (
        <div title="Días hábiles del mes (lunes a viernes, sin feriados) que ya pasaron, contados hasta ayer, sobre el total del mes. Es el mismo criterio con el que se calcula el cumplimiento de horas.">
          <DiasHabilesStrip diasTranscurridos={[data.mes.diasHabiles]} diasTotal={[data.mes.diasHabilesTotal]} idxs={[0]} />
        </div>
      )}

      {query.isLoading ? (
        <div className="h-28 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi
            label="Empleados activos"
            value={formatDias(activos.length)}
            hint={`${kpis.deLicencia} de licencia hoy`}
            tip={`Empleados activos en Odoo de la empresa Frontera Living S.A. No incluye a los externos de la empresa Presupuesto ni a los tercerizados (Miranda Mario).${sinTarjeta.length ? `\n\nCuentan acá pero no tienen tarjeta abajo, porque están en «Ignorar» en RRHH > Administración (${sinTarjeta.length}): ${sinTarjeta.join(', ')}.` : ''}${externosConTarjeta.length ? `\n\nTienen tarjeta abajo pero no cuentan, por ser externos (${externosConTarjeta.length}): ${externosConTarjeta.join(', ')}.` : ''}`}
          />
          <KpiAusentismo hoy={hoy} />
          <Kpi
            label="Horas a favor"
            value={formatHoras(Math.round(kpis.aFavor))}
            hint={`${kpis.conSaldoPositivo} empleados`}
            tone="text-emerald-400"
          />
          <Kpi
            label="Horas en contra"
            value={formatHoras(Math.round(kpis.enContra))}
            hint={`${kpis.conSaldoNegativo} empleados`}
            tone="text-rose-400"
          />
          <Kpi
            label="Balance banco"
            value={`${kpis.aFavor - kpis.enContra > 0 ? '+' : ''}${formatHoras(Math.round(kpis.aFavor - kpis.enContra))}`}
            hint="A favor menos en contra"
          />
          <Kpi
            label="Pareto banco"
            value={`${pareto.dentro} de ${pareto.filas.length}`}
            hint="juntan el 80% a favor"
            tip={'De las personas con horas a favor, cuántas juntan el 80% de esas horas, empezando por la que más tiene. Sale del saldo de banco de horas de Odoo, con las mismas personas que «Horas a favor».\n\nTocá la tarjeta para ver el ranking.'}
            onClick={() => setVerPareto((v) => !v)}
            abierto={verPareto}
          />
        </div>
      )}

      {verPareto && data && <ParetoBanco pareto={pareto} onCerrar={() => setVerPareto(false)} />}

      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-end gap-4 text-sm text-slate-300">
          <label className="flex flex-col gap-1">
            Ordenar por
            <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className={`min-w-[12rem] ${selectClass}`}>
              {ORDEN_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Convenio
            <select value={convenio} onChange={(e) => setConvenio(e.target.value)} className={`min-w-[10rem] ${selectClass}`}>
              <option value="">Todos</option>
              {convenios.map((c) => (
                <option key={c.nombre} value={c.nombre}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Departamento
            <select value={departamento} onChange={(e) => setDepartamento(e.target.value)} className={`min-w-[12rem] ${selectClass}`}>
              <option value="">Todos</option>
              {departamentos.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Buscar
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre del empleado"
              className={`w-52 placeholder:text-slate-600 ${selectClass}`}
            />
          </label>
        </div>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      <div className="-mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>{data ? `${rows.length} de ${allRows.length} empleados` : ''} · El anillo muestra las horas fichadas sobre las del mes completo (días hábiles, sin feriados). El color dice si va al día: verde si fichó lo que le correspondía hasta ayer, amarillo o rojo si debe horas.</span>
        <span className="flex items-center gap-1.5">
          <span className="relative inline-flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          Fichado
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
          No fichado
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-flex h-2.5 w-2.5 rounded-full border-2 border-dashed border-slate-500" />
          Sin datos biométricos
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-flex rounded-full bg-emerald-500/10 px-1.5 text-[10px] font-medium text-emerald-300">Reporte perfecto</span>
          Solo se controla el fichaje, no las horas
        </span>
      </div>

      {query.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-52 animate-pulse-slow rounded-xl bg-slate-800/60" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Sin empleados que coincidan con el filtro.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map((r) => (
            <EmpleadoCard key={r.id} row={r} today={data?.generatedAt ?? ''} color={colors.get(convenioDe(r))!} maxAbsBanco={maxAbsBanco} diasHabilesMes={data?.mes.diasHabiles} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. Comparte query key con Vacaciones, así que navegar entre ambas pestañas no vuelve a pedir a Odoo. */
export default function ResumenApp({ hoy, dehydratedState }: Props) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <ResumenInner hoy={hoy} />
    </QueryProvider>
  );
}
