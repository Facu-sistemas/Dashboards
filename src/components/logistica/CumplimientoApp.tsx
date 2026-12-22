import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import { resumenCabeceraIndicador } from '@/components/gerencia/cabecera-indicador';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';

type Familia = 'sillones' | 'colchones' | 'reventa' | 'otros';
interface Producto {
  id: number;
  nombre: string;
  categoria: string;
  familia: Familia;
  kanban: boolean;
  dias: number[];
  unidades: number;
}
interface Grupo {
  n: number;
  s: number;
  s2: number;
}
interface Resp {
  year: number;
  mesIdx: number;
  serie: { mes: string; ordenes: number; promedio: number | null; desvio: number | null; grupos: Record<string, Grupo> }[];
  detalle: { mes: string; futuro: boolean; productos: Producto[]; renglones: number; renglonesUnidos: number };
}

const LOG05 = INDICADORES.find((i) => i.id === 'demora-produccion-remito')!;
type Politica = 'todos' | 'kanban' | 'no-kanban';
type Orden = 'nombre' | 'ordenes' | 'unidades' | 'promedio' | 'desvio' | 'maximo';
const FAMILIAS: [Familia, string][] = [
  ['sillones', 'Sillones'],
  ['colchones', 'Colchones'],
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const diasTxt = (v: number | null) => (v === null ? '—' : `${n1.format(v)} días`);
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const colorEstado = (v: number | null) => {
  const e = estadoDe(LOG05, v, LOG05.objetivo);
  return e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-600))';
};

function resumen(g: Grupo) {
  if (!g.n) return { n: 0, promedio: null as number | null, desvio: null as number | null };
  const promedio = g.s / g.n;
  return { n: g.n, promedio, desvio: Math.sqrt(Math.max(0, g.s2 / g.n - promedio * promedio)) };
}
const sumar = (grupos: Grupo[]): Grupo => grupos.reduce((a, g) => ({ n: a.n + g.n, s: a.s + g.s, s2: a.s2 + g.s2 }), { n: 0, s: 0, s2: 0 });

