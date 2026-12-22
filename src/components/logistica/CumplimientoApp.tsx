import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import { useChartTheme } from '@/components/shared/useChartTheme';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import { resumenCabeceraIndicador } from '@/components/gerencia/cabecera-indicador';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { estadisticas, sumarGrupos, type GrupoDemora } from '@/lib/demora-grupos';
import { analizarDemora, UMBRAL_SIN_CIERRE_DIAS } from '@/lib/demora-analisis';

type Familia = 'sillones' | 'colchones' | 'reventa' | 'otros';
interface Linea {
  mo: string;
  fab: string;
  remito: string;
  fecha: string;
  cant: number;
  dias: number;
  metodo: 'directo' | 'fifo';
  origen: 'pedido' | 'stock';
}
interface Producto {
  id: number;
  nombre: string;
  categoria: string;
  familia: Familia;
  kanban: boolean;
  g: GrupoDemora;
  sinTraza: number;
  lineas: Linea[];
}
interface Resp {
  year: number;
  desde: number;
  hasta: number;
  meses: { mes: string; futuro: boolean; productos: Producto[]; excesos: number }[];
}

const LOG05 = INDICADORES.find((i) => i.id === 'demora-produccion-remito')!;
type Politica = 'todos' | 'kanban' | 'no-kanban';
type Orden = 'nombre' | 'despachadas' | 'vinculadas' | 'cobertura' | 'promedio' | 'desvio' | 'minimo' | 'maximo' | 'dentro';
const FAMILIAS: [Familia, string][] = [
  ['sillones', 'Sillones'],
  ['colchones', 'Colchones'],
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const diasTxt = (v: number | null) => (v === null ? '—' : `${n1.format(v)} días`);
const pct = (v: number | null) => (v === null ? '—' : `${n1.format(v)} %`);
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const colorEstado = (v: number | null) => {
  const e = estadoDe(LOG05, v, LOG05.objetivo);
  return e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-600))';
};
const exactoTxt = (v: number | null, u: string) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ${u}`);
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const MAX_AUDITORIA = 300;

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
  const [producto, setProducto] = useState(0); // 0 = todos
  const [orden, setOrden] = useState<{ k: Orden; desc: boolean }>({ k: 'promedio', desc: true });
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? Math.min(...idxs) : 0;
  const hasta = idxs.length ? Math.max(...idxs) : 0;
  const q = useApiQuery<Resp>(['logistica-demora-remito', year, desde, hasta], `/api/logistica-demora-remito?year=${year}&desde=${desde}&hasta=${hasta}`);
  const meses = q.data?.meses ?? [];
  const delPeriodo = meses.filter((_, i) => idxs.includes(i));

  const pasa = (p: Pick<Producto, 'kanban' | 'familia' | 'id'>) =>
    (politica === 'todos' || (politica === 'kanban') === p.kanban) && (familias.length === 0 || familias.includes(p.familia)) && (producto === 0 || p.id === producto);

  // Productos del período (se juntan los meses del trimestre / acumulado), con los filtros aplicados DESPUÉS de la asignación FIFO.
  const porProducto = new Map<number, Producto>();
  for (const m of delPeriodo) {
    for (const p of m.productos) {
      const a = porProducto.get(p.id);
      porProducto.set(p.id, a ? { ...a, g: sumarGrupos([a.g, p.g]), sinTraza: a.sinTraza + p.sinTraza, lineas: [...a.lineas, ...p.lineas] } : { ...p });
    }
  }
  const todosProductos = [...porProducto.values()];
  const opcionesProducto = todosProductos.filter((p) => (politica === 'todos' || (politica === 'kanban') === p.kanban) && (familias.length === 0 || familias.includes(p.familia))).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const filas = todosProductos.filter(pasa).map((p) => ({ ...p, e: estadisticas(p.g) }));
  const clave = (p: (typeof filas)[number]): number | string => {
    switch (orden.k) {
      case 'nombre': return p.nombre;
      case 'despachadas': return p.e.unidadesDespachadas;
      case 'vinculadas': return p.e.unidadesVinculadas;
      case 'cobertura': return p.e.cobertura ?? -1;
      case 'promedio': return p.e.promedio ?? -1;
      case 'desvio': return p.e.desvio ?? -1;
      case 'minimo': return p.e.minimo ?? -1;
      case 'maximo': return p.e.maximo ?? -1;
      default: return p.e.dentroObjetivo ?? -1;
    }
  };
  const productos = [...filas].sort((a, b) => {
    const x = clave(a);
    const y = clave(b);
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : Number(x) - Number(y);
    return orden.desc ? -c : c;
  });
  const general = estadisticas(sumarGrupos(filas.map((p) => p.g)));
  const sinTraza = filas.reduce((a, p) => a + p.sinTraza, 0);
  const excesos = delPeriodo.reduce((a, m) => a + m.excesos, 0);

  const analisis = analizarDemora(filas.flatMap((p) => p.lineas));
  const auditoria = filas.flatMap((p) => p.lineas.map((l) => ({ ...l, producto: p.nombre }))).sort((a, b) => b.dias - a.dias || b.cant - a.cant);

  // Evolutivo con los mismos filtros.
  const serie = meses.map((m) => ({ mes: m.mes, nombre: etiquetaMes(m.mes), ...estadisticas(sumarGrupos(m.productos.filter(pasa).map((p) => p.g))) }));

  const hoyMes = new Date().toISOString().slice(0, 7);
  const cab = resumenCabeceraIndicador(
    LOG05,
    LOG05.objetivo,
    Array.from({ length: 12 }, (_, i) => {
      const m = meses.find((x) => x.mes === `${year}-${String(i + 1).padStart(2, '0')}`);
      return { valor: m ? estadisticas(sumarGrupos(m.productos.map((p) => p.g))).promedio : null, enCurso: m?.mes === hoyMes };
    }),
    nMeses,
    idxs,
  );
  const ordenar = (k: Orden, descPrimero = true) => setOrden((o) => (o.k === k ? { k, desc: !o.desc } : { k, desc: descPrimero }));
  const flecha = (k: Orden) => (orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : '');
  const ord = (k: Orden, descPrimero = true) => ({ onClick: () => ordenar(k, descPrimero), style: { cursor: 'pointer' } as const });
  const periodoTxt = delPeriodo.length === 1 ? etiquetaMes(delPeriodo[0]!.mes) : delPeriodo.length > 1 ? `${etiquetaMes(delPeriodo[0]!.mes)} a ${etiquetaMes(delPeriodo[delPeriodo.length - 1]!.mes)}` : '';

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
      <div className="flex flex-wrap items-center justify-end gap-3">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        <LogisticaSyncButton />
      </div>
      <p className="text-xs text-slate-400">
        Días corridos entre el fin de fabricación de la unidad y su remito de salida a cliente, ponderado por unidades y asignado al mes del despacho. Cada unidad despachada se ata a la fabricación de la que salió: por trazabilidad directa de Odoo si existe y, si no, FIFO por producto
        (la fabricación terminada más vieja con saldo). Hasta {LOG05.objetivo} días cumple (verde), de {LOG05.objetivo} a 10 alerta (amarillo) y más de 10 no cumple (rojo). Trimestre y acumulado se calculan con todas las unidades despachadas del período. No se cuentan la reventa ni la categoría PI / Block Espuma (bloques de espuma, producto intermedio): se ignoran en este indicador.
      </p>

      <div className="flex flex-wrap items-center gap-2 text-xs" title="Kanban = producto SIN la ruta MTO (reabastecer sobre pedido) tildada en Odoo; con MTO tildada es No Kanban. Vale para colchones, sillones y cualquier producto. La metodología de cálculo es la misma para los dos. Los filtros (política, familia, producto y período) se aplican después de asignar las unidades, y afectan a los KPIs, el evolutivo y las dos tablas.">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Política</span>
        {([['todos', 'Todos'], ['kanban', 'Kanban'], ['no-kanban', 'No Kanban']] as const).map(([k, n]) => (
          <button key={k} type="button" onClick={() => { setPolitica(k); setProducto(0); }} className={chip(politica === k)}>
            {n}
          </button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Familia</span>
        <button type="button" onClick={() => { setFamilias([]); setProducto(0); }} className={chip(familias.length === 0)}>
          Todas
        </button>
        {FAMILIAS.map(([k, n]) => (
          <button key={k} type="button" onClick={() => { setFamilias((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k])); setProducto(0); }} className={chip(familias.includes(k))}>
            {n}
          </button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Producto</span>
        <select value={producto} onChange={(e) => setProducto(Number(e.target.value))} className="max-w-[16rem] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" title="Productos con unidades despachadas en el período y los filtros elegidos.">
          <option value={0}>Todos</option>
          {opcionesProducto.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
      </div>

      {q.isError && !q.data && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !q.data && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {q.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Demora promedio ponderada"
              color={colorEstado(general.promedio)}
              exacto={exactoTxt(general.promedio, 'días')}
              sub={`Objetivo ${LOG05.objetivo} días · ${periodoTxt}`}
              hint={'DE DÓNDE SALE: promedio de los días entre el fin de fabricación (mrp.production, date_finished = columna "Fin" de Fabricación) y la fecha del remito de salida a cliente (stock.move hecho hacia Partners/Customers, sin devoluciones), ponderado por la cantidad de unidades: Σ(días × unidades) ÷ Σ unidades vinculadas. Cada unidad se ata a su fabricación por trazabilidad directa de Odoo (move_orig_ids) y, si no hay vínculo, por FIFO por producto (la fabricación terminada más vieja con saldo, nunca una posterior al remito). Mismo día = 0 días. Se asigna al mes del despacho; las unidades todavía no despachadas no entran. Es el valor de LOG-05 en el Tablero central (con todos los filtros en "Todos").'}
            >
              {diasTxt(general.promedio)}
            </Kpi>
            <Kpi
              label="Desviación estándar"
              exacto={exactoTxt(general.desvio, 'días')}
              sub="Qué tan impredecible es la demora"
              hint={'DE DÓNDE SALE: desvío estándar ponderado por unidades de las mismas demoras del promedio, en días. Cuanto más alto, más se dispersan las unidades alrededor del promedio.'}
            >
              {diasTxt(general.desvio)}
            </Kpi>
            <Kpi
              label="Demora mínima y máxima"
              exacto={general.minimo === null ? '—' : `mínima ${general.minimo} días · máxima ${general.maximo} días`}
              sub="Unidades más rápida y más lenta"
              hint={'DE DÓNDE SALE: la menor y la mayor demora entre todas las asignaciones de unidades del período con los filtros elegidos. La máxima suele ser stock fabricado hace mucho que recién se despacha (asignación FIFO).'}
            >
              {general.minimo === null ? '—' : `${n0.format(general.minimo)} a ${n0.format(general.maximo ?? 0)} días`}
            </Kpi>
            <Kpi
              label="Dentro del objetivo"
              color={colorEstado(general.promedio)}
              exacto={exactoTxt(general.dentroObjetivo, '%')}
              sub={`Unidades despachadas en ${LOG05.objetivo} días o menos`}
              hint={`DE DÓNDE SALE: % de las unidades vinculadas que se despacharon dentro del objetivo (${LOG05.objetivo} días o menos desde el fin de fabricación). Es un porcentaje de unidades, no de órdenes.`}
            >
              {pct(general.dentroObjetivo)}
            </Kpi>
            <Kpi
              label="Unidades despachadas"
              exacto={`${general.unidadesDespachadas.toLocaleString('es-AR')} unidades`}
              sub={`${n0.format(filas.length)} productos`}
              hint={'DE DÓNDE SALE: unidades de producto fabricado en remitos de salida a cliente del período (stock.move hechos hacia Partners/Customers, sin devoluciones). La reventa no se cuenta porque no se fabrica, ni la categoría PI / Block Espuma (producto intermedio, se ignora en Logística).'}
            >
              {n0.format(general.unidadesDespachadas)}
            </Kpi>
            <Kpi
              label="Unidades vinculadas"
              exacto={`${general.unidadesVinculadas.toLocaleString('es-AR')} unidades`}
              sub={`${n0.format(sinTraza)} sin trazabilidad`}
              hint={'DE DÓNDE SALE: unidades despachadas que se pudieron atar a una orden de producción (directo o FIFO) y por eso tienen demora. Las sin trazabilidad (stock inicial o fabricadas antes de la historia leída, desde el 1/1 del año anterior) se informan aparte y no entran en el promedio.'}
            >
              {n0.format(general.unidadesVinculadas)}
            </Kpi>
            <Kpi
              label="Cobertura de vinculación"
              exacto={exactoTxt(general.cobertura, '%')}
              sub="Unidades vinculadas ÷ despachadas"
              hint={'DE DÓNDE SALE: unidades vinculadas ÷ unidades despachadas del período. Cuanto más cerca de 100 %, más representativo es el promedio. Lo que falta es stock anterior a la historia leída o producto sin orden de producción.'}
            >
              {pct(general.cobertura)}
            </Kpi>
            <Kpi
              label="Validación"
              color={excesos === 0 ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))'}
              exacto={excesos === 0 ? 'Sin excesos' : `${excesos} asignaciones por encima de lo producido o despachado`}
              sub="Asignado ≤ producido y ≤ despachado"
              hint={'Control del cálculo: ninguna orden entrega más unidades de las que produjo ni ningún remito consume más de lo que despachó. Tiene que dar 0 excesos.'}
            >
              {excesos === 0 ? 'OK' : `${excesos} excesos`}
            </Kpi>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Fabricado para pedido"
              exacto={exactoTxt(analisis.pedido.promedio, 'días')}
              sub={`${n0.format(analisis.pedido.unidadesVinculadas)} unidades vinculadas`}
              hint={'DE DÓNDE SALE: promedio ponderado de la demora de las unidades cuya orden de producción se fabricó para un pedido de venta (el origen de mrp.production cita un pedido, p. ej. S16550). Es parte de las mismas unidades del promedio principal.'}
            >
              {diasTxt(analisis.pedido.promedio)}
            </Kpi>
            <Kpi
              label="Fabricado para stock (sin pedido)"
              color={analisis.stock.unidadesVinculadas > 0 ? 'rgb(var(--status-yellow))' : undefined}
              exacto={exactoTxt(analisis.stock.promedio, 'días')}
              sub={`${n0.format(analisis.stock.unidadesVinculadas)} unidades · el stock debería ser 0`}
              hint={'DE DÓNDE SALE: promedio ponderado de la demora de las unidades cuya orden de producción NO cita un pedido de venta (origen OP/… de reposición, vacío o manual): se fabricaron para stock y esperaron cliente. Es la otra parte de las mismas unidades del promedio principal; cuanto más stock, más sube el promedio.'}
            >
              {diasTxt(analisis.stock.promedio)}
            </Kpi>
            <Kpi
              label="Sin cierre (fuera del promedio alterno)"
              exacto={`${analisis.sinCierreUnidades.toLocaleString('es-AR')} unidades · promedio sin ellas ${exactoTxt(analisis.sinCierre.promedio, 'días')}`}
              sub={`${pct(analisis.sinCierrePct)} de las unidades · promedio sin ellas ${diasTxt(analisis.sinCierre.promedio)}`}
              hint={`DE DÓNDE SALE: unidades con más de ${UMBRAL_SIN_CIERRE_DIAS} días entre el fin de fabricación y el remito. Casi seguro son consignaciones, remitos sin cerrar o stock viejo, y distorsionan el promedio (en Odoo no hay un campo que marque consignación). Siguen dentro del promedio principal; acá se informa cuánto pesan y cuánto daría el promedio sin ellas. El umbral es una convención a confirmar.`}
            >
              {n0.format(analisis.sinCierreUnidades)}
            </Kpi>
            <Kpi
              label="Dispersión P10–P90"
              exacto={analisis.p10 === null ? '—' : `percentil 10: ${analisis.p10} días · mediana: ${analisis.p50} días · percentil 90: ${analisis.p90} días`}
              sub={`Desvío estándar ${diasTxt(analisis.todas.desvio)}`}
              hint={'DE DÓNDE SALE: percentiles ponderados por unidades de las mismas demoras del promedio. El 10 % de las unidades salió en el primer valor o antes y el 90 % en el segundo o antes: el 80 % central queda entre los dos. Cuanto más separados, más se dispersan las entregas rápidas de las lentas.'}
            >
              {analisis.p10 === null ? '—' : `${n0.format(analisis.p10)} a ${n0.format(analisis.p90 ?? 0)} días`}
            </Kpi>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Demora promedio por mes · {year}</h4>
            <p className="mb-3 text-xs text-slate-400">Promedio ponderado por unidades de días de fabricación a remito, mes del despacho, con los filtros de arriba. La línea punteada es el objetivo. Pasá el mouse por una barra para ver el desvío y las unidades.</p>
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
                      return [`${diasTxt(Number(v))} · desvío ${diasTxt(p.desvio)} · ${n0.format(p.unidadesVinculadas)} unidades vinculadas`, 'Demora promedio'];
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
            <h4 className="text-sm font-semibold text-slate-100">Por producto · {periodoTxt}</h4>
            <p className="mb-3 text-xs text-slate-400">Tocá un encabezado para ordenar. Todo está ponderado por unidades; el color del promedio sigue el semáforo del indicador.</p>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th} {...ord('nombre', false)} title="Producto terminado de Odoo (variante).">Producto{flecha('nombre')}</th>
                    <th className={th} title="Categoría de producto en Odoo.">Categoría</th>
                    <th className={th} title="Kanban = producto sin la ruta MTO tildada en Odoo. No Kanban = con MTO tildada.">Política</th>
                    <th className={thR} {...ord('despachadas')} title="Unidades despachadas en remitos de salida a cliente del período.">Despachadas{flecha('despachadas')}</th>
                    <th className={thR} {...ord('vinculadas')} title="Unidades que se pudieron atar a una orden de producción (directo o FIFO).">Vinculadas{flecha('vinculadas')}</th>
                    <th className={thR} {...ord('cobertura')} title="Vinculadas ÷ despachadas.">Cobertura{flecha('cobertura')}</th>
                    <th className={thR} {...ord('promedio')} title="Promedio ponderado por unidades de días entre el fin de fabricación y el remito.">Promedio{flecha('promedio')}</th>
                    <th className={thR} {...ord('desvio')} title="Desvío estándar ponderado por unidades, en días.">Desvío{flecha('desvio')}</th>
                    <th className={thR} {...ord('minimo')} title="La demora más corta entre las unidades del producto en el período.">Mín.{flecha('minimo')}</th>
                    <th className={thR} {...ord('maximo')} title="La demora más larga entre las unidades del producto en el período.">Máx.{flecha('maximo')}</th>
                    <th className={thR} {...ord('dentro')} title={`% de las unidades vinculadas despachadas en ${LOG05.objetivo} días o menos.`}>En objetivo{flecha('dentro')}</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((p) => (
                    <tr key={p.id} className="border-t border-slate-800 text-slate-200">
                      <td className={td}>{p.nombre}</td>
                      <td className={`${td} text-slate-400`}>{p.categoria}</td>
                      <td className={td}>{p.kanban ? 'Kanban' : 'No Kanban'}</td>
                      <td className={tdR}>{n0.format(p.e.unidadesDespachadas)}</td>
                      <td className={tdR}>{n0.format(p.e.unidadesVinculadas)}</td>
                      <td className={tdR}>{pct(p.e.cobertura)}</td>
                      <td className={`${tdR} font-semibold`} style={{ color: colorEstado(p.e.promedio) }}>{p.e.promedio === null ? '—' : n1.format(p.e.promedio)}</td>
                      <td className={tdR}>{p.e.desvio === null ? '—' : n1.format(p.e.desvio)}</td>
                      <td className={tdR}>{p.e.minimo === null ? '—' : n0.format(p.e.minimo)}</td>
                      <td className={tdR}>{p.e.maximo === null ? '—' : n0.format(p.e.maximo)}</td>
                      <td className={tdR}>{pct(p.e.dentroObjetivo)}</td>
                    </tr>
                  ))}
                  {productos.length === 0 && (
                    <tr>
                      <td className={`${td} text-slate-400`} colSpan={11}>Ninguna unidad despachada del período cumple los filtros elegidos.</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-700 font-semibold text-slate-100">
                    <td className={td} colSpan={3} title="Promedio y desvío de TODAS las unidades (no el promedio de los promedios por producto).">Promedio general</td>
                    <td className={tdR}>{n0.format(general.unidadesDespachadas)}</td>
                    <td className={tdR}>{n0.format(general.unidadesVinculadas)}</td>
                    <td className={tdR}>{pct(general.cobertura)}</td>
                    <td className={tdR} style={{ color: colorEstado(general.promedio) }}>{general.promedio === null ? '—' : n1.format(general.promedio)}</td>
                    <td className={tdR}>{general.desvio === null ? '—' : n1.format(general.desvio)}</td>
                    <td className={tdR}>{general.minimo === null ? '—' : n0.format(general.minimo)}</td>
                    <td className={tdR}>{general.maximo === null ? '—' : n0.format(general.maximo)}</td>
                    <td className={tdR}>{pct(general.dentroObjetivo)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Auditoría de vinculación · {periodoTxt}</h4>
            <p className="mb-3 text-xs text-slate-400" title="Cada renglón es una porción de un remito atada a una orden de producción. Una orden puede aparecer en varios remitos y un remito en varias órdenes. Directo = vínculo de Odoo (cadena de movimientos); FIFO = asignada a la fabricación terminada más vieja con saldo de ese producto, nunca a una posterior al remito.">
              Qué fabricación se le asignó a cada despacho, con los filtros elegidos. Ordenado de mayor a menor demora; se muestran los primeros {n0.format(Math.min(MAX_AUDITORIA, auditoria.length))} de {n0.format(auditoria.length)} renglones. {n0.format(sinTraza)} unidades despachadas quedaron sin trazabilidad y no figuran acá.
            </p>
            <div className="max-h-[30rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th} title="Producto terminado de Odoo.">Producto</th>
                    <th className={th} title="Orden de producción (mrp.production) a la que se asignaron las unidades.">Orden de producción</th>
                    <th className={thR} title="Día de fin de fabricación de la orden (date_finished).">Fabricación</th>
                    <th className={th} title="Remito (stock.picking) de salida a cliente.">Remito</th>
                    <th className={thR} title="Día del despacho (fecha del movimiento hecho hacia Partners/Customers).">Despacho</th>
                    <th className={thR} title="Unidades de este remito atadas a esta orden.">Cant. vinculada</th>
                    <th className={thR} title="Fecha de remito − fecha de fin de fabricación, en días corridos (mínimo 0).">Días</th>
                    <th className={th} title="Pedido = la orden de producción se fabricó para un pedido de venta (su origen cita uno). Stock = reposición, sin origen o manual: fabricado sin pedido. Sin cierre = más de 60 días hasta el remito.">Origen</th>
                    <th className={th} title="Directo = trazabilidad de Odoo (cadena de movimientos). FIFO = fabricación más vieja con saldo del mismo producto.">Método</th>
                  </tr>
                </thead>
                <tbody>
                  {auditoria.slice(0, MAX_AUDITORIA).map((l, i) => (
                    <tr key={i} className="border-t border-slate-800 text-slate-200">
                      <td className={td}>{l.producto}</td>
                      <td className={td}>{l.mo}</td>
                      <td className={tdR}>{fechaCorta(l.fab)}</td>
                      <td className={td}>{l.remito}</td>
                      <td className={tdR}>{fechaCorta(l.fecha)}</td>
                      <td className={tdR}>{n0.format(l.cant)}</td>
                      <td className={`${tdR} font-semibold`} style={{ color: colorEstado(l.dias) }}>{n0.format(l.dias)}</td>
                      <td className={td}>
                        {l.origen === 'pedido' ? 'Pedido' : 'Stock'}
                        {l.dias > UMBRAL_SIN_CIERRE_DIAS ? ' · sin cierre' : ''}
                      </td>
                      <td className={td}>{l.metodo === 'directo' ? 'Directo' : 'FIFO'}</td>
                    </tr>
                  ))}
                  {auditoria.length === 0 && (
                    <tr>
                      <td className={`${td} text-slate-400`} colSpan={9}>Sin asignaciones para los filtros elegidos.</td>
                    </tr>
                  )}
                </tbody>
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
