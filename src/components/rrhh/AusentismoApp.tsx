import { Fragment, useMemo, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { formatDias, formatFechaIso } from './format';
import { ThOrden, ordenarFilas, useOrden } from './ordenar';
import { DIAS_ENFERMEDAD_LARGA, grupoDeMotivo, HORAS_DIA_AUSENTISMO, MOTIVOS, resumirAusentismo, type GrupoAusencia, type AusentismoEvento, type ResumenAus } from '@/lib/rrhh-ausentismo';
import type { RrhhAusentismoResult } from '@/lib/odoo/rrhh-ausentismo';

interface Props {
  /** Fecha de hoy (ISO) calculada en el servidor, para no depender de la zona horaria del navegador. */
  hoy: string;
}

type Alcance = 'dia' | 'q1' | 'q2' | 'mes' | 'rango';

const MAX_DIAS = 93;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const hs = (v: number) => `${formatDias(v)} hs`;
const pct1 = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
const selectClass = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 focus:border-brand-500 focus:outline-none';

function sumarDias(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}
function finDeMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
}
function etiquetaMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return `${MESES[m! - 1]} ${y}`;
}
function ultimosMeses(hoy: string, cantidad: number): string[] {
  let [y, m] = hoy.split('-').map(Number) as [number, number];
  const r: string[] = [];
  for (let i = 0; i < cantidad; i++) {
    r.push(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return r;
}
const tono = (v: number | null) => (v === null ? undefined : v > 0.05 ? 'text-rose-400' : v > 0.03 ? 'text-amber-400' : 'text-emerald-400');

function Tarjeta({
  titulo,
  resumen,
  detalle,
  activa,
  onClick,
  title,
  sinDato,
}: {
  titulo: string;
  resumen: ResumenAus;
  detalle: string;
  activa: boolean;
  onClick: () => void;
  title: string;
  sinDato?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rounded-lg border bg-slate-900 p-4 text-left transition hover:border-brand-500 ${activa ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-800'}`}
    >
      <p className="text-xs uppercase tracking-wide text-slate-500">{titulo}</p>
      <p className={`mt-1 text-2xl font-semibold ${tono(resumen.ausentismo) ?? 'text-slate-100'}`}>{resumen.ausentismo === null ? '—' : pct1(resumen.ausentismo)}</p>
      <p className="mt-0.5 text-xs text-slate-500">
        {resumen.ausentismo === null ? (sinDato ?? 'Sin horas para medir') : `${hs(Math.round(resumen.ausentesHs * 10) / 10)} de ${hs(Math.round(resumen.baseHs))} · presentismo ${pct1(1 - resumen.ausentismo)}`}
      </p>
      <p className="mt-0.5 text-xs text-slate-600">{detalle}</p>
    </button>
  );
}

function AusentismoInner({ hoy }: Props) {
  const ayer = sumarDias(hoy, -1);
  // Arranca en el mes del último día cerrado (el 1° de un mes, ayer es del mes anterior).
  const meses = useMemo(() => ultimosMeses(ayer, 6), [ayer]);
  const [mes, setMesState] = useState(meses[0]!);
  const inicioMes = `${mes}-01`;
  const finMes = finDeMes(mes);
  const ultimoCerrado = finMes < ayer ? finMes : ayer;

  const [alcance, setAlcance] = useState<Alcance>('mes');
  const [dia, setDia] = useState(ultimoCerrado);
  const [rDesde, setRDesde] = useState('');
  const [rHasta, setRHasta] = useState('');
  const [sector, setSector] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [grupo, setGrupo] = useState<GrupoAusencia | ''>('');
  const [abierto, setAbierto] = useState<Set<number>>(new Set());

  function cambiarMes(m: string) {
    const fin = finDeMes(m);
    setMesState(m);
    setAlcance('mes');
    setDia(fin < ayer ? fin : ayer);
  }

  const rangoActivo = rDesde !== '' && rHasta !== '' && rHasta >= rDesde;
  const desdeFetch = rangoActivo && rDesde < inicioMes ? rDesde : inicioMes;
  const hastaFetch = rangoActivo && rHasta > finMes ? rHasta : finMes;
  const diasFetch = Math.round((Date.parse(hastaFetch) - Date.parse(desdeFetch)) / 86_400_000) + 1;
  const rangoError = rDesde !== '' && rHasta !== '' && rHasta < rDesde ? 'La fecha "hasta" es anterior a "desde".' : diasFetch > MAX_DIAS ? `Entre el mes y el rango no pueden pasar ${MAX_DIAS} días.` : null;

  const query = useApiQuery<RrhhAusentismoResult>(['rrhh-ausentismo', desdeFetch, hastaFetch], `/api/rrhh-ausentismo?desde=${desdeFetch}&hasta=${hastaFetch}`, { enabled: !rangoError });
  const data = query.data;

  const q1 = { desde: inicioMes, hasta: `${mes}-15` };
  const q2 = { desde: `${mes}-16`, hasta: finMes };
  const rangoDe = (a: Alcance): { desde: string; hasta: string } =>
    a === 'dia' ? { desde: dia, hasta: dia } : a === 'q1' ? q1 : a === 'q2' ? q2 : a === 'rango' ? { desde: rDesde, hasta: rHasta } : { desde: inicioMes, hasta: finMes };

  const base = data?.base ?? [];
  const eventos = data?.eventos ?? [];
  const diasPorEmpleado = data?.diasPorEmpleado;
  const sectorSel = sector || undefined;
  const resumen = (a: Alcance, s: string | undefined = sectorSel) => {
    const r = rangoDe(a);
    return resumirAusentismo(base, eventos, r.desde, r.hasta, s);
  };

  const rangoSel = rangoDe(alcance === 'rango' && !rangoActivo ? 'mes' : alcance);
  const eventosSel = useMemo(
    () => eventos.filter((e) => e.fecha >= rangoSel.desde && e.fecha <= rangoSel.hasta && (!sector || e.sector === sector)),
    [eventos, rangoSel.desde, rangoSel.hasta, sector]
  );
  const resumenSel = resumirAusentismo(base, eventos, rangoSel.desde, rangoSel.hasta, sectorSel);

  const porMotivo = MOTIVOS.map((m) => ({ motivo: m, horas: eventosSel.filter((e) => e.motivo === m).reduce((s, e) => s + e.horas, 0) })).filter((m) => m.horas > 0);
  const totalAus = porMotivo.reduce((s, m) => s + m.horas, 0);
  const maxMotivo = Math.max(1, ...porMotivo.map((m) => m.horas));

  const grupos = (['controlable', 'inevitable'] as const).map((g) => {
    const horas = eventosSel.filter((e) => grupoDeMotivo(e.motivo) === g).reduce((s, e) => s + e.horas, 0);
    return { grupo: g, horas, pct: resumenSel.baseHs > 0 ? horas / resumenSel.baseHs : null, personas: new Set(eventosSel.filter((e) => grupoDeMotivo(e.motivo) === g).map((e) => e.empleadoId)).size };
  });

  const porSector = (data?.sectores ?? []).map((s) => ({ sector: s, ...resumirAusentismo(base, eventos, rangoSel.desde, rangoSel.hasta, s) })).filter((s) => s.baseHs > 0);

  const diasMes = useMemo(() => {
    const fechas = [...new Set(base.filter((b) => b.fecha >= inicioMes && b.fecha <= finMes).map((b) => b.fecha))].sort();
    return fechas.map((f) => ({ fecha: f, ...resumirAusentismo(base, eventos, f, f, sectorSel) }));
  }, [base, eventos, inicioMes, finMes, sectorSel]);
  const maxDia = Math.max(0.01, ...diasMes.map((d) => d.ausentismo ?? 0));

  interface PersonaAgg { id: number; nombre: string; sector: string; horas: number; pct: number | null; dias: number; motivos: Map<string, number>; eventos: AusentismoEvento[] }
  const personas = useMemo(() => {
    const m = new Map<number, PersonaAgg>();
    for (const e of eventosSel) {
      if (grupo && grupoDeMotivo(e.motivo) !== grupo) continue;
      const p = m.get(e.empleadoId) ?? { id: e.empleadoId, nombre: e.empleado, sector: e.sector, horas: 0, pct: null, dias: 0, motivos: new Map<string, number>(), eventos: [] };
      p.horas += e.horas;
      p.motivos.set(e.motivo, (p.motivos.get(e.motivo) ?? 0) + e.horas);
      p.eventos.push(e);
      m.set(e.empleadoId, p);
    }
    for (const p of m.values()) {
      p.dias = new Set(p.eventos.map((e) => e.fecha)).size;
      const podia = (diasPorEmpleado?.[p.id] ?? []).filter((f) => f >= rangoSel.desde && f <= rangoSel.hasta).length * HORAS_DIA_AUSENTISMO;
      p.pct = podia > 0 ? p.horas / podia : null;
    }
    return [...m.values()];
  }, [eventosSel, grupo, diasPorEmpleado, rangoSel.desde, rangoSel.hasta]);
  const { orden, alternar } = useOrden();
  const personasVista = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtradas = personas.filter((p) => !q || p.nombre.toLowerCase().includes(q));
    return ordenarFilas<PersonaAgg>(orden ? filtradas : [...filtradas].sort((a, b) => b.horas - a.horas), orden, {
      empleado: (p) => p.nombre,
      sector: (p) => p.sector,
      horas: (p) => p.horas,
      pct: (p) => p.pct,
      dias: (p) => p.dias,
    });
  }, [personas, busqueda, orden]);

  function toggle(id: number) {
    setAbierto((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const sinDatos = !!data && base.length === 0;
  const tituloAlcance =
    alcance === 'dia' ? `el ${formatFechaIso(dia)}` : alcance === 'q1' ? `la 1ª quincena de ${etiquetaMes(mes)}` : alcance === 'q2' ? `la 2ª quincena de ${etiquetaMes(mes)}` : alcance === 'rango' && rangoActivo ? `del ${formatFechaIso(rDesde)} al ${formatFechaIso(rHasta)}` : etiquetaMes(mes);
  const hastaTxt = data ? formatFechaIso(data.hasta) : '';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 text-sm text-slate-300">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs uppercase tracking-wide text-slate-500">Mes</span>
            <select value={mes} onChange={(e) => cambiarMes(e.target.value)} className={selectClass}>
              {meses.map((m) => (
                <option key={m} value={m}>
                  {etiquetaMes(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1" title="Filtra los números por centro de costo (Colchones, Living…).">
            <span className="text-xs uppercase tracking-wide text-slate-500">Sector</span>
            <select value={sector} onChange={(e) => setSector(e.target.value)} className={selectClass}>
              <option value="">Todos</option>
              {(data?.sectores ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1" title="Opcional: para un repaso puntual de un tramo que no es mes ni quincena. Vacío por defecto.">
            <span className="text-xs uppercase tracking-wide text-slate-500">Desde (opcional)</span>
            <input type="date" value={rDesde} onChange={(e) => setRDesde(e.target.value)} className={selectClass} />
          </label>
          <label className="flex flex-col gap-1" title="Opcional: para un repaso puntual de un tramo que no es mes ni quincena. Vacío por defecto.">
            <span className="text-xs uppercase tracking-wide text-slate-500">Hasta (opcional)</span>
            <input type="date" value={rHasta} onChange={(e) => setRHasta(e.target.value)} className={selectClass} />
          </label>
          {(rDesde || rHasta) && (
            <button type="button" onClick={() => { setRDesde(''); setRHasta(''); if (alcance === 'rango') setAlcance('mes'); }} className="rounded border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-brand-500">
              Borrar rango
            </button>
          )}
        </div>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {rangoError && <p className="rounded border border-rose-900 bg-rose-950/40 p-3 text-sm text-rose-300">{rangoError}</p>}
      {query.isError && !rangoError && <p className="rounded border border-rose-900 bg-rose-950/40 p-3 text-sm text-rose-300">No se pudo cargar el ausentismo. Probá de nuevo en un momento.</p>}

      {data && (
        <p className="text-xs text-slate-500">
          Se mide hasta el {hastaTxt}: el día en curso no cuenta hasta que cierra. {data.empleadosEvaluados} empleados. Antes del {formatFechaIso(data.inicioDatos).slice(0, 5)} no se mide: el fichaje estaba en prueba.{data.jornadaPerfecta.length > 0 && ` Cuentan con jornada perfecta (suman horas disponibles y nunca ausencia), por definición de Maxi: ${data.jornadaPerfecta.join(', ')}.`}
        </p>
      )}

      {query.isLoading ? (
        <div className="h-28 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : sinDatos ? (
        <p className="rounded border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">Sin datos de fichaje para medir en este período.</p>
      ) : (
        data && (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-5">
              <Tarjeta
                titulo="Día"
                resumen={resumen('dia')}
                detalle={formatFechaIso(dia)}
                activa={alcance === 'dia'}
                onClick={() => setAlcance('dia')}
                title="Ausentismo del día elegido en el gráfico de abajo (por defecto, el último día cerrado). Horas ausentes ÷ horas en las que se podía asistir ese día."
                sinDato={dia > data.hasta ? 'Día sin cerrar' : 'Fin de semana o feriado'}
              />
              <Tarjeta
                titulo="1ª quincena"
                resumen={resumen('q1')}
                detalle={`01–15 de ${MESES[Number(mes.slice(5)) - 1]}`}
                activa={alcance === 'q1'}
                onClick={() => setAlcance('q1')}
                title="Acumulado del 1 al 15: todas las horas ausentes ÷ todas las horas en las que se podía asistir en esos días."
                sinDato={q1.hasta < data.inicioDatos ? `Antes del ${formatFechaIso(data.inicioDatos).slice(0, 5)}: fichaje en prueba` : 'Sin datos'}
              />
              <Tarjeta
                titulo="2ª quincena"
                resumen={resumen('q2')}
                detalle={`16–${finMes.slice(8)} de ${MESES[Number(mes.slice(5)) - 1]}`}
                activa={alcance === 'q2'}
                onClick={() => setAlcance('q2')}
                title="Acumulado del 16 a fin de mes: todas las horas ausentes ÷ todas las horas en las que se podía asistir en esos días."
                sinDato={q2.desde > data.hasta ? 'Todavía no empezó' : 'Sin datos'}
              />
              <Tarjeta
                titulo="Mes"
                resumen={resumen('mes')}
                detalle={etiquetaMes(mes)}
                activa={alcance === 'mes'}
                onClick={() => setAlcance('mes')}
                title="Acumulado del mes hasta el último día cerrado. Es el indicador principal. Horas disponibles = días hábiles sin feriados × 8,30 hs × empleados."
                sinDato="Sin datos"
              />
              {rangoActivo && (
                <Tarjeta
                  titulo="Rango"
                  resumen={resumen('rango')}
                  detalle={`${formatFechaIso(rDesde)} – ${formatFechaIso(rHasta)}`}
                  activa={alcance === 'rango'}
                  onClick={() => setAlcance('rango')}
                  title="Ausentismo del rango Desde–Hasta que cargaste arriba."
                  sinDato="Sin datos"
                />
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {grupos.map((g) => {
                const inev = g.grupo === 'inevitable';
                return (
                  <button
                    key={g.grupo}
                    type="button"
                    aria-pressed={grupo === g.grupo}
                    onClick={() => setGrupo(grupo === g.grupo ? '' : g.grupo)}
                    title={`${inev ? `Accidente in itinere, accidente de trabajo, maternidad, enfermedad grave y enfermedad de ${DIAS_ENFERMEDAD_LARGA} días corridos o más (sumando las licencias renovadas una atrás de otra). Del día 1 al 29 cuenta como controlable; al llegar al día 30 pasan a inevitables también los días anteriores.\n\nSe reconocen por la descripción de la licencia en Odoo: «in itinere» para el accidente; «fractura», «quebradura», «operación», «cirugía», «accidente de tránsito» o «grave» para la enfermedad grave, que es inevitable desde el día 1.` : `Enfermedad no grave de menos de ${DIAS_ENFERMEDAD_LARGA} días corridos, permisos sin goce, faltas sin justificar, llegadas tarde y salidas anticipadas.`} Porcentaje sobre las mismas horas disponibles que el total: controlable + inevitable = ausentismo.\n\nClic para ver abajo solo a esas personas.`}
                    className={`rounded-lg border bg-slate-900 p-4 text-left transition hover:border-brand-500 ${grupo === g.grupo ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-800'}`}
                    style={{ textTransform: 'none', letterSpacing: 'normal' }}
                  >
                    <p className="text-xs uppercase tracking-wide text-slate-500">{inev ? 'Inevitable' : 'Controlable'}</p>
                    <p className="mt-1 text-2xl font-semibold text-slate-100">{g.pct === null ? '—' : pct1(g.pct)}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {hs(Math.round(g.horas * 10) / 10)} · {g.personas} {g.personas === 1 ? 'persona' : 'personas'} · {tituloAlcance}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">{inev ? `Accidentes, maternidad y enfermedad grave o de ${DIAS_ENFERMEDAD_LARGA}+ días` : 'Enfermedad corta, sin goce, faltas, tardanzas y salidas antes'}</p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <h3 className="mb-1 text-sm font-semibold text-slate-200">Ausentismo por día de {etiquetaMes(mes)}</h3>
              <p className="mb-3 text-xs text-slate-500">Tocá una barra para ver ese día. Solo días hábiles.</p>
              <div className="flex h-32 items-end gap-1">
                {diasMes.map((d) => (
                  <button
                    key={d.fecha}
                    type="button"
                    onClick={() => { setDia(d.fecha); setAlcance('dia'); }}
                    title={`${formatFechaIso(d.fecha)}: ${d.ausentismo === null ? 'sin datos' : `${pct1(d.ausentismo)} (${hs(d.ausentesHs)} de ${hs(Math.round(d.baseHs))})`}`}
                    className="group flex h-full flex-1 flex-col justify-end"
                  >
                    <span
                      className={`w-full rounded-t ${alcance === 'dia' && dia === d.fecha ? 'bg-brand-500' : 'bg-slate-600 group-hover:bg-slate-500'}`}
                      style={{ height: `${Math.max(2, ((d.ausentismo ?? 0) / maxDia) * 100)}%` }}
                    />
                  </button>
                ))}
              </div>
              <div className="mt-1 flex gap-1 text-[10px] text-slate-500">
                {diasMes.map((d) => (
                  <span key={d.fecha} className="flex-1 text-center">
                    {d.fecha.slice(8)}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
                <h3 className="mb-1 text-sm font-semibold text-slate-200">De dónde viene el ausentismo: por motivo</h3>
                <p className="mb-3 text-xs text-slate-500">
                  {tituloAlcance[0]!.toUpperCase() + tituloAlcance.slice(1)}: {resumenSel.ausentismo === null ? 'sin datos' : `${pct1(resumenSel.ausentismo)} (${hs(Math.round(resumenSel.ausentesHs * 10) / 10)})`}. El porcentaje es la parte de ese ausentismo.
                </p>
                {porMotivo.length === 0 ? (
                  <p className="text-sm text-slate-500">Sin ausencias en el período.</p>
                ) : (
                  <ul className="flex flex-col gap-2 text-sm">
                    {porMotivo.map((m) => (
                      <li
                        key={m.motivo}
                        title={`${m.motivo}: ${hs(Math.round(m.horas * 10) / 10)} ausentes, ${pct1(m.horas / totalAus)} del ausentismo y ${resumenSel.baseHs > 0 ? pct1(m.horas / resumenSel.baseHs) : '—'} de las horas disponibles.`}
                        className="grid grid-cols-[9rem_1fr_9rem] items-center gap-3"
                      >
                        <span className="text-slate-300">{m.motivo}</span>
                        <span className="h-2 rounded bg-slate-800">
                          <span className="block h-2 rounded bg-brand-500" style={{ width: `${(m.horas / maxMotivo) * 100}%` }} />
                        </span>
                        <span className="text-right tabular-nums text-slate-200">
                          {pct1(m.horas / totalAus)} <span className="text-xs text-slate-500">· {hs(Math.round(m.horas * 10) / 10)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
                <h3 className="mb-1 text-sm font-semibold text-slate-200">Por sector (centro de costo)</h3>
                <p className="mb-3 text-xs text-slate-500">Mismo período. Ausentismo de cada sector sobre sus propias horas disponibles.</p>
                <ul className="flex flex-col gap-2 text-sm">
                  {porSector
                    .sort((a, b) => (b.ausentismo ?? 0) - (a.ausentismo ?? 0))
                    .map((s) => (
                      <li
                        key={s.sector}
                        title={`${s.sector}: ${hs(Math.round(s.ausentesHs * 10) / 10)} ausentes de ${hs(Math.round(s.baseHs))} disponibles.`}
                        className="grid grid-cols-[9rem_1fr_9rem] items-center gap-3"
                      >
                        <button type="button" onClick={() => setSector(sector === s.sector ? '' : s.sector)} className={`truncate text-left hover:text-brand-400 ${sector === s.sector ? 'text-brand-400' : 'text-slate-300'}`}>
                          {s.sector}
                        </button>
                        <span className="h-2 rounded bg-slate-800">
                          <span className="block h-2 rounded bg-brand-500" style={{ width: `${Math.min(100, ((s.ausentismo ?? 0) / Math.max(0.01, ...porSector.map((x) => x.ausentismo ?? 0))) * 100)}%` }} />
                        </span>
                        <span className={`text-right tabular-nums ${tono(s.ausentismo) ?? 'text-slate-200'}`}>
                          {s.ausentismo === null ? '—' : pct1(s.ausentismo)} <span className="text-xs text-slate-500">· {hs(Math.round(s.ausentesHs * 10) / 10)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-200">Quién y cuándo</h3>
                  <p className="text-xs text-slate-500">Las personas con ausencias {grupo ? `${grupo === 'inevitable' ? 'inevitables' : 'controlables'} ` : ''}en {tituloAlcance}. Tocá una fila para ver los días.</p>
                </div>
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar persona…"
                  className={`w-52 placeholder:text-slate-600 ${selectClass}`}
                />
              </div>
              {personasVista.length === 0 ? (
                <p className="text-sm text-slate-500">Sin ausencias en el período.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <ThOrden col="empleado" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title="Empleado que fichó o que figura con ausencias en el período.">Empleado</ThOrden>
                        <ThOrden col="sector" orden={orden} alternar={alternar} className="px-3 py-2 font-medium" title="Centro de costo del empleado en Odoo (si no tiene, su departamento).">Sector</ThOrden>
                        <ThOrden col="horas" orden={orden} alternar={alternar} className="px-3 py-2 text-right font-medium" title="Horas ausentes en el período: licencias que cuentan (enfermedad, accidente, maternidad, sin goce), días sin fichada ni licencia, llegadas tarde y salidas antes de las 14:18 sin licencia.">Horas ausentes</ThOrden>
                        <ThOrden col="pct" orden={orden} alternar={alternar} className="px-3 py-2 text-right font-medium" title="Horas ausentes de la persona ÷ horas en las que esa persona podía asistir en el período (8,30 por día hábil, sin feriados). 100% = no vino ningún día.">% ausentismo</ThOrden>
                        <ThOrden col="dias" orden={orden} alternar={alternar} className="px-3 py-2 text-right font-medium" title="Cantidad de días distintos con alguna ausencia.">Días</ThOrden>
                        <th className="px-3 py-2 font-medium">Motivos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {personasVista.map((p) => (
                        <Fragment key={p.id}>
                          <tr onClick={() => toggle(p.id)} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40">
                            <td className="px-3 py-2 text-slate-200">{p.nombre}</td>
                            <td className="px-3 py-2 text-slate-400">{p.sector}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-amber-300">{hs(Math.round(p.horas * 10) / 10)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-200">{p.pct === null ? '—' : pct1(p.pct)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-300">{p.dias}</td>
                            <td className="px-3 py-2 text-slate-400">
                              {[...p.motivos.entries()].sort((a, b) => b[1] - a[1]).map(([m, h]) => `${m} ${formatDias(Math.round(h * 10) / 10)} hs`).join(' · ')}
                            </td>
                          </tr>
                          {abierto.has(p.id) && (
                            <tr className="border-t border-slate-800 bg-slate-950/40">
                              <td colSpan={6} className="px-3 py-3">
                                <table className="w-full max-w-3xl text-left text-xs">
                                  <thead className="uppercase tracking-wide text-slate-500">
                                    <tr>
                                      <th className="py-1 pr-3 font-medium">Fecha</th>
                                      <th className="py-1 pr-3 font-medium">Motivo</th>
                                      <th className="py-1 pr-3 text-right font-medium">Horas</th>
                                      <th className="py-1 font-medium">Detalle</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {p.eventos.map((e, i) => (
                                      <tr key={i} className="border-t border-slate-800">
                                        <td className="py-1 pr-3 text-slate-300">{formatFechaIso(e.fecha)}</td>
                                        <td className="py-1 pr-3 text-slate-200">{e.motivo}</td>
                                        <td className="py-1 pr-3 text-right tabular-nums text-slate-200">{hs(e.horas)}</td>
                                        <td className="py-1 text-slate-400">{e.detalle}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function AusentismoApp(props: Props) {
  return (
    <QueryProvider>
      <AusentismoInner {...props} />
    </QueryProvider>
  );
}
