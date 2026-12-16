import { Fragment, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { formatDias, formatFechaIso } from './format';
import { ThOrden, ordenarFilas, useOrden } from './ordenar';
import { ultimasQuincenas } from './quincena-utils';
import { descargarExcelHorasExtras } from './horas-extras-excel';
import { quincenaAnterior } from '@/lib/rrhh-horas-extras-reglas';
import type { HorasExtrasResult, HorasExtrasRow } from '@/lib/odoo/rrhh-horas-extras';

interface Props {
  /** Fecha de hoy (ISO) calculada en el servidor, para no depender de la zona horaria del navegador. */
  hoy: string;
  /** Si puede editar excepciones y "a pagar" (cuenta rrhh y dev; las rutas lo vuelven a controlar). */
  puedeEditar?: boolean;
}

type Filtro = 'errores' | 'avisos' | null;

const selectClass = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
const EXCEPCION_TEXTO = { no_cobra: 'No cobra', solo_sabados: 'Solo sábados' } as const;
const TIPO_DIA = { habil: 'Hábil', sabado: 'Sábado', domingo: 'Domingo', feriado: 'Feriado' } as const;

const fechaHora = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const horas2 = (n: number) => n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "8,5" / "8.5" -> 8.5; vacío -> null; inválido -> undefined. */
function leerNumero(txt: string): number | null | undefined {
  const t = txt.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new Error('La sesión venció: volvé a entrar.');
  const json = (await res.json()) as { ok: boolean; error?: string };
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo guardar.');
}

function Kpi({ label, value, hint, title, tone, onClick, activo }: { label: string; value: string; hint?: string; title: string; tone?: string; onClick?: () => void; activo?: boolean }) {
  const cls = `rounded-lg border bg-slate-900 p-4 text-left ${activo ? 'border-brand-500' : 'border-slate-800'} ${onClick ? 'hover:border-brand-500' : ''}`;
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? 'text-slate-100'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </>
  );
  return onClick ? (
    <button type="button" className={cls} title={title} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls} title={title}>
      {body}
    </div>
  );
}

