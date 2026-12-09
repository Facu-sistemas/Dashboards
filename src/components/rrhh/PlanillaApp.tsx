import { Fragment, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { formatDias, formatFechaIso } from './format';
import { ThOrden, ordenarFilas, useOrden } from './ordenar';
import { ultimasQuincenas } from './quincena-utils';
import { armarControl, feriadosEnLicencia, sinCeros } from '@/lib/rrhh-planilla-exporta';
import type { OrigenParametro, PlanillaRow, RrhhPlanillaResult } from '@/lib/rrhh-planilla';
import type { CampoParametro } from '@/lib/supabase/rrhh-planilla-parametros';

interface Props {
  /** Fecha de hoy (ISO) calculada en el servidor, para no depender de la zona horaria del navegador. */
  hoy: string;
  /** Si puede cargar los parámetros de la quincena y ajustar celdas (cuenta rrhh y dev). */
  puedeEditar?: boolean;
}

/** "8,8" / "8.8" -> 8.8; vacío -> null (borrar); inválido -> undefined. */
function leerNumero(txt: string): number | null | undefined {
  const t = txt.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

const fechaHora = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/** Texto del hover de una celda editable: de dónde sale el valor y qué calcula Odoo. */
function tituloOrigen(o: OrigenParametro, unidad: string, puedeEditar: boolean): string {
  const odoo = o.odoo === null ? '' : ` Odoo calcula ${formatDias(o.odoo)} ${unidad}.`;
  const base =
    o.fuente === 'persona'
      ? `Ajustado a mano para esta persona por ${o.por} (${fechaHora(o.en)})${o.motivo ? `. Motivo: ${o.motivo}` : ''}.${odoo}`
      : o.fuente === 'quincena'
        ? `Valor de la quincena (encabezado), cargado por ${o.por}.${odoo}`
        : `Calculado desde Odoo.`;
  return puedeEditar ? `${base} Hacé clic para cambiarlo${o.fuente === 'persona' ? '; dejalo vacío para volver al valor de la quincena' : ''}.` : base;
}

/**
 * Celda de Total hs / Feriados / Viático / Presentismo / Horas normales: muestra el valor y, si se puede editar, al hacer clic abre un
 * cuadro para cambiarlo. Todo ajuste por persona lleva un motivo obligatorio (queda guardado con quién y cuándo). Vacío = vuelve al cálculo.
 */
function CeldaEditable({
  valor,
  origen,
  unidad,
  puedeEditar,
  error,
  nota,
  onGuardar,
}: {
  valor: number;
  origen: OrigenParametro;
  unidad: string;
  puedeEditar: boolean;
  error?: boolean;
  /** Texto extra del hover (ej. cómo se calculó el presentismo). */
  nota?: string;
  onGuardar: (valor: number | null, motivo?: string) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const [txt, setTxt] = useState('');
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const marca = origen.fuente === 'persona' ? 'font-semibold text-brand-400 underline decoration-dotted underline-offset-2' : '';
  const td = 'whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-300';

  async function confirmar() {
    const n = leerNumero(txt);
    if (n === undefined) return setAviso('Poné un número válido (o dejalo vacío para volver al cálculo).');
    if (n === null) {
      // Vacío: borra el ajuste de la persona (si no había, no hay nada que hacer).
      if (origen.fuente !== 'persona') return setEditando(false);
    } else if (motivo.trim().length < 3) {
      return setAviso('Escribí el motivo del ajuste.');
    }
    setGuardando(true);
    try {
      await onGuardar(n, n === null ? undefined : motivo.trim());
    } finally {
      setGuardando(false);
      setEditando(false);
    }
  }

  const titulo = tituloOrigen(origen, unidad, puedeEditar) + (nota ? ` ${nota}` : '');

  return (
    <td
      className={`relative ${td} ${error ? 'text-rose-300' : ''} ${puedeEditar ? 'cursor-text hover:bg-slate-800/60' : ''}`}
      title={editando ? undefined : titulo}
      onClick={(e) => {
        if (!puedeEditar || editando) return;
        e.stopPropagation();
        setTxt(origen.fuente === 'persona' ? String(valor).replace('.', ',') : '');
        setMotivo(origen.fuente === 'persona' ? (origen.motivo ?? '') : '');
        setAviso(null);
        setEditando(true);
      }}
    >
      <span className={marca}>{valor === 0 ? '—' : formatDias(valor)}</span>
      {editando && (
        <div
          className="absolute right-0 top-full z-30 mt-1 w-64 space-y-1.5 rounded-lg border border-brand-500 bg-slate-900 p-2 text-left shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <label className="block text-[11px] text-slate-400">
            Nuevo valor ({unidad}){origen.odoo !== null ? ` · cálculo: ${formatDias(origen.odoo)}` : ''}
            <input
              autoFocus
              type="text"
              inputMode="decimal"
              value={txt}
              disabled={guardando}
              onChange={(e) => setTxt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void confirmar();
                if (e.key === 'Escape') setEditando(false);
              }}
              aria-label="Nuevo valor"
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-right text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block text-[11px] text-slate-400">
            Motivo (obligatorio)
            <input
              type="text"
              value={motivo}
              maxLength={300}
              disabled={guardando}
              onChange={(e) => setMotivo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void confirmar();
                if (e.key === 'Escape') setEditando(false);
              }}
              aria-label="Motivo del ajuste"
              placeholder="Ej.: llegada tarde cubierta con banco"
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-left text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
          </label>
          {aviso && <p className="text-[11px] text-amber-300">{aviso}</p>}
          <div className="flex justify-end gap-1.5">
            <button type="button" disabled={guardando} onClick={() => setEditando(false)} className="rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800">
              Cancelar
            </button>
            <button type="button" disabled={guardando} onClick={() => void confirmar()} className="rounded bg-brand-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-60">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
          <p className="text-[10px] leading-tight text-slate-500">Vacío y Guardar: vuelve al cálculo. Queda registrado quién lo cambió y cuándo.</p>
        </div>
      )}
    </td>
  );
}

/** Parámetro de la quincena en el encabezado: vale para toda la columna; vacío = lo que calcula Odoo. */
function CampoQuincena({
  label,
  unidad,
  cargado,
  odoo,
  puedeEditar,
  disponible,
  onGuardar,
}: {
  label: string;
  unidad: string;
  cargado: { valor: number; por: string; en: string } | undefined;
  odoo: number;
  puedeEditar: boolean;
  disponible: boolean;
  onGuardar: (valor: number | null) => Promise<void>;
}) {
  const [txt, setTxt] = useState(cargado ? String(cargado.valor).replace('.', ',') : '');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => setTxt(cargado ? String(cargado.valor).replace('.', ',') : ''), [cargado?.valor]);

  async function confirmar() {
    const n = leerNumero(txt);
    if (n === undefined || (n === null && !cargado) || (n !== null && cargado && Math.abs(n - cargado.valor) < 0.001)) return;
    setGuardando(true);
    try {
      await onGuardar(n);
    } finally {
      setGuardando(false);
    }
  }

  const ayuda = cargado
    ? `Cargado por ${cargado.por} (${fechaHora(cargado.en)}). Odoo calcula ${formatDias(odoo)} ${unidad}. Vale para toda la columna; las celdas ajustadas a mano le ganan. Borralo para volver al cálculo de Odoo.`
    : `Sin cargar: se usa lo que calcula Odoo (${formatDias(odoo)} ${unidad}). Lo que pongas acá vale para toda la columna; después podés ajustar cada celda.`;
  return (
    <label className="flex flex-col gap-1 text-sm text-slate-300" title={disponible ? ayuda : 'Falta crear la tabla rrhh_planilla_parametros en Supabase.'}>
      <span className="text-xs uppercase tracking-wide text-slate-500">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={txt}
        placeholder={formatDias(odoo)}
        disabled={!puedeEditar || !disponible || guardando}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className={`w-28 text-right tabular-nums ${selectClass} placeholder:text-slate-500 ${cargado ? 'border-brand-500 font-semibold' : ''} disabled:opacity-60`}
      />
      <span className={`text-xs ${cargado ? 'text-brand-400' : 'text-slate-500'}`}>
        {cargado ? `Cargado · Odoo ${formatDias(odoo)} ${unidad}` : `Odoo: ${formatDias(odoo)} ${unidad}`}
      </span>
    </label>
  );
}

