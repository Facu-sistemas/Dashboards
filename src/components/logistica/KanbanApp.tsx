import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { EstadoKanban, KanbanData, KanbanOp, KanbanProducto, TipoDiferencia } from '@/lib/odoo/kanban';

/** Mismos colores que la medida "Color Kanban (Cap)" del Power BI. */
const COLOR_ESTADO: Record<EstadoKanban, string> = { Rojo: '#FF0000', Amarillo: '#FFD700', Verde: '#32CD32', Lila: '#800080' };
const TEXTO_ESTADO: Record<EstadoKanban, string> = {
  Rojo: 'Fabricar ya: el pronóstico está en el stock de seguridad o por debajo',
  Amarillo: 'Pedir: el pronóstico llegó al punto de pedido',
  Verde: 'En rango: entre el punto de pedido y el nivel máximo',
  Lila: 'Sobrestock: por encima del nivel máximo',
};
const TITULO_DIF: Record<TipoDiferencia, string> = {
  'hoja-kanban-odoo-mto': 'La hoja dice Kanban, pero Odoo tiene MTO tildado',
  'odoo-sin-mto-hoja-no-kanban': 'Odoo sin MTO, pero la hoja dice que no es Kanban',
  'odoo-sin-mto-fuera-de-hoja': 'Odoo sin MTO, pero no está en la hoja',
  'hoja-kanban-no-existe-en-odoo': 'La hoja dice Kanban, pero no se encuentra en Odoo',
  'nombre-distinto': 'Nombre escrito distinto en la hoja y en Odoo',
  'color-distinto': 'Color de block distinto entre la hoja y la lista de materiales',
};
const ORDEN_DIF: TipoDiferencia[] = ['hoja-kanban-odoo-mto', 'odoo-sin-mto-hoja-no-kanban', 'odoo-sin-mto-fuera-de-hoja', 'hoja-kanban-no-existe-en-odoo', 'nombre-distinto', 'color-distinto'];
const ESTADO_OP: Record<string, string> = { draft: 'Borrador', confirmed: 'Confirmado', progress: 'En progreso', to_close: 'Para cerrar' };

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const fmtFecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'Sin planificar');

const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';

function Kpi({ label, valor, hint, color }: { label: string; valor: string; hint: string; color?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={hint}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-100" style={color ? { color } : undefined}>
        {valor}
      </p>
    </div>
  );
}