/** Celda "A pagar": muestra el valor y, si se puede editar, al hacer clic pide el número y el motivo del ajuste. */
function CeldaAPagar({ row, puedeEditar, disponible, onGuardar }: { row: HorasExtrasRow; puedeEditar: boolean; disponible: boolean; onGuardar: (valor: number | null, motivo: string | null) => Promise<void> }) {
  const [editando, setEditando] = useState(false);
  const [txt, setTxt] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ajustado = row.origenAPagar === 'persona';
  const hover = ajustado
    ? `Ajustado por ${row.ajuste!.por} el ${fechaHora(row.ajuste!.en)}. Calculado al guardar: ${formatDias(row.ajuste!.calculadoAlGuardar)}. Motivo: ${row.ajuste!.motivo}`
    : 'Lo que se liquida. Si no lo tocás, es igual a Calculado.';

  async function guardar(valor: number | null) {
    setError(null);
    if (valor !== null && !motivo.trim()) return setError('Escribí el motivo.');
    setGuardando(true);
    try {
      await onGuardar(valor, valor === null ? null : motivo.trim());
      setEditando(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  }

  if (editando) {
    return (
      <td className="px-2 py-1.5 align-top" onClick={(e) => e.stopPropagation()}>
        <div className="flex w-56 flex-col gap-1.5">
          <input
            autoFocus
            type="text"
            inputMode="decimal"
            value={txt}
            disabled={guardando}
            onChange={(e) => setTxt(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditando(false)}
            aria-label="Horas a pagar"
            placeholder={`Calculado: ${row.calculado}`}
            className="w-full rounded border border-brand-500 bg-slate-950 px-1.5 py-1 text-right text-slate-100 focus:outline-none"
          />
          <input
            type="text"
            value={motivo}
            disabled={guardando}
            onChange={(e) => setMotivo(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditando(false)}
            aria-label="Motivo del ajuste"
            placeholder="Motivo (obligatorio)"
            className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
          />
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              disabled={guardando}
              onClick={() => {
                const n = leerNumero(txt);
                if (n === undefined || n === null) return setError('Poné un número (puede tener un decimal).');
                void guardar(n);
              }}
              className="rounded bg-brand-500 px-2 py-1 font-medium text-white disabled:opacity-40"
            >
              Guardar
            </button>
            {ajustado && (
              <button type="button" disabled={guardando} onClick={() => void guardar(null)} className="rounded border border-slate-700 px-2 py-1 text-slate-200" title="Borra el ajuste: a pagar vuelve a ser el calculado.">
                Volver al cálculo
              </button>
            )}
            <button type="button" disabled={guardando} onClick={() => setEditando(false)} className="rounded px-2 py-1 text-slate-400 hover:text-slate-200">
              Cancelar
            </button>
          </div>
        </div>
      </td>
    );
  }
  const editable = puedeEditar && disponible;
  return (
    <td
      className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-100 ${editable ? 'cursor-text hover:bg-slate-800/60' : ''}`}
      title={editable ? `${hover} Hacé clic para ajustarlo.` : hover}
      onClick={(e) => {
        if (!editable) return;
        e.stopPropagation();
        setTxt(ajustado ? String(row.aPagar).replace('.', ',') : '');
        setMotivo(ajustado ? row.ajuste!.motivo : '');
        setError(null);
        setEditando(true);
      }}
    >
      <span className={ajustado ? 'font-semibold text-brand-400 underline decoration-dotted underline-offset-2' : 'font-semibold'}>{formatDias(row.aPagar)}</span>
    </td>
  );
}

/** Detalle de una persona: la matriz de BASE HORAS EXTRAS, un renglón por día. */
function Detalle({ row }: { row: HorasExtrasRow }) {
  const dias = row.dias.filter((d) => d.registros > 0 || d.tipo === 'feriado');
  const td = 'whitespace-nowrap px-2 py-1 text-slate-300';
  return (
    <div className="flex flex-col gap-3 p-4">
      {dias.length === 0 ? (
        <p className="text-sm text-slate-400">Sin fichadas en la quincena.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="px-2 py-1 text-left font-medium">Fecha</th>
                <th className="px-2 py-1 text-left font-medium">Día</th>
                <th className="px-2 py-1 text-right font-medium" title="Primera entrada del día (hora argentina).">Entrada</th>
                <th className="px-2 py-1 text-right font-medium" title="Última salida del día (hora argentina).">Salida</th>
                <th className="px-2 py-1 text-right font-medium" title="Cantidad de registros de fichada de ese día en Odoo.">Reg.</th>
                <th className="px-2 py-1 text-right font-medium" title="Hábil: salida − 14:18. Sábado, domingo y feriado: todo lo trabajado.">Tiempo extra</th>
                <th className="px-2 py-1 text-right font-medium">Horas</th>
                <th className="px-2 py-1 text-center font-medium" title="Cuenta si tiene 30 min o más y no hay licencia de día completo ni horas acreditadas al banco ese día.">Cuenta</th>
                <th className="px-2 py-1 text-left font-medium">Por qué no cuenta / avisos</th>
              </tr>
            </thead>
            <tbody>
              {dias.map((d) => (
                <tr key={d.fecha} className="border-t border-slate-800/60">
                  <td className={td}>{formatFechaIso(d.fecha)}</td>
                  <td className={`${td} ${d.tipo !== 'habil' ? 'text-amber-300' : ''}`}>{TIPO_DIA[d.tipo]}</td>
                  <td className={`${td} text-right tabular-nums ${d.tardeMin > 0 ? 'text-amber-300' : ''}`} title={d.tardeMin > 0 ? `Llegó ${d.tardeMin.toLocaleString('es-AR')} min tarde.` : undefined}>
                    {d.entrada ?? '—'}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{d.salida ?? '—'}</td>
                  <td className={`${td} text-right tabular-nums`}>{d.registros || '—'}</td>
                  <td className={`${td} text-right tabular-nums`}>{d.segundos > 0 ? `${Math.floor(d.segundos / 3600)}:${String(Math.floor((d.segundos % 3600) / 60)).padStart(2, '0')}` : '—'}</td>
                  <td className={`${td} text-right tabular-nums`}>{d.segundos > 0 ? horas2(d.horas) : '—'}</td>
                  <td className={`${td} text-center`}>{d.registros === 0 ? '' : d.cuenta ? <span className="text-emerald-400">✓</span> : <span className="text-slate-500">✗</span>}</td>
                  <td className={`${td} whitespace-normal ${d.esError ? 'text-rose-300' : 'text-slate-400'}`}>
                    {d.motivo ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">
        Suma de los días que cuentan: <strong className="text-slate-200">{horas2(row.horasExactas)} h</strong> · truncado a la hora: <strong className="text-slate-200">{row.base}</strong>
        {row.calculadoNota ? ` · ${row.calculadoNota}` : ''} · calculado: <strong className="text-slate-200">{row.calculado}</strong> · a pagar:{' '}
        <strong className="text-brand-400">{formatDias(row.aPagar)}</strong>
        {row.ajuste ? ` (ajustado por ${row.ajuste.por}: ${row.ajuste.motivo})` : ''}
      </p>
      {row.alertas.length > 0 && (
        <ul className="space-y-1 text-xs">
          {row.alertas.map((a, i) => (
            <li key={i} className={a.nivel === 'error' ? 'text-rose-300' : 'text-amber-300'}>
              {a.nivel === 'error' ? '● Error: ' : '▲ '}
              {a.detalle}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HorasExtrasInner({ hoy, puedeEditar = false }: Props) {
  const quincenas = useMemo(() => ultimasQuincenas(hoy, 8), [hoy]);
  const [key, setKey] = useState(() => (quincenas.find((q) => !q.enCurso) ?? quincenas[0]!).key);
  const q = quincenas.find((x) => x.key === key) ?? quincenas[0]!;
  const { desde, hasta } = q;
  const anterior = quincenaAnterior(desde);

  const query = useApiQuery<HorasExtrasResult>(['rrhh-horas-extras', desde, hasta], `/api/rrhh-horas-extras?desde=${desde}&hasta=${hasta}`);
  const data = query.data;
  // La quincena anterior, solo para el KPI de comparación: se pide recién cuando ya está la actual.
  const previa = useApiQuery<HorasExtrasResult>(['rrhh-horas-extras', anterior.desde, anterior.hasta], `/api/rrhh-horas-extras?desde=${anterior.desde}&hasta=${anterior.hasta}`, {
    enabled: Boolean(data),
  });

  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  async function sincronizar() {
    setSincronizando(true);
    setErrorAccion(null);
    try {
      const res = await fetch(`/api/rrhh-horas-extras?desde=${desde}&hasta=${hasta}&refresh=1`, { headers: { Accept: 'application/json' } });
      if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new Error('La sesión venció: volvé a entrar.');
      const json = (await res.json()) as { ok: boolean; data?: HorasExtrasResult; error?: string };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? 'No se pudo sincronizar con Odoo.');
      queryClient.setQueryData(['rrhh-horas-extras', desde, hasta], json.data);
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }

  async function guardarPago(row: HorasExtrasRow, valor: number | null, motivo: string | null) {
    await postJson('/api/rrhh-horas-extras-pago', { desde, hasta, empleadoId: row.empleadoId, aPagar: valor, calculado: row.calculado, motivo });
    await query.refetch();
  }

  async function guardarExcepcion(row: HorasExtrasRow, tipo: 'no_cobra' | 'solo_sabados' | null) {
    setErrorAccion(null);
    try {
      await postJson('/api/rrhh-horas-extras-excepciones', { empleadoId: row.empleadoId, tipo, motivo: null });
      await query.refetch();
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No se pudo guardar la excepción.');
    }
  }

  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<Filtro>(null);
  const [abierto, setAbierto] = useState<Set<number>>(new Set());
  const [descargando, setDescargando] = useState(false);
  const { orden, alternar } = useOrden();

  const allRows = data?.rows ?? [];
  const rows = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    const filtradas = allRows.filter((r) => {
      if (filtro === 'errores' && !r.alertas.some((a) => a.nivel === 'error')) return false;
      if (filtro === 'avisos' && !r.alertas.some((a) => a.nivel === 'aviso')) return false;
      if (t && !r.nombre.toLowerCase().includes(t) && !String(r.legajo ?? '').includes(t)) return false;
      return true;
    });
    return ordenarFilas<HorasExtrasRow>(filtradas, orden, {
      legajo: (r) => r.legajo,
      nombre: (r) => r.nombre,
      sector: (r) => r.centroCosto,
      dias: (r) => r.diasQueCuentan,
      exactas: (r) => r.horasExactas,
      base: (r) => r.base,
      excepcion: (r) => (r.mensualizado ? 'Mensualizado' : r.excepcion ? EXCEPCION_TEXTO[r.excepcion.tipo] : null),
      calculado: (r) => r.calculado,
      aPagar: (r) => r.aPagar,
      diferencia: (r) => r.diferencia,
      alertas: (r) => r.alertas.length,
    });
  }, [allRows, busqueda, filtro, orden]);

  function toggle(id: number) {
    setAbierto((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function descargar() {
    if (!data) return;
    setDescargando(true);
    try {
      await descargarExcelHorasExtras(data);
    } finally {
      setDescargando(false);
    }
  }

  const th = 'whitespace-nowrap px-2 py-2 text-right font-medium';
  const td = 'whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-300';
  const editableExcepcion = puedeEditar && Boolean(data?.tablas.excepciones);

  return (
    <div className="flex flex-col gap-6">
      {errorAccion && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorAccion}</p>}
      {query.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(query.error as Error).message}</p>}
      {data && (!data.tablas.excepciones || !data.tablas.pagos) && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
          Falta crear en Supabase {!data.tablas.excepciones && <code>rrhh_horas_extras_excepciones</code>}
          {!data.tablas.excepciones && !data.tablas.pagos && ' y '}
          {!data.tablas.pagos && <code>rrhh_horas_extras_pago</code>} (el SQL está en <code>docs/rrhh-horas-extras.sql</code>). Mientras tanto se muestra el cálculo
          {!data.tablas.excepciones ? ' sin excepciones (todos cobran)' : ''}
          {!data.tablas.pagos ? ' y a pagar no se puede ajustar' : ''}.
        </p>
      )}

      <div className="rounded-lg border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 p-4">
          <div className="flex flex-wrap items-end gap-4 text-sm text-slate-300">
            <label className="flex flex-col gap-1">
              Quincena
              <select value={key} onChange={(e) => setKey(e.target.value)} className={`min-w-[18rem] ${selectClass}`}>
                {quincenas.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                    {x.enCurso ? ' · en curso' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Buscar
              <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre o legajo" className={`w-48 placeholder:text-slate-600 ${selectClass}`} />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={sincronizar}
              disabled={sincronizando}
              title="Vuelve a leer de Odoo ahora las fichadas, licencias, banco y convenio, sin esperar al refresco automático. No escribe nada en Odoo."
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:border-brand-500 disabled:opacity-40"
            >
              <span aria-hidden className={sincronizando ? 'inline-block animate-spin' : 'inline-block'}>⟳</span>
              {sincronizando ? 'Sincronizando…' : 'Sincronizar con Odoo'}
            </button>
            <button
              type="button"
              onClick={descargar}
              disabled={!data || descargando}
              title="Matriz persona × día (como la hoja del Excel de RRHH) y el detalle de las fichadas, de todas las personas de la quincena."
              className="rounded bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              {descargando ? 'Armando…' : 'Descargar Excel'}
            </button>
          </div>
        </div>
        <div className="flex justify-end px-4 pb-3">
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
        </div>
      </div>

      {query.isLoading ? (
        <div className="h-28 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        data && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Kpi label="Horas a pagar" value={`${formatDias(data.totales.aPagar)} h`} title="Suma de 'a pagar' de todos. Es lo que va al código 15 de la EXPORTA." tone="text-brand-400" />
            <Kpi
              label="Horas calculadas"
              value={`${formatDias(data.totales.calculado)} h`}
              hint={`Exactas: ${horas2(data.totales.horasExactas)} h`}
              title="Suma de 'Calculado' (después de excepciones). Si difiere de 'a pagar', hay ajustes manuales."
            />
            <Kpi label="Personas con horas" value={String(data.totales.personasConHoras)} title="Cantidad de personas con 'a pagar' mayor que 0." />
            <Kpi
              label="Quincena anterior"
              value={previa.data ? `${formatDias(previa.data.totales.aPagar)} h` : previa.isError ? '—' : '…'}
              hint={`${formatFechaIso(anterior.desde).slice(0, 5)} al ${formatFechaIso(anterior.hasta).slice(0, 5)}`}
              title="Horas a pagar de la quincena anterior, calculadas con las mismas reglas, para comparar."
            />
            <Kpi
              label="Errores / avisos"
              value={`${data.totales.errores} / ${data.totales.avisos}`}
              hint={filtro ? `Filtrando ${filtro} · clic para quitar` : 'Clic para filtrar'}
              title="Errores que bloquean el pase a la Planilla y avisos para revisar. Clic: muestra solo las personas con errores; otro clic, con avisos; otro, todas."
              tone={data.totales.errores > 0 ? 'text-rose-400' : data.totales.avisos > 0 ? 'text-amber-400' : 'text-emerald-400'}
              activo={filtro !== null}
              onClick={() => setFiltro((f) => (f === null ? 'errores' : f === 'errores' ? 'avisos' : null))}
            />
          </div>
        )
      )}

      {data?.bloqueado && (
        <p className="rounded-lg border border-red-900 bg-red-950/50 p-4 text-sm text-red-300">
          <strong>Hay {data.totales.errores} error{data.totales.errores === 1 ? '' : 'es'} sin resolver</strong> (fichadas sin salida, salidas cargadas en fin de semana o
          fichadas que cruzan de día). Esos días quedan en 0 y no se pasa a la Planilla hasta corregirlos en Horas.
        </p>
      )}

      {data && (
        <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
          <table className="min-w-full text-sm">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <ThOrden col="legajo" orden={orden} alternar={alternar} className={th} title="Sale de Odoo (credencial del empleado).">
                  Legajo
                </ThOrden>
                <ThOrden col="nombre" orden={orden} alternar={alternar} className={`${th} text-left`} title="Sale de Odoo. Clic en la fila para ver el detalle por día.">
                  Nombre
                </ThOrden>
                <ThOrden col="sector" orden={orden} alternar={alternar} className={`${th} text-left`} title="Centro de costo de la ficha de Odoo.">
                  Sector
                </ThOrden>
                <ThOrden col="dias" orden={orden} alternar={alternar} className={th} title="Días con 30 min o más de tiempo extra (sin licencia de día completo ni horas acreditadas al banco).">
                  Días
                </ThOrden>
                <ThOrden col="exactas" orden={orden} alternar={alternar} className={th} title="Suma de esos días. Hábil: salida − 14:18. Sábado, domingo y feriado: todo lo trabajado.">
                  Horas exactas
                </ThOrden>
                <ThOrden col="base" orden={orden} alternar={alternar} className={th} title="Horas exactas truncadas a la hora entera (10,82 → 10), con 3 minutos de tolerancia: 0 h 57 min ya cuenta como 1. Criterio de RRHH del 07/12 y 16/12.">
                  Base
                </ThOrden>
                <ThOrden col="excepcion" orden={orden} alternar={alternar} className={`${th} text-left`} title="Atributo del legajo: no cobra o solo sábados. Se guarda para las próximas quincenas. Los mensualizados (tipo de liquidación Mensual en Odoo) no cobran.">
                  Excepción
                </ThOrden>
                <ThOrden col="calculado" orden={orden} alternar={alternar} className={th} title="Base después de aplicar la excepción.">
                  Calculado
                </ThOrden>
                <ThOrden col="aPagar" orden={orden} alternar={alternar} className={th} title="Lo que se liquida. Si no lo tocás, es igual a Calculado. Subrayado: ajustado a mano.">
                  A pagar
                </ThOrden>
                <ThOrden col="diferencia" orden={orden} alternar={alternar} className={th} title="A pagar − Calculado.">
                  Dif.
                </ThOrden>
                <ThOrden col="alertas" orden={orden} alternar={alternar} className={`${th} text-left`} title="Errores (bloquean el pase a la Planilla) y avisos. Pasá el mouse para leerlos.">
                  Alertas
                </ThOrden>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-6 text-center text-slate-500">
                    {allRows.length === 0 ? 'Nadie tiene horas extras en esta quincena.' : 'Ninguna persona coincide con el filtro.'}
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const errores = r.alertas.filter((a) => a.nivel === 'error');
                const avisos = r.alertas.filter((a) => a.nivel === 'aviso');
                const abiertoFila = abierto.has(r.empleadoId);
                return (
                  <Fragment key={r.empleadoId}>
                    <tr className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${abiertoFila ? 'bg-slate-800/30' : ''}`} onClick={() => toggle(r.empleadoId)}>
                      <td className={td}>{r.legajo ?? '—'}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-left text-slate-100">
                        <span aria-hidden className="mr-1 text-slate-500">{abiertoFila ? '▾' : '▸'}</span>
                        {r.nombre}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-left text-slate-400">{r.centroCosto || '—'}</td>
                      <td className={td}>{r.diasQueCuentan || '—'}</td>
                      <td className={td}>{r.horasExactas > 0 ? horas2(r.horasExactas) : '—'}</td>
                      <td className={td}>{r.base}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-left" onClick={(e) => editableExcepcion && !r.mensualizado && e.stopPropagation()}>
                        {r.mensualizado ? (
                          <span className="text-slate-400" title="Mensualizado: no cobra (tipo de liquidación Mensual en Odoo).">
                            Mensualizado
                          </span>
                        ) : editableExcepcion ? (
                          <select
                            value={r.excepcion?.tipo ?? ''}
                            onChange={(e) => void guardarExcepcion(r, (e.target.value || null) as 'no_cobra' | 'solo_sabados' | null)}
                            title={r.excepcion ? `Cargada por ${r.excepcion.por} el ${fechaHora(r.excepcion.en)}. Vale para las próximas quincenas.` : 'Atributo del legajo. Se guarda para las próximas quincenas.'}
                            className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                          >
                            <option value="">—</option>
                            <option value="no_cobra">No cobra</option>
                            <option value="solo_sabados">Solo sábados</option>
                          </select>
                        ) : (
                          <span className="text-slate-300" title={r.excepcion ? `Cargada por ${r.excepcion.por} el ${fechaHora(r.excepcion.en)}.` : undefined}>
                            {r.excepcion ? EXCEPCION_TEXTO[r.excepcion.tipo] : '—'}
                          </span>
                        )}
                      </td>
                      <td className={td} title={r.calculadoNota ?? undefined}>
                        {r.calculado}
                      </td>
                      <CeldaAPagar row={r} puedeEditar={puedeEditar} disponible={data.tablas.pagos} onGuardar={(v, m) => guardarPago(r, v, m)} />
                      <td className={`${td} ${r.diferencia !== 0 ? 'text-amber-300' : ''}`}>{r.diferencia === 0 ? '—' : formatDias(r.diferencia)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-left text-xs" title={r.alertas.map((a) => `${a.nivel === 'error' ? 'Error' : 'Aviso'}: ${a.detalle}`).join('\n') || undefined}>
                        {errores.length > 0 && <span className="mr-2 text-rose-400">● {errores.length}</span>}
                        {avisos.length > 0 && <span className="text-amber-400">▲ {avisos.length}</span>}
                        {r.alertas.length === 0 && <span className="text-slate-600">—</span>}
                      </td>
                    </tr>
                    {abiertoFila && (
                      <tr className="border-b border-slate-800 bg-slate-950/40">
                        <td colSpan={11}>
                          <Detalle row={r} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.feriados.length > 0 && (
        <p className="text-xs text-slate-500">Feriados de la quincena (todo lo trabajado es hora extra): {data.feriados.map(ddmm).join(', ')}.</p>
      )}
    </div>
  );
}

export default function HorasExtrasApp(props: Props) {
  return (
    <QueryProvider>
      <HorasExtrasInner {...props} />
    </QueryProvider>
  );
}
