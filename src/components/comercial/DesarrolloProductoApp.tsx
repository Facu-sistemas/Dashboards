import { useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import SelectorMesAnio from '@/components/shared/SelectorMesAnio';
import Tip from '@/components/shared/Tip';
import { btnCls, btnPrimCls, Chip, Kpi, Section, SEM_BG } from '@/components/calidad/sgc-ui';
import { ahorroMejora, avanceProyecto, ETAPAS, resumenMejoras, resumenProyectos, vencimientoEtapa, type DesarrolloRespuesta, type EstadoProyecto, type Mejora, type Proyecto } from '@/lib/desarrollo-producto';
import { useMesDeUrl } from '@/lib/mes-desde-url';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import { FormMejora, FormProyecto } from './DesarrolloProductoForms';

const API = '/api/desarrollo-producto';
const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const dia = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}`;
const mesHoy = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 7);

// Objetivo y semáforo salen del catálogo del Tablero central, para que los dos lugares pinten igual.
const IND_AHORRO = INDICADORES.find((i) => i.id === 'ahorro-desarrollo')!;
const IND_NUEVOS = INDICADORES.find((i) => i.id === 'productos-nuevos')!;
const sem = (ind: typeof IND_AHORRO, v: number | null) => {
  const e = estadoDe(ind, v, ind.objetivo);
  return e === 'sin-dato' ? 'gris' : e;
};

const ESTADO: Record<EstadoProyecto, { texto: string; sem: 'verde' | 'rojo' | 'gris' }> = {
  en_termino: { texto: 'En término', sem: 'verde' },
  atrasado: { texto: 'Atrasado', sem: 'rojo' },
  lanzado: { texto: 'Lanzado', sem: 'verde' },
  sin_empezar: { texto: 'Sin empezar', sem: 'gris' },
  cancelado: { texto: 'Cancelado', sem: 'gris' },
};

const thCls = 'whitespace-nowrap px-3 py-2 font-medium';
const linkCls = 'text-left font-medium text-slate-100 underline-offset-2 hover:underline';

export type Enviar = (method: 'POST' | 'DELETE', body: unknown) => Promise<string | null>;

function Proyectos({ d, editable, onAbrir }: { d: DesarrolloRespuesta; editable: boolean; onAbrir: (p: Proyecto | null) => void }) {
  const r = resumenProyectos(d.proyectos, d.corte);
  return (
    <Section
      title="Productos nuevos contra cronograma"
      subtitle="Cada proyecto avanza al terminar una etapa. Las etapas y sus porcentajes son provisorios."
      actions={editable && <button type="button" className={btnPrimCls} onClick={() => onAbrir(null)}>Nuevo proyecto</button>}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Avance contra cronograma"
          value={r.valor == null ? '—' : `${num.format(r.valor)}%`}
          sem={sem(IND_NUEVOS, r.valor)}
          sub={`Objetivo ${IND_NUEVOS.objetivo}%`}
          hint={`Es el indicador del Tablero central. ${IND_NUEVOS.formula}. Se midieron ${r.medidos} proyectos al ${dia(d.corte)}.`}
        />
        <Kpi label="En curso" value={r.enCurso} hint="Proyectos empezados, sin lanzar ni cancelar." />
        <Kpi label="Atrasados" value={r.atrasados} sem={r.atrasados ? 'rojo' : undefined} hint="Proyectos con una etapa que ya debería estar terminada y no lo está." />
        <Kpi label="Lanzados en el año" value={r.lanzadosAnio} hint="Proyectos con la etapa «Lanzado» terminada este año, hasta la fecha del dato." />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Proyectos de productos nuevos</caption>
          <thead>
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className={thCls}>Producto</th>
              <th scope="col" className={thCls}>Responsable</th>
              <th scope="col" className={thCls}><Tip text="Fecha de inicio y fecha objetivo de lanzamiento, cargadas en el proyecto.">Plazo</Tip></th>
              <th scope="col" className={thCls}><Tip text="Una marca por etapa: verde = terminada, roja = vencida sin terminar, gris = todavía a tiempo. Pasá el mouse por cada una para ver las fechas.">Etapas</Tip></th>
              <th scope="col" className={`${thCls} min-w-[9rem]`}><Tip text="% de la última etapa terminada a la fecha.">Avance real</Tip></th>
              <th scope="col" className={`${thCls} text-right`}><Tip text="% de la última etapa que ya debería estar terminada. El plazo del proyecto se reparte según el % de cada etapa.">Debería</Tip></th>
              <th scope="col" className={`${thCls} text-right`}><Tip text="Avance real ÷ avance que debería tener, con tope 100%. Con raya: no entra en el promedio (sin etapas vencidas todavía, sin empezar, cancelado o lanzado otro año).">Cumplimiento</Tip></th>
              <th scope="col" className={thCls}>Estado</th>
            </tr>
          </thead>
          <tbody>
            {d.proyectos.map((p) => {
              const a = avanceProyecto(p, d.corte);
              return (
                <tr key={p.id} className="border-b border-slate-800/60">
                  <th scope="row" className="px-3 py-2 text-left"><button type="button" className={linkCls} onClick={() => onAbrir(p)}>{p.nombre}</button></th>
                  <td className="px-3 text-slate-400">{p.responsable || '—'}</td>
                  <td className="whitespace-nowrap px-3 tabular-nums text-slate-400">{dia(p.inicio)} → {dia(p.objetivo)}</td>
                  <td className="px-3">
                    <span className="flex gap-1">
                      {ETAPAS.map((e) => {
                        const fin = p.etapas[e.id];
                        const hecha = !!fin && fin <= d.corte;
                        const vence = vencimientoEtapa(p, e.pct);
                        const cubierta = !hecha && a.real >= e.pct;
                        const vencida = !hecha && !cubierta && vence <= d.corte && a.estado !== 'cancelado';
                        const texto = `${e.nombre} (${e.pct}%): ${hecha ? `terminada el ${dia(fin!)}, vencía el ${dia(vence)}` : cubierta ? 'sin fecha cargada, pero ya se terminó una etapa posterior' : `${vencida ? 'venció' : 'vence'} el ${dia(vence)}`}`;
                        return (
                          <Tip key={e.id} text={texto}>
                            <span className={`block h-3 w-5 rounded-sm ${hecha || cubierta ? 'bg-status-green' : vencida ? 'bg-status-red' : 'bg-slate-700'}`}><span className="sr-only">{texto}</span></span>
                          </Tip>
                        );
                      })}
                    </span>
                  </td>
                  <td className="px-3">
                    <span className="flex items-center gap-2 tabular-nums text-slate-200"><span className="h-2 min-w-[4rem] flex-1 overflow-hidden rounded-full bg-slate-800"><span className={`block h-full rounded-full ${SEM_BG[ESTADO[a.estado].sem]}`} style={{ width: `${a.real}%` }} /></span>{a.real}%</span>
                  </td>
                  <td className="px-3 text-right tabular-nums text-slate-400">{a.estado === 'cancelado' ? '—' : `${a.esperado}%`}</td>
                  <td className="px-3 text-right tabular-nums text-slate-200">{a.cumplimiento == null ? '—' : `${num.format(a.cumplimiento)}%`}</td>
                  <td className="px-3"><Chip sem={ESTADO[a.estado].sem}>{ESTADO[a.estado].texto}</Chip></td>
                </tr>
              );
            })}
            {!d.proyectos.length && <tr><td colSpan={8} className="py-6 text-center text-slate-500">Todavía no hay proyectos cargados.</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Mejoras({ d, editable, valida, onAbrir, onValidar, ocupada }: { d: DesarrolloRespuesta; editable: boolean; valida: boolean; onAbrir: (m: Mejora | null) => void; onValidar: (m: Mejora) => void; ocupada: string | null }) {
  const fab = d.fabricado;
  const r = fab ? resumenMejoras(d.mejoras, fab, d.corte) : null;
  const enM = r?.validado == null ? null : r.validado / 1_000_000;
  const anio = d.corte.slice(0, 4);
  return (
    <Section
      title="Ahorro por mejoras de producto"
      subtitle="Los costos de antes y después se cargan con los mismos precios de insumos, para que la inflación no tape el ahorro."
      actions={editable && <button type="button" className={btnPrimCls} onClick={() => onAbrir(null)}>Nueva mejora</button>}
    >
      {!fab && <p role="alert" className="rounded border border-status-yellow/40 bg-status-yellow/10 px-3 py-2 text-sm text-status-yellow">Odoo no respondió: no se pueden calcular las unidades ni el ahorro. Probá de nuevo en unos minutos.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi
          label={`Ahorro validado ${anio}`}
          value={r?.validado == null ? '—' : pesos.format(r.validado)}
          sem={sem(IND_AHORRO, enM)}
          sub={`Objetivo del año ${pesos.format(IND_AHORRO.objetivo * 1_000_000)}${enM == null ? '' : ` · ${num.format((enM / IND_AHORRO.objetivo) * 100)}% alcanzado`}`}
          hint={`Es el indicador del Tablero central. ${IND_AHORRO.formula}. Hasta el ${dia(d.corte)}.`}
        />
        <Kpi label="Sin validar" value={r ? pesos.format(r.pendiente) : '—'} sub={r ? `${r.pendientes} ${r.pendientes === 1 ? 'mejora' : 'mejoras'}` : undefined} hint="Ahorro de las mejoras cargadas que nadie validó todavía. No suma en el Tablero central." />
        <Kpi label="Mejoras validadas" value={r?.validadas ?? '—'} hint="Mejoras validadas que ya se están fabricando a la fecha del dato." />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Mejoras de producto y su ahorro</caption>
          <thead>
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className={thCls}>Mejora</th>
              <th scope="col" className={thCls}>Tipo</th>
              <th scope="col" className={thCls}>Productos</th>
              <th scope="col" className={thCls}><Tip text="Día desde el que se fabrica con el cambio.">Desde</Tip></th>
              <th scope="col" className={`${thCls} text-right`}><Tip text="Costo por unidad antes y después del cambio, cargados a mano con los mismos precios de insumos.">Antes → después</Tip></th>
              <th scope="col" className={`${thCls} text-right`}><Tip text={`Unidades de esos productos en órdenes de fabricación terminadas en Odoo, desde el cambio (o desde el 1 de enero de ${anio} si es anterior) hasta el ${dia(d.corte)}.`}>Unidades</Tip></th>
              <th scope="col" className={`${thCls} text-right`}><Tip text="Unidades × (costo antes − costo después).">Ahorro</Tip></th>
              <th scope="col" className={thCls}><Tip text="Solo lo validado suma en el Tablero central. Si se cambian los costos, los productos, el tipo o la fecha, hay que validar de nuevo.">Validación</Tip></th>
            </tr>
          </thead>
          <tbody>
            {d.mejoras.map((m) => {
              const a = fab ? ahorroMejora(m, fab, d.corte) : null;
              return (
                <tr key={m.id} className="border-b border-slate-800/60">
                  <th scope="row" className="min-w-[12rem] px-3 py-2 text-left"><button type="button" className={linkCls} onClick={() => onAbrir(m)}>{m.descripcion}</button></th>
                  <td className="whitespace-nowrap px-3 text-slate-400">{m.tipo === 'mp' ? 'Materia prima' : 'Mano de obra'}</td>
                  <td className="px-3 text-slate-400">
                    <Tip text={m.productos.map((p) => p.nombre).join('\n')}>{m.productos.length === 1 ? m.productos[0]!.nombre : `${m.productos.length} productos`}</Tip>
                  </td>
                  <td className="whitespace-nowrap px-3 tabular-nums text-slate-400">{dia(m.fecha)}</td>
                  <td className="whitespace-nowrap px-3 text-right tabular-nums text-slate-400">{pesos.format(m.costoAntes)} → {pesos.format(m.costoDespues)}</td>
                  <td className="px-3 text-right tabular-nums text-slate-200">{a ? num.format(a.unidades) : '—'}</td>
                  <td className="whitespace-nowrap px-3 text-right font-semibold tabular-nums text-slate-100">{a ? pesos.format(a.ahorro) : '—'}</td>
                  <td className="whitespace-nowrap px-3">
                    <span className="flex items-center gap-2">
                      <Chip sem={m.validadoPor ? 'verde' : 'amarillo'} title={m.cargadoPor ? `Cargada por ${m.cargadoPor}` : undefined}>{m.validadoPor ? `Validada por ${m.validadoPor}` : 'Pendiente'}</Chip>
                      {valida && (
                        <button type="button" className={`${btnCls} !px-2 !py-0.5 !text-xs`} disabled={ocupada === m.id} onClick={() => onValidar(m)}>
                          {m.validadoPor ? 'Quitar' : 'Validar'}
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!d.mejoras.length && <tr><td colSpan={8} className="py-6 text-center text-slate-500">Todavía no hay mejoras cargadas.</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

type Abierto = { que: 'proyecto'; dato: Proyecto | null } | { que: 'mejora'; dato: Mejora | null } | null;

function Inner({ editable, valida }: { editable: boolean; valida: boolean }) {
  const [mes, setMes] = useState(mesHoy);
  useMesDeUrl(setMes);
  const q = useApiQuery<DesarrolloRespuesta>(['desarrollo-producto', mes], `${API}?mes=${mes}`);
  const [abierto, setAbierto] = useState<Abierto>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = q.data;

  /** Devuelve el mensaje de error, o null si salió bien. */
  const enviar: Enviar = async (method, body) => {
    try {
      const res = await fetch(API, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) return json.error ?? `No se pudo guardar (error ${res.status})`;
    } catch {
      return 'No se pudo guardar: revisá la conexión';
    }
    await q.refetch();
    return null;
  };

  const validar = async (m: Mejora) => {
    setOcupada(m.id);
    setError(await enviar('POST', { accion: 'validar', id: m.id, validar: !m.validadoPor }));
    setOcupada(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <SelectorMesAnio anio={Number(mes.slice(0, 4))} mes={Number(mes.slice(5, 7))} onChange={(a, m) => setMes([`${a}-${String(m).padStart(2, '0')}`, mesHoy()].sort()[0]!)} />
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        {!editable && <span className="ml-auto rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-400">Solo lectura</span>}
      </div>
      {error && <p role="alert" className="rounded border border-status-red/40 bg-status-red/10 px-3 py-2 text-sm text-status-red">{error}</p>}
      {q.error && <p role="alert" className="text-sm text-status-red">No se pudo cargar: {(q.error as Error).message}</p>}
      {!d && !q.error && <p className="text-sm text-slate-500">Cargando proyectos y mejoras…</p>}
      {d && !d.disponible && (
        <p className="rounded-lg border border-status-yellow/40 bg-status-yellow/10 p-4 text-sm text-status-yellow">
          Falta crear las tablas en Supabase: correr <b>docs/desarrollo-producto.sql</b> en el SQL Editor.
        </p>
      )}
      {d?.disponible && (
        <div className={`flex flex-col gap-5 transition-opacity ${q.isPlaceholderData ? 'opacity-50' : ''}`}>
          <Proyectos d={d} editable={editable} onAbrir={(dato) => setAbierto({ que: 'proyecto', dato })} />
          <Mejoras d={d} editable={editable} valida={valida} ocupada={ocupada} onAbrir={(dato) => setAbierto({ que: 'mejora', dato })} onValidar={validar} />
        </div>
      )}
      {d && abierto?.que === 'proyecto' && <FormProyecto inicial={abierto.dato} hoy={d.hoy} editable={editable} enviar={enviar} onClose={() => setAbierto(null)} />}
      {d && abierto?.que === 'mejora' && <FormMejora inicial={abierto.dato} hoy={d.hoy} editable={editable} enviar={enviar} onClose={() => setAbierto(null)} />}
    </div>
  );
}

export default function DesarrolloProductoApp(props: { editable: boolean; valida: boolean }) {
  return (
    <QueryProvider>
      <Inner {...props} />
    </QueryProvider>
  );
}