function TablaOps({ titulo, hint, ops, vacio }: { titulo: string; hint: string; ops: KanbanOp[]; vacio: string }) {
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="mb-1 text-sm font-medium text-slate-200" title={hint}>
        {titulo} <span className="font-normal text-slate-500">({n0.format(ops.length)})</span>
      </h3>
      <p className="mb-3 text-xs text-slate-500">{hint}</p>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
            <tr className="border-b border-slate-800">
              <th className={th}>Referencia</th>
              <th className={th}>Producto</th>
              <th className={thR} title="Unidades a producir de la orden de fabricación.">
                Cantidad
              </th>
              <th className={th} title="Fecha planificada de la orden. En blanco = sin planificar (en Odoo figura con fecha 2100).">
                Fecha planificada
              </th>
              <th className={th}>Estado</th>
            </tr>
          </thead>
          <tbody>
            {ops.map((o) => (
              <tr key={o.id} className="border-b border-slate-800/60 text-slate-300">
                <td className={`${td} whitespace-nowrap`}>{o.referencia}</td>
                <td className={td}>{o.producto}</td>
                <td className={tdR}>{n0.format(o.cantidad)}</td>
                <td className={`${td} whitespace-nowrap`}>{fmtFecha(o.fechaPlanificada)}</td>
                <td className={`${td} whitespace-nowrap`}>{ESTADO_OP[o.estado] ?? o.estado}</td>
              </tr>
            ))}
            {ops.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-500">
                  {vacio}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Inner() {
  const t = useChartTheme();
  const q = useApiQuery<KanbanData>(['logistica-kanban'], '/api/logistica-kanban');
  const [sel, setSel] = useState<string[]>([]); // vacío = todos los colores
  const d = q.data;

  const productos = useMemo<KanbanProducto[]>(() => (d ? d.productos.filter((p) => sel.length === 0 || sel.includes(p.color)) : []), [d, sel]);
  const nombresVisibles = useMemo(() => new Set(productos.map((p) => p.nombre)), [productos]);
  const opsKanban = useMemo(() => (d ? d.opsKanban.filter((o) => sel.length === 0 || nombresVisibles.has(o.producto)) : []), [d, sel, nombresVisibles]);

  const cuenta = (e: EstadoKanban) => productos.filter((p) => p.estado === e).length;
  const alt = Math.max(360, 300 + 0 * productos.length);

  const toggle = (c: string) => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-2 text-sm"
          title="Color del block de poliéter con el que se hace la espuma. Sale de la columna ColorBlock de la hoja ConfigKanban (si falta, de la placa de la lista de materiales). Sin ninguno marcado se ven todos."
        >
          <button
            type="button"
            onClick={() => setSel([])}
            className={`rounded-lg border px-4 py-2 font-semibold ${sel.length === 0 ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`}
          >
            TODOS
          </button>
          {(d?.colores ?? []).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => toggle(c)}
              className={`rounded-lg border px-4 py-2 font-semibold ${sel.includes(c) ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}
            >
              {c}
            </button>
          ))}
        </div>
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>

      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo consultar Odoo ({(q.error as Error).message}).</p>}
      {q.isLoading && <p className="text-sm text-slate-400">Calculando el Kanban desde Odoo… (la primera vez baja por las listas de materiales y tarda unos segundos)</p>}

      {d && (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Kpi label="Productos Kanban" valor={n0.format(productos.length)} hint={`Productos que la hoja ConfigKanban marca como Kanban y existen en Odoo, con el filtro de color aplicado. La hoja marca ${n0.format(d.kanbanEnHoja)}; según Odoo (sin MTO) serían ${n0.format(d.kanbanSegunOdoo)}. Ver la comparación al final.`} />
            <Kpi label="Rojo" valor={n0.format(cuenta('Rojo'))} color={COLOR_ESTADO.Rojo} hint={TEXTO_ESTADO.Rojo} />
            <Kpi label="Amarillo" valor={n0.format(cuenta('Amarillo'))} color={COLOR_ESTADO.Amarillo} hint={TEXTO_ESTADO.Amarillo} />
            <Kpi label="Verde" valor={n0.format(cuenta('Verde'))} color={COLOR_ESTADO.Verde} hint={TEXTO_ESTADO.Verde} />
            <Kpi label="Lila" valor={n0.format(cuenta('Lila'))} color={COLOR_ESTADO.Lila} hint={TEXTO_ESTADO.Lila} />
            <Kpi
              label="Factor de capacidad"
              valor={d.factorCapacidad.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}
              hint={`Escala los niveles para que todo el Kanban entre en ${n0.format(d.capacidadKanban)} lugares (80 % de 1.600 del depósito): ${n0.format(d.capacidadKanban)} ÷ nivel máximo de todo el Kanban junto (${n1.format(d.nivelMaximoTotal)}). No cambia con el filtro de color.`}
            />
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Pronóstico real vs. nivel máximo</h3>
            <p className="mb-3 text-xs text-slate-500">
              Barra = stock a mano + producción planificada − pendiente de entrega. Línea punteada = nivel máximo (ajustado por capacidad). Pasá el mouse por una barra
              para ver de dónde sale cada número.
            </p>
            <div style={{ height: alt + 140 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={productos} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid stroke={t.grid} vertical={false} />
                  <XAxis dataKey="nombre" interval={0} angle={-45} textAnchor="end" height={150} tick={{ fill: t.axisSecondary, fontSize: 10 }} tickFormatter={(v: string) => (v.length > 26 ? `${v.slice(0, 25)}…` : v)} />
                  <YAxis tick={{ fill: t.axisSecondary, fontSize: 11 }} label={{ value: 'Pronóstico real', angle: -90, position: 'insideLeft', fill: t.axisSecondary, fontSize: 11 }} />
                  <ReferenceLine y={0} stroke={t.axis} />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                    content={({ active, payload }) => {
                      const p = active ? (payload?.[0]?.payload as KanbanProducto | undefined) : undefined;
                      if (!p) return null;
                      return (
                        <div className="rounded border px-3 py-2 text-xs" style={{ background: t.tooltipBg, borderColor: t.tooltipBorder, color: t.tooltipText }}>
                          <p className="mb-1 font-semibold">{p.nombre}</p>
                          <p>
                            Color de block: <b>{p.color}</b> <span className="opacity-70">({p.origenColor}{p.placa ? ` · ${p.placa}` : ''})</span>
                          </p>
                          <p className="mt-1">
                            Stock {n0.format(p.stock)} + planificado {n0.format(p.planificada)} − pendiente de entrega {n0.format(p.saliente)} = <b>{n0.format(p.pronostico)}</b>
                          </p>
                          <p>
                            Demanda: {n1.format(p.demandaDiaria)}/día · lead time {n1.format(p.leadTotal)} d (producción {p.leadProduccion === null ? '—' : n1.format(p.leadProduccion)} + logístico{' '}
                            {p.leadLogistico === null ? '—' : n1.format(p.leadLogistico)})
                          </p>
                          <p>
                            Seguridad {n0.format(p.stockSeguridad)} · punto de pedido {n0.format(p.puntoPedido)} · máximo {n0.format(p.nivelMaximo)}
                          </p>
                          <p className="mt-1 font-semibold" style={{ color: p.estado === 'Rojo' ? '#ff6b6b' : COLOR_ESTADO[p.estado] }}>
                            {p.estado}: {TEXTO_ESTADO[p.estado]}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Legend verticalAlign="top" align="left" wrapperStyle={{ fontSize: 12, color: t.axisSecondary }} />
                  <Bar dataKey="pronostico" name="Pronóstico real" radius={[2, 2, 0, 0]}>
                    {productos.map((p) => (
                      <Cell key={p.id} fill={COLOR_ESTADO[p.estado]} />
                    ))}
                    <LabelList dataKey="pronostico" position="top" fill={t.tooltipText} fontSize={11} formatter={(v: number) => n0.format(v)} />
                  </Bar>
                  <Line dataKey="nivelMaximo" name="Nivel máximo (Cap)" type="stepAfter" stroke="#32CD32" strokeWidth={2} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Detalle por producto</h3>
            <p className="mb-3 text-xs text-slate-500">Los números que están detrás de cada barra. Los niveles ya están multiplicados por el factor de capacidad.</p>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className={th}>Producto</th>
                    <th className={th} title="Color del block de poliéter, de la columna ColorBlock de la hoja ConfigKanban. Pasá el mouse por el color de cada fila para ver la placa de la lista de materiales.">Color</th>
                    <th className={thR} title="Cantidad a mano en Odoo (qty_available).">Stock</th>
                    <th className={thR} title="Cantidad en órdenes de fabricación con fecha planificada, no canceladas ni terminadas.">Planificado</th>
                    <th className={thR} title="Cantidad saliente: pedidos confirmados todavía no entregados (outgoing_qty de Odoo).">Pend. entrega</th>
                    <th className={thR} title="Stock + planificado − pendiente de entrega.">Pronóstico</th>
                    <th className={thR} title="Unidades entregadas a clientes en los últimos 90 días.">Demanda 90 d</th>
                    <th className={thR} title="Demanda 90 d ÷ 90.">Por día</th>
                    <th className={thR} title="Días promedio de la fecha planificada al fin de las órdenes terminadas (últimos 365 días) + días promedio del pedido a la entrega.">Lead time (d)</th>
                    <th className={thR} title="1,65 × desvío de la demanda diaria × √lead time, por el factor de capacidad.">Seguridad</th>
                    <th className={thR} title="Demanda diaria × lead time + seguridad, por el factor de capacidad.">P. de pedido</th>
                    <th className={thR} title="Punto de pedido + demanda diaria × lead time, por el factor de capacidad.">Máximo</th>
                    <th className={th}>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((p) => (
                    <tr key={p.id} className="border-b border-slate-800/60 text-slate-300">
                      <td className={td}>{p.nombre}</td>
                      <td className={`${td} whitespace-nowrap`} title={`Origen del color: ${p.origenColor}. Lista de materiales de Odoo: ${p.colorLista ?? 'sin placa'}${p.placa ? ` (${p.placa})` : ''}`}>
                        {p.color}
                      </td>
                      <td className={tdR}>{n0.format(p.stock)}</td>
                      <td className={tdR}>{n0.format(p.planificada)}</td>
                      <td className={tdR}>{n0.format(p.saliente)}</td>
                      <td className={`${tdR} font-semibold`}>{n0.format(p.pronostico)}</td>
                      <td className={tdR}>{n0.format(p.demanda90)}</td>
                      <td className={tdR}>{n1.format(p.demandaDiaria)}</td>
                      <td className={tdR}>{n1.format(p.leadTotal)}</td>
                      <td className={tdR}>{n0.format(p.stockSeguridad)}</td>
                      <td className={tdR}>{n0.format(p.puntoPedido)}</td>
                      <td className={tdR}>{n0.format(p.nivelMaximo)}</td>
                      <td className={`${td} whitespace-nowrap`} title={TEXTO_ESTADO[p.estado]}>
                        <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: COLOR_ESTADO[p.estado] }} />
                        {p.estado}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <TablaOps
              titulo="OP pendientes de producir KANBAN"
              hint="Órdenes de fabricación de productos Kanban que todavía no terminaron (con y sin fecha planificada)."
              ops={opsKanban}
              vacio="No hay órdenes pendientes."
            />
            <TablaOps
              titulo="OP pendientes de producir NO KANBAN"
              hint="Órdenes de colchones que no son Kanban y siguen sin planificar (en Odoo con fecha 2100). El filtro de color no las afecta."
              ops={d.opsNoKanban}
              vacio="No hay órdenes sin planificar."
            />
          </div>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Comparación: hoja ConfigKanban vs. Odoo</h3>
            <p className="mb-3 text-xs text-slate-500">
              La hoja marca {n0.format(d.kanbanEnHoja)} productos como Kanban; con el criterio de Odoo (colchones activos y vendibles sin la ruta MTO) serían {n0.format(d.kanbanSegunOdoo)}.
              {d.comparacion.length === 0 ? ' Coinciden todos.' : ' Para que coincidan hay que corregir uno de los dos lados en cada caso de abajo; el tablero usa la hoja.'}
            </p>
            {ORDEN_DIF.map((tipo) => {
              const filas = d.comparacion.filter((x) => x.tipo === tipo);
              if (!filas.length) return null;
              return (
                <div key={tipo} className="mb-4 last:mb-0">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    {TITULO_DIF[tipo]} <span className="font-normal normal-case text-slate-500">({filas.length})</span>
                  </p>
                  <table className="w-full text-sm">
                    <tbody>
                      {filas.map((f) => (
                        <tr key={`${tipo}-${f.producto}`} className="border-b border-slate-800/60 text-slate-300">
                          <td className={`${td} w-1/3`}>{f.producto}</td>
                          <td className={`${td} text-slate-400`}>{f.nombreHoja ? `En la hoja: ${f.nombreHoja}. ` : ''}{f.detalle}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}

export default function KanbanApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
