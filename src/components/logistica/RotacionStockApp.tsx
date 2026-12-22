import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import { useChartTheme } from '@/components/shared/useChartTheme';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import { resumenCabeceraIndicador } from '@/components/gerencia/cabecera-indicador';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';

interface Producto {
  id: number;
  nombre: string;
  categoria: string;
  stock: number;
  valor: number;
  ventas90: number;
  consumoDiario: number;
  coberturaDias: number | null;
  estado: 'sin-movimiento' | 'lenta' | 'normal';
  familia: 'sillones' | 'colchones' | 'reventa' | 'otros';
  kanban: boolean;
  pendiente: number;
  stockConPedido: number;
  stockSinPedido: number;
  ideal: number | null;
  faltante: number | null;
  diferencia: number | null;
}
interface Punto {
  mes: string;
  valorTotal: number;
  valorLento: number;
  pctLento: number | null;
  costoFinancieroMensual: number;
  porCategoria: Record<string, { valorTotal: number; valorLento: number; lento?: Record<string, number> }>;
}
interface Resp {
  year: number;
  mesIdx: number;
  serie: Punto[];
  detalle: {
    mes: string;
    corte: string;
    futuro: boolean;
    productos: Producto[];
    valorTotal: number;
    valorLento: number;
    valorSinMovimiento: number;
    pctLento: number | null;
    productosLentos: number;
    costoFinancieroMensual: number;
  };
}

