import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { exigirJson } from '@/lib/respuesta-no-json';
import {
  MAX_BULTOS,
  PREFIJO_LOTE,
  SPEC_URL_GENERAL,
  calcularIram15,
  leerCantidad,
  recepcionSchema,
  sufijoLote,
  sumarBultos,
  type Recepcion,
  type RecepcionGuardada,
  type RecepcionMaestros,
} from '@/lib/recepcion-mp';
import { imprimirEtiquetasRecepcion } from './recepcion-print';

interface Rechazo {
  posible: boolean;
  problema: string;
  apruebaOT: boolean;
}

/** Los números quedan como texto para poder escribir la coma; se leen al calcular. */
interface FormState {
  fechaIngreso: string;
  lote: string;
  responsable: string;
  remito: string;
  proveedor: string;
  producto: string;
  bultos: string;
  cantidades: string[];
  controlCantidad: boolean;
  fechaControlCantidad: string;
  controlCalidad: boolean;
  fechaControlCalidad: string;
  rechazos: Rechazo[];
}

const hoy = () => new Date().toLocaleDateString('sv-SE');
const RECHAZO_VACIO: Rechazo = { posible: false, problema: '', apruebaOT: false };

const formVacio = (): FormState => ({
  fechaIngreso: hoy(),
  lote: '',
  responsable: '',
  remito: '',
  proveedor: '',
  producto: '',
  bultos: '',
  cantidades: [],
  controlCantidad: false,
  fechaControlCantidad: hoy(),
  controlCalidad: false,
  fechaControlCalidad: hoy(),
  rechazos: [],
});

const input =
  'w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none disabled:opacity-60';
const tarjeta = 'rounded-lg border border-slate-800 bg-slate-900/60 p-4';
const titulo = 'text-xs font-semibold uppercase tracking-wider text-slate-400';
const btnPrimario = 'rounded bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-60';
const btnSecundario = 'rounded border border-slate-700 px-4 py-2.5 text-sm text-slate-200 hover:bg-slate-800';
const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 6 });
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Campo({ id, label, ayuda, className = '', children }: { id: string; label: string; ayuda?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-xs text-slate-400">
        {label}
      </label>
      {children}
      {ayuda && <span className="text-xs text-slate-500">{ayuda}</span>}
    </div>
  );
}

