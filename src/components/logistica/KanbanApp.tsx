import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import KanbanCoberturaSection from '@/components/logistica/KanbanCoberturaSection';
import KanbanPropuestaSection from '@/components/logistica/KanbanPropuestaSection';
import type { PropuestaKanbanData } from '@/lib/odoo/logistica-kanban-propuesta';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { EstadoKanban, KanbanData, KanbanOp, KanbanProducto } from '@/lib/odoo/kanban';
import { desvioKanban } from '@/lib/odoo/kanban-desvio';
import { OBJETIVO_PARTICIPACION_KANBAN, participacionKanban, type ProductoStockFisico } from '@/lib/kanban-participacion';
import { CAPACIDAD_FISICA, RESERVA_NO_KANBAN, capacidadKanban, escenario } from '@/lib/odoo/kanban-capacidad';

/** Mismos colores que la medida "Color Kanban (Cap)" del Power BI. */
const COLOR_ESTADO: Record<EstadoKanban, string> = { Rojo: '#FF0000', Amarillo: '#FFD700', Verde: '#32CD32', Lila: '#800080', 'Sin nivel': '#94a3b8' };
const TEXTO_ESTADO: Record<EstadoKanban, string> = {
  Rojo: 'Fabricar ya: el pronóstico está en el stock de seguridad o por debajo',
  Amarillo: 'Pedir: el pronóstico llegó al punto de pedido',
  Verde: 'En rango: entre el punto de pedido y el nivel máximo',
  Lila: 'Sobrestock: por encima del nivel máximo',
  'Sin nivel': 'Sin demanda en los últimos 90 días: no hay nivel que proponer. No se fabrica sobre una señal inventada',
};
const ESTADO_OP: Record<string, string> = { draft: 'Borrador', confirmed: 'Confirmado', progress: 'En progreso', to_close: 'Para cerrar' };

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pesos = (v: number) => `$${n0.format(v)}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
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

function StockFisicoKanban({ corte, setCorte }: { corte: string; setCorte: (v: string) => void }) {
  const url = `/api/logistica-composicion-stock${corte ? `?corte=${corte}` : ''}`;
  const q = useApiQuery<{ corte: string; productos: ProductoStockFisico[] }>(['logistica-composicion-stock', corte || 'hoy'], url);
  const r = useMemo(() => (q.data ? participacionKanban(q.data.productos) : null), [q.data]);
  const fecha = q.data ? q.data.corte.split('-').reverse().join('/') : '';
  const cumple = r?.pct != null && r.pct >= OBJETIVO_PARTICIPACION_KANBAN;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-slate-200" title="Unidades físicas de la macro Colchones (espuma, EPS, resortes y bases) al corte, reconstruidas desde las capas de valoración de Odoo. Solo unidades: no usa dinero ni volumen equivalente.">
          Stock físico Kanban · Colchones (incluye bases)
        </h3>
        <label className="flex items-center gap-2 text-xs text-slate-400">
          Corte
          <input type="date" value={corte} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setCorte(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" />
          {corte && (
            <button type="button" onClick={() => setCorte('')} className="text-sky-400 hover:underline">
              Hoy
            </button>
          )}
        </label>
      </div>
      {q.isLoading && <p className="text-sm text-slate-400">Calculando el stock físico al corte…</p>}
      {q.isError && <p className="text-sm text-red-300">No se pudo consultar Odoo ({(q.error as Error).message}).</p>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Kanban físico" valor={`${n0.format(r.kanban)} un.`} color="rgb(var(--status-green))" hint={`Unidades físicas de colchones Kanban (sin ruta MTO en Odoo) al ${fecha}. ${r.pct != null ? n1.format(r.pct) : '—'} % del total de Colchones. Clasificación de hoy: no hay historial de política.`} />
            <Kpi label="No Kanban físico" valor={`${n0.format(r.noKanban)} un.`} color="rgb(var(--status-red))" hint={`Unidades físicas de colchones con MTO al ${fecha}: ${r.pctNoKanban != null ? n1.format(r.pctNoKanban) : '—'} % del total. La reserva No Kanban prevista es de ${n0.format(RESERVA_NO_KANBAN)} un.`} />
            <Kpi
              label="Participación Kanban"
              valor={r.pct != null ? `${n1.format(r.pct)} %` : 'Sin datos'}
              color={r.pct == null ? undefined : cumple ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))'}
              hint={`${n0.format(r.kanban)} Kanban / ${n0.format(r.total)} unidades físicas de Colchones al ${fecha}. Objetivo inicial ≥ ${OBJETIVO_PARTICIPACION_KANBAN} %, configurable. Resultado compartido con Planificación y Producción, no solo de Logística.`}
            />
            <Kpi label="Objetivo" valor={`≥ ${OBJETIVO_PARTICIPACION_KANBAN} %`} hint="Objetivo inicial de participación física Kanban. No confundir con la cobertura elegible de demanda (~80 %)." />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Corte {fecha} · {n0.format(r.kanban)} Kanban / {n0.format(r.total)} unidades de Colchones. Este mix es responsabilidad compartida.
          </p>
        </>
      )}
    </section>
  );
}

function Inner() {
  const t = useChartTheme();
  const q = useApiQuery<KanbanData>(['logistica-kanban'], '/api/logistica-kanban');
  const [corte, setCorte] = useState('');
  const prop = useApiQuery<PropuestaKanbanData>(['logistica-kanban-propuesta'], '/api/logistica-kanban-propuesta?v=2');
  const [sel, setSel] = useState<string[]>([]); // vacío = todos los colores
  const d = q.data;

  const productos = useMemo<KanbanProducto[]>(() => (d ? d.productos.filter((p) => sel.length === 0 || sel.includes(p.color)) : []), [d, sel]);
  const nombresVisibles = useMemo(() => new Set(productos.map((p) => p.nombre)), [productos]);
  const opsKanban = useMemo(() => (d ? d.opsKanban.filter((o) => sel.length === 0 || nombresVisibles.has(o.producto)) : []), [d, sel, nombresVisibles]);

  const sinNivel = useMemo(() => productos.filter((p) => p.estado === 'Sin nivel'), [productos]);
  // Un producto sin demanda no tiene nivel: no entra al desvío (su stock no se toma como sobrestock contra un máximo inventado).
  const desvio = useMemo(() => desvioKanban(productos.filter((p) => p.estado !== 'Sin nivel')), [productos]);
  // Capacidad: toda la macro Colchones (espuma, EPS, resortes y bases): las bases cuentan dentro de las 1.800 plazas Kanban. No cambia con el filtro de color.
  const [fisicaAlt, setFisicaAlt] = useState<string>('');
  const colchones = useMemo(() => (d ? d.productos : []), [d]);
  const capActual = useMemo(() => capacidadKanban(colchones, escenario(CAPACIDAD_FISICA).cupo), [colchones]);
  const altNum = Number(fisicaAlt.replace(',', '.'));
  const esc = useMemo(() => escenario(altNum), [altNum]);
  const capAlt = useMemo(() => (altNum > 0 ? capacidadKanban(colchones, esc.cupo) : null), [colchones, altNum, esc]);
  const cuenta = (e: EstadoKanban) => productos.filter((p) => p.estado === e).length;
  const alt = Math.max(360, 300 + 0 * productos.length);

  const toggle = (c: string) => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));

  return (
    <div className="flex flex-col gap-6">
      <StockFisicoKanban corte={corte} setCorte={setCorte} />
      <KanbanCoberturaSection corte={corte} />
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
          <p className="rounded border border-amber-700/50 bg-amber-950/30 p-3 text-xs text-amber-200">
            Niveles propuestos, pendientes de aprobación de Planificación: percentil 95 de la demanda pedida de 90 días, con reposición L supuesta (Comfort 1 día, Select 2, otros 3) y las bases dentro del cupo de {n0.format(CAPACIDAD_FISICA - RESERVA_NO_KANBAN)}. No son una orden de fabricar. Los parámetros están en el archivo kanban-parametros.json.
          </p>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-7">
            <Kpi label="Productos Kanban" valor={n0.format(productos.length)} hint={`Colchones, bases y resortes activos y vendibles de Odoo SIN la ruta MTO, con el filtro de color aplicado. La hoja ConfigKanban marca ${n0.format(d.kanbanEnHoja)} (solo de apoyo).`} />
            <Kpi label="Rojo" valor={n0.format(cuenta('Rojo'))} color={COLOR_ESTADO.Rojo} hint={TEXTO_ESTADO.Rojo} />
            <Kpi label="Amarillo" valor={n0.format(cuenta('Amarillo'))} color={COLOR_ESTADO.Amarillo} hint={TEXTO_ESTADO.Amarillo} />
            <Kpi label="Verde" valor={n0.format(cuenta('Verde'))} color={COLOR_ESTADO.Verde} hint={TEXTO_ESTADO.Verde} />
            <Kpi label="Lila" valor={n0.format(cuenta('Lila'))} color={COLOR_ESTADO.Lila} hint={TEXTO_ESTADO.Lila} />
            <Kpi label="Sin nivel" valor={n0.format(cuenta('Sin nivel'))} color={COLOR_ESTADO['Sin nivel']} hint={`${TEXTO_ESTADO['Sin nivel']}. Rojo + amarillo + verde + lila + sin nivel = ${n0.format(productos.length)} productos del filtro.`} />
            <Kpi
              label="Uso del cupo Kanban"
              valor={`${n0.format(capActual.usoPct)} %`}
              color={capActual.entra ? undefined : COLOR_ESTADO.Rojo}
              hint={`Suma de niveles máximos propuestos de espuma, EPS, resortes y bases (${n0.format(capActual.sumaMaximos)}) ÷ cupo Kanban (${n0.format(capActual.cupo)} = ${n0.format(CAPACIDAD_FISICA)} físicas − ${n0.format(RESERVA_NO_KANBAN)} de reserva No Kanban). Niveles reales, sin factor de escala. No cambia con el filtro de color.`}
            />
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Capacidad del Kanban</h3>
            <p className="mb-3 text-xs text-slate-500">
              Física {n0.format(CAPACIDAD_FISICA)} colchones = cupo Kanban {n0.format(capActual.cupo)} + reserva No Kanban / exclusivos {n0.format(RESERVA_NO_KANBAN)} (la reserva no cuenta como stock objetivo). Se suman los niveles máximos propuestos de espuma, EPS, resortes y bases (las bases ocupan plazas como cualquier otro Kanban);
              no se aplica ningún factor de escala: si no entra, se ve la brecha y quién ocupa más lugar. No es obligatorio ocupar todas las plazas.
            </p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Suma de máximos" valor={n0.format(capActual.sumaMaximos)} hint="Suma del nivel máximo propuesto de cada producto Kanban, bases incluidas: máximo de PP y del percentil 95 de la demanda acumulada en L + 1 días. Sin escalar y todavía no aprobado." />
              <Kpi label="Cupo Kanban" valor={n0.format(capActual.cupo)} hint="Capacidad física menos la reserva No Kanban. Es el límite operativo vigente." />
              <Kpi
                label={capActual.entra ? 'Margen' : 'Brecha'}
                valor={n0.format(Math.abs(capActual.brecha))}
                color={capActual.entra ? COLOR_ESTADO.Verde : COLOR_ESTADO.Rojo}
                hint={capActual.entra ? 'Lugares libres del cupo con los máximos actuales.' : 'Lugares que faltan para cubrir los máximos calculados. Alternativas: acortar el lead time real, bajar la cobertura de productos de baja rotación o pasarlos a No Kanban; el escalado uniforme esconde el problema.'}
              />
              <Kpi label="Uso" valor={`${n0.format(capActual.usoPct)} %`} color={capActual.entra ? undefined : COLOR_ESTADO.Rojo} hint="Suma de máximos ÷ cupo Kanban." />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-slate-300">
              <label className="flex items-center gap-2">
                Escenario Nave 3 (capacidad física total)
                <input
                  type="number"
                  min={0}
                  value={fisicaAlt}
                  onChange={(e) => setFisicaAlt(e.target.value)}
                  placeholder="p. ej. 3000"
                  className="w-28 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                />
              </label>
              {capAlt ? (
                <span title="Solo informativo: no cambia el límite operativo hasta autorizar y validar físicamente.">
                  Cupo {n0.format(esc.cupo)} (reserva {n0.format(esc.reserva)}) · uso {n0.format(capAlt.usoPct)} % ·{' '}
                  {capAlt.entra ? `sobran ${n0.format(-capAlt.brecha)}` : `faltan ${n0.format(capAlt.brecha)}`}
                </span>
              ) : (
                <span className="text-xs text-slate-500">Cargá la capacidad prevista para ver el escenario. No cambia el límite operativo.</span>
              )}
            </div>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-slate-300">Quién ocupa más lugar ({n0.format(capActual.filas.length)} productos)</summary>
              <div className="mt-2 max-h-80 overflow-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-400">
                      <th className="px-2 py-1">Producto</th>
                      <th className="px-2 py-1 text-right" title="Nivel máximo real del producto.">Máximo</th>
                      <th className="px-2 py-1 text-right" title="Parte de la suma de máximos.">%</th>
                      <th className="px-2 py-1 text-right" title="Lugares acumulados de mayor a menor. Cuando pasa el cupo, de ahí para abajo no entra con esta cobertura.">Acumulado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capActual.filas.map((f) => (
                      <tr key={f.id} className={`border-t border-slate-800 ${f.acumulado > capActual.cupo ? 'text-red-300' : 'text-slate-200'}`}>
                        <td className="px-2 py-1">{f.nombre}</td>
                        <td className="px-2 py-1 text-right">{n0.format(f.nivelMaximo)}</td>
                        <td className="px-2 py-1 text-right">{n1.format(f.pct)}</td>
                        <td className="px-2 py-1 text-right">{n0.format(f.acumulado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Pronóstico real vs. nivel máximo</h3>
            <p className="mb-3 text-xs text-slate-500">
              Barra = stock a mano + OP factible (con fecha dentro del horizonte de reposición) + OP vencidas (fecha ya pasada, sin terminar) − pendiente de entrega. Línea punteada = nivel máximo propuesto. Pasá el mouse por una barra
              para ver de dónde sale cada número.
            </p>
            <div style={{ height: alt + 180 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={productos} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid stroke={t.grid} vertical={false} />
                  <XAxis dataKey="nombre" interval={0} angle={-45} textAnchor="end" height={190} tick={{ fill: t.axisSecondary, fontSize: 10 }} />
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
                            Stock {n0.format(p.stock)} + OP factible {n0.format(p.opFactible)} + OP vencidas {n0.format(p.planificadaAtrasada)} − pendiente de entrega {n0.format(p.saliente)} = <b>{n0.format(p.pronostico)}</b>
                          </p>
                          <p>
                            Demanda pedida: {n2.format(p.demandaDiaria)}/día · reposición L = {n0.format(p.leadTotal)} d <span className="opacity-70">({p.leadOrigen})</span>
                          </p>
                          <p>
                            Sin planificar {n0.format(p.opSinPlanificar)} (no suma)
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
                  <Line dataKey="nivelMaximo" name="Nivel máximo" type="stepAfter" stroke="#32CD32" strokeWidth={2} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Desvío económico del Kanban</h3>
            <p className="mb-3 text-xs text-slate-500">
              Mide el equilibrio del inventario y la planificación, no solo a Logística. Sobrestock = unidades sobre el máximo × costo; faltante = unidades bajo el punto de pedido × costo. Se suman los dos,
              sin compensar entre productos: entre el punto de pedido y el máximo el desvío es cero. El faltante a costo no es venta perdida. Los niveles son los reales (sin factor de capacidad).
              Se respeta el filtro de color.
            </p>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Desvío total · stock físico" valor={pesosM(desvio.fisica.total)} color={desvio.fisica.total > 0 ? COLOR_ESTADO.Rojo : undefined} hint={`Foto del stock a mano: sobrestock ${pesos(desvio.fisica.sobre)} + faltante ${pesos(desvio.fisica.falta)}. Es capital y espacio realmente ocupados, y faltante frente al rango. Objetivo: acercarse a cero.`} />
              <Kpi label="Sobrestock físico" valor={pesosM(desvio.fisica.sobre)} hint={`${n0.format(desvio.fisica.sobreU)} unidades por encima del nivel máximo, a costo unitario.`} />
              <Kpi label="Faltante físico" valor={pesosM(desvio.fisica.falta)} hint={`${n0.format(desvio.fisica.faltaU)} unidades por debajo del punto de pedido, a costo unitario. No equivale a venta perdida.`} />
              <Kpi label="Desvío total · proyectado" valor={pesosM(desvio.proyectada.total)} hint={`Con la posición (stock + producción planificada − pendiente de entrega): exceso ${pesos(desvio.proyectada.sobre)} + falta ${pesos(desvio.proyectada.falta)}. Es lo anticipado por órdenes y demanda, no dinero ya invertido. Las OP con fecha vencida figuran en la tabla.`} />
            </div>
            {sinNivel.length > 0 && (
              <p className="mb-3 text-xs text-status-yellow">
                {n0.format(sinNivel.length)} producto(s) sin demanda en 90 días no tienen nivel propuesto y quedan fuera del desvío ({n0.format(sinNivel.reduce((a, p) => a + Math.max(0, p.stock), 0))} u. físicas): es una excepción para revisar, no sobrestock calculado.
              </p>
            )}
            {(desvio.sinCosto.productos > 0 || desvio.aproximados > 0) && (
              <p className="mb-3 text-xs text-status-yellow">
                {desvio.sinCosto.productos > 0 && <>{n0.format(desvio.sinCosto.productos)} producto(s) con desvío no tienen costo en Odoo y no entran en los pesos ({n0.format(desvio.sinCosto.unidades)} u. físicas). </>}
                {desvio.aproximados > 0 && <>{n0.format(desvio.aproximados)} producto(s) usan el costo estándar de la ficha (aproximado) porque no tienen capas de valoración con stock. </>}
              </p>
            )}
            <p className="mb-3 text-xs text-slate-500">El costo es el actual (promedio de las capas de valoración con stock), no el de una fecha pasada: la evolución diaria y el cierre mensual todavía no están.</p>
            <div className="max-h-[26rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className={th}>Producto</th>
                    <th className={thR} title="Costo unitario: promedio de las capas de valoración con stock. (≈) = costo estándar de la ficha.">Costo unit.</th>
                    <th className={thR}>Stock</th>
                    <th className={thR} title="Stock + planificado − pendiente de entrega.">Posición</th>
                    <th className={thR}>P. de pedido</th>
                    <th className={thR}>Máximo</th>
                    <th className={thR} title="MAX(0, stock − máximo) × costo unitario">Sobrestock $</th>
                    <th className={thR} title="MAX(0, punto de pedido − stock) × costo unitario">Faltante $</th>
                    <th className={thR} title="Sobrestock + faltante con el stock a mano.">Desvío físico</th>
                    <th className={thR} title="Lo mismo con la posición proyectada (incluye producción planificada y pendiente de entrega).">Desvío proyectado</th>
                    <th className={thR} title="Unidades de OP planificadas con fecha ya vencida, sin terminar. Suman a la posición proyectada, aunque su fecha no es confiable.">OP atrasadas</th>
                  </tr>
                </thead>
                <tbody>
                  {desvio.productos.filter((f) => f.fisica.sobreU + f.fisica.faltaU + f.proyectada.sobreU + f.proyectada.faltaU > 0).map((f) => (
                    <tr key={f.id} className="border-b border-slate-800/60 text-slate-300">
                      <td className={td}>{f.nombre}</td>
                      <td className={tdR}>{f.costoUnitario === null ? <span className="text-status-red">sin dato</span> : `${pesos(f.costoUnitario)}${f.costoOrigen === 'capas de valoración' ? '' : ' ≈'}`}</td>
                      <td className={tdR}>{n0.format(f.stock)}</td>
                      <td className={tdR}>{n0.format(f.posicion)}</td>
                      <td className={tdR}>{n0.format(f.puntoPedido)}</td>
                      <td className={tdR}>{n0.format(f.nivelMaximo)}</td>
                      <td className={tdR}>{f.fisica.sobreU > 0 ? pesos(f.fisica.sobre) : '—'}</td>
                      <td className={tdR}>{f.fisica.faltaU > 0 ? pesos(f.fisica.falta) : '—'}</td>
                      <td className={`${tdR} font-semibold`}>{f.fisica.total > 0 ? pesos(f.fisica.total) : '—'}</td>
                      <td className={tdR}>{f.proyectada.total > 0 ? pesos(f.proyectada.total) : '—'}</td>
                      <td className={tdR}>{f.planificadaAtrasada > 0 ? n0.format(f.planificadaAtrasada) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-700 font-semibold text-slate-100">
                    <td className={td} colSpan={6}>Total (productos filtrados)</td>
                    <td className={tdR}>{pesos(desvio.fisica.sobre)}</td>
                    <td className={tdR}>{pesos(desvio.fisica.falta)}</td>
                    <td className={tdR}>{pesos(desvio.fisica.total)}</td>
                    <td className={tdR}>{pesos(desvio.proyectada.total)}</td>
                    <td className={tdR} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <KanbanPropuestaSection d={prop.data} cargando={prop.isLoading} error={prop.isError ? (prop.error as Error).message : null} />

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">Detalle por producto</h3>
            <p className="mb-3 text-xs text-slate-500">Los números que están detrás de cada barra. Los niveles son PROPUESTOS (percentil 95 de la demanda pedida, L supuesto) y esperan la aprobación de Planificación; no se escalan por capacidad.</p>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className={th}>Producto</th>
                    <th className={th} title="Color del block de poliéter, de la columna ColorBlock de la hoja ConfigKanban. Pasá el mouse por el color de cada fila para ver la placa de la lista de materiales.">Color</th>
                    <th className={thR} title="Cantidad a mano en Odoo (qty_available).">Stock</th>
                    <th className={thR} title="Cantidad en órdenes de fabricación con fecha planificada, no canceladas ni terminadas (incluye las vencidas y las posteriores al horizonte de reposición). No es lo que suma al pronóstico.">Planificado</th>
                    <th className={thR} title="OP con fecha entre hoy y hoy + L (horizonte de reposición). Suma al pronóstico. No cuenta la vencida (va en su columna), la sin planificar (2100), la cancelada ni la terminada.">OP factible</th>
                    <th className={thR} title="OP con fecha planificada ya pasada que todavía no se terminaron ni cancelaron. Suman al pronóstico: se siguen fabricando.">OP vencidas</th>
                    <th className={thR} title="OP pendientes sin planificar (fecha 2100). Se muestran aparte y no suman.">OP sin planificar</th>
                    <th className={thR} title="Cantidad saliente: pedidos confirmados todavía no entregados (outgoing_qty de Odoo).">Pend. entrega</th>
                    <th className={thR} title="Stock + OP factible + OP vencidas − pendiente de entrega.">Pronóstico</th>
                    <th className={thR} title="Unidades pedidas en pedidos confirmados en los últimos 90 días corridos (incluido hoy). Es lo pedido, no lo despachado.">Demanda 90 d</th>
                    <th className={thR} title="Demanda 90 d ÷ 90.">Por día</th>
                    <th className={thR} title="L: días de reposición real, de la orden autorizada al ingreso apto a existencia. Hoy es un SUPUESTO de piloto (Comfort 1, Select 2, otros 3) hasta que Planificación lo valide: no es pedido a entrega ni fecha planificada a fin de OP.">L reposición (d)</th>
                    <th className={thR} title="Propuesto: max(0, punto de pedido − demanda media × L), acotado al punto de pedido.">Seguridad</th>
                    <th className={thR} title="Propuesto: percentil 95 de la demanda acumulada en ventanas de L días de los últimos 90 (incluye días sin pedidos).">P. de pedido</th>
                    <th className={thR} title="Propuesto: el mayor entre el punto de pedido y el percentil 95 de la demanda acumulada en ventanas de L + 1 días.">Máximo</th>
                    <th className={th}>Estado</th>
                    <th className={thR} title="Cantidad para llevar la posición al máximo propuesto, solo en rojo o amarillo. Es una sugerencia, no una orden. En sin nivel y en exclusivos de cliente no se sugiere fabricar (se explica en el hover).">Sugerido a fabricar</th>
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
                      <td className={tdR}>{n0.format(p.opFactible)}</td>
                      <td className={tdR}>{p.planificadaAtrasada > 0 ? n0.format(p.planificadaAtrasada) : '—'}</td>
                      <td className={tdR}>{p.opSinPlanificar > 0 ? n0.format(p.opSinPlanificar) : '—'}</td>
                      <td className={tdR}>{n0.format(p.saliente)}</td>
                      <td className={`${tdR} font-semibold`}>{n0.format(p.pronostico)}</td>
                      <td className={tdR}>{n0.format(p.demanda90)}</td>
                      <td className={tdR}>{n1.format(p.demandaDiaria)}</td>
                      <td className={tdR}>{n0.format(p.leadTotal)}</td>
                      <td className={tdR}>{n0.format(p.stockSeguridad)}</td>
                      <td className={tdR}>{n0.format(p.puntoPedido)}</td>
                      <td className={tdR}>{n0.format(p.nivelMaximo)}</td>
                      <td className={`${td} whitespace-nowrap`} title={TEXTO_ESTADO[p.estado]}>
                        <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: COLOR_ESTADO[p.estado] }} />
                        {p.estado}
                      </td>
                      <td className={`${tdR} font-semibold`} title={prop.data?.sugeridos[p.id]?.restriccion ?? undefined}>
                        {prop.data?.sugeridos[p.id] ? (prop.data.sugeridos[p.id]!.cantidad > 0 ? n0.format(prop.data.sugeridos[p.id]!.cantidad) : prop.data.sugeridos[p.id]!.restriccion ? 'Revisar' : '—') : prop.isLoading ? '…' : '—'}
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
