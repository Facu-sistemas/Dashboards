import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import PeriodPicker, { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';

interface PuntoGastos {
  mes: string;
  gastos: number;
  facturacion: number;
  pct: number | null;
  porCuenta: Record<string, number>;
}
interface CostosResp {
  year: number;
  desde: number;
  hasta: number;
  serie: PuntoGastos[];
  periodo: {
    meses: string[];
    gastos: number;
    facturacion: number;
    pct: number | null;
    porCuenta: Record<string, number>;
    porEmpresa: Record<string, Record<string, number>>;
    despacho: { facturacion: number; recupero: number; pctRecupero: number | null };
  };
}
interface CargaCosto {
  id: string;
  fecha: string;
  zona: string;
  patente: string;
  proveedor: string | null;
  km: number;
  tarifa: number;
  costoReal: number;
  fleteClientes: number;
  ajuste: number;
  kmIdeal: number;
  costoIdeal: number;
  indice: number | null;
}
interface CostoM3Resp {
  year: number;
  desde: number;
  hasta: number;
  serie: { mes: string; indice: number | null; costoReal: number; costoIdeal: number; camiones: number }[];
  periodo: {
    camiones: number;
    km: number;
    kmIdeal: number;
    costoReal: number;
    fleteClientes: number;
    ajustes: number;
    costoIdeal: number;
    indice: number | null;
    sinTarifa: string[];
    m3SinRegion: number;
  };
  porCarga: CargaCosto[];
}

const LOG02 = INDICADORES.find((i) => i.id === 'costo-logistico')!;
const LOG03 = INDICADORES.find((i) => i.id === 'costo-m3')!;

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pesos = (v: number) => `$${n0.format(v)}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
const pctTxt = (v: number | null, d = 1) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })} %`);
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const fmtFecha = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;

function etiquetaPeriodo(per: string, year: number, desde: number, hasta: number): string {
  if (per.startsWith('M')) return `${MESES[desde]} ${year}`;
  const rango = desde === hasta ? MESES[desde] : `${MESES[desde]}–${MESES[hasta]}`;
  return per === 'ACU' ? `Acumulado ${year} (${rango})` : `${per} ${year} (${rango})`;
}

const colorEstado = (e: ReturnType<typeof estadoDe>) =>
  e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-600))';

const pesosExactos = (v: number) => `$${v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctExacto = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} %`);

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

function Carga({ cargando, error }: { cargando: boolean; error: Error | null }) {
  if (error) return <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {error.message}</p>;
  if (cargando) return <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />;
  return null;
}

const th = 'px-2 py-2 text-left font-semibold';
const td = 'px-2 py-1.5';

/* ───────────────────────────── LOG-02 ───────────────────────────── */

