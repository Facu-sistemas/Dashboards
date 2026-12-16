import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import PeriodPicker, { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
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
}
interface Punto {
  mes: string;
  valorTotal: number;
  valorLento: number;
  pctLento: number | null;
  costoFinancieroMensual: number;
  porCategoria: Record<string, { valorTotal: number; valorLento: number }>;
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

const DIAS_LENTA = 90;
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
  const base = d0?.productos.filter((p) => ok(p.categoria)) ?? [];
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
  const productos = base.filter((p) => !soloLentos || p.estado !== 'normal');
  const serie = (q.data?.serie ?? []).map((p) => {
    const sel = Object.entries(p.porCategoria).filter(([c]) => ok(c));
    const total = sel.reduce((a, [, v]) => a + v.valorTotal, 0);
    const lento = sel.reduce((a, [, v]) => a + v.valorLento, 0);
    return { ...p, valorTotal: total, valorLento: lento, pctLento: total > 0 ? (lento / total) * 100 : null, costoFinancieroMensual: (lento * TASA_ANUAL) / 100 / 12 };
  });
  const colorEstado = (e: Producto['estado']) => (e === 'normal' ? 'rgb(var(--status-green))' : e === 'lenta' ? 'rgb(var(--status-yellow))' : 'rgb(var(--status-red))');
  const textoEstado = (e: Producto['estado']) => (e === 'normal' ? 'Rota bien' : e === 'lenta' ? `${DIAS_LENTA}+ días` : 'Sin ventas');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker nMeses={nMeses} periodo={per} onChange={setPer} anio={year} onAnioChange={setYear} />
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>
      <p className="text-xs text-slate-400">
        Foto del stock al cierre del último mes del período elegido (al día de hoy si es el mes en curso). En trimestre y acumulado se muestra el último mes.
      </p>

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
              label={`Stock con ${DIAS_LENTA}+ días`}
              color={d.valorLento > 0 ? 'rgb(var(--status-red))' : undefined}
              exacto={pesosExactos(d.valorLento)}
              sub={`${d.productosLentos} productos · corte ${d.corte.split('-').reverse().join('/')}`}
              hint={`DE DÓNDE SALE: valor a costo del stock de producto final (colchones, bases, sillones y reventa) que rota a ${DIAS_LENTA} días o más, o no se vendió en 90 días.\n• Stock y valor: suma de las capas de valoración (Odoo > Inventario > Valoración, stock.valuation.layer) hasta el corte.\n• Consumo diario: unidades vendidas (pedidos de venta confirmados, sale.order.line, por fecha del pedido) en los 90 días previos al corte, ÷ 90.\n• Cobertura = stock ÷ consumo diario.\nEs el valor de LOG-04 en el Tablero central.`}
            >
              {pesosM(d.valorLento)}
            </Kpi>
            <Kpi
              label="Costo de tenerlo parado"
              exacto={`${pesosExactos(d.costoFinancieroMensual)} / mes`}
              sub={`${pesosM(d.costoFinancieroMensual * 12)} por año`}
              hint={`DE DÓNDE SALE: valor del stock con ${DIAS_LENTA}+ días (capas de valoración de Odoo) × ${TASA_ANUAL}% anual ÷ 12 por mes.\nLa tasa anual es la de la planilla de rentabilidad de Finanzas (sin el recargo de incobrabilidad, que aplica a cuentas a cobrar). Es solo costo financiero: no incluye depósito ni obsolescencia.`}
            >
              {pesosM(d.costoFinancieroMensual)} <span className="text-base font-normal text-slate-400">/ mes</span>
            </Kpi>
            <Kpi
              label="% del stock"
              exacto={d.pctLento === null ? '—' : `${d.pctLento.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} %`}
              sub={`de ${pesosM(d.valorTotal)} de stock total`}
              hint={`DE DÓNDE SALE: stock con ${DIAS_LENTA}+ días ÷ stock total de producto final, ambos a costo con las capas de valoración de Odoo (stock.valuation.layer) al corte. Respeta el filtro de categoría.`}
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
                      return name === 'Con 90+ días'
                        ? [`${pesosM(Number(v) * 1e6)} (${pctTxt(p.pctLento)}) · costo financiero ${pesosM(p.costoFinancieroMensual)}/mes`, String(name)]
                        : [pesosM(Number(v) * 1e6), String(name)];
                    }}
                  />
                  <Bar dataKey="resto" name="Rota bien" stackId="s" fill={t.primary} isAnimationActive={false} />
                  <Bar dataKey="lento" name="Con 90+ días" stackId="s" fill="rgb(var(--status-red))" isAnimationActive={false}>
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
                <p className="text-xs text-slate-400">{productos.length} productos. Los que no se venden en 90 días quedan al final.</p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={soloLentos} onChange={(e) => setSoloLentos(e.target.checked)} />
                Solo con {DIAS_LENTA}+ días
              </label>
            </div>
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    <th className={th} title="Producto final con stock valorizado al corte.">Producto</th>
                    <th className={th} title="Categoría de producto en Odoo.">Categoría</th>
                    <th className={thR} title="Unidades en stock al corte (suma de las capas de valoración de Odoo).">Stock</th>
                    <th className={thR} title="Valor a costo del stock: suma de las capas de valoración de Odoo.">Valor a costo</th>
                    <th className={thR} title="Unidades vendidas en pedidos de venta confirmados (por fecha del pedido) en los 90 días previos al corte. De acá sale el Estado.">Vendido 90 d</th>
                    <th className={thR} title="Vendido en 90 días ÷ 90.">Consumo / día</th>
                    <th className={thR} title="Días que alcanza el stock al ritmo de consumo actual = stock ÷ consumo diario.">Rotación (días)</th>
                    <th className={th} title={`Rota bien: menos de ${DIAS_LENTA} días. ${DIAS_LENTA}+ días: cobertura de ${DIAS_LENTA} días o más. Sin ventas: no se vendió en 90 días.`}>Estado</th>
                    <th className={thR} title={`Valor a costo × ${TASA_ANUAL}% ÷ 12, solo para lo que tiene ${DIAS_LENTA}+ días o está sin ventas.`}>Costo fin. / mes</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {productos.map((p) => (
                    <tr key={p.id} className="border-t border-slate-800">
                      <td className={td}>{p.nombre}</td>
                      <td className={td}>{p.categoria}</td>
                      <td className={tdR}>{n0.format(p.stock)}</td>
                      <td className={tdR}>{pesos(p.valor)}</td>
                      <td className={tdR}>{n0.format(p.ventas90)}</td>
                      <td className={tdR}>{n1.format(p.consumoDiario)}</td>
                      <td className={tdR}>{p.coberturaDias === null ? '—' : n0.format(p.coberturaDias)}</td>
                      <td className={td} style={{ color: colorEstado(p.estado) }}>{textoEstado(p.estado)}</td>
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