const LOG04 = INDICADORES.find((i) => i.id === 'stock-rotacion')!;
const DIAS_LENTA = 90;
const UMBRALES_DIAS = [30, 60, 90, 120, 150, 180];
const FAMILIAS: [Producto['familia'], string][] = [
  ['sillones', 'Sillones'],
  ['colchones', 'Colchones'],
  ['reventa', 'Reventa'],
];
type Politica = 'todos' | 'kanban' | 'no-kanban';
type Orden = 'rotacion' | 'valor' | 'faltante' | 'diferencia' | 'pendiente' | 'nombre';
const TASA_ANUAL = 29;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const pesos = (v: number) => `$${n0.format(v)}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
const pctTxt = (v: number | null) => (v === null ? '—' : `${n1.format(v)} %`);
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;

const pesosExactos = (v: number) => `$${v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Card clickeable: un click alterna entre el valor resumido y el número entero sin redondear. */
function Kpi({ label, children, sub, hint, color, exacto }: { label: string; children: ReactNode; sub?: ReactNode; hint?: string; color?: string; exacto: string }) {
  const [entero, setEntero] = useState(false);
  return (
    <div
      className="cursor-pointer select-none rounded-lg border border-slate-800 bg-slate-900 p-4"
      title={`${hint ?? ''}\n\nClick para ver el número entero sin redondear.`}
      onClick={() => setEntero((v) => !v)}
    >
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

function Inner() {
  const t = useChartTheme();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  const [soloLentos, setSoloLentos] = useState(false);
  const [cats, setCats] = useState<string[]>([]); // vacío = todas
  const [politica, setPolitica] = useState<Politica>('todos');
  const [familias, setFamilias] = useState<Producto['familia'][]>([]); // vacío = todas
  const [dias, setDias] = useState(DIAS_LENTA); // desde cuántos días de cobertura un producto cuenta como de rotación lenta
  const [umbral, setUmbral] = useState(DIAS_LENTA); // alarma para productos Kanban con más días de rotación que esto
  const [orden, setOrden] = useState<{ k: Orden; desc: boolean }>({ k: 'rotacion', desc: false });
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const mesIdx = idxs.length ? idxs[idxs.length - 1]! : 0;
  const q = useApiQuery<Resp>(['logistica-rotacion', year, mesIdx], `/api/logistica-rotacion?year=${year}&mes=${mesIdx}`);
  const d0 = q.data?.detalle;
  const categorias = Array.from(new Set([...(d0?.productos.map((p) => p.categoria) ?? []), ...(q.data?.serie.flatMap((p) => Object.keys(p.porCategoria)) ?? [])])).sort();
  const ok = (c: string) => cats.length === 0 || cats.some((x) => c === x || c.startsWith(`${x} / `));
  const grupos = Array.from(new Set(categorias.map((c) => c.split(' / ')[0]!))).sort();
  const subcats = categorias.filter((c) => c.includes(' / '));
  // El estado se recalcula con los días elegidos: sin ventas en 90 días = sin movimiento; si no, lenta desde `dias` de cobertura.
  const estadoCon = (p: Producto): Producto['estado'] => (p.coberturaDias === null ? 'sin-movimiento' : p.coberturaDias >= dias ? 'lenta' : 'normal');
  const base = (d0?.productos.filter((p) => ok(p.categoria) && (politica === 'todos' || (politica === 'kanban') === p.kanban) && (familias.length === 0 || familias.includes(p.familia))) ?? []).map((p) => ({ ...p, estado: estadoCon(p) }));
  const lentosL = base.filter((p) => p.estado !== 'normal');
  const valorTotal = base.reduce((a, p) => a + p.valor, 0);
  const valorLento = lentosL.reduce((a, p) => a + p.valor, 0);
  const d = d0 && {
    ...d0,
    valorTotal,
    valorLento,
    valorSinMovimiento: base.filter((p) => p.estado === 'sin-movimiento').reduce((a, p) => a + p.valor, 0),
    pctLento: valorTotal > 0 ? (valorLento / valorTotal) * 100 : null,
    productosLentos: lentosL.length,
    costoFinancieroMensual: (valorLento * TASA_ANUAL) / 100 / 12,
  };
  const filtrados = base.filter((p) => !soloLentos || p.estado !== 'normal');
  const clave = (p: Producto): number | string | null => {
    switch (orden.k) {
      case 'valor': return p.valor;
      case 'faltante': return p.faltante;
      case 'diferencia': return p.diferencia === null ? null : Math.abs(p.diferencia);
      case 'pendiente': return p.pendiente;
      case 'nombre': return p.nombre;
      default: return p.coberturaDias;
    }
  };
  // Orden elegido en el encabezado; los que no tienen el dato (o no rotan, en días) quedan siempre al final.
  const productos = [...filtrados].sort((a, b) => {
    const x = clave(a);
    const y = clave(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : Number(x) - Number(y);
    return orden.desc ? -c : c;
  });
  const enAlarma = (p: Producto) => p.kanban && (p.coberturaDias === null || p.coberturaDias > umbral) && p.stock > 0;
  const alarmas = base.filter(enAlarma);
  const noKanban = base.filter((p) => !p.kanban);
  const valorDe = (p: Producto, u: number) => (p.stock > 0 ? (p.valor * u) / p.stock : 0);
  const noKanbanConPedido = noKanban.reduce((a, p) => a + valorDe(p, p.stockConPedido), 0);
  const noKanbanSinPedido = noKanban.reduce((a, p) => a + valorDe(p, p.stockSinPedido), 0);
  const kanbanBase = base.filter((p) => p.kanban);
  const sobreStock = kanbanBase.reduce((a, p) => a + Math.max(0, p.diferencia ?? 0), 0);
  const faltanteTotal = kanbanBase.reduce((a, p) => a + (p.faltante ?? 0), 0);
  const ordenar = (k: Orden, descPrimero = false) => setOrden((o) => (o.k === k ? { k, desc: !o.desc } : { k, desc: descPrimero }));
  const flecha = (k: Orden) => (orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : '');
  const thOrd = (k: Orden, descPrimero = false) => ({ onClick: () => ordenar(k, descPrimero), style: { cursor: 'pointer' } as const });
  // Cabecera estándar del Tablero central: valor mensual de LOG-04 (stock con 90+ días, en $M) contra su objetivo.
  const hoyMes = new Date().toISOString().slice(0, 7);
  const cab = resumenCabeceraIndicador(
    LOG04,
    LOG04.objetivo,
    Array.from({ length: 12 }, (_, i) => {
      const p = q.data?.serie.find((x) => x.mes === `${year}-${String(i + 1).padStart(2, '0')}`);
      return { valor: p ? p.valorLento / 1e6 : null, enCurso: p?.mes === hoyMes };
    }),
    nMeses,
    idxs,
  );
  const serie = (q.data?.serie ?? []).map((p) => {
    const sel = Object.entries(p.porCategoria).filter(([c]) => ok(c));
    const total = sel.reduce((a, [, v]) => a + v.valorTotal, 0);
    const lento = sel.reduce((a, [, v]) => a + (v.lento?.[dias] ?? v.valorLento), 0);
    return { ...p, valorTotal: total, valorLento: lento, pctLento: total > 0 ? (lento / total) * 100 : null, costoFinancieroMensual: (lento * TASA_ANUAL) / 100 / 12 };
  });
  const colorEstado = (e: Producto['estado']) => (e === 'normal' ? 'rgb(var(--status-green))' : e === 'lenta' ? 'rgb(var(--status-yellow))' : 'rgb(var(--status-red))');
  const textoEstado = (e: Producto['estado']) => (e === 'normal' ? 'Rota bien' : e === 'lenta' ? `${dias}+ días` : 'Sin ventas');

  return (
    <div className="flex flex-col gap-6">
      <CabeceraPeriodo
        titulo="Rotación de stock"
        anio={year}
        onAnioChange={setYear}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador={`stock con ${DIAS_LENTA}+ días vs objetivo $${LOG04.objetivo} M`}
        {...cab}
      />
      <div className="flex flex-wrap items-center justify-end gap-3">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        <LogisticaSyncButton />
      </div>
      <p className="text-xs text-slate-400">
        Foto del stock al cierre del último mes del período elegido (al día de hoy si es el mes en curso). En trimestre y acumulado se muestra el último mes.
      </p>

      <div className="flex flex-wrap items-center gap-2 text-xs" title={`Desde cuántos días de cobertura (stock ÷ consumo diario) un producto cuenta como de rotación lenta. Cambia los KPIs, el evolutivo y la tabla. Sin ventas en 90 días siempre cuenta como lento. El indicador LOG-04 del Tablero central y la cabecera de esta pestaña usan siempre ${DIAS_LENTA} días.`}>
        <span className="font-semibold uppercase tracking-wide text-slate-400">Días de rotación</span>
        {UMBRALES_DIAS.map((u) => (
          <button key={u} type="button" onClick={() => setDias(u)} className={`rounded border px-2 py-1 ${dias === u ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}>
            {u}+
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs" title="Kanban = productos del tablero Kanban (colchones activos y vendibles sin la ruta MTO en Odoo), que se reponen por stock ideal. No Kanban = todo lo demás, que se fabrica o compra contra pedido. Filtra KPIs y tabla.">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Política</span>
        {([['todos', 'Todos'], ['kanban', 'Kanban'], ['no-kanban', 'No Kanban']] as const).map(([k, n]) => (
          <button key={k} type="button" onClick={() => setPolitica(k)} className={`rounded border px-2 py-1 ${politica === k ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}>
            {n}
          </button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Familia</span>
        <button type="button" onClick={() => setFamilias([])} className={`rounded border px-2 py-1 ${familias.length === 0 ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}>
          Todas
        </button>
        {FAMILIAS.map(([k, n]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFamilias((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]))}
            className={`rounded border px-2 py-1 ${familias.includes(k) ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}
          >
            {n}
          </button>
        ))}
      </div>

      {categorias.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs" title="Categoría de producto en Odoo. Filtra los KPIs, el evolutivo y la tabla. Los chips que dicen (todo) incluyen todas las subcategorías del grupo. Sin ninguna marcada se ven todas. El indicador LOG-04 del Tablero central siempre usa todas las categorías.">
          <span className="font-semibold uppercase tracking-wide text-slate-400">Categoría</span>
          <button type="button" onClick={() => setCats([])} className={`rounded border px-2 py-1 ${cats.length === 0 ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}>
            Todas
          </button>
          {[...grupos.map((g) => ({ c: g, etiqueta: `${g} (todo)` })), ...subcats.map((c) => ({ c, etiqueta: c.split(' / ').slice(1).join(' / ') }))].map(({ c, etiqueta }) => (
            <button
              key={c}
              type="button"
              onClick={() => setCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))}
              className={`rounded border px-2 py-1 ${cats.includes(c) ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
      )}

      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label={`Stock con ${dias}+ días`}
              color={d.valorLento > 0 ? 'rgb(var(--status-red))' : undefined}
              exacto={pesosExactos(d.valorLento)}
              sub={`${d.productosLentos} productos · corte ${d.corte.split('-').reverse().join('/')}`}
              hint={`DE DÓNDE SALE: valor a costo del stock de producto final (colchones, bases, sillones y reventa) que rota a ${dias} días o más, o no se vendió en 90 días.\n• Stock y valor: suma de las capas de valoración (Odoo > Inventario > Valoración, stock.valuation.layer) hasta el corte.\n• Consumo diario: unidades vendidas (pedidos de venta confirmados, sale.order.line, por fecha del pedido) en los 90 días previos al corte, ÷ 90.\n• Cobertura = stock ÷ consumo diario.\nCon 90 días es el valor de LOG-04 en el Tablero central; la cantidad de días se cambia en el selector "Días de rotación".`}
            >
              {pesosM(d.valorLento)}
            </Kpi>
            <Kpi
              label="Costo de tenerlo parado"
              exacto={`${pesosExactos(d.costoFinancieroMensual)} / mes`}
              sub={`${pesosM(d.costoFinancieroMensual * 12)} por año`}
              hint={`DE DÓNDE SALE: valor del stock con ${dias}+ días (capas de valoración de Odoo) × ${TASA_ANUAL}% anual ÷ 12 por mes.\nLa tasa anual es la de la planilla de rentabilidad de Finanzas (sin el recargo de incobrabilidad, que aplica a cuentas a cobrar). Es solo costo financiero: no incluye depósito ni obsolescencia.`}
            >
              {pesosM(d.costoFinancieroMensual)} <span className="text-base font-normal text-slate-400">/ mes</span>
            </Kpi>
            <Kpi
              label="% del stock"
              exacto={d.pctLento === null ? '—' : `${d.pctLento.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} %`}
              sub={`de ${pesosM(d.valorTotal)} de stock total`}
              hint={`DE DÓNDE SALE: stock con ${dias}+ días ÷ stock total de producto final, ambos a costo con las capas de valoración de Odoo (stock.valuation.layer) al corte. Respeta el filtro de categoría.`}
            >
              {pctTxt(d.pctLento)}
            </Kpi>
            <Kpi
              label="Sin movimiento"
              exacto={pesosExactos(d.valorSinMovimiento)}
              sub="Sin ventas en 90 días"
              hint={`DE DÓNDE SALE: parte del stock lento de productos sin ningún pedido de venta confirmado en los 90 días previos al corte. No tienen cobertura calculable. Valor a costo de las capas de valoración de Odoo.`}
            >
              {pesosM(d.valorSinMovimiento)}
            </Kpi>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="No Kanban con pedido"
              exacto={pesosExactos(noKanbanConPedido)}
              sub="stock que ya tiene un pedido pendiente"
              hint="DE DÓNDE SALE: de los productos No Kanban, el stock que cubre pedidos confirmados todavía no entregados (cantidad saliente de Odoo, hoy; nunca más que el stock del producto), a costo. Es stock que ya tiene dueño: tendría que salir con el próximo despacho."
            >
              {pesosM(noKanbanConPedido)}
            </Kpi>
            <Kpi
              label="No Kanban sin pedido"
              color={noKanbanSinPedido > 0 ? 'rgb(var(--status-red))' : undefined}
              exacto={pesosExactos(noKanbanSinPedido)}
              sub="objetivo comercial: tender a $0"
              hint="DE DÓNDE SALE: de los productos No Kanban, el stock que NO está cubierto por ningún pedido pendiente de Odoo, a costo. Se fabricó o compró sin que nadie lo haya pedido: el objetivo comercial es llevarlo a cero."
            >
              {pesosM(noKanbanSinPedido)}
            </Kpi>
            <Kpi
              label="Kanban sobre el ideal"
              exacto={`${n1.format(sobreStock)} u`}
              sub={`${n1.format(faltanteTotal)} u faltan para cubrir el ideal`}
              hint="DE DÓNDE SALE: suma, producto por producto, de las unidades de stock por encima del nivel máximo del Kanban (el ideal, ya ajustado por capacidad). El faltante es lo contrario: unidades que faltan para llegar a ese ideal. Ver Logística > Kanban para cómo se calcula el ideal."
            >
              {n0.format(sobreStock)} u
            </Kpi>
            <Kpi
              label={`Kanban en alarma (> ${umbral} d)`}
              color={alarmas.length > 0 ? 'rgb(var(--status-red))' : undefined}
              exacto={`${alarmas.length} productos`}
              sub={
                <label className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  umbral
                  <input type="number" min={1} value={umbral} onChange={(e) => setUmbral(Math.max(1, Number(e.target.value) || DIAS_LENTA))} className="w-16 rounded border border-slate-700 bg-slate-950 px-1 text-slate-100" />
                  días
                </label>
              }
              hint="DE DÓNDE SALE: productos Kanban con stock cuyos días de rotación (stock ÷ consumo diario) superan el umbral, o que no se vendieron en 90 días. El umbral se cambia acá abajo (arranca en 90). Se marcan en rojo en la tabla."
            >
              {n0.format(alarmas.length)}
            </Kpi>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Evolución del año {year}</h4>
            <p className="mb-3 text-xs text-slate-400">Stock a costo al cierre de cada mes, separando lo que rota a 90 días o más. Pasá el mouse por una barra para ver el costo financiero.</p>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={serie.map((p) => ({ ...p, nombre: etiquetaMes(p.mes), lento: p.valorLento / 1e6, resto: (p.valorTotal - p.valorLento) / 1e6 }))}
                  margin={{ top: 16, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                  <YAxis stroke={t.axis} fontSize={12} width={48} tickFormatter={(v) => `$${v}M`} />
                  <Legend />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, name, item) => {
                      const p = item.payload as Punto;
                      return name === `Con ${dias}+ días`
                        ? [`${pesosM(Number(v) * 1e6)} (${pctTxt(p.pctLento)}) · costo financiero ${pesosM(p.costoFinancieroMensual)}/mes`, String(name)]
                        : [pesosM(Number(v) * 1e6), String(name)];
                    }}
                  />
                  <Bar dataKey="resto" name="Rota bien" stackId="s" fill={t.primary} isAnimationActive={false} />
                  <Bar dataKey="lento" name={`Con ${dias}+ días`} stackId="s" fill="rgb(var(--status-red))" isAnimationActive={false}>
                    {serie.map((p) => (
                      <Cell key={p.mes} />
                    ))}
                    <LabelList dataKey="lento" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (Number(v) > 0 ? n1.format(Number(v)) : '')} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-100">Productos de mayor a menor rotación</h4>
                <p className="text-xs text-slate-400">{productos.length} productos. Tocá un encabezado para ordenar. Los que no se venden en 90 días quedan al final. Pedidos pendientes, ideal y faltante son de hoy.</p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={soloLentos} onChange={(e) => setSoloLentos(e.target.checked)} />
                Solo con {dias}+ días
              </label>
            </div>
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    <th className={th} title="Producto final con stock valorizado al corte." {...thOrd('nombre')}>Producto{flecha('nombre')}</th>
                    <th className={th} title="Categoría de producto en Odoo.">Categoría</th>
                    <th className={th} title="Kanban: producto del tablero Kanban (sin ruta MTO), se repone por stock ideal. No Kanban: contra pedido.">Política</th>
                    <th className={thR} title="Unidades en stock al corte (suma de las capas de valoración de Odoo).">Stock</th>
                    <th className={thR} title="Valor a costo del stock: suma de las capas de valoración de Odoo." {...thOrd('valor', true)}>Valor a costo{flecha('valor')}</th>
                    <th className={thR} title="Unidades de pedidos de venta confirmados todavía no entregados (cantidad saliente de Odoo, hoy). De acá sale 'con pedido' / 'sin pedido'." {...thOrd('pendiente', true)}>Pedido pend.{flecha('pendiente')}</th>
                    <th className={thR} title="Stock que NO cubre ningún pedido pendiente = stock − pedido pendiente (mínimo 0). Objetivo comercial: tender a 0 en los No Kanban.">Sin pedido</th>
                    <th className={thR} title="Unidades vendidas en pedidos de venta confirmados (por fecha del pedido) en los 90 días previos al corte. De acá sale el Estado.">Vendido 90 d</th>
                    <th className={thR} title="Vendido en 90 días ÷ 90.">Consumo / día</th>
                    <th className={thR} title="Días que alcanza el stock al ritmo de consumo actual = stock ÷ consumo diario. Click para ordenar." {...thOrd('rotacion', true)}>Rotación (días){flecha('rotacion')}</th>
                    <th className={th} title={`Rota bien: menos de ${dias} días. ${dias}+ días: cobertura de ${dias} días o más. Sin ventas: no se vendió en 90 días.`}>Estado</th>
                    <th className={thR} title="Solo Kanban: nivel máximo del Kanban (el stock ideal), ya ajustado por capacidad. Sale de Logística > Kanban.">Ideal</th>
                    <th className={thR} title="Solo Kanban: unidades que faltan para llegar al ideal = ideal − stock (0 si ya lo alcanzó)." {...thOrd('faltante', true)}>Faltante{flecha('faltante')}</th>
                    <th className={thR} title="Solo Kanban: stock − ideal. Positivo = sobre-stock, negativo = falta. Ordena por la diferencia absoluta (±)." {...thOrd('diferencia', true)}>± Ideal{flecha('diferencia')}</th>
                    <th className={thR} title={`Valor a costo × ${TASA_ANUAL}% ÷ 12, solo para lo que tiene ${dias}+ días o está sin ventas.`}>Costo fin. / mes</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {productos.map((p) => (
                    <tr key={p.id} className="border-t border-slate-800" style={enAlarma(p) ? { background: 'rgb(var(--status-red) / 0.10)' } : undefined} title={enAlarma(p) ? `ALARMA: producto Kanban con ${p.coberturaDias === null ? 'más de 90 días sin ventas' : `${n0.format(p.coberturaDias)} días de rotación`}, por encima del umbral de ${umbral} días.` : undefined}>
                      <td className={td}>
                        {enAlarma(p) && <span className="mr-1 text-red-400">●</span>}
                        {p.nombre}
                      </td>
                      <td className={td}>{p.categoria}</td>
                      <td className={`${td} whitespace-nowrap`}>{p.kanban ? 'Kanban' : 'No Kanban'}</td>
                      <td className={tdR}>{n0.format(p.stock)}</td>
                      <td className={tdR}>{pesos(p.valor)}</td>
                      <td className={tdR}>{p.pendiente > 0 ? n0.format(p.pendiente) : '—'}</td>
                      <td className={tdR} style={!p.kanban && p.stockSinPedido > 0 ? { color: 'rgb(var(--status-red))' } : undefined}>{p.kanban ? '—' : n0.format(p.stockSinPedido)}</td>
                      <td className={tdR}>{n0.format(p.ventas90)}</td>
                      <td className={tdR}>{n1.format(p.consumoDiario)}</td>
                      <td className={tdR}>{p.coberturaDias === null ? '—' : n0.format(p.coberturaDias)}</td>
                      <td className={td} style={{ color: colorEstado(p.estado) }}>{textoEstado(p.estado)}</td>
                      <td className={tdR}>{p.ideal === null ? '—' : n0.format(p.ideal)}</td>
                      <td className={tdR}>{p.faltante === null ? '—' : n0.format(p.faltante)}</td>
                      <td className={tdR} style={p.diferencia !== null ? { color: p.diferencia > 0 ? 'rgb(var(--status-yellow))' : p.diferencia < 0 ? 'rgb(var(--status-red))' : undefined } : undefined}>
                        {p.diferencia === null ? '—' : `${p.diferencia > 0 ? '+' : ''}${n0.format(p.diferencia)}`}
                      </td>
                      <td className={tdR}>{p.estado === 'normal' ? '—' : pesos((p.valor * TASA_ANUAL) / 100 / 12)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function RotacionStockApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
