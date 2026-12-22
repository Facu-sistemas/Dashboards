import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import Tip from '@/components/shared/Tip';
import type { Indicador } from '@/lib/tablero-central/catalogo';
import { ETIQUETA, formatearValor, type Estado } from '@/lib/tablero-central/semaforo';
import type { Accion, EstadoAccion } from '@/lib/supabase/tablero-central-acciones';
import { CHIP, COL, SOFT } from './estilos';
import { accionesACsv, descargar, nombreArchivo } from '@/lib/tablero-central/acciones-export';
import { leerFilasAcciones, parsearCsv } from '@/lib/tablero-central/acciones-import';
import { useApiQuery } from '@/components/dashboard/useApiQuery';

export const CLAVE_ACCIONES = ['tablero-central-acciones'];

export const ESTADOS_ACCION: { id: EstadoAccion; nombre: string; color: string }[] = [
  { id: 'pendiente', nombre: 'Pendiente', color: 'rgb(var(--slate-400))' },
  { id: 'en_curso', nombre: 'En curso', color: 'rgb(var(--status-yellow))' },
  { id: 'terminada', nombre: 'Terminada', color: 'rgb(var(--status-green))' },
  { id: 'cancelada', nombre: 'Cancelada', color: 'rgb(var(--slate-600))' },
];
const colorEstado = (e: EstadoAccion) => ESTADOS_ACCION.find((x) => x.id === e)!.color;
/** Acciones que todavía hay que hacer (las que cuentan en el botón de la tarjeta). */
export const abierta = (a: Accion) => a.estado === 'pendiente' || a.estado === 'en_curso';

const hoyIso = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // Argentina, UTC-3
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const PILAR = { q: 'Calidad', c: 'Costo', d: 'Entrega' } as const;