/** Card clickeable: un click alterna entre el valor resumido y el número entero sin redondear. */
function Kpi({ label, children, sub, hint, color, exacto }: { label: string; children: ReactNode; sub?: ReactNode; hint: string; color?: string; exacto: string }) {
  const [entero, setEntero] = useState(false);
  return (
    <div className="cursor-pointer select-none rounded-lg border border-slate-800 bg-slate-900 p-4" title={`${hint}\n\nClick para ver el número entero sin redondear.`} onClick={() => setEntero((v) => !v)}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-2 font-semibold text-slate-100 ${entero ? 'text-2xl' : 'text-3xl'}`} style={color ? { color } : undefined}>
        {entero ? exacto : children}
      </p>
      {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';
const chip = (activo: boolean) => `rounded border px-2 py-1 ${activo ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`;

function Inner() {
  const t = useChartTheme();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  const [politica, setPolitica] = useState<Politica>('todos');
  const [familias, setFamilias] = useState<Familia[]>([]); // vacío = todas
  const [orden, setOrden] = useState<{ k: Orden; desc: boolean }>({ k: 'promedio', desc: true });
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const mesIdx = idxs.length ? idxs[idxs.length - 1]! : 0;
  const q = useApiQuery<Resp>(['logistica-demora-remito', year, mesIdx], `/api/logistica-demora-remito?year=${year}&mes=${mesIdx}`);
  const d = q.data?.detalle;

  const pasa = (kanban: boolean, familia: Familia) => (politica === 'todos' || (politica === 'kanban') === kanban) && (familias.length === 0 || familias.includes(familia));
  const filas = (d?.productos ?? [])
    .filter((p) => pasa(p.kanban, p.familia))
    .map((p) => {
      const r = resumen({ n: p.dias.length, s: p.dias.reduce((a, x) => a + x, 0), s2: p.dias.reduce((a, x) => a + x * x, 0) });
      return { ...p, ordenes: p.dias.length, promedio: r.promedio ?? 0, desvio: r.desvio ?? 0, maximo: Math.max(...p.dias) };
    });
  const clave = (p: (typeof filas)[number]): number | string => (orden.k === 'nombre' ? p.nombre : p[orden.k]);
  const productos = [...filas].sort((a, b) => {
    const x = clave(a);
    const y = clave(b);
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : Number(x) - Number(y);
    return orden.desc ? -c : c;
  });
  const general = resumen(sumar(filas.map((p) => ({ n: p.ordenes, s: p.dias.reduce((a, x) => a + x, 0), s2: p.dias.reduce((a, x) => a + x * x, 0) }))));
  const unidades = filas.reduce((a, p) => a + p.unidades, 0);

  // Evolutivo con los mismos filtros: promedio y desvío salen de las sumas de cada grupo.
  const serie = (q.data?.serie ?? []).map((p) => {
    const g = sumar(Object.entries(p.grupos).filter(([k]) => { const [pol, fam] = k.split(':') as [string, Familia]; return pasa(pol === 'kanban', fam); }).map(([, v]) => v));
    return { mes: p.mes, nombre: etiquetaMes(p.mes), ...resumen(g) };
  });

  const hoyMes = new Date().toISOString().slice(0, 7);
  const cab = resumenCabeceraIndicador(
    LOG05,
    LOG05.objetivo,
    Array.from({ length: 12 }, (_, i) => {
      const p = q.data?.serie.find((x) => x.mes === `${year}-${String(i + 1).padStart(2, '0')}`);
      return { valor: p?.promedio ?? null, enCurso: p?.mes === hoyMes };
    }),
    nMeses,
    idxs,
  );
  const ordenar = (k: Orden, descPrimero = true) => setOrden((o) => (o.k === k ? { k, desc: !o.desc } : { k, desc: descPrimero }));
  const flecha = (k: Orden) => (orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : '');
  const ord = (k: Orden, descPrimero = true) => ({ onClick: () => ordenar(k, descPrimero), style: { cursor: 'pointer' } as const });
  const unidos = d && d.renglones > 0 ? (d.renglonesUnidos / d.renglones) * 100 : null;

  return (
    <div className="mb-8 flex flex-col gap-6">
      <CabeceraPeriodo
        titulo="Cumplimiento de entrega"
        anio={year}
        onAnioChange={setYear}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador={`demora de producción a remito vs objetivo ${LOG05.objetivo} días`}
        {...cab}
      />
      <div className="flex justify-end">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>
      <p className="text-xs text-slate-400">
        Días entre el cierre de cada orden de producción (la fecha de fin de Fabricación) y el último remito de salida a cliente del mes, agrupado por producto y no por cliente. Hasta {LOG05.objetivo} días es a tiempo (verde), de {LOG05.objetivo} a 10 amarillo y más de 10 rojo.
        En trimestre y acumulado se muestra el último mes del período.
      </p>

      <div className="flex flex-wrap items-center gap-2 text-xs" title="Kanban = productos del tablero Kanban (colchones activos y vendibles sin la ruta MTO en Odoo), que se reponen por stock ideal; No Kanban = todo lo demás, que se fabrica contra pedido. Los productos Kanban casi siempre se fabrican para stock y por eso tienen pocas órdenes unidas a un remito. Filtra los KPIs, el evolutivo y la tabla.">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Política</span>
        {([['todos', 'Todos'], ['kanban', 'Kanban'], ['no-kanban', 'No Kanban']] as const).map(([k, n]) => (
          <button key={k} type="button" onClick={() => setPolitica(k)} className={chip(politica === k)}>
            {n}
          </button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Familia</span>
        <button type="button" onClick={() => setFamilias([])} className={chip(familias.length === 0)}>
          Todas
        </button>
        {FAMILIAS.map(([k, n]) => (
          <button key={k} type="button" onClick={() => setFamilias((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]))} className={chip(familias.includes(k))}>
            {n}
          </button>
        ))}
      </div>

      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Promedio general"
              color={colorEstado(general.promedio)}
              exacto={general.promedio === null ? '—' : `${general.promedio.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} días`}
              sub={`Objetivo ${LOG05.objetivo} días · ${etiquetaMes(d.mes)}`}
              hint={'DE DÓNDE SALE: promedio de los días entre el cierre de cada orden de producción (mrp.production, campo date_finished = columna "Fin" de Fabricación) y el último remito de salida a cliente (stock.picking, Partners/Customers, sin devoluciones) del mes. Se une cada orden con su remito por la cadena de movimientos de Odoo (move_orig_ids). Cada orden cuenta una vez; el promedio general es el de todas las órdenes, no el de los promedios por producto. Si el remito sale antes del cierre de la orden cuenta 0.\nEs el valor de LOG-05 en el Tablero central (con todos los filtros en "Todos").'}
            >
              {diasTxt(general.promedio)}
            </Kpi>
            <Kpi
              label="Desvío estándar"
              exacto={general.desvio === null ? '—' : `${general.desvio.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} días`}
              sub="Qué tan impredecible es la demora"
              hint={'DE DÓNDE SALE: desvío estándar (poblacional) de las mismas demoras del promedio general, en días. Cuanto más alto, más se dispersan las entregas alrededor del promedio: dos productos con el mismo promedio pueden tener muy distinta previsibilidad.'}
            >
              {diasTxt(general.desvio)}
            </Kpi>
            <Kpi
              label="Órdenes con remito"
              exacto={`${general.n} órdenes · ${unidades.toLocaleString('es-AR')} unidades`}
              sub={`${productos.length} productos`}
              hint={'DE DÓNDE SALE: órdenes de producción terminadas que salieron en un remito de salida a cliente en el mes, con el filtro elegido. Una orden que sale en varios remitos cuenta una vez, con su último remito.'}
            >
              {n0.format(general.n)}
            </Kpi>
            <Kpi
              label="Remitos con orden unida"
              exacto={unidos === null ? '—' : `${d.renglonesUnidos} de ${d.renglones} renglones (${unidos.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} %)`}
              sub={`${n0.format(d.renglonesUnidos)} de ${n0.format(d.renglones)} renglones de remito`}
              hint={'DE DÓNDE SALE: renglones de remitos de salida a cliente del mes (productos terminados) cuya cadena de movimientos llega a una orden de producción cerrada. El resto es reventa o producto fabricado para stock (típico de Kanban): Odoo no lo vincula con una orden, así que no tiene demora medible y no entra en el promedio. No depende del filtro.'}
            >
              {unidos === null ? '—' : `${n0.format(unidos)} %`}
            </Kpi>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Demora promedio por mes · {year}</h4>
            <p className="mb-3 text-xs text-slate-400">Promedio de días de producción a remito, mes a mes, con los filtros de arriba. La línea punteada es el objetivo. Pasá el mouse por una barra para ver el desvío y la cantidad de órdenes.</p>
            <div style={{ height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie.map((p) => ({ ...p, valor: p.promedio === null ? null : Math.round(p.promedio * 10) / 10 }))} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                  <YAxis stroke={t.axis} fontSize={12} width={40} tickFormatter={(v) => `${v}`} />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, _n, item) => {
                      const p = item.payload as (typeof serie)[number];
                      return [`${diasTxt(Number(v))} · desvío ${diasTxt(p.desvio)} · ${n0.format(p.n)} órdenes`, 'Demora promedio'];
                    }}
                  />
                  <ReferenceLine y={LOG05.objetivo} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Objetivo ${LOG05.objetivo} días`, fill: t.warn, fontSize: 11, position: 'insideTopRight' }} />
                  <Bar dataKey="valor" isAnimationActive={false}>
                    {serie.map((p) => (
                      <Cell key={p.mes} fill={colorEstado(p.promedio)} />
                    ))}
                    <LabelList dataKey="valor" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : n1.format(Number(v)))} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Por producto · {etiquetaMes(d.mes)}</h4>
            <p className="mb-3 text-xs text-slate-400">Tocá un encabezado para ordenar. Cada orden de producción cuenta una vez; el color del promedio sigue el semáforo del indicador.</p>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th} {...ord('nombre', false)} title="Producto terminado de Odoo (variante).">Producto{flecha('nombre')}</th>
                    <th className={th} title="Categoría de producto en Odoo.">Categoría</th>
                    <th className={th} title="Kanban = colchón activo y vendible sin la ruta MTO en Odoo (se repone por stock ideal). No Kanban = el resto.">Política</th>
                    <th className={thR} {...ord('ordenes')} title="Órdenes de producción terminadas de este producto que salieron en un remito a cliente en el mes.">Órdenes{flecha('ordenes')}</th>
                    <th className={thR} {...ord('unidades')} title="Unidades de esas órdenes que salieron en remitos del mes.">Unidades{flecha('unidades')}</th>
                    <th className={thR} {...ord('promedio')} title="Promedio de días entre el cierre de la orden (fecha de fin de Fabricación) y su último remito del mes.">Promedio{flecha('promedio')}</th>
                    <th className={thR} {...ord('desvio')} title="Desvío estándar de esas demoras, en días: cuánto varía la demora de una orden a otra del mismo producto.">Desvío{flecha('desvio')}</th>
                    <th className={thR} {...ord('maximo')} title="La demora más larga entre las órdenes del producto en el mes.">Máximo{flecha('maximo')}</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((p) => (
                    <tr key={p.id} className="border-t border-slate-800 text-slate-200">
                      <td className={td}>{p.nombre}</td>
                      <td className={`${td} text-slate-400`}>{p.categoria}</td>
                      <td className={td}>{p.kanban ? 'Kanban' : 'No Kanban'}</td>
                      <td className={tdR}>{n0.format(p.ordenes)}</td>
                      <td className={tdR}>{n0.format(p.unidades)}</td>
                      <td className={`${tdR} font-semibold`} style={{ color: colorEstado(p.promedio) }}>{n1.format(p.promedio)}</td>
                      <td className={tdR}>{n1.format(p.desvio)}</td>
                      <td className={tdR}>{n0.format(p.maximo)}</td>
                    </tr>
                  ))}
                  {productos.length === 0 && (
                    <tr>
                      <td className={`${td} text-slate-400`} colSpan={8}>Ninguna orden del mes cumple los filtros elegidos.</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-700 font-semibold text-slate-100">
                    <td className={td} colSpan={3} title="Promedio y desvío de TODAS las órdenes (no el promedio de los promedios por producto).">Promedio general</td>
                    <td className={tdR}>{n0.format(general.n)}</td>
                    <td className={tdR}>{n0.format(unidades)}</td>
                    <td className={tdR} style={{ color: colorEstado(general.promedio) }}>{general.promedio === null ? '—' : n1.format(general.promedio)}</td>
                    <td className={tdR}>{general.desvio === null ? '—' : n1.format(general.desvio)}</td>
                    <td className={tdR}>{filas.length ? n0.format(Math.max(...filas.map((p) => p.maximo))) : '—'}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function CumplimientoApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
