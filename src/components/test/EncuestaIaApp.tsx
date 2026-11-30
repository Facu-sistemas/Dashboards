import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { useChartTheme } from '@/components/shared/useChartTheme';
import {
  AHORROS,
  CAPACITACION,
  DOMINIOS,
  EXPLICACION_INDICE,
  FRECUENCIAS,
  HERRAMIENTAS,
  PAGOS,
  RESPUESTAS_VACIAS,
  TIEMPOS,
  USA_OPCIONES,
  USOS,
  indiceUso,
  labelDe,
  nivelIndice,
  resumir,
  type EmpleadoOdoo,
  type EncuestaIa,
  type EncuestaIaDatos,
  type RespuestasIa,
} from './encuesta-ia-types';

const QUERY_KEY = ['encuesta-ia'];

async function enviar(method: 'POST' | 'DELETE', body: unknown) {
  const res = await fetch('/api/encuesta-ia', {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? `Error ${res.status}`);
}

const chip =
  'cursor-pointer select-none rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition-colors hover:border-slate-500 peer-checked:border-brand-500 peer-checked:bg-brand-500/15 peer-checked:text-slate-100 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400';

function Pregunta({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-slate-200">
        {titulo}
        {ayuda && <span className="ml-2 text-xs font-normal text-slate-500">{ayuda}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

function Radios<T extends string | number>({
  nombre,
  opciones,
  valor,
  onChange,
}: {
  nombre: string;
  opciones: readonly { id: T; label: string }[];
  valor: T;
  onChange: (v: T) => void;
}) {
  return (
    <>
      {opciones.map((o) => (
        <label key={String(o.id)}>
          <input type="radio" name={nombre} className="peer sr-only" checked={valor === o.id} onChange={() => onChange(o.id)} />
          <span className={chip}>{o.label}</span>
        </label>
      ))}
    </>
  );
}

function Checks<T extends string>({
  opciones,
  valor,
  onChange,
}: {
  opciones: readonly { id: T; label: string }[];
  valor: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <>
      {opciones.map((o) => (
        <label key={o.id}>
          <input
            type="checkbox"
            className="peer sr-only"
            checked={valor.includes(o.id)}
            onChange={(e) => onChange(e.target.checked ? [...valor, o.id] : valor.filter((v) => v !== o.id))}
          />
          <span className={chip}>{o.label}</span>
        </label>
      ))}
    </>
  );
}

const inputCls =
  'w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none';

// ---------------------------------------------------------------- Encuestar

function SelectorEmpleado({
  empleados,
  encuestados,
  seleccionado,
  onSelect,
}: {
  empleados: EmpleadoOdoo[];
  encuestados: Set<number>;
  seleccionado: number | null;
  onSelect: (e: EmpleadoOdoo) => void;
}) {
  const [filtro, setFiltro] = useState('');
  const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const visibles = empleados.filter((e) => norm(`${e.nombre} ${e.departamento ?? ''}`).includes(norm(filtro)));

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900 p-3">
      <label htmlFor="encuesta-ia-buscar" className="text-sm font-medium text-slate-300">
        ¿A quién encuestás?
      </label>
      <input
        id="encuesta-ia-buscar"
        type="search"
        className={inputCls}
        placeholder="Buscar persona o departamento…"
        value={filtro}
        onChange={(e) => setFiltro(e.target.value)}
      />
      <p className="text-xs text-slate-500" title="Empleados activos de Odoo (hr.employee, active = true).">
        {encuestados.size} de {empleados.length} encuestados · empleados activos de Odoo
      </p>
      <ul className="max-h-[28rem] overflow-y-auto" aria-label="Empleados">
        {visibles.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onSelect(e)}
              aria-current={seleccionado === e.id}
              className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm ${
                seleccionado === e.id ? 'bg-brand-500/15 text-slate-100' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate">{e.nombre}</span>
                {e.departamento && <span className="block truncate text-xs text-slate-500">{e.departamento}</span>}
              </span>
              {encuestados.has(e.id) && (
                <span className="shrink-0 text-xs text-status-green" title="Ya respondió la encuesta">
                  ✓ hecha
                </span>
              )}
            </button>
          </li>
        ))}
        {visibles.length === 0 && <li className="px-2 py-1.5 text-sm text-slate-500">Sin resultados</li>}
      </ul>
    </div>
  );
}

function Formulario({ empleado, existente, onListo }: { empleado: EmpleadoOdoo; existente: EncuestaIa | undefined; onListo: () => void }) {
  const qc = useQueryClient();
  const [r, setR] = useState<RespuestasIa>(() => ({ ...RESPUESTAS_VACIAS, ...existente?.respuestas }));
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error' | 'guardando'; msg?: string } | null>(null);
  const set = <K extends keyof RespuestasIa>(k: K, v: RespuestasIa[K]) => setR((prev) => ({ ...prev, [k]: v }));
  const noUsa = r.usa === 'no';

  const cambiarUsa = (v: RespuestasIa['usa']) =>
    setR((prev) =>
      v === 'no'
        ? { ...prev, usa: v, herramientas: [], otraHerramienta: '', frecuencia: 'nunca', tiempo: 'nada', usos: [], otroUso: '', ahorro: 'nada', pago: 'no' }
        : { ...prev, usa: v }
    );

  async function guardar() {
    setEstado({ tipo: 'guardando' });
    try {
      await enviar('POST', { empleadoId: empleado.id, empleadoNombre: empleado.nombre, departamento: empleado.departamento, respuestas: r });
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      setEstado({ tipo: 'ok', msg: `Encuesta de ${empleado.nombre} guardada.` });
      onListo();
    } catch (e) {
      setEstado({ tipo: 'error', msg: (e as Error).message });
    }
  }

  async function borrar() {
    if (!confirm(`¿Borrar la encuesta de ${empleado.nombre}?`)) return;
    try {
      await enviar('DELETE', { empleadoId: empleado.id });
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      onListo();
    } catch (e) {
      setEstado({ tipo: 'error', msg: (e as Error).message });
    }
  }

  return (
    <form
      className="flex flex-col gap-6 rounded-lg border border-slate-800 bg-slate-900 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <div>
        <p className="text-sm text-slate-400">Hola {empleado.nombre.split(/[ ,]+/).filter(Boolean).slice(-1)[0] ?? ''}, esto es una encuesta cortita sobre cómo usás la IA en tu trabajo.</p>
        <h3 className="mt-1 text-xl font-semibold text-slate-100">{empleado.nombre}</h3>
        <p className="text-xs text-slate-500">
          {empleado.departamento ?? 'Sin departamento'}
          {existente && ` · ya respondió (última carga ${new Date(existente.updatedAt).toLocaleDateString('es-AR')}${existente.encuestador ? ` por ${existente.encuestador}` : ''}); al guardar se reemplaza`}
        </p>
      </div>

      <Pregunta titulo="1. ¿Usás alguna inteligencia artificial (ChatGPT, Gemini, etc.) para tu trabajo?">
        <Radios nombre="usa" opciones={USA_OPCIONES} valor={r.usa} onChange={cambiarUsa} />
      </Pregunta>

      {!noUsa && (
        <>
          <Pregunta titulo="2. ¿Cuáles usás?" ayuda="podés marcar varias">
            <Checks opciones={HERRAMIENTAS} valor={r.herramientas} onChange={(v) => set('herramientas', v)} />
          </Pregunta>
          {r.herramientas.includes('otra') && (
            <input className={inputCls} aria-label="¿Qué otra IA?" placeholder="¿Cuál otra?" value={r.otraHerramienta} maxLength={200} onChange={(e) => set('otraHerramienta', e.target.value)} />
          )}

          <Pregunta titulo="3. ¿Con qué frecuencia?">
            <Radios nombre="frecuencia" opciones={FRECUENCIAS} valor={r.frecuencia} onChange={(v) => set('frecuencia', v)} />
          </Pregunta>

          <Pregunta titulo="4. En un día normal, ¿cuánto tiempo la usás?">
            <Radios nombre="tiempo" opciones={TIEMPOS} valor={r.tiempo} onChange={(v) => set('tiempo', v)} />
          </Pregunta>

          <Pregunta titulo="5. ¿Para qué la usás?" ayuda="podés marcar varias">
            <Checks opciones={USOS} valor={r.usos} onChange={(v) => set('usos', v)} />
          </Pregunta>
          {r.usos.includes('otro') && (
            <input className={inputCls} aria-label="¿Para qué otra cosa?" placeholder="¿Para qué otra cosa?" value={r.otroUso} maxLength={200} onChange={(e) => set('otroUso', e.target.value)} />
          )}

          <Pregunta titulo="7. ¿Cuánto tiempo te ahorra por semana?">
            <Radios nombre="ahorro" opciones={AHORROS} valor={r.ahorro} onChange={(v) => set('ahorro', v)} />
          </Pregunta>

          <Pregunta titulo="8. ¿Pagás alguna versión paga?">
            <Radios nombre="pago" opciones={PAGOS} valor={r.pago} onChange={(v) => set('pago', v)} />
          </Pregunta>
        </>
      )}

      <Pregunta titulo={`${noUsa ? '2' : '6'}. ¿Cómo calificarías tu manejo de la IA?`}>
        <Radios nombre="dominio" opciones={DOMINIOS} valor={r.dominio} onChange={(v) => set('dominio', v)} />
      </Pregunta>

      <Pregunta titulo={`${noUsa ? '3' : '9'}. ¿Te interesaría una capacitación para usarla mejor?`}>
        <Radios nombre="capacitacion" opciones={CAPACITACION} valor={r.capacitacion} onChange={(v) => set('capacitacion', v)} />
      </Pregunta>

      <div className="flex flex-col gap-2">
        <label htmlFor="encuesta-ia-comentarios" className="text-sm font-medium text-slate-200">
          {noUsa ? '4' : '10'}. Comentarios {noUsa ? '(¿por qué no la usás?)' : '(qué te sirve, qué no, qué te gustaría)'}
        </label>
        <textarea id="encuesta-ia-comentarios" rows={3} className={inputCls} maxLength={2000} value={r.comentarios} onChange={(e) => set('comentarios', e.target.value)} />
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
        <button
          type="submit"
          disabled={estado?.tipo === 'guardando'}
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500 disabled:opacity-60"
        >
          {estado?.tipo === 'guardando' ? 'Guardando…' : existente ? 'Guardar cambios' : 'Guardar encuesta'}
        </button>
        {existente && (
          <button type="button" onClick={() => void borrar()} className="rounded-md border border-status-red/50 px-4 py-2 text-sm text-status-red hover:bg-status-red/10">
            Borrar encuesta
          </button>
        )}
        <span className="ml-auto text-sm text-slate-400" title={EXPLICACION_INDICE}>
          Índice de uso: <strong className={nivelIndice(indiceUso(r)).clase}>{indiceUso(r)}</strong>/100
        </span>
        {estado?.tipo === 'error' && (
          <p role="alert" className="w-full text-sm text-status-red">
            No se pudo guardar: {estado.msg}
          </p>
        )}
      </div>
    </form>
  );
}

function Encuestar({ datos, seleccionado, setSeleccionado }: { datos: EncuestaIaDatos; seleccionado: number | null; setSeleccionado: (id: number | null) => void }) {
  const [aviso, setAviso] = useState<string | null>(null);
  const porId = useMemo(() => new Map(datos.encuestas.map((e) => [e.empleadoId, e])), [datos.encuestas]);
  const empleado =
    datos.empleados.find((e) => e.id === seleccionado) ??
    // Encuestado que ya no está activo en Odoo: se puede seguir editando.
    (seleccionado && porId.has(seleccionado)
      ? { id: seleccionado, nombre: porId.get(seleccionado)!.empleadoNombre, departamento: porId.get(seleccionado)!.departamento }
      : null);

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <SelectorEmpleado
        empleados={datos.empleados}
        encuestados={new Set(porId.keys())}
        seleccionado={seleccionado}
        onSelect={(e) => {
          setAviso(null);
          setSeleccionado(e.id);
        }}
      />
      <div className="flex flex-col gap-3">
        {aviso && (
          <p role="status" className="rounded border border-status-green/40 bg-status-green/10 p-3 text-sm text-status-green">
            {aviso}
          </p>
        )}
        {empleado ? (
          <Formulario
            key={empleado.id}
            empleado={empleado}
            existente={porId.get(empleado.id)}
            onListo={() => {
              setAviso(`Listo: encuesta de ${empleado.nombre} actualizada. Elegí la próxima persona.`);
              setSeleccionado(null);
            }}
          />
        ) : (
          <p className="rounded-lg border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
            Elegí una persona de la lista para empezar la encuesta.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Resultados

function Kpi({ titulo, valor, ayuda }: { titulo: string; valor: string; ayuda: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={ayuda}>
      <p className="text-xs text-slate-400">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-100">{valor}</p>
    </div>
  );
}

function GraficoBarras({
  titulo,
  ayuda,
  datos,
  max,
  colorPor,
  onClick,
}: {
  titulo: string;
  ayuda: string;
  datos: { label: string; valor: number; id?: number }[];
  max?: number;
  colorPor?: (v: number) => string;
  onClick?: (id: number) => void;
}) {
  const t = useChartTheme();
  if (datos.length === 0) return null;
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-medium text-slate-200" title={ayuda}>
        {titulo}
      </h3>
      <p className="mb-3 text-xs text-slate-500">{ayuda}</p>
      <div style={{ height: Math.max(120, datos.length * 26 + 30) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} horizontal={false} />
            <XAxis type="number" stroke={t.axis} fontSize={11} domain={[0, max ?? 'auto']} allowDecimals={false} />
            <YAxis type="category" dataKey="label" stroke={t.axis} fontSize={11} width={170} interval={0} />
            <Tooltip
              cursor={{ fill: t.grid, opacity: 0.4 }}
              contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
              labelStyle={{ color: t.tooltipText }}
              itemStyle={{ color: t.tooltipText }}
            />
            <Bar
              dataKey="valor"
              name="Valor"
              radius={[0, 4, 4, 0]}
              cursor={onClick ? 'pointer' : undefined}
              onClick={onClick ? (d: { id?: number }) => d.id && onClick(d.id) : undefined}
            >
              {datos.map((d) => (
                <Cell key={d.label} fill={colorPor ? colorPor(d.valor) : t.primary} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function Resultados({ encuestas, onEditar }: { encuestas: EncuestaIa[]; onEditar: (id: number) => void }) {
  const t = useChartTheme();
  const r = useMemo(() => resumir(encuestas), [encuestas]);
  const [generando, setGenerando] = useState(false);
  const colorIndice = (v: number) => (v >= 60 ? t.secondary : v >= 30 ? t.warn : t.danger);

  async function descargarPdf() {
    setGenerando(true);
    try {
      const { generarPdfEncuestaIa } = await import('./encuesta-ia-pdf');
      generarPdfEncuestaIa(encuestas).save(`encuesta-ia-${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      setGenerando(false);
    }
  }

  if (encuestas.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">Todavía no hay encuestas cargadas.</p>;
  }

  const fmt = (n: number, d = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: d });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-400">{r.total} personas encuestadas. Hacé clic en una barra del ranking o en una fila para ver o corregir su encuesta.</p>
        <button
          type="button"
          onClick={() => void descargarPdf()}
          disabled={generando}
          className="shrink-0 rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500 disabled:opacity-60"
        >
          {generando ? 'Generando…' : 'Descargar informe PDF'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi titulo="Encuestados" valor={fmt(r.total)} ayuda="Cantidad de encuestas guardadas (una por empleado de Odoo)." />
        <Kpi titulo="Usan IA" valor={`${fmt(r.pctUsan)}%`} ayuda={`Respondieron "Sí, seguido" o "A veces" en la pregunta 1: ${r.usan} de ${r.total}.`} />
        <Kpi titulo="Índice promedio" valor={`${fmt(r.indicePromedio)}/100`} ayuda={`Promedio del índice de todos los encuestados. ${EXPLICACION_INDICE}`} />
        <Kpi titulo="Minutos por día" valor={fmt(r.minutosPromedio)} ayuda="Promedio de la pregunta 4, tomando el punto medio de cada rango (ej. '15 a 30 min' = 22 min, 'Más de 2 horas' = 150 min). Incluye a los que no la usan (0)." />
        <Kpi titulo="Horas ahorradas/semana" valor={fmt(r.horasAhorroTotal, 1)} ayuda="Suma de la pregunta 7 de todos, tomando el punto medio de cada rango (ej. '1 a 3 horas' = 2 hs, 'Más de 5 horas' = 6 hs)." />
        <Kpi titulo="Quieren capacitación" valor={`${fmt(r.pctCapacitacion)}%`} ayuda='Porcentaje que respondió "Sí" a la capacitación.' />
      </div>

      <GraficoBarras
        titulo="Ranking de uso por persona"
        ayuda={`${EXPLICACION_INDICE} Verde 60 o más, amarillo 30 a 59, rojo menos de 30.`}
        datos={r.ranking.map((p) => ({ label: p.nombre, valor: p.indice, id: p.empleadoId }))}
        max={100}
        colorPor={colorIndice}
        onClick={onEditar}
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <GraficoBarras titulo="Qué IA usan" ayuda="Personas que marcaron cada herramienta (pregunta 2, se pueden marcar varias)." datos={r.herramientas.map((h) => ({ label: h.label, valor: h.cantidad }))} />
        <GraficoBarras titulo="Para qué la usan" ayuda="Personas que marcaron cada uso (pregunta 5, se pueden marcar varios)." datos={r.usos.map((u) => ({ label: u.label, valor: u.cantidad }))} />
        <GraficoBarras titulo="Con qué frecuencia" ayuda="Personas por respuesta de la pregunta 3." datos={r.frecuencias.map((f) => ({ label: f.label, valor: f.cantidad }))} />
        <GraficoBarras titulo="Dominio autopercibido" ayuda="Personas por respuesta de la pregunta 6." datos={r.dominios.map((d) => ({ label: d.label, valor: d.cantidad }))} />
        {r.departamentos.length > 1 && (
          <GraficoBarras
            titulo="Índice promedio por departamento"
            ayuda="Promedio del índice de los encuestados de cada departamento (departamento del empleado en Odoo)."
            datos={r.departamentos.map((d) => ({ label: `${d.label} (${d.cantidad})`, valor: d.indice }))}
            max={100}
            colorPor={colorIndice}
          />
        )}
      </div>

      <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
        <table className="w-full text-sm">
          <caption className="sr-only">Detalle por persona</caption>
          <thead className="text-left text-xs text-slate-400">
            <tr className="border-b border-slate-800">
              <th scope="col" className="px-3 py-2">Persona</th>
              <th scope="col" className="px-3 py-2 text-right" title={EXPLICACION_INDICE}>Índice</th>
              <th scope="col" className="px-3 py-2" title="Pregunta 2">Qué IA</th>
              <th scope="col" className="px-3 py-2" title="Pregunta 3">Frecuencia</th>
              <th scope="col" className="px-3 py-2" title="Pregunta 4">Tiempo/día</th>
              <th scope="col" className="px-3 py-2" title="Pregunta 7">Ahorro/sem.</th>
              <th scope="col" className="px-3 py-2" title="Usuario del tablero que cargó la encuesta">Cargó</th>
            </tr>
          </thead>
          <tbody>
            {[...encuestas]
              .sort((a, b) => indiceUso(b.respuestas) - indiceUso(a.respuestas))
              .map((e) => {
                const i = indiceUso(e.respuestas);
                return (
                  <tr key={e.empleadoId} className="border-b border-slate-800/60 hover:bg-slate-800/50">
                    <td className="px-3 py-2">
                      <button type="button" className="text-left text-slate-200 hover:underline" onClick={() => onEditar(e.empleadoId)}>
                        {e.empleadoNombre}
                      </button>
                      {e.departamento && <span className="block text-xs text-slate-500">{e.departamento}</span>}
                    </td>
                    <td className={`px-3 py-2 text-right font-semibold ${nivelIndice(i).clase}`}>{i}</td>
                    <td className="px-3 py-2 text-slate-300">
                      {e.respuestas.herramientas.map((h) => (h === 'otra' && e.respuestas.otraHerramienta ? e.respuestas.otraHerramienta : labelDe(HERRAMIENTAS, h))).join(', ') || '—'}
                    </td>
                    <td className="px-3 py-2 text-slate-300">{labelDe(FRECUENCIAS, e.respuestas.frecuencia)}</td>
                    <td className="px-3 py-2 text-slate-300">{labelDe(TIEMPOS, e.respuestas.tiempo)}</td>
                    <td className="px-3 py-2 text-slate-300">{labelDe(AHORROS, e.respuestas.ahorro)}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">{e.encuestador ?? '—'}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- App

function Inner() {
  const query = useApiQuery<EncuestaIaDatos>(QUERY_KEY, '/api/encuesta-ia');
  const [vista, setVista] = useState<'encuestar' | 'resultados'>('encuestar');
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const d = query.data;

  if (query.isLoading) return <p className="text-sm text-slate-400">Cargando…</p>;
  if (query.isError || !d) {
    return (
      <p className="rounded border border-status-red/40 bg-status-red/10 p-3 text-sm text-status-red">
        No se pudieron cargar los datos: {(query.error as Error | null)?.message ?? 'error desconocido'}
      </p>
    );
  }
  if (!d.disponible) {
    return (
      <p className="rounded border border-status-yellow/40 bg-status-yellow/10 p-3 text-sm text-status-yellow">
        Falta correr <code>docs/encuesta-ia-schema.sql</code> en Supabase (SQL editor) para crear la tabla <code>encuesta_ia</code>.
      </p>
    );
  }

  const pestana = (id: typeof vista, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={vista === id}
      onClick={() => setVista(id)}
      className={`rounded-md px-4 py-2 text-sm font-medium ${vista === id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Encuesta IA" className="flex gap-1 self-start rounded-lg border border-slate-800 bg-slate-900 p-1">
        {pestana('encuestar', 'Encuestar')}
        {pestana('resultados', `Resultados (${d.encuestas.length})`)}
      </div>
      {vista === 'encuestar' ? (
        <Encuestar datos={d} seleccionado={seleccionado} setSeleccionado={setSeleccionado} />
      ) : (
        <Resultados
          encuestas={d.encuestas}
          onEditar={(id) => {
            setSeleccionado(id);
            setVista('encuestar');
          }}
        />
      )}
    </div>
  );
}

export default function EncuestaIaApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