async function llamar(method: 'POST' | 'DELETE', body: unknown): Promise<void> {
  const r = await fetch('/api/tablero-central-acciones', { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!r.ok || !j?.ok) throw new Error(j?.error ?? 'No se pudo guardar');
}

/** Criterio de semáforo en palabras, con el objetivo y la tolerancia del indicador. */
function criterio(ind: Indicador, objetivo: number): { estado: Estado; texto: string }[] {
  const f = (v: number) => formatearValor(ind, v);
  const lim = ind.direccion === '+' ? objetivo * (1 - ind.tolerancia) : objetivo * (1 + ind.tolerancia);
  const tol = `${(ind.tolerancia * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
  return ind.direccion === '+'
    ? [
        { estado: 'verde', texto: `Cumple: ≥ ${f(objetivo)}` },
        { estado: 'amarillo', texto: `Alerta: entre ${f(lim)} y ${f(objetivo)} (tolerancia ${tol})` },
        { estado: 'rojo', texto: `No cumple: < ${f(lim)}` },
      ]
    : [
        { estado: 'verde', texto: `Cumple: ≤ ${f(objetivo)}` },
        { estado: 'amarillo', texto: `Alerta: entre ${f(objetivo)} y ${f(lim)} (tolerancia ${tol})` },
        { estado: 'rojo', texto: `No cumple: > ${f(lim)}` },
      ];
}

interface Props {
  ind: Indicador;
  codigo: string;
  estado: Estado;
  valor: number | null;
  objetivo: number;
  mesTexto: string;
  acciones: Accion[];
  /** false si la tabla de Supabase todavía no existe. */
  disponible: boolean;
  onClose: () => void;
}

/** Detalle de un indicador: plan de acción (texto + estado + fecha, compartido) y ficha técnica. */
export default function PlanAccionPanel({ ind, codigo, estado, valor, objetivo, mesTexto, acciones, disponible, onClose }: Props) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState<string | 'nueva' | null>(null);
  const [texto, setTexto] = useState('');
  const [estadoForm, setEstadoForm] = useState<EstadoAccion>('pendiente');
  const [fecha, setFecha] = useState('');
  const [responsable, setResponsable] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);
  // Las descargas llevan las acciones de TODOS los indicadores (como el V3), no solo las de este.
  const { data: todas } = useApiQuery<{ disponible: boolean; acciones: Accion[] }>(CLAVE_ACCIONES, '/api/tablero-central-acciones');
  // Personas de Odoo para el selector de responsable (se puede escribir otro nombre: no hace falta que esté en Odoo).
  const { data: gente } = useApiQuery<{ personas: { nombre: string; departamento: string | null }[] }>(['tablero-central-personas'], '/api/tablero-central-personas');
  const personas = gente?.personas ?? [];
  const [generando, setGenerando] = useState(false);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  async function importar(archivo: File) {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      const esExcel = /\.xlsx?$/i.test(archivo.name);
      let matriz: string[][];
      if (esExcel) {
        const XLSX = await import('xlsx'); // pesa: se carga recién al importar un Excel
        const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: false });
        const hoja = libro.Sheets[libro.SheetNames[0]!]!;
        matriz = (XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, dateNF: 'dd/mm/yyyy', defval: '' }) as unknown[][]).map((f) => f.map((c) => String(c ?? '')));
      } else {
        matriz = parsearCsv(await archivo.text());
      }
      const { acciones: nuevas, errores } = leerFilasAcciones(matriz);
      const yaEstan = new Set((todas?.acciones ?? acciones).map((a) => `${a.indicadorId}|${a.texto.trim().toLowerCase()}`));
      const aCargar = nuevas.filter((a) => !yaEstan.has(`${a.indicadorId}|${a.texto.trim().toLowerCase()}`));
      if (aCargar.length > 300) throw new Error('El archivo tiene más de 300 acciones nuevas: dividilo en partes.');
      let cargadas = 0;
      const fallas: string[] = [...errores];
      for (const a of aCargar) {
        try {
          await llamar('POST', a);
          cargadas++;
        } catch (e) {
          fallas.push(`«${a.texto.slice(0, 40)}»: ${e instanceof Error ? e.message : 'no se pudo guardar'}`);
          if (fallas.length > 8) break;
        }
      }
      await qc.invalidateQueries({ queryKey: CLAVE_ACCIONES });
      const repetidas = nuevas.length - aCargar.length;
      setAviso(`Se cargaron ${cargadas} ${cargadas === 1 ? 'acción' : 'acciones'}${repetidas ? ` (${repetidas} ya estaban y se salteó)` : ''}.`);
      if (fallas.length) setError(fallas.slice(0, 6).join(' · '));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo');
    } finally {
      setOcupado(false);
      if (archivoRef.current) archivoRef.current.value = '';
    }
  }
  const bajarCsv = () => descargar(new Blob([accionesACsv(todas?.acciones ?? acciones)], { type: 'text/csv;charset=utf-8' }), nombreArchivo('csv'));
  async function bajarPdf() {
    setGenerando(true);
    try {
      // jsPDF pesa bastante: se carga recién al pedir el PDF.
      const { generarPdfAcciones } = await import('./acciones-pdf');
      descargar(generarPdfAcciones(todas?.acciones ?? acciones).output('blob'), nombreArchivo('pdf'));
    } catch {
      setError('No se pudo generar el PDF');
    } finally {
      setGenerando(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = antes;
    };
  }, [onClose]);

  const abrirForm = (a?: Accion) => {
    setError(null);
    setEditando(a ? a.id : 'nueva');
    setTexto(a?.texto ?? '');
    setEstadoForm(a?.estado ?? 'pendiente');
    setFecha(a?.fecha ?? '');
    setResponsable(a?.responsable ?? '');
  };

  async function guardar(a: { id?: string; texto: string; estado: EstadoAccion; fecha: string; responsable: string }) {
    setOcupado(true);
    setError(null);
    try {
      await llamar('POST', { id: a.id, indicadorId: ind.id, texto: a.texto, estado: a.estado, fecha: a.fecha || null, responsable: a.responsable.trim() || null });
      await qc.invalidateQueries({ queryKey: CLAVE_ACCIONES });
      setEditando(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setOcupado(false);
    }
  }

  async function borrar(id: string) {
    setOcupado(true);
    setError(null);
    try {
      await llamar('DELETE', { id });
      await qc.invalidateQueries({ queryKey: CLAVE_ACCIONES });
      setBorrando(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar');
    } finally {
      setOcupado(false);
    }
  }

  const hoy = hoyIso();
  const color = COL[estado];
  const chip = CHIP[ind.tipo];
  const form = (
    <div className="space-y-2 rounded-xl border border-brand-500/40 bg-slate-950/60 p-3">
      <textarea
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={1000}
        rows={3}
        placeholder="¿Qué se va a hacer para corregir el desvío?"
        className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-brand-500"
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 text-slate-400">
          Estado
          <select value={estadoForm} onChange={(e) => setEstadoForm(e.target.value as EstadoAccion)} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
            {ESTADOS_ACCION.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-slate-400">
          Fecha
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100" />
        </label>
        <Tip text="Quién se encarga de esta acción. Escribí para buscar entre las personas de Odoo, o escribí otro nombre si no está en la lista.">
          <label className="flex items-center gap-2 text-slate-400">
            Responsable
            <input
              type="text"
              list="personas-odoo"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              maxLength={120}
              placeholder="Buscar o escribir un nombre"
              autoComplete="off"
              className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 placeholder:text-slate-600"
            />
            <datalist id="personas-odoo">
              {personas.map((p) => <option key={p.nombre} value={p.nombre}>{p.departamento ?? ''}</option>)}
            </datalist>
          </label>
        </Tip>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={() => setEditando(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500">Cancelar</button>
          <button type="button" disabled={ocupado || !texto.trim()} onClick={() => guardar({ id: editando === 'nueva' ? undefined : editando!, texto, estado: estadoForm, fecha, responsable })} className="rounded-lg bg-brand-500 px-3 py-1.5 font-semibold text-white disabled:opacity-40">
            {ocupado ? 'Guardando…' : 'Guardar'}
          </button>
        </span>
      </div>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={`Plan de acción de ${ind.nombre}`} className="w-full max-w-3xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Cabecera: qué indicador es y cómo viene */}
        <div className="flex items-start gap-3 border-b border-slate-800 p-4 sm:p-5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-xs font-extrabold tracking-wide text-slate-500">
              {codigo}
              <span className="inline-flex h-5 w-5 items-center justify-center rounded text-[11px]" style={chip.style} title={chip.nombre}>{chip.letra}</span>
              <span>{ind.sector}</span>
            </div>
            <h2 className="text-lg font-bold leading-snug text-slate-100">{ind.nombre}</h2>
            <p className="text-sm text-slate-400">{ind.descripcion}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" style={{ color, background: SOFT[estado] }}>
              <span className="h-2 w-2 rounded-full" style={{ background: color }} />
              {ETIQUETA[estado]}
            </span>
            <span className="text-xs text-slate-500">{mesTexto}</span>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full px-2 text-lg leading-none text-slate-400 hover:text-slate-100">✕</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 border-b border-slate-800 p-4 sm:px-5">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Real</p>
            <p className="text-xl font-extrabold tabular-nums" style={{ color: valor == null ? 'rgb(var(--slate-500))' : color }}>{valor == null ? 'Sin dato' : formatearValor(ind, valor)}</p>
          </div>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Objetivo</p>
            <p className="text-xl font-extrabold tabular-nums text-slate-100">{formatearValor(ind, objetivo)}</p>
          </div>
        </div>

        {/* Plan de acción */}
        <section className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-100">Plan de acción</h3>
              <p className="text-xs text-slate-500">Lo que se va a hacer para corregir el desvío. Lo ven y lo editan todos los que tienen el Tablero central.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Tip text="Descarga las acciones de TODOS los indicadores del Tablero central (no solo las de este) en un archivo para Excel.">
                <button type="button" onClick={bajarCsv} className="rounded-full border border-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-200 hover:border-brand-500">Descargar CSV</button>
              </Tip>
              <Tip text="Descarga las acciones de TODOS los indicadores del Tablero central (no solo las de este) en un PDF para imprimir o compartir.">
                <button type="button" onClick={bajarPdf} disabled={generando} className="rounded-full border border-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-200 hover:border-brand-500 disabled:opacity-50">{generando ? 'Generando…' : 'Descargar PDF'}</button>
              </Tip>
              {disponible && (
                <Tip text="Carga acciones desde un Excel o CSV. Usa las mismas columnas que la descarga (Código, Acción, Responsable, Estado, Fecha). Las que ya están cargadas no se duplican.">
                  <button type="button" disabled={ocupado} onClick={() => archivoRef.current?.click()} className="rounded-full border border-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-200 hover:border-brand-500 disabled:opacity-50">Importar</button>
                </Tip>
              )}
              <input ref={archivoRef} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => e.target.files?.[0] && importar(e.target.files[0])} />
              {disponible && editando !== 'nueva' && (
                <Tip text="Agrega una acción a este indicador: qué se va a hacer, en qué estado está y para cuándo.">
                  <button type="button" onClick={() => abrirForm()} className="rounded-full bg-brand-500 px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">+ Nueva acción</button>
                </Tip>
              )}
            </div>
          </div>
          {!disponible && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">No se pudo leer la tabla de acciones en Supabase: puede faltar crearla o darle permiso al rol del servidor (las dos cosas están en docs/tablero-central-acciones.sql). Mientras tanto no se pueden cargar acciones.</p>}
          {aviso && <p className="text-sm text-emerald-400">{aviso}</p>}
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {editando === 'nueva' && form}
          {disponible && acciones.length === 0 && editando !== 'nueva' && <p className="text-sm text-slate-500">Todavía no hay acciones para este indicador. Usá <b className="text-slate-300">+ Nueva acción</b> para cargar la primera.</p>}
          <ul className="space-y-2">
            {acciones.map((a) =>
              editando === a.id ? (
                <li key={a.id}>{form}</li>
              ) : (
                <li key={a.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <p className={`whitespace-pre-line text-sm ${a.estado === 'cancelada' ? 'text-slate-500 line-through' : 'text-slate-100'}`}>{a.texto}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <Tip text="Cambia el estado de la acción y se guarda al instante.">
                      <select
                        value={a.estado}
                        disabled={ocupado}
                        onChange={(e) => guardar({ id: a.id, texto: a.texto, estado: e.target.value as EstadoAccion, fecha: a.fecha ?? '', responsable: a.responsable ?? '' })}
                        aria-label="Estado de la acción"
                        className="rounded-full border bg-slate-950 px-2 py-1 font-semibold"
                        style={{ color: colorEstado(a.estado), borderColor: colorEstado(a.estado) }}
                      >
                        {ESTADOS_ACCION.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                      </select>
                    </Tip>
                    {a.responsable && (
                      <Tip text="Quién se encarga de esta acción.">
                        <span className="font-semibold text-slate-300">👤 {a.responsable}</span>
                      </Tip>
                    )}
                    {a.fecha && (
                      <Tip text="Fecha comprometida para esta acción. Se marca en rojo si pasó y la acción sigue abierta.">
                        <span className="font-semibold" style={{ color: abierta(a) && a.fecha < hoy ? 'rgb(var(--status-red))' : 'rgb(var(--slate-400))' }}>
                          {abierta(a) && a.fecha < hoy ? 'Vencida · ' : 'Para el '}
                          {fechaCorta(a.fecha)}
                        </span>
                      </Tip>
                    )}
                    <span className="text-slate-600">{a.actualizadoPor ? `${a.actualizadoPor} · ` : ''}{fechaCorta(a.actualizadoEn.slice(0, 10))}</span>
                    <span className="ml-auto flex gap-2">
                      <button type="button" onClick={() => abrirForm(a)} className="text-slate-400 hover:text-brand-400">Editar</button>
                      {borrando === a.id ? (
                        <>
                          <button type="button" disabled={ocupado} onClick={() => borrar(a.id)} className="font-semibold text-red-400">Sí, eliminar</button>
                          <button type="button" onClick={() => setBorrando(null)} className="text-slate-400 hover:text-slate-200">No</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setBorrando(a.id)} className="text-slate-400 hover:text-red-400">Eliminar</button>
                      )}
                    </span>
                  </div>
                </li>
              ),
            )}
          </ul>
        </section>

        {/* Ficha técnica */}
        <section className="grid gap-4 border-t border-slate-800 p-4 sm:grid-cols-[3fr_2fr] sm:p-5">
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-100">Ficha técnica</h3>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              {[
                ['Pilar', PILAR[ind.tipo]],
                ['Fórmula', ind.formula],
                ['Unidad', ind.unidad],
                ['Frecuencia', ind.frecuencia + (ind.acumulado ? ' · se mide sobre el acumulado del año' : '')],
                ['Responsable', ind.responsable],
                ['Fuente del dato', ind.fuenteDato],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-semibold text-brand-400">{k}</dt>
                  <dd className="text-slate-300">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h3 className="mb-2 text-base font-bold text-slate-100">Criterio de semáforo</h3>
            <ul className="space-y-1.5 text-sm text-slate-300">
              {criterio(ind, objetivo).map((c) => (
                <li key={c.estado} className="flex items-start gap-2">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COL[c.estado] }} />
                  {c.texto}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>,
    document.body,
  );
}