/** Texto libre con sugerencias de la hoja: se puede guardar algo que no esté en la lista. */
function Buscador({ id, value, onChange, opciones, placeholder }: { id: string; value: string; onChange: (v: string) => void; opciones: string[]; placeholder: string }) {
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(-1);
  const filtradas = useMemo(() => {
    if (!abierto) return [];
    const q = sinAcentos(value.trim());
    return opciones.filter((o) => sinAcentos(o).includes(q)).slice(0, 60);
  }, [abierto, value, opciones]);

  const elegir = (o: string) => {
    onChange(o);
    setAbierto(false);
    setActivo(-1);
  };

  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAbierto(true);
      setActivo((a) => Math.max(0, Math.min(filtradas.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && abierto && filtradas[activo]) {
      e.preventDefault();
      elegir(filtradas[activo]);
    } else if (e.key === 'Escape') setAbierto(false);
  };

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={abierto}
        aria-controls={`${id}-lista`}
        aria-activedescendant={activo >= 0 ? `${id}-${activo}` : undefined}
        autoComplete="off"
        required
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setAbierto(true);
          setActivo(-1);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setAbierto(false)}
        onKeyDown={teclas}
        className={input}
      />
      {abierto && opciones.length > 0 && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded border border-slate-700 bg-slate-900 shadow-lg shadow-black/40"
        >
          {filtradas.length === 0 ? (
            <li className="p-3 text-sm text-slate-500">Sin coincidencias: se guarda tal como lo escribas.</li>
          ) : (
            filtradas.map((o, i) => (
              <li
                key={o}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === activo}
                // mousedown y no click: así se elige antes de que el campo pierda el foco.
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir(o);
                }}
                className={`cursor-pointer px-3 py-2 text-sm text-slate-100 hover:bg-slate-800 ${i === activo ? 'bg-slate-800' : ''}`}
              >
                {o}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-slate-200">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-brand-500" />
      {children}
    </label>
  );
}

function RecepcionInner() {
  // Vacío en el servidor: la fecha de hoy se pone al montar para que no difiera del HTML ya renderizado.
  const [form, setForm] = useState<FormState>(() => ({ ...formVacio(), fechaIngreso: '', fechaControlCantidad: '', fechaControlCalidad: '' }));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [guardado, setGuardado] = useState<(RecepcionGuardada & { datos: Recepcion }) | null>(null);
  // Mismo contenido → mismo id: si Google tarda y se reintenta, el script no agrega la fila dos veces.
  const envio = useRef<{ huella: string; id: string } | null>(null);
  const panelOk = useRef<HTMLDivElement>(null);

  useEffect(() => setForm(formVacio()), []);
  useEffect(() => {
    if (guardado) panelOk.current?.focus();
  }, [guardado]);

  const maestros = useApiQuery<RecepcionMaestros>(['recepcion-mp-maestros'], '/api/recepcion-mp');
  const m = maestros.data;
  const nombresProductos = useMemo(() => [...new Set((m?.productos ?? []).map((p) => p.nombre))], [m]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const cantidades = form.cantidades.map(leerCantidad);
  const total = sumarBultos(cantidades.map((c) => c ?? 0));
  const iram = calcularIram15(total);
  const rechazos = Array.from({ length: iram?.re ?? 0 }, (_, i) => form.rechazos[i] ?? RECHAZO_VACIO);

  const spec = m?.productos.find((p) => p.specUrl && p.nombre.toLowerCase() === form.producto.trim().toLowerCase())?.specUrl;
  const specUrl = spec ? (/^https?:\/\//i.test(spec) ? spec : `https://${spec}`) : SPEC_URL_GENERAL;

  const cambiarBultos = (v: string) => {
    const limpio = v.replace(/\D/g, '');
    const n = Math.min(Number(limpio) || 0, MAX_BULTOS);
    setForm((f) => ({ ...f, bultos: limpio ? String(n) : '', cantidades: Array.from({ length: n }, (_, i) => f.cantidades[i] ?? '') }));
  };

  const cambiarRechazo = (i: number, cambio: Partial<Rechazo>) => set('rechazos', rechazos.map((r, j) => (j === i ? { ...r, ...cambio } : r)));

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setError('');
    if (cantidades.some((c) => c === null || c <= 0)) {
      setError('Revisá las cantidades: cada bulto tiene que tener un número mayor a 0, sin punto de miles (1500 y no 1.500).');
      return;
    }
    const { bultos: _b, cantidades: _c, ...resto } = form;
    const contenido = { ...resto, cantidadesPorBulto: cantidades as number[], rechazos };
    const huella = JSON.stringify(contenido);
    if (envio.current?.huella !== huella) envio.current = { huella, id: crypto.randomUUID() };
    const parsed = recepcionSchema.safeParse({ id: envio.current.id, ...contenido });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Revisá los datos.');
      return;
    }
    setGuardando(true);
    try {
      const res = await fetch('/api/recepcion-mp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      exigirJson(res);
      const body = (await res.json()) as { ok: boolean; error?: string; data?: RecepcionGuardada };
      if (!body.ok || !body.data) throw new Error(body.error ?? 'No se pudo guardar.');
      envio.current = null;
      setGuardado({ ...body.data, datos: parsed.data });
      imprimirEtiquetasRecepcion(parsed.data, body.data.codigoBarras);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Se cortó la conexión. Volvé a apretar Guardar sin cambiar nada: si ya se había guardado, no se duplica.'
          : err instanceof Error
            ? err.message
            : 'No se pudo guardar.',
      );
    } finally {
      setGuardando(false);
    }
  }

  function seguir(mismoRemito: boolean) {
    const { fechaIngreso, lote, responsable, remito, proveedor } = form;
    setForm(mismoRemito ? { ...formVacio(), fechaIngreso, lote, responsable, remito, proveedor } : { ...formVacio(), responsable });
    setGuardado(null);
    setError('');
  }

  if (guardado) {
    const n = guardado.datos.cantidadesPorBulto.length;
    return (
      <div ref={panelOk} tabIndex={-1} role="status" className={`${tarjeta} flex flex-col gap-4 focus:outline-none`}>
        <div>
          <p className="text-base font-semibold text-emerald-400">✓ Guardado en INGRESOS, fila {guardado.fila}</p>
          <p className="mt-1 text-sm text-slate-300">
            {guardado.lote} · {guardado.datos.producto} · {fmt(sumarBultos(guardado.datos.cantidadesPorBulto))} en {n} bulto{n > 1 ? 's' : ''}
          </p>
          {!guardado.codigoBarras && (
            <p className="mt-1 text-sm text-amber-400">
              {guardado.codigoBarras === null
                ? 'Etiqueta sin código de barras: no se encontró uno para este producto en Odoo.'
                : 'Etiqueta sin código de barras: no se pudo consultar Odoo.'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimario} onClick={() => seguir(true)}>
            Cargar otro producto del mismo remito
          </button>
          <button type="button" className={btnSecundario} onClick={() => seguir(false)}>
            Nueva recepción
          </button>
          <button type="button" className={btnSecundario} onClick={() => imprimirEtiquetasRecepcion(guardado.datos, guardado.codigoBarras)}>
            {n > 1 ? `Volver a imprimir las ${n} etiquetas` : 'Volver a imprimir la etiqueta'}
          </button>
          {m?.hojaUrl && (
            <a href={m.hojaUrl} target="_blank" rel="noopener noreferrer" className={btnSecundario}>
              Abrir la hoja
            </a>
          )}
        </div>
        <p className="text-xs text-slate-500">Para imprimir: papel 100 × 100 mm, márgenes Ninguno, escala 100 %.</p>
      </div>
    );
  }

  return (
    <form onSubmit={guardar} autoComplete="off" className="flex flex-col gap-5">
      {m && !m.configurado && (
        <p role="alert" className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-400">
          Todavía falta conectar la hoja de Google: el formulario se puede ver, pero no guarda.
        </p>
      )}
      {maestros.isError && (
        <p role="alert" className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-400">
          No se pudieron leer las listas de la hoja ({maestros.error.message}). Podés escribir proveedor y producto a mano.
        </p>
      )}

      <section className={`${tarjeta} flex flex-col gap-4`}>
        <h3 className={titulo}>1. General</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Campo id="rec-fecha" label="Fecha de ingreso *">
            <input id="rec-fecha" type="date" required value={form.fechaIngreso} onChange={(e) => set('fechaIngreso', e.target.value)} className={input} />
          </Campo>
          <Campo id="rec-lote" label="N° de lote / ingreso al sistema *">
            <div className="flex">
              <span className="flex items-center rounded-l border border-r-0 border-slate-700 bg-slate-800 px-3 text-sm text-slate-300">{PREFIJO_LOTE}</span>
              <input
                id="rec-lote"
                required
                value={form.lote}
                placeholder="03547"
                onChange={(e) => set('lote', /^WH\/IN\//i.test(e.target.value.trim()) ? sufijoLote(e.target.value) : e.target.value)}
                className={`${input} rounded-l-none`}
              />
            </div>
          </Campo>
          <Campo id="rec-resp" label="Responsable de control de recepción *">
            <Buscador id="rec-resp" value={form.responsable} onChange={(v) => set('responsable', v)} opciones={m?.responsables ?? []} placeholder="Nombre y apellido" />
          </Campo>
          <Campo id="rec-remito" label="N° de remito *">
            <input id="rec-remito" required value={form.remito} placeholder="0001-00045821" onChange={(e) => set('remito', e.target.value)} className={input} />
          </Campo>
          <Campo id="rec-prov" label="Proveedor *" className="md:col-span-2">
            <Buscador id="rec-prov" value={form.proveedor} onChange={(v) => set('proveedor', v)} opciones={m?.proveedores ?? []} placeholder={maestros.isLoading ? 'Cargando proveedores…' : 'Buscar o escribir proveedor…'} />
          </Campo>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Campo id="rec-prod" label="Producto / insumo *" className="min-w-64 flex-1">
            <Buscador id="rec-prod" value={form.producto} onChange={(v) => set('producto', v)} opciones={nombresProductos} placeholder={maestros.isLoading ? 'Cargando insumos…' : 'Buscar o escribir insumo…'} />
          </Campo>
          <a href={specUrl} target="_blank" rel="noopener noreferrer" className={btnSecundario} title={spec ? 'Ficha técnica de este insumo (columna Especificación de INSUMOS)' : 'Este insumo no tiene ficha propia: abre la carpeta general'}>
            {spec ? 'Especificación del insumo' : 'Carpeta de especificaciones'}
          </a>
        </div>
      </section>

      <section className={`${tarjeta} flex flex-col gap-4`}>
        <h3 className={titulo}>2. Cantidades</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Campo id="rec-bultos" label="Cantidad de bultos recibidos *" ayuda="Se imprime una etiqueta por bulto.">
            <input id="rec-bultos" required inputMode="numeric" value={form.bultos} placeholder="4" onChange={(e) => cambiarBultos(e.target.value)} className={input} />
          </Campo>
          <div className="flex flex-col gap-1" title="Suma de las cantidades de cada bulto. Es lo que se guarda en la hoja y define la muestra.">
            <span className="text-xs text-slate-400">Cantidad recibida</span>
            <output className="py-1 text-2xl font-semibold tabular-nums text-slate-100">{total > 0 ? fmt(total) : '—'}</output>
          </div>
        </div>
        {form.cantidades.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {form.cantidades.map((c, i) => (
              <Campo key={i} id={`rec-b${i}`} label={`Bulto ${i + 1} *`}>
                <input
                  id={`rec-b${i}`}
                  required
                  inputMode="decimal"
                  value={c}
                  aria-invalid={c !== '' && !(cantidades[i]! > 0)}
                  onChange={(e) => set('cantidades', form.cantidades.map((x, j) => (j === i ? e.target.value : x)))}
                  className={`${input} ${c !== '' && !(cantidades[i]! > 0) ? 'border-red-500' : ''}`}
                />
              </Campo>
            ))}
          </div>
        )}
        {form.cantidades.length > 1 && form.cantidades[0] !== '' && (
          <button type="button" className={`${btnSecundario} self-start`} onClick={() => set('cantidades', form.cantidades.map(() => form.cantidades[0]!))}>
            Poner {form.cantidades[0]} en todos los bultos
          </button>
        )}
      </section>

      <section className={`${tarjeta} flex flex-col gap-4`}>
        <h3 className={titulo}>3. Controles</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Check checked={form.controlCantidad} onChange={(v) => set('controlCantidad', v)}>
              Control de cantidad
            </Check>
            <input type="date" aria-label="Fecha de control de cantidad" value={form.fechaControlCantidad} onChange={(e) => set('fechaControlCantidad', e.target.value)} className={`${input} !w-auto`} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Check checked={form.controlCalidad} onChange={(v) => set('controlCalidad', v)}>
              Control de calidad
            </Check>
            <input type="date" aria-label="Fecha de control de calidad" value={form.fechaControlCalidad} onChange={(e) => set('fechaControlCalidad', e.target.value)} className={`${input} !w-auto`} />
          </div>
        </div>

        {iram ? (
          <>
            <div className="flex flex-wrap gap-8">
              <div title="Unidades a inspeccionar según la cantidad recibida (tabla IRAM 15).">
                <span className="text-xs text-slate-400">Tamaño de muestra</span>
                <p className="text-2xl font-semibold tabular-nums text-slate-100">{iram.m}</p>
              </div>
              <div title="Número de rechazo (Re) de la tabla IRAM 15 para esta cantidad.">
                <span className="text-xs text-slate-400">Rechazo (Re)</span>
                <p className="text-2xl font-semibold tabular-nums text-red-400">{iram.re}</p>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <p className="text-xs text-slate-500">Posibles rechazos: si está todo conforme, dejalos sin marcar.</p>
              {rechazos.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3">
                  <Check checked={r.posible} onChange={(v) => cambiarRechazo(i, { posible: v })}>
                    Rechazo {i + 1}
                  </Check>
                  <input
                    aria-label={`Problema del rechazo ${i + 1}`}
                    value={r.problema}
                    placeholder="Problema detectado"
                    onChange={(e) => cambiarRechazo(i, { problema: e.target.value })}
                    className={`${input} min-w-48 !w-auto flex-1`}
                  />
                  <Check checked={r.apruebaOT} onChange={(v) => cambiarRechazo(i, { apruebaOT: v })}>
                    Aprueba Oficina Técnica
                  </Check>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">Cargá la cantidad de cada bulto para calcular la muestra y los rechazos (IRAM 15).</p>
        )}
      </section>

      {error && (
        <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnSecundario} disabled={guardando} onClick={() => seguir(false)}>
          Limpiar
        </button>
        <button type="submit" className={btnPrimario} disabled={guardando || m?.configurado === false}>
          {guardando ? 'Guardando en la hoja…' : 'Guardar e imprimir etiquetas'}
        </button>
      </div>
    </form>
  );
}

export default function RecepcionApp() {
  return (
    <QueryProvider>
      <RecepcionInner />
    </QueryProvider>
  );
}