const MAX_DIAS = 93;

const n2 = (v: number) => (v === 0 ? '—' : formatDias(v));

const selectClass =
  'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 focus:border-brand-500 focus:outline-none';

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? 'text-slate-100'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function PlanillaInner({ hoy, puedeEditar = false }: Props) {
  // Arranca en la última quincena cerrada; después se puede elegir cualquier rango.
  const inicial = useMemo(() => {
    const qs = ultimasQuincenas(hoy, 2);
    return qs.find((q) => !q.enCurso) ?? qs[0]!;
  }, [hoy]);
  const [desde, setDesde] = useState(inicial.desde);
  const [hasta, setHasta] = useState(inicial.hasta);
  const [convenio, setConvenio] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [todasLasColumnas, setTodasLasColumnas] = useState(false);
  const [abierto, setAbierto] = useState<Set<string>>(new Set());
  // Columnas opcionales que se muestran: las estándar (Total hs, Feriados y Viático) están siempre; el resto se elige y se recuerda en este navegador.
  const [ocultas, setOcultas] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const g = localStorage.getItem('rrhh-planilla-ocultas');
      if (g) setOcultas(new Set(JSON.parse(g) as string[]));
    } catch {}
  }, []);
  function alternarColumna(key: string) {
    setOcultas((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem('rrhh-planilla-ocultas', JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }
  const v = (key: string) => !ocultas.has(key);
  const [vistaPrevia, setVistaPrevia] = useState(false);
  const [hojaPrevia, setHojaPrevia] = useState<'planilla' | 'exporta' | 'control' | 'feriado'>('exporta');
  /** M5: mandar también los 0 de los códigos de horas (1, 3, 6, 29 y 15). Se prueba con INFOCOR si hace falta; por defecto sí. */
  const [incluirCeros, setIncluirCeros] = useState(true);

  useEffect(() => {
    if (!vistaPrevia) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVistaPrevia(false);
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [vistaPrevia]);

  const rangoDias = desde && hasta ? Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1 : 0;
  const rangoError =
    !desde || !hasta
      ? 'Elegí las dos fechas.'
      : hasta < desde
        ? 'La fecha "hasta" es anterior a "desde".'
        : rangoDias > MAX_DIAS
          ? `El rango no puede superar ${MAX_DIAS} días.`
          : null;

  const query = useApiQuery<RrhhPlanillaResult>(['rrhh-planilla', desde, hasta], `/api/rrhh-planilla?desde=${desde}&hasta=${hasta}`, {
    enabled: !rangoError,
  });
  const data = query.data;
  const allRows = data?.rows ?? [];

  // "Sincronizar con Odoo": vuelve a leer todo de Odoo en el momento, sin el cache corto del servidor. No escribe en Odoo.
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState<string | null>(null);
  async function sincronizar() {
    setSincronizando(true);
    setErrorSync(null);
    try {
      const res = await fetch(`/api/rrhh-planilla?desde=${desde}&hasta=${hasta}&refresh=1`, { headers: { Accept: 'application/json' } });
      if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new Error('La sesión venció: volvé a entrar.');
      const json = (await res.json()) as { ok: boolean; data?: RrhhPlanillaResult; error?: string };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? 'No se pudo sincronizar con Odoo.');
      queryClient.setQueryData(['rrhh-planilla', desde, hasta], json.data);
    } catch (err) {
      setErrorSync(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }

  // Parámetros de la quincena (encabezado, empleadoId 0) y ajustes por celda: se guardan en Supabase y se recalcula la Planilla.
  const [errorParametro, setErrorParametro] = useState<string | null>(null);
  async function guardarParametro(empleadoId: number, campo: CampoParametro, valor: number | null, motivo?: string) {
    setErrorParametro(null);
    try {
      const res = await fetch('/api/rrhh-planilla-parametros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ desde, hasta, empleadoId, campo, valor, ...(motivo ? { motivo } : {}) }),
      });
      if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new Error('La sesión venció: volvé a entrar.');
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo guardar.');
      await query.refetch();
    } catch (err) {
      setErrorParametro(err instanceof Error ? err.message : 'No se pudo guardar.');
    }
  }

  const convenios = useMemo(() => [...new Set(allRows.map((r) => r.convenio).filter(Boolean))].sort(), [allRows]);
  const columnas = useMemo(() => {
    const cols = data?.columnas ?? [];
    return todasLasColumnas ? cols : cols.filter((c) => allRows.some((r) => (r.incidencias[c.key] ?? 0) > 0));
  }, [data, allRows, todasLasColumnas]);

  const { orden, alternar } = useOrden();
  const rows = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtradas = allRows.filter((r) => {
      if (convenio && r.convenio !== convenio) return false;
      if (soloAlertas && r.alertas.length === 0) return false;
      if (q && !r.nombre.toLowerCase().includes(q) && !String(r.legajo).includes(q)) return false;
      return true;
    });
    return ordenarFilas<PlanillaRow>(filtradas, orden, {
      legajo: (r) => r.legajo,
      nombre: (r) => r.nombre,
      convenio: (r) => r.convenio,
      total: (r) => r.totalHs,
      feriados: (r) => r.feriadosHs,
      extras: (r) => r.extrasHs,
      extrasBase: (r) => r.extrasBaseHs,
      normales: (r) => r.normalesHs,
      otras: (r) => r.otrasHs,
      sinGoce: (r) => r.sinGoceHs,
      presentismo: (r) => r.presentismo,
      viatico: (r) => r.viaticoDias,
      vacDias: (r) => r.diasVacaciones,
      bancoConsumido: (r) => r.bancoConsumidoHs,
      bancoAcreditado: (r) => r.bancoAcreditadoHs,
      obs: (r) => r.alertas.length,
      ...Object.fromEntries((data?.columnas ?? []).map((c) => [`inc:${c.key}`, (r: PlanillaRow) => r.incidencias[c.key] ?? 0])),
    });
  }, [allRows, convenio, soloAlertas, busqueda, orden, data]);

  const totalesFiltro = useMemo(() => {
    const t = { total: 0, feriados: 0, extras: 0, extrasBase: 0, normales: 0, otras: 0, sinGoce: 0, viatico: 0, vacDias: 0, bancoConsumido: 0, bancoAcreditado: 0, inc: {} as Record<string, number> };
    for (const r of rows) {
      t.total += r.totalHs;
      t.feriados += r.feriadosHs;
      t.extras += r.extrasHs;
      t.extrasBase += r.extrasBaseHs;
      t.normales += r.normalesHs;
      t.otras += r.otrasHs;
      t.sinGoce += r.sinGoceHs;
      t.viatico += r.viaticoDias ?? 0;
      t.vacDias += r.diasVacaciones;
      t.bancoConsumido += r.bancoConsumidoHs;
      t.bancoAcreditado += r.bancoAcreditadoHs;
      for (const [k, v] of Object.entries(r.incidencias)) t.inc[k] = (t.inc[k] ?? 0) + v;
    }
    return t;
  }, [rows]);

  function toggle(clave: string) {
    setAbierto((prev) => {
      const next = new Set(prev);
      if (next.has(clave)) next.delete(clave);
      else next.add(clave);
      return next;
    });
  }

  // M7: legajos con un feriado dentro de una licencia (INFOCOR los paga parejo y hay que ponerlos en 0 allá).
  const feriadosLista = useMemo(() => feriadosEnLicencia(allRows), [allRows]);

  // Las hojas del Excel (EXPORTA, CONTROL, Feriado = 0 y la planilla), armadas una sola vez: la vista previa muestra exactamente lo que se va a descargar.
  // Planilla completa (todos los empleados de la nómina, sin los filtros de pantalla) con todas las columnas de la planilla de cálculo.
  const hojas = useMemo(() => {
    if (!data) return null;
    const filas = allRows.map((r) => ({
      ID: r.legajo,
      'Nombre y apellido': r.nombre,
      'Centro de costo': r.centroCosto,
      'Tipo de liquidación': r.tipoLiquidacion,
      Convenio: r.convenio,
      'Total hs quinc.': r.totalHs,
      Feriados: r.feriadosHs,
      'Horas extras calculadas (fichadas)': r.extrasBaseHs,
      'Horas extras a pagar': r.extrasHs,
      'Hs normales': r.normalesHs,
      ...Object.fromEntries(data.columnas.map((c) => [c.label, r.incidencias[c.key] ?? 0])),
      'Otras licencias': r.otrasHs,
      'Control dif. horas (sin goce)': r.sinGoceHs,
      'Llegadas tarde (hs)': r.tardanzaHs,
      'Días sin fichada sin resolver': r.diasSinResolver.join(', '),
      Presentismo: r.presentismo ?? '',
      'Viático + refrigerio (días)': r.viaticoDias ?? 'NO',
      'Días hábiles de vacaciones (Odoo)': r.diasVacaciones,
      'Banco consumido (hs, informativo)': r.bancoConsumidoHs,
      'Banco acreditado (hs, informativo)': r.bancoAcreditadoHs,
      'En EXPORTA': r.enExporta ? 'SI' : 'NO',
      Observaciones: r.alertas.map((a) => a.detalle).join(' | '),
    }));
    const exportaFilas = incluirCeros ? data.exporta : sinCeros(data.exporta);
    const exporta = exportaFilas.map((e) => ({ LEGAJO: e.legajo, CODIGO: e.codigo, VALOR: e.valor }));
    // M4: bloque de control para cruzar con la planilla y con el listado de INFOCOR.
    const ctl = armarControl(exportaFilas, data.columnas);
    const control = [
      ...ctl.porCodigo.map((c) => ({ CODIGO: c.codigo, DESCRIPCION: c.descripcion, TOTAL: c.total, 'LEGAJOS CON VALOR': c.legajos, 'FILAS ENVIADAS': c.filas })),
      { CODIGO: '', DESCRIPCION: 'TOTAL: legajos distintos y filas de la EXPORTA', TOTAL: '', 'LEGAJOS CON VALOR': ctl.legajos, 'FILAS ENVIADAS': ctl.filas },
    ];
    // M7: feriados dentro de una licencia, para ponerlos en 0 en INFOCOR antes de procesar.
    const feriado = feriadosEnLicencia(allRows).flatMap((p) =>
      p.feriados.map((f) => ({ LEGAJO: p.legajo, 'NOMBRE Y APELLIDO': p.nombre, CONVENIO: p.convenio, FECHA: formatFechaIso(f.fecha), LICENCIA: f.licencia, 'FERIADO EN INFOCOR': 0 }))
    );
    return { filas, exporta, control, feriado };
  }, [data, allRows, incluirCeros]);

  async function descargarExcel() {
    if (!data || !hojas) return;
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojas.filas), 'Planilla de cálculo');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojas.exporta), 'EXPORTA');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojas.control), 'CONTROL');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojas.feriado.length > 0 ? hojas.feriado : [{ AVISO: 'Nadie tiene un feriado dentro de una licencia en esta quincena' }]), 'Feriado = 0');
    XLSX.writeFile(wb, `planilla-calculo-${data.desde}_${data.hasta}.xlsx`);
    setVistaPrevia(false);
  }

  const th = 'whitespace-nowrap px-2 py-2 text-right font-medium';
  const td = 'whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-300';

  return (
    <div className="flex flex-col gap-6">
      {rangoError && <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">{rangoError}</p>}
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {errorParametro && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorParametro}</p>}
      {puedeEditar && data && !data.parametros.disponible && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
          Los parámetros de la quincena todavía no se pueden guardar: falta crear la tabla <code>rrhh_planilla_parametros</code> en Supabase (el SQL está en{' '}
          <code>src/lib/supabase/rrhh-planilla-parametros.ts</code>). Mientras tanto se usan los valores de Odoo.
        </p>
      )}
      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      <div className="rounded-lg border border-slate-800 bg-slate-900">
        {/* Filtros y acciones */}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 p-4">
          <div className="flex flex-wrap items-end gap-4 text-sm text-slate-300">
            <label className="flex flex-col gap-1">
              Desde
              <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={selectClass} />
            </label>
            <label className="flex flex-col gap-1">
              Hasta
              <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={selectClass} />
            </label>
            <label className="flex flex-col gap-1">
              Convenio
              <select value={convenio} onChange={(e) => setConvenio(e.target.value)} className={`min-w-[10rem] ${selectClass}`}>
                <option value="">Todos</option>
                {convenios.map((c) => (
                  <option key={c} value={c}>
                    {c}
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
                placeholder="Nombre o legajo"
                className={`w-48 placeholder:text-slate-600 ${selectClass}`}
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={sincronizar}
              disabled={sincronizando || Boolean(rangoError)}
              title="Vuelve a leer todo de Odoo ahora (empleados, tipo de liquidación, convenio, licencias, fichadas y horas extras), sin esperar al refresco automático. Usalo después de cambiar algo en Odoo. No escribe nada en Odoo."
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:border-brand-500 disabled:opacity-40"
            >
              <span aria-hidden className={sincronizando ? 'inline-block animate-spin' : 'inline-block'}>⟳</span>
              {sincronizando ? 'Sincronizando…' : 'Sincronizar con Odoo'}
            </button>
            <button
              type="button"
              onClick={() => setVistaPrevia(true)}
              disabled={!data}
              title="Muestra la planilla de cálculo completa y la solapa EXPORTA (legajo, código, valor), sin aplicar los filtros de pantalla, y desde ahí se descarga"
              className="rounded bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              Ver y descargar Excel
            </button>
          </div>
        </div>

        {/* Opciones de vista */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 text-sm text-slate-300">
          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} />
              Solo con observaciones
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={todasLasColumnas} onChange={(e) => setTodasLasColumnas(e.target.checked)} />
              Todas las columnas
            </label>
          </div>
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
        </div>

        {/* Parámetros de la quincena */}
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-slate-800 p-4" aria-label="Parámetros de la quincena">
            <div className="max-w-md">
              <p className="text-sm font-medium text-slate-200">Parámetros de la quincena</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Valen para toda la columna. Vacío = lo que calcula Odoo.{puedeEditar ? ' Cada celda de la tabla se puede ajustar por persona.' : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-4">
              {(
                [
                  ['totalHs', 'Total hs', 'hs'],
                  ['feriadosHs', 'Feriados', 'hs'],
                  ['viaticoDias', 'Viático', 'días'],
                ] as const
              ).map(([campo, label, unidad]) => (
                <CampoQuincena
                  key={`${desde}|${hasta}|${campo}`}
                  label={label}
                  unidad={unidad}
                  cargado={data.parametros.cargados[campo]}
                  odoo={data.parametros.odoo[campo]}
                  puedeEditar={puedeEditar}
                  disponible={data.parametros.disponible}
                  onGuardar={(valor) => guardarParametro(0, campo, valor)}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {query.isLoading ? (
        <div className="h-28 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        data && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            <Kpi label="Empleados liquidados" value={String(data.totales.empleados)} hint="Activos en Odoo con legajo" />
            <Kpi
              label="Total hs"
              value={`${formatDias(Math.round(data.totales.totalHs))} hs`}
              hint={`${data.diasHabiles} días hábiles · ${data.feriados.length} feriado${data.feriados.length === 1 ? '' : 's'}`}
            />
            <Kpi label="Hs normales" value={`${formatDias(Math.round(data.totales.normalesHs))} hs`} hint="Jornada − feriados − incidencias" tone="text-emerald-400" />
            <Kpi label="Incidencias" value={`${formatDias(Math.round(data.totales.incidenciasHs))} hs`} hint="Licencias y vacaciones de Odoo" />
            <Kpi label="Horas extras a pagar" value={`${formatDias(data.totales.extrasHs)} hs`} hint={`Pestaña Horas extras · calculadas: ${formatDias(data.totales.extrasBaseHs)} hs`} />
            <Kpi
              label="Observaciones"
              value={String(data.totales.conErrores + data.totales.conAvisos)}
              hint={`${data.totales.conErrores} errores · ${data.totales.conAvisos} avisos`}
              tone={data.totales.conErrores > 0 ? 'text-rose-400' : data.totales.conAvisos > 0 ? 'text-amber-400' : 'text-emerald-400'}
            />
          </div>
        )
      )}

      {data?.exportaBloqueada && (
        <div
          className="rounded-lg border border-red-900 bg-red-950/50 p-4 text-sm text-red-300"
          title="Criterio de RRHH: un día sin fichada y sin licencia no se paga hasta que RRHH lo clasifica en Horas (falta injustificada, licencia u olvido de fichada). Mientras quede alguno, la solapa EXPORTA sale vacía."
        >
          <p className="font-semibold">EXPORTA bloqueada. {data.exportaBloqueada.motivo}</p>
          {data.exportaBloqueada.personas.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
              {data.exportaBloqueada.personas.map((p) => (
                <li key={`${p.legajo}-${p.nombre}`}>
                  {p.nombre} ({p.legajo}): {p.dias.map((d) => formatFechaIso(d)).join(', ')}
                  {p.origen === 'horas-extras'
                    ? ' · error de fichada en Horas extras'
                    : p.origen === 'licencia-larga'
                      ? ` · licencia larga (${p.detalle ?? ''}): cargá presentismo y viático con motivo`
                      : ' · sin fichada ni licencia en Horas'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {data && feriadosLista.length > 0 && (
        <details
          className="rounded-lg border border-amber-900/60 bg-amber-950/20 p-4 text-sm text-amber-200"
          title="INFOCOR paga el feriado parejo, como un parámetro de la quincena. A quien tiene el feriado dentro de una licencia (vacaciones, enfermedad, accidente...) ese día ya se paga como día de la licencia, y si INFOCOR también paga el feriado se paga dos veces. Hay que poner el feriado en 0 para estas personas en INFOCOR antes de procesar."
        >
          <summary className="cursor-pointer font-semibold">
            Feriado = 0 en INFOCOR: {feriadosLista.length} legajo{feriadosLista.length === 1 ? '' : 's'} con un feriado dentro de una licencia
          </summary>
          <p className="mt-2 text-xs text-amber-200/80">
            Corregilos en INFOCOR antes de procesar: ese día ya se paga como día de la licencia. El mismo listado va en la hoja «Feriado = 0» del Excel.
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
            {feriadosLista.map((p) => (
              <li key={`${p.legajo}-${p.nombre}`}>
                {p.nombre} ({p.legajo}): {p.feriados.map((f) => `${formatFechaIso(f.fecha)} (${f.licencia})`).join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )}

      {data && (
        <details className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">
          <summary className="cursor-pointer" title="Elegí qué columnas ver. Las estándar no se pueden sacar. La elección se recuerda en este navegador y no cambia el Excel.">
            Columnas
          </summary>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {['ID', 'Nombre', 'Convenio', 'Total hs', 'Feriados', 'Viático (solo SOIVA)'].map((l) => (
              <label key={l} className="flex items-center gap-1.5 text-slate-500" title="Columna estándar: está siempre.">
                <input type="checkbox" checked disabled /> {l}
              </label>
            ))}
            {[
              ['extras', 'Extras (base y a pagar)'], ['normales', 'Hs normales'], ['inc', 'Incidencias (por tipo de licencia)'], ['otras', 'Otras lic.'],
              ['sinGoce', 'Dif. horas'], ['presentismo', 'Presentismo'], ['vacDias', 'Días vac.'], ['banco', 'Banco consumido / acreditado'], ['obs', 'Observaciones'],
            ].map(([k, l]) => (
              <label key={k} className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={v(k!)} onChange={() => alternarColumna(k!)} /> {l}
              </label>
            ))}
          </div>
        </details>
      )}

      {query.isLoading ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Sin empleados que coincidan con el filtro.</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <ThOrden col="legajo" orden={orden} alternar={alternar} className="px-2 py-2 font-medium">ID</ThOrden>
                <ThOrden col="nombre" orden={orden} alternar={alternar} className="px-2 py-2 font-medium">Nombre y apellido</ThOrden>
                <ThOrden col="convenio" orden={orden} alternar={alternar} className="px-2 py-2 font-medium">Convenio</ThOrden>
                <ThOrden col="total" orden={orden} alternar={alternar} className={th} title="Horas esperadas de la quincena según la jornada del empleado en Odoo (días hábiles × horas por día), con feriados incluidos.">Total hs</ThOrden>
                <ThOrden col="feriados" orden={orden} alternar={alternar} className={th} title="Horas de feriados del calendario laboral de Odoo dentro de la quincena. Se restan de las horas normales.">Feriados</ThOrden>
                {v('extras') && (
                <>
                <ThOrden col="extrasBase" orden={orden} alternar={alternar} className={th} title="Horas extras calculadas en la pestaña Horas extras desde las fichadas de Odoo (con las excepciones del legajo, el total de la quincena truncado a la hora y sin días con licencia ni con horas acreditadas al banco). Informativo: lo que se paga es la columna siguiente.">Extras base</ThOrden>
                <ThOrden col="extras" orden={orden} alternar={alternar} className={th} title="Horas extras a pagar: el «a pagar» de la pestaña Horas extras (el ajuste de RRHH con su motivo si lo hay; si no, lo calculado). Código 15 en EXPORTA. Con un error de fichada en Horas extras la EXPORTA se bloquea.">Extras a pagar</ThOrden>
                </>
                )}
                {v('normales') && (
                <ThOrden col="normales" orden={orden} alternar={alternar} className={th} title="Total hs − feriados − incidencias − vacaciones − otras licencias − permisos sin goce. El banco de horas, compensatorios, tiempo personal pagado y horas extra de Odoo no se descuentan.">Hs normales</ThOrden>
                )}
                {v('inc') && columnas.map((c) => (
                  <ThOrden key={c.key} col={`inc:${c.key}`} orden={orden} alternar={alternar} className={th} title={`Horas de ausencia tipo «${c.label}» aprobadas en Odoo dentro de la quincena${c.key === 'vacaciones' ? ' (días hábiles completos × 8,80)' : ''}.${c.noExporta ? ` No va a EXPORTA: ${c.noExporta}.` : c.codigo === null ? ' Sin código en EXPORTA: hay que definirlo con RRHH.' : ' Código ' + c.codigo + ' en EXPORTA.'}`}>
                    {c.label}
                  </ThOrden>
                ))}
                {v('otras') && (
                <ThOrden col="otras" orden={orden} alternar={alternar} className={th} title="Horas de licencias de Odoo que la planilla no tiene como columna (ej. maternidad). Se descuentan de las horas normales.">Otras lic.</ThOrden>
                )}
                {v('sinGoce') && (
                <ThOrden col="sinGoce" orden={orden} alternar={alternar} className={th} title="Diferencia de horas (sin goce): permisos sin pagar de Odoo más las llegadas tarde sin permiso cargado (se descuentan todos los minutos desde las 6:00, sin tolerancia). Se restan de las horas normales. No restan días de viático.">Dif. horas</ThOrden>
                )}
                {v('presentismo') && (
                <ThOrden col="presentismo" orden={orden} alternar={alternar} className={th} title="SOIVA (entero, 0 a 20; INFOCOR suma 5 con el código 14): 20 − 3 por inasistencia (enfermedad o falta de día completo) − 2 por jornada incompleta (licencia parcial, permiso intermedio o salida antes de las 14:18 sin licencia) − 1 si las llegadas tarde suman más de 15 min. Madereros: se cobra entero o se pierde (más de 15 min tarde, cualquier hora de enfermedad o una falta injustificada). El accidente queda a revisión. Código 11 en EXPORTA. Pasá el mouse por cada valor para ver el cálculo.">Presentismo</ThOrden>
                )}
                <ThOrden col="viatico" orden={orden} alternar={alternar} className={th} title="Solo SOIVA: días de la quincena menos vacaciones y faltas sin goce de día completo (las carpetas médicas sí pagan; las llegadas tarde y los sin goce parciales no restan días). Tiene que dar días enteros: si da decimales se marca en rojo y no se exporta. Código 40 en EXPORTA.">Viático</ThOrden>
                {v('vacDias') && (
                <ThOrden col="vacDias" orden={orden} alternar={alternar} className={th} title="Días hábiles de vacaciones gozados en la quincena y aprobados en Odoo (enteros, sin feriados). Vacaciones hábiles = días × 8,80. No va a EXPORTA: INFOCOR las carga por fechas. Los sábados y domingos los controla RRHH en Odoo.">Días vac.</ThOrden>
                )}
                {v('banco') && (
                <>
                <ThOrden col="bancoConsumido" orden={orden} alternar={alternar} className={th} title="Informativo, no se paga ni se suma: horas de banco usadas en la quincena (licencias de Banco de horas aprobadas en Odoo; un día completo cuenta 8,80).">Banco usado</ThOrden>
                <ThOrden col="bancoAcreditado" orden={orden} alternar={alternar} className={th} title="Informativo, no se paga ni se suma: horas que RRHH acreditó al banco en Odoo con fecha dentro de la quincena (incluye, por ejemplo, las 8,30 hs de un día de vacaciones cambiado por banco).">Banco acred.</ThOrden>
                </>
                )}
                {v('obs') && (
                <ThOrden col="obs" orden={orden} alternar={alternar} className="px-2 py-2 font-medium" title="Cantidad de observaciones de la fila.">Observaciones</ThOrden>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: PlanillaRow) => {
                const open = abierto.has(r.clave);
                const hayError = r.alertas.some((a) => a.nivel === 'error');
                return (
                  <Fragment key={r.clave}>
                    <tr onClick={() => toggle(r.clave)} className="cursor-pointer border-t border-slate-800 hover:bg-slate-900/60">
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-slate-500">{r.legajo}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-100">
                        {r.nombre}
                        <span className="block text-xs text-slate-500">
                          {r.centroCosto} · {r.tipoLiquidacion || 'sin tipo de liquidación'}
                          {!r.enExporta && (
                            <span title={r.motivoNoExporta ?? undefined} className="ml-1.5 rounded bg-slate-800 px-1 text-[10px] uppercase tracking-wide text-slate-400">
                              no va a EXPORTA
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-xs text-slate-400">{r.convenio}</td>
                      <CeldaEditable
                        valor={r.totalHs}
                        origen={r.origen.totalHs}
                        unidad="hs"
                        puedeEditar={puedeEditar && data!.parametros.disponible}
                        onGuardar={(valor, motivo) => guardarParametro(r.empleadoId, 'totalHs', valor, motivo)}
                      />
                      <CeldaEditable
                        valor={r.feriadosHs}
                        origen={r.origen.feriadosHs}
                        unidad="hs"
                        puedeEditar={puedeEditar && data!.parametros.disponible}
                        onGuardar={(valor, motivo) => guardarParametro(r.empleadoId, 'feriadosHs', valor, motivo)}
                      />
                      {v('extras') && (
                      <>
                      <td className={`${td} text-slate-500`}>{n2(r.extrasBaseHs)}</td>
                      <td className={`${td} ${r.extrasBaseHs - r.extrasHs > 0.1 ? 'text-amber-300' : ''}`}>{n2(r.extrasHs)}</td>
                      </>
                      )}
                      {v('normales') && (
                      <CeldaEditable
                        valor={r.normalesHs}
                        origen={r.origen.normalesHs}
                        unidad="hs"
                        puedeEditar={puedeEditar && data!.parametros.disponible}
                        onGuardar={(valor, motivo) => guardarParametro(r.empleadoId, 'normalesHs', valor, motivo)}
                      />
                      )}
                      {v('inc') && columnas.map((c) => (
                        <td key={c.key} className={td}>
                          {n2(r.incidencias[c.key] ?? 0)}
                        </td>
                      ))}
                      {v('otras') && (
                      <td className={td}>{n2(r.otrasHs)}</td>
                      )}
                      {v('sinGoce') && (
                      <td className={`${td} ${r.sinGoceHs > 0 ? 'text-amber-300' : ''}`}>{n2(r.sinGoceHs)}</td>
                      )}
                      {v('presentismo') && (
                      r.presentismo === null ? (
                        <td className={td} title={`Presentismo: ${r.presentismoNota}`}>—</td>
                      ) : (
                        <CeldaEditable
                          valor={r.presentismo}
                          origen={r.origen.presentismo}
                          unidad="puntos"
                          puedeEditar={puedeEditar && data!.parametros.disponible}
                          nota={`Presentismo: ${r.presentismoNota}`}
                          onGuardar={(valor, motivo) => guardarParametro(r.empleadoId, 'presentismo', valor, motivo)}
                        />
                      )
                      )}
                      {r.viaticoDias === null ? (
                        <td className={td} title="El viático y refrigerio solo corresponde al convenio SOIVA.">
                          —
                        </td>
                      ) : (
                        <CeldaEditable
                          valor={r.viaticoDias}
                          origen={r.origen.viaticoDias}
                          unidad="días"
                          puedeEditar={puedeEditar && data!.parametros.disponible}
                          error={Math.abs(r.viaticoDias - Math.round(r.viaticoDias)) >= 0.01}
                          onGuardar={(valor, motivo) => guardarParametro(r.empleadoId, 'viaticoDias', valor, motivo)}
                        />
                      )}
                      {v('vacDias') && (
                      <td className={`${td} ${Math.abs(r.diasVacaciones - Math.round(r.diasVacaciones)) >= 0.01 ? 'text-rose-300' : ''}`}>{n2(r.diasVacaciones)}</td>
                      )}
                      {v('banco') && (
                      <>
                      <td className={`${td} text-slate-500`}>{n2(r.bancoConsumidoHs)}</td>
                      <td className={`${td} text-slate-500`}>{n2(r.bancoAcreditadoHs)}</td>
                      </>
                      )}
                      {v('obs') && (
                      <td className="px-2 py-1.5">
                        {r.alertas.length === 0 ? (
                          <span className="text-xs text-emerald-400">OK</span>
                        ) : (
                          <span className={`rounded px-1.5 py-0.5 text-xs ${hayError ? 'bg-rose-950 text-rose-300' : 'bg-amber-950 text-amber-300'}`}>
                            {r.alertas.length} {r.alertas.length === 1 ? 'observación' : 'observaciones'}
                          </span>
                        )}
                      </td>
                      )}
                    </tr>
                    {open && (
                      <tr className="bg-slate-900/40">
                        <td colSpan={100} className="px-3 py-3 text-sm">
                          <div className="flex flex-col gap-2">
                            <p className="text-slate-400">Presentismo: {r.presentismoNota}.</p>
                            {r.alertas.map((a, i) => (
                              <p key={i} className={a.nivel === 'error' ? 'text-rose-300' : 'text-amber-300'}>
                                {a.detalle}
                              </p>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-slate-900 text-slate-200">
              <tr className="border-t border-slate-700 font-medium">
                <td className="px-2 py-2" colSpan={3}>
                  Totales ({rows.length})
                </td>
                <td className={th}>{formatDias(totalesFiltro.total)}</td>
                <td className={th}>{formatDias(totalesFiltro.feriados)}</td>
                {v('extras') && (
                <>
                <td className={th}>{formatDias(totalesFiltro.extrasBase)}</td>
                <td className={th}>{formatDias(totalesFiltro.extras)}</td>
                </>
                )}
                {v('normales') && (
                <td className={th}>{formatDias(totalesFiltro.normales)}</td>
                )}
                {v('inc') && columnas.map((c) => (
                  <td key={c.key} className={th}>
                    {formatDias(totalesFiltro.inc[c.key] ?? 0)}
                  </td>
                ))}
                {v('otras') && (
                <td className={th}>{formatDias(totalesFiltro.otras)}</td>
                )}
                {v('sinGoce') && (
                <td className={th}>{formatDias(totalesFiltro.sinGoce)}</td>
                )}
                {v('presentismo') && (
                <td className={th}>—</td>
                )}
                <td className={th}>{formatDias(totalesFiltro.viatico)}</td>
                {v('vacDias') && (
                <td className={th}>{formatDias(totalesFiltro.vacDias)}</td>
                )}
                {v('banco') && (
                <>
                <td className={th}>{formatDias(totalesFiltro.bancoConsumido)}</td>
                <td className={th}>{formatDias(totalesFiltro.bancoAcreditado)}</td>
                </>
                )}
                {v('obs') && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {data && (
        <p className="text-xs text-slate-500">
          Período: {formatFechaIso(data.desde)} – {formatFechaIso(data.hasta)}. Solo lectura: no modifica la planilla de Google ni Odoo.
        </p>
      )}

      {data && (!data.fuenteNomina.campoTipoEnOdoo || !data.fuenteNomina.campoConvenioEnOdoo || data.fuenteNomina.desdeGoogle > 0) && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
          {!data.fuenteNomina.campoTipoEnOdoo || !data.fuenteNomina.campoConvenioEnOdoo ? (
            <>
              Odoo todavía no tiene {[!data.fuenteNomina.campoTipoEnOdoo && '«Tipo de liquidación»', !data.fuenteNomina.campoConvenioEnOdoo && '«Convenio»'].filter(Boolean).join(' ni ')} en la
              ficha del empleado: {data.fuenteNomina.googleDisponible ? `para ${data.fuenteNomina.desdeGoogle} empleados se tomó de la hoja de nómina de Google.` : 'y la hoja de Google no se pudo leer, así que nadie entra a EXPORTA.'}{' '}
              Cuando se creen en Studio con esos nombres, el tablero los usa solo.
            </>
          ) : (
            <>Para {data.fuenteNomina.desdeGoogle} empleados el tipo de liquidación o el convenio está vacío en Odoo: se tomó de la hoja de Google (ver las observaciones de cada fila).</>
          )}
        </p>
      )}

      {data && data.sinLegajo.length > 0 && (
        <p className="rounded border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400" title="Sin legajo (credencial) en Odoo no se pueden liquidar ni exportar. Cargalo en la ficha del empleado.">
          Activos en Odoo sin legajo (no se liquidan): {data.sinLegajo.join(', ')}.
        </p>
      )}

      {data && data.ignorados.length > 0 && (
        <p
          className="rounded border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400"
          title="Se marcan como Ignorar en RRHH > Administración. No se liquidan ni entran a EXPORTA ni a los totales. Para liquidarlos, ponelos en Normal en esa pestaña."
        >
          Ignorados desde Administración (no se liquidan): {data.ignorados.map((p) => `${p.nombre} (${p.legajo})`).join(', ')}.
        </p>
      )}

      {data && data.sinOdoo.length > 0 && (
        <p
          className="rounded border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400"
          title="La lista de la planilla sale de los empleados activos de Odoo. Estas personas siguen en la hoja de nómina de Google (PLANILLA DE CALCULO 2Q) pero ya no están activas en Odoo, por eso no se liquidan acá."
        >
          Fuera de la planilla (en la hoja de nómina pero no activos en Odoo): {data.sinOdoo.map((p) => `${p.nombre} (${p.legajo})`).join(', ')}.
        </p>
      )}

      {data && (
        <details className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
          <summary className="cursor-pointer text-slate-300">Cómo se calcula cada columna</summary>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>
              <span className="text-slate-300">Total hs / Feriados / Viático:</span> si RRHH cargó el valor de la quincena arriba, vale para toda la columna; si una celda se ajustó
              a mano (en color y subrayada), esa le gana. Sin nada cargado: días hábiles del rango × 8,80 hs, y los feriados del calendario de la empresa en Odoo. Si feriados,
              licencias y sin goce pasan el total de la persona, la fila marca que no cuadra.
            </li>
            <li>
              <span className="text-slate-300">Incidencias y vacaciones:</span> licencias aprobadas en Odoo, recortadas al rango, a 8,80 hs por día (las cargadas por hora se respetan).
            </li>
            <li>
              <span className="text-slate-300">Hs normales:</span> total − feriados − incidencias − vacaciones − diferencia de horas (sin goce y llegadas tarde sin permiso) − días sin fichada sin resolver. Banco de horas, Días compensatorios y Tiempo personal pagado no
              se descuentan (la planilla suma el banco a las normales; los compensatorios hay que confirmarlos con RRHH).
            </li>
            <li>
              <span className="text-slate-300">Presentismo:</span> SOIVA entero entre 0 y 20 (los 5 restantes los agrega INFOCOR con el código 14): −3 por inasistencia, −2 por jornada incompleta y −1
              si las llegadas tarde suman más de 15 min. Madereros se cobra entero o se pierde. El accidente queda a revisión de RRHH.
            </li>
            <li>
              <span className="text-slate-300">Viático + refrigerio:</span> solo SOIVA. Total de días menos vacaciones y faltas injustificadas de día completo; enfermedad y ART sí pagan, y las llegadas tarde no restan. Tiene que dar días
              enteros: con decimales se marca como error y no se exporta.
            </li>
            <li>
              <span className="text-slate-300">Vacaciones:</span> días hábiles (sin feriados) aprobados en Odoo que caen en la quincena, × 8,80. Si Odoo cuenta otra cantidad de días que el calendario, se
              avisa. Los sábados y domingos los controla RRHH a mano en Odoo.
            </li>
            <li>
              <span className="text-slate-300">Banco usado / acreditado:</span> informativos, no se pagan ni se suman. Usado = licencias de Banco de horas aprobadas; acreditado = asignaciones aprobadas con
              fecha en la quincena.
            </li>
            <li>
              <span className="text-slate-300">Horas extras:</span> salen de la pestaña Horas extras (fichadas de Odoo, total de la quincena truncado a la hora, excepciones por legajo);
              se paga su «a pagar», que es el ajuste de RRHH si lo hay. Con errores de fichada ahí, la EXPORTA se bloquea. Anticipos y guardería no entran al tablero.
            </li>
            <li>
              <span className="text-slate-300">Ajustes por persona:</span> Total hs, Feriados, Hs normales, Presentismo y Viático se pueden pisar a mano en cada fila. Todo ajuste lleva un motivo obligatorio y
              queda registrado con quién y cuándo (se ve al pasar el mouse por la celda). Dejar el valor vacío y guardar vuelve al cálculo. El valor ajustado es el que va a la EXPORTA.
            </li>
            <li>
              <span className="text-slate-300">Licencia larga:</span> con 3 o más días hábiles completos de accidente, enfermedad u otra licencia que no sea vacaciones, el presentismo y el viático no se deciden solos: hay
              que cargarlos a mano con motivo (aunque sea el valor completo) y, hasta entonces, la EXPORTA queda bloqueada con la lista de personas.
            </li>
            <li>
              <span className="text-slate-300">Empleados, legajo y centro de costo:</span> los activos de Odoo. Tipo de liquidación y convenio: los campos de la ficha del empleado en Odoo; mientras no
              estén cargados, se toman de la hoja de nómina de Google.
            </li>
            <li>
              <span className="text-slate-300">EXPORTA:</span> legajo · código · valor, sin las filas en cero. Solo quincenales de SOIVA y Madereros (según la hoja de nómina). Las vacaciones no se
              exportan (INFOCOR las carga por fechas) y el feriado (código 5) lo pone INFOCOR. Bombero, Casamiento hijo y Día CCT no tienen código en la solapa EXPORTA.
            </li>
          </ul>
        </details>
      )}

      {vistaPrevia && data && hojas && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setVistaPrevia(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa del Excel"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-6xl flex-col gap-4 rounded-lg border border-slate-700 bg-slate-900 p-5"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-100">Vista previa de lo que se va a descargar</h3>
              <p className="mt-1 text-sm text-slate-400">
                Período {formatFechaIso(data.desde)} – {formatFechaIso(data.hasta)}. El archivo lleva todos los empleados, sin los filtros de
                pantalla, en cuatro hojas: EXPORTA, CONTROL (total y legajos por código), Feriado = 0 y la Planilla de cálculo. Revisalas y descargá si está bien.
              </p>
              <label
                className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300"
                title="La planilla manda todos los códigos de horas aunque sean 0. Con esto activado la EXPORTA también los manda (códigos 1, 3, 6, 29 y 15), por si INFOCOR necesita el 0 para pisar lo que quedó cargado de la quincena anterior. Apagalo si INFOCOR no lo necesita."
              >
                <input type="checkbox" checked={incluirCeros} onChange={(e) => setIncluirCeros(e.target.checked)} className="h-3.5 w-3.5 accent-brand-500" />
                Mandar también los 0 de los códigos de horas (1, 3, 6, 29 y 15)
              </label>
            </div>

            <div role="tablist" className="inline-flex w-fit rounded-lg border border-slate-800 bg-slate-950 p-1 text-sm">
              {(
                [
                  ['exporta', data.exportaBloqueada ? 'EXPORTA (bloqueada: ver el cartel)' : `EXPORTA (${hojas.exporta.length} filas)`],
                  ['control', `CONTROL (${hojas.control.length - 1} códigos)`],
                  ['feriado', `Feriado = 0 (${hojas.feriado.length})`],
                  ['planilla', `Planilla de cálculo (${hojas.filas.length} empleados)`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={hojaPrevia === id}
                  onClick={() => setHojaPrevia(id)}
                  className={`rounded-md px-3 py-1.5 ${hojaPrevia === id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-auto rounded border border-slate-800">
              <HojaPrevia filas={hojaPrevia === 'exporta' ? hojas.exporta : hojaPrevia === 'control' ? hojas.control : hojaPrevia === 'feriado' ? hojas.feriado : hojas.filas} />
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setVistaPrevia(false)}
                className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-500"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={descargarExcel}
                className="rounded bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                Descargar Excel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tabla genérica de una hoja del Excel: las columnas son las claves de la primera fila, igual que las arma xlsx. */
function HojaPrevia({ filas }: { filas: Record<string, unknown>[] }) {
  if (filas.length === 0) return <p className="p-6 text-center text-sm text-slate-500">Esta hoja no tiene filas.</p>;
  const columnas = Object.keys(filas[0]!);
  return (
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 bg-slate-900 uppercase tracking-wide text-slate-500">
        <tr>
          {columnas.map((c) => (
            <th key={c} className="whitespace-nowrap px-2 py-2 font-medium">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={i} className="border-t border-slate-800">
            {columnas.map((c) => (
              <td key={c} className="whitespace-nowrap px-2 py-1 tabular-nums text-slate-300">
                {String(f[c] ?? '')}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Entry point mounted as an Astro client island (`client:load`), same pattern as the other tabs. */
export default function PlanillaApp({ hoy, puedeEditar }: Props) {
  return (
    <QueryProvider>
      <PlanillaInner hoy={hoy} puedeEditar={puedeEditar} />
    </QueryProvider>
  );
}