function SeccionCostos({ q, per, year, desde, hasta }: { q: ReturnType<typeof useApiQuery<CostosResp>>; per: string; year: number; desde: number; hasta: number }) {
  const t = useChartTheme();
  const d = q.data;
  const etiqueta = etiquetaPeriodo(per, year, desde, hasta);
  const cuentasOrden = d ? Object.entries(d.periodo.porCuenta).sort((a, b) => b[1] - a[1]) : [];
  const colores = [t.primary, t.warn, 'rgb(var(--slate-500))', t.secondary];
  const estado = d ? estadoDe(LOG02, d.periodo.pct, LOG02.objetivo) : 'sin-dato';
  const enCurso = d?.periodo.meses.includes(new Date().toISOString().slice(0, 7));

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold text-slate-100">
          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300">LOG-02</span>Costo logístico total vs facturación
        </h3>
        <p className="text-xs text-slate-400">
          Gastos del plan analítico Logística (Transporte de terceros, Transporte propio y Depósito) ÷ facturación total en pesos de Gerencia (sin IVA, neta de notas de crédito). Objetivo: {LOG02.objetivo}% o menos.
        </p>
      </div>
      <Carga cargando={q.isLoading && !d} error={q.isError && !d ? (q.error as Error) : null} />
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label={`Costo logístico · ${etiqueta}`}
              color={colorEstado(estado)}
              exacto={pctExacto(d.periodo.pct)}
              sub={`Objetivo ${LOG02.objetivo}%`}
              hint={'Gastos del plan analítico Logística del período ÷ facturación total del período.\nEs el valor de LOG-02 en el Tablero central (en trimestre y acumulado, el tablero promedia los meses; acá se calcula sobre el total).'}
            >
              {pctTxt(d.periodo.pct)}
            </Kpi>
            <Kpi label="Gastos del área" exacto={pesosExactos(d.periodo.gastos)} sub="Apuntes analíticos del plan Logística" hint={'Contabilidad > Reportes analíticos, plan LOGÍSTICA, de las dos empresas (Frontera Living S.A y Presupuesto). Los gastos son importes negativos en Odoo; acá se muestran en positivo.'}>
              {pesosM(d.periodo.gastos)}
            </Kpi>
            <Kpi label="Facturación (Gerencia)" exacto={pesosExactos(d.periodo.facturacion)} sub="Sin IVA, neta de notas de crédito" hint={'La misma facturación en pesos de Gerencia General > Facturación ($): lo FACTURADO, no lo despachado.'}>
              {pesosM(d.periodo.facturacion)}
            </Kpi>
            <Kpi label="Recupero de flete" exacto={pesosExactos(d.periodo.despacho.recupero)} sub={`${pctTxt(d.periodo.despacho.pctRecupero, 2)} de lo despachado`} hint={'Flete cobrado al cliente en lo despachado del período: Σ cantidad × recargo de la línea de venta (despachos a clientes menos devoluciones). Es el "Recupero de Flete" del Power BI de logística.'}>
              {pesosM(d.periodo.despacho.recupero)}
            </Kpi>
          </div>
          {enCurso && (
            <p className="text-xs text-status-yellow">El período incluye el mes en curso: los gastos se cargan al contabilizar las facturas de los proveedores, así que el valor puede estar incompleto.</p>
          )}

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Evolución del año {year}</h4>
            <p className="mb-3 text-xs text-slate-400">% de la facturación que se va en gastos de logística, mes a mes. Pasá el mouse por una barra para ver el desglose.</p>
            <div style={{ height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.serie.map((p) => ({ ...p, nombre: etiquetaMes(p.mes), valor: p.pct === null ? null : Math.round(p.pct * 100) / 100 }))} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                  <YAxis stroke={t.axis} fontSize={12} width={44} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, _n, item) => {
                      const p = item.payload as PuntoGastos;
                      return [`${pctTxt(Number(v))} · gastos ${pesosM(p.gastos)} ÷ facturación ${pesosM(p.facturacion)}`, 'Costo logístico'];
                    }}
                  />
                  <ReferenceLine y={LOG02.objetivo} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Objetivo ${LOG02.objetivo}%`, fill: t.warn, fontSize: 11, position: 'insideTopRight' }} />
                  <Bar dataKey="valor" isAnimationActive={false}>
                    {d.serie.map((p) => (
                      <Cell key={p.mes} fill={colorEstado(estadoDe(LOG02, p.pct, LOG02.objetivo))} />
                    ))}
                    <LabelList dataKey="valor" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : `${n1.format(Number(v))}%`)} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Detalle del período · {etiqueta}</h4>
            <p className="mb-4 text-xs text-slate-400">
              Armado igual que la pantalla vieja del Power BI de logística, para poder compararlas. Ojo: "Facturación (despachado)" es el valor de lo despachado a clientes en el período (cantidad × precio con descuento y recargo, menos devoluciones), no lo facturado.
            </p>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Facturación (despachado)" exacto={pesosExactos(d.periodo.despacho.facturacion)} hint={'Σ cantidad × precio unitario c/ desc. + recargo de los movimientos hechos hacia Partners/Customers, menos los que vuelven desde Partners/Customers, por fecha de traslado del remito. Es la "Facturación" de la pantalla vieja del Power BI.'}>
                {pesos(d.periodo.despacho.facturacion)}
              </Kpi>
              <Kpi label="Recupero de flete" exacto={pesosExactos(d.periodo.despacho.recupero)} hint={'Σ cantidad × recargo de la línea de venta, con el mismo criterio. Es el "Recupero de Flete" de la pantalla vieja.'}>
                {pesos(d.periodo.despacho.recupero)}
              </Kpi>
              <Kpi label="Gastos del área" exacto={pesosExactos(d.periodo.gastos)} hint={'Suma de los apuntes analíticos del plan Logística. Es el "Gastos del Área" de la pantalla vieja.'}>
                {pesos(d.periodo.gastos)}
              </Kpi>
              <Kpi label="Porcentaje de recupero" exacto={pctExacto(d.periodo.despacho.pctRecupero)} hint={'Recupero de flete ÷ (facturación despachada − recupero de flete). Es el "Porcentaje de Recupero" de la pantalla vieja.'}>
                {pctTxt(d.periodo.despacho.pctRecupero, 2)}
              </Kpi>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className={th}>Empresa / categoría</th>
                      <th className={`${th} text-right`}>Importe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(d.periodo.porEmpresa).map(([emp, cuentas]) => (
                      <EmpresaFilas key={emp} empresa={emp} cuentas={cuentas} />
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-700 font-semibold text-slate-100">
                      <td className={td}>Total</td>
                      <td className={`${td} text-right`}>{pesos(d.periodo.gastos)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div style={{ height: 240 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={cuentasOrden.map(([name, value]) => ({ name, value }))} dataKey="value" nameKey="name" outerRadius={90} isAnimationActive={false} label={(e) => `${e.name} ${n1.format(((e.value as number) / d.periodo.gastos) * 100)}%`} labelLine={false} fontSize={11}>
                      {cuentasOrden.map(([c], i) => (
                        <Cell key={c} fill={colores[i % colores.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }} formatter={(v) => pesos(Number(v))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="mb-3 text-sm font-semibold text-slate-100">Mes a mes · {year}</h4>
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className={th}>Mes</th>
                  <th className={`${th} text-right`}>Transporte de terceros</th>
                  <th className={`${th} text-right`}>Transporte propio</th>
                  <th className={`${th} text-right`}>Depósito</th>
                  <th className={`${th} text-right`}>Gastos</th>
                  <th className={`${th} text-right`}>Facturación</th>
                  <th className={`${th} text-right`}>% </th>
                </tr>
              </thead>
              <tbody>
                {d.serie.map((p) => (
                  <tr key={p.mes} className={`border-t border-slate-800 text-slate-200 ${d.periodo.meses.includes(p.mes) ? 'bg-slate-800/40' : ''}`}>
                    <td className={td}>{etiquetaMes(p.mes)}</td>
                    <td className={`${td} text-right`}>{pesos(p.porCuenta['TRANSPORTE DE TERCEROS'] ?? 0)}</td>
                    <td className={`${td} text-right`}>{pesos(p.porCuenta['TRANSPORTE PROPIO'] ?? 0)}</td>
                    <td className={`${td} text-right`}>{pesos(p.porCuenta['DEPOSITO'] ?? 0)}</td>
                    <td className={`${td} text-right font-semibold`}>{pesos(p.gastos)}</td>
                    <td className={`${td} text-right`}>{pesos(p.facturacion)}</td>
                    <td className={`${td} text-right font-semibold`} style={{ color: colorEstado(estadoDe(LOG02, p.pct, LOG02.objetivo)) }}>
                      {pctTxt(p.pct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-500">Las filas resaltadas son las del período elegido.</p>
          </div>
        </>
      )}
    </section>
  );
}

function EmpresaFilas({ empresa, cuentas }: { empresa: string; cuentas: Record<string, number> }) {
  const total = Object.values(cuentas).reduce((a, v) => a + v, 0);
  return (
    <>
      <tr className="border-t border-slate-800 bg-slate-800/30 font-semibold text-slate-100">
        <td className={td}>{empresa}</td>
        <td className={`${td} text-right`}>{pesos(total)}</td>
      </tr>
      {Object.entries(cuentas)
        .sort((a, b) => b[1] - a[1])
        .map(([c, v]) => (
          <tr key={c} className="border-t border-slate-800 text-slate-300">
            <td className={`${td} pl-6`}>{c}</td>
            <td className={`${td} text-right`}>{pesos(v)}</td>
          </tr>
        ))}
    </>
  );
}

/* ───────────────────────────── LOG-03 ───────────────────────────── */

function SeccionCostoM3({ q, per, year, desde, hasta }: { q: ReturnType<typeof useApiQuery<CostoM3Resp>>; per: string; year: number; desde: number; hasta: number }) {
  const t = useChartTheme();
  const d = q.data;
  const etiqueta = etiquetaPeriodo(per, year, desde, hasta);
  const estado = d ? estadoDe(LOG03, d.periodo.indice, LOG03.objetivo) : 'sin-dato';
  const datos = (d?.serie ?? []).map((p) => ({ ...p, nombre: etiquetaMes(p.mes), valor: p.indice === null ? null : Math.round(p.indice * 100) / 100 }));
  const valores = datos.map((p) => p.valor).filter((v): v is number => v !== null);
  const min = valores.length ? Math.floor((Math.min(...valores) - 3) / 5) * 5 : 80;
  const max = Math.max(100, valores.length ? Math.ceil(Math.max(...valores) / 5) * 5 : 100);

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold text-slate-100">
          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300">LOG-03</span>Índice de costo por m³ (ideal / real)
        </h3>
        <p className="text-xs text-slate-400">
          Cuánto del costo real de los camiones se justifica con el costo ideal (camión lleno y recorrido tipo de la zona). 100 % = sin desperdicio; cuanto más bajo, más caro salió cada m³ respecto del ideal. Es el índice del Power BI de logística.
        </p>
      </div>
      <Carga cargando={q.isLoading && !d} error={q.isError && !d ? (q.error as Error) : null} />
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label={`Índice · ${etiqueta}`}
              color={colorEstado(estado)}
              exacto={pctExacto(d.periodo.indice)}
              sub={`Objetivo ${LOG03.objetivo} %`}
              hint={'(Costo ideal + ajustes de carga) ÷ (costo real + fletes a clientes) de las cargas del período, por la fecha de la carga.'}
            >
              {pctTxt(d.periodo.indice)}
            </Kpi>
            <Kpi label="Costo real" exacto={pesosExactos(d.periodo.costoReal)} sub={`${n0.format(d.periodo.km)} km · ${d.periodo.camiones} camiones`} hint={'Σ km de cada camión × tarifa por km de su proveedor a la fecha de la carga (pestañas CARGAS, CAMIONES y PROVEEDOR de la planilla). Más los fletes a clientes (pestaña FLETE CLIENTES) en el denominador del índice.'}>
              {pesosM(d.periodo.costoReal)}
            </Kpi>
            <Kpi label="Costo ideal" exacto={pesosExactos(d.periodo.costoIdeal)} sub={`${n0.format(d.periodo.kmIdeal)} km ideales`} hint={'Por cada línea despachada: m³ ÷ 95 × km tope de la banda de flete de la región del cliente × 2 (ida y vuelta) × tarifa por km de BENETTI a la fecha de traslado.'}>
              {pesosM(d.periodo.costoIdeal)}
            </Kpi>
            <Kpi label="Diferencia" exacto={pesosExactos(d.periodo.costoIdeal + d.periodo.ajustes - d.periodo.costoReal - d.periodo.fleteClientes)} sub="Ideal − real (con ajustes y fletes)" hint={'Costo ideal + ajustes − costo real − fletes a clientes. Negativo = el costo real superó al ideal.'}>
              {pesosM(d.periodo.costoIdeal + d.periodo.ajustes - d.periodo.costoReal - d.periodo.fleteClientes)}
            </Kpi>
          </div>
          {(d.periodo.sinTarifa.length > 0 || d.periodo.m3SinRegion > 0) && (
            <p className="text-xs text-status-yellow">
              {d.periodo.sinTarifa.length > 0 && <>Sin tarifa vigente en la planilla (su costo real queda en $0): {d.periodo.sinTarifa.join(', ')}. </>}
              {d.periodo.m3SinRegion > 0 && <>{n1.format(d.periodo.m3SinRegion)} m³ de clientes sin región (o sin % de flete) en Odoo no tienen km ideal.</>}
            </p>
          )}

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Índice costo por m³ (ideal / real) por mes · {year}</h4>
            <p className="mb-3 text-xs text-slate-400">El mes en curso se va completando a medida que se cargan camiones.</p>
            <div style={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={datos} margin={{ top: 24, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                  <YAxis stroke={t.axis} fontSize={12} width={48} domain={[min, max]} tickFormatter={(v) => `${v} %`} />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, _n, item) => {
                      const p = item.payload as (typeof datos)[number];
                      return [`${pctTxt(Number(v), 2)} · ideal ${pesosM(p.costoIdeal)} / real ${pesosM(p.costoReal)} · ${p.camiones} camiones`, 'Índice'];
                    }}
                  />
                  <ReferenceLine y={LOG03.objetivo} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Objetivo ${LOG03.objetivo} %`, fill: t.warn, fontSize: 11, position: 'insideBottomRight' }} />
                  <Legend wrapperStyle={{ display: 'none' }} />
                  <Line type="monotone" dataKey="valor" stroke={t.primary} strokeWidth={2.5} dot={{ r: 3, fill: t.primary }} isAnimationActive={false} connectNulls>
                    <LabelList dataKey="valor" position="top" fontSize={11} fill={t.tooltipText} formatter={(v: unknown) => (v == null ? '' : `${n2.format(Number(v))} %`)} />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Cargas del período · {etiqueta}</h4>
            <p className="mb-3 text-xs text-slate-400">Cada fila es un camión de la planilla REGISTRO DE CARGAS. El índice de cada carga es su costo ideal (más ajuste) sobre su costo real (más flete a clientes).</p>
            {d.porCarga.length === 0 ? (
              <p className="text-sm text-slate-400">Todavía no hay cargas en la planilla para este período.</p>
            ) : (
              <div className="max-h-[30rem] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className={th}>Fecha</th>
                      <th className={th}>Carga</th>
                      <th className={th}>Zona</th>
                      <th className={th}>Patente</th>
                      <th className={th}>Proveedor</th>
                      <th className={`${th} text-right`} title="Kilómetros recorridos cargados en la planilla">Km</th>
                      <th className={`${th} text-right`} title="Km ideales: suma de las líneas despachadas (m³ ÷ 95 × tope de la banda × 2)">Km ideal</th>
                      <th className={`${th} text-right`} title="$ por km del proveedor a la fecha de la carga">Tarifa</th>
                      <th className={`${th} text-right`} title="Km × tarifa">Costo real</th>
                      <th className={`${th} text-right`} title="Km ideal × tarifa de BENETTI">Costo ideal</th>
                      <th className={`${th} text-right`} title="Fletes cobrados a clientes de la carga (FLETE CLIENTES)">Flete cl.</th>
                      <th className={`${th} text-right`} title="Ajustes de la carga (AJUSTES CARGAS)">Ajuste</th>
                      <th className={`${th} text-right`} title="(Costo ideal + ajuste) ÷ (costo real + flete a clientes)">Índice</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.porCarga.map((c) => (
                      <tr key={c.id} className="border-t border-slate-800 text-slate-200">
                        <td className={td}>{fmtFecha(c.fecha)}</td>
                        <td className={td}>{c.id}</td>
                        <td className={td}>{c.zona}</td>
                        <td className={td}>{c.patente}</td>
                        <td className={td}>{c.proveedor ?? <span className="text-status-red">sin dato</span>}</td>
                        <td className={`${td} text-right`}>{n0.format(c.km)}</td>
                        <td className={`${td} text-right`}>{n0.format(c.kmIdeal)}</td>
                        <td className={`${td} text-right`}>{c.tarifa ? pesos(c.tarifa) : <span className="text-status-red">sin dato</span>}</td>
                        <td className={`${td} text-right`}>{pesos(c.costoReal)}</td>
                        <td className={`${td} text-right`}>{pesos(c.costoIdeal)}</td>
                        <td className={`${td} text-right`}>{c.fleteClientes ? pesos(c.fleteClientes) : '—'}</td>
                        <td className={`${td} text-right`}>{c.ajuste ? pesos(c.ajuste) : '—'}</td>
                        <td className={`${td} text-right font-semibold`} style={{ color: colorEstado(estadoDe(LOG03, c.indice, LOG03.objetivo)) }}>
                          {pctTxt(c.indice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-700 font-semibold text-slate-100">
                      <td className={td} colSpan={5}>Total · {d.periodo.camiones} camiones</td>
                      <td className={`${td} text-right`}>{n0.format(d.periodo.km)}</td>
                      <td className={`${td} text-right`}>{n0.format(d.periodo.kmIdeal)}</td>
                      <td className={td} />
                      <td className={`${td} text-right`}>{pesos(d.periodo.costoReal)}</td>
                      <td className={`${td} text-right`}>{pesos(d.periodo.costoIdeal)}</td>
                      <td className={`${td} text-right`}>{pesos(d.periodo.fleteClientes)}</td>
                      <td className={`${td} text-right`}>{pesos(d.periodo.ajustes)}</td>
                      <td className={`${td} text-right`}>{pctTxt(d.periodo.indice)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/* ───────────────────────────── Pestaña ───────────────────────────── */

function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? idxs[0]! : 0;
  const hasta = idxs.length ? idxs[idxs.length - 1]! : 0;
  const qs = `year=${year}&desde=${desde}&hasta=${hasta}`;
  const costos = useApiQuery<CostosResp>(['logistica-costos', year, desde, hasta], `/api/logistica-costos?${qs}`);
  const costoM3 = useApiQuery<CostoM3Resp>(['logistica-costo-m3', year, desde, hasta], `/api/logistica-costo-m3?${qs}`);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker nMeses={nMeses} periodo={per} onChange={setPer} anio={year} onAnioChange={setYear} />
        <LastUpdated dataUpdatedAt={Math.max(costos.dataUpdatedAt, costoM3.dataUpdatedAt)} />
      </div>
      <SeccionCostos q={costos} per={per} year={year} desde={desde} hasta={hasta} />
      <SeccionCostoM3 q={costoM3} per={per} year={year} desde={desde} hasta={hasta} />
    </div>
  );
}

export default function CostosLogisticosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
