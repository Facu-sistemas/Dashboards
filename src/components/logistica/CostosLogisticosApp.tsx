import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import ArbolGastos, { type ApunteLogistica } from '@/components/logistica/ArbolGastos';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { pctCumplimientoIndicador, resumenCabeceraIndicador } from '@/components/gerencia/cabecera-indicador';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import type { CargaCosto, RangoFechas } from '@/lib/odoo/logistica-costos';
import { desgloseZonas, type FilaDesglose } from '@/lib/odoo/logistica-zonas';

interface PuntoGastos {
  mes: string;
  gastos: number;
  facturacion: number;
  pct: number | null;
  porCuenta: Record<string, number>;
  recupero: number;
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
    apuntes: ApunteLogistica[];
    despacho: { facturacion: number; recupero: number; pctRecupero: number | null };
  };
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

const fechaLarga = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function etiquetaPeriodo(per: string, year: number, desde: number, hasta: number, rango?: RangoFechas): string {
  if (rango) return `${fechaLarga(rango.del)} – ${fechaLarga(rango.al)}`;
  if (per.startsWith('M')) return `${MESES[desde]} ${year}`;
  const tramo = desde === hasta ? MESES[desde] : `${MESES[desde]}–${MESES[hasta]}`;
  return per === 'ACU' ? `Acumulado ${year} (${tramo})` : `${per} ${year} (${tramo})`;
}

const colorEstado = (e: ReturnType<typeof estadoDe>) =>
  e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-600))';

/** Semáforo de LOG-02 en esta pestaña, sobre el % de cumplimiento (objetivo ÷ real): verde ≥100, amarillo 90–99,99, rojo <90. */
const estadoCumplimiento = (p: number | null) => (p === null ? 'sin-dato' : p >= 100 - 1e-9 ? 'cumple' : p >= 90 - 1e-9 ? 'alerta' : 'no-cumple');
const SEMAFORO_LOG02 = { estado: estadoCumplimiento, leyenda: 'Verde ≥100% · amarillo 90–99,99% · rojo <90%' } as const;
const colorCosto = (pct: number | null) => {
  const e = estadoCumplimiento(pctCumplimientoIndicador(LOG02, pct, LOG02.objetivo));
  return colorEstado(e === 'cumple' ? 'verde' : e === 'alerta' ? 'amarillo' : e === 'no-cumple' ? 'rojo' : 'sin-dato');
};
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

const colorDif = (v: number) => (v > 0 ? 'rgb(var(--status-green))' : v < 0 ? 'rgb(var(--status-red))' : undefined);
const dif = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pesos(Math.abs(v))}`;
const signo = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
const difM = (v: number) => `${signo(v)}${pesosM(Math.abs(v))}`;
const difExacta = (v: number) => `${signo(v)}${pesosExactos(Math.abs(v))}`;
const ratio = (v: number | null, d = 0) => (v === null ? '—' : v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }));

/** Celdas numéricas de una fila del desglose (las mismas columnas en zona, cliente, carga y total). */
function CeldasDesglose({ f }: { f: FilaDesglose }) {
  return (
    <>
      <td className={`${td} text-right`}>{n1.format(f.m3)}</td>
      <td className={`${td} text-right`}>{n0.format(f.km)}</td>
      <td className={`${td} text-right`}>{pesos(f.costoReal)}</td>
      <td className={`${td} text-right`}>{f.costoRealPorM3 === null ? '—' : pesos(f.costoRealPorM3)}</td>
      <td className={`${td} text-right`}>{ratio(f.kmPorM3, 2)}</td>
      <td className={`${td} text-right`}>{pesos(f.costoIdeal)}</td>
      <td className={`${td} text-right`}>{f.costoIdealPorM3 === null ? '—' : pesos(f.costoIdealPorM3)}</td>
      <td className={`${td} text-right`} style={{ color: colorEstado(estadoDe(LOG03, f.indice, LOG03.objetivo)) }}>{pctTxt(f.indice)}</td>
      <td className={`${td} text-right font-semibold`} style={{ color: colorDif(f.diferencia) }}>{dif(f.diferencia)}</td>
    </>
  );
}

/** LOG-03: desglose por zona, desplegable por cliente y por carga. Mismo índice y mismas cargas que la tabla de arriba; solo reparte. */
function TablaZonas({ cargas, etiqueta }: { cargas: CargaCosto[]; etiqueta: string }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const { zonas, total } = desgloseZonas(cargas);
  const alternar = (z: string) => setAbiertas((p) => { const n = new Set(p); if (!n.delete(z)) n.add(z); return n; });
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h4 className="text-sm font-semibold text-slate-100">Desglose por zona · {etiqueta}</h4>
      <p className="mb-3 text-xs text-slate-400">
        Una fila por zona de la planilla de cargas; tocá una zona para ver sus clientes y sus cargas. Los $/m³ y km/m³ del total dividen sumas (no promedian las zonas). La diferencia es costo ideal − costo real:
        verde = ahorro frente al ideal, rojo = sobrecosto. No es rentabilidad comercial: el índice también depende del volumen y la dispersión de las ventas, de la capacidad del depósito y de la necesidad de liberar espacio, así que un desvío no es automáticamente responsabilidad de Logística.
      </p>
      {zonas.length === 0 ? (
        <p className="text-sm text-slate-400">Todavía no hay cargas en la planilla para este período.</p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className={th}>Zona</th>
                <th className={`${th} text-right`} title="m³ despachados en los remitos de las cargas (volumen del producto × cantidad)">m³</th>
                <th className={`${th} text-right`} title="Kilómetros recorridos cargados en la planilla">Km</th>
                <th className={`${th} text-right`} title="Km × tarifa por km del proveedor de cada camión">Costo real</th>
                <th className={`${th} text-right`} title="Costo real ÷ m³">$/m³ real</th>
                <th className={`${th} text-right`} title="Km ÷ m³">Km/m³</th>
                <th className={`${th} text-right`} title="Σ de cada línea despachada: m³ ÷ 95 × km tope de la banda × 2 × tarifa de BENETTI">Costo ideal</th>
                <th className={`${th} text-right`} title="Costo ideal ÷ m³">$/m³ ideal</th>
                <th className={`${th} text-right`} title="(Costo ideal + ajustes) ÷ (costo real + flete a clientes): el índice vigente de LOG-03">Índice</th>
                <th className={`${th} text-right`} title="Costo ideal − costo real. Positivo: ahorro frente al ideal. Negativo: sobrecosto.">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {zonas.map((z) => {
                const abierta = abiertas.has(z.zona);
                return (
                  <ZonaFilas key={z.zona} z={z} abierta={abierta} alternar={() => alternar(z.zona)} />
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-700 font-semibold text-slate-100">
                <td className={td}>Total · {cargas.length} cargas</td>
                <CeldasDesglose f={total} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Por cliente, el costo ideal es exacto (sale de cada línea despachada); el costo real, los km, el flete a clientes y el ajuste son del camión entero y se reparten en proporción a los m³ del cliente en la carga (aproximación, no hay distancia por cliente).
        Una carga compartida suma una sola vez. Las cargas sin remitos en Odoo quedan en «Sin remitos en Odoo».
      </p>
    </div>
  );
}

function ZonaFilas({ z, abierta, alternar }: { z: ReturnType<typeof desgloseZonas>['zonas'][number]; abierta: boolean; alternar: () => void }) {
  const sub = 'border-t border-slate-800/60 bg-slate-950/40 text-slate-300';
  return (
    <>
      <tr className="cursor-pointer border-t border-slate-800 text-slate-200 hover:bg-slate-800/40" onClick={alternar}>
        <td className={`${td} font-medium`}>
          <span className="mr-1 inline-block w-3 text-slate-500">{abierta ? '▾' : '▸'}</span>
          {z.zona}
        </td>
        <CeldasDesglose f={z} />
      </tr>
      {abierta && (
        <>
          <tr className={sub}><td className={`${td} pl-8 text-xs uppercase tracking-wide text-slate-500`} colSpan={10}>Por cliente (repartido por m³)</td></tr>
          {z.clientes.map((c) => (
            <tr key={`cl-${c.cliente}`} className={sub}>
              <td className={`${td} pl-8`}>{c.cliente}</td>
              <CeldasDesglose f={c} />
            </tr>
          ))}
          <tr className={sub}><td className={`${td} pl-8 text-xs uppercase tracking-wide text-slate-500`} colSpan={10}>Por carga</td></tr>
          {z.cargas.map((c) => (
            <tr key={`ca-${c.id}`} className={sub}>
              <td className={`${td} pl-8`}>{c.id} · {fmtFecha(c.fecha)} · {c.patente}</td>
              <CeldasDesglose f={c} />
            </tr>
          ))}
        </>
      )}
    </>
  );
}

/* ───────────────────────────── LOG-02 ───────────────────────────── */

function SeccionCostos({ q, per, year, desde, hasta, rango }: { q: ReturnType<typeof useApiQuery<CostosResp>>; per: string; year: number; desde: number; hasta: number; rango?: RangoFechas }) {
  const t = useChartTheme();
  const d = q.data;
  const etiqueta = etiquetaPeriodo(per, year, desde, hasta, rango);
  const cuentasOrden = d ? Object.entries(d.periodo.porCuenta).sort((a, b) => b[1] - a[1]) : [];
  const colores = [t.primary, t.warn, 'rgb(var(--slate-500))', t.secondary];
  const enCurso = d?.periodo.meses.includes(new Date().toISOString().slice(0, 7));
  const resultado = d ? d.periodo.despacho.recupero - d.periodo.gastos : 0;
  const pctResultado = d && d.periodo.despacho.facturacion > 0 ? (resultado / d.periodo.despacho.facturacion) * 100 : null;
  const serieResultado = (d?.serie ?? []).map((p) => ({ ...p, nombre: etiquetaMes(p.mes), resultado: p.recupero - p.gastos }));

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
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi
              label={`Costo logístico · ${etiqueta}`}
              color={colorCosto(d.periodo.pct)}
              exacto={pctExacto(d.periodo.pct)}
              sub={`Objetivo ${LOG02.objetivo}%`}
              hint={'Gastos del plan analítico Logística del período ÷ facturación total del período.\nMes en curso: a lo cargado en Odoo se le suma el costo real de las cargas de la planilla REGISTRO DE CARGAS.\nEs el valor de LOG-02 en el Tablero central (en trimestre y acumulado, el tablero promedia los meses; acá se calcula sobre el total).'}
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
            <Kpi label="Ganancia / pérdida" color={colorDif(resultado)} exacto={difExacta(resultado)} sub="Recupero de flete − gastos del área" hint={'Recupero de flete del período − gastos del área del período.\nPositivo (verde): el flete cobrado cubre los gastos. Negativo (rojo): pérdida.'}>
              {difM(resultado)}
            </Kpi>
          </div>
          {enCurso && (
            <p className="text-xs text-status-yellow">El período incluye el mes en curso: a lo que ya está en Odoo se le suma el costo real de las cargas de la planilla (aparece como "Planilla de cargas" en el despliegue), porque los camioneros se facturan en Odoo recién cerca del día 10 del mes siguiente. Al cerrar el mes la planilla deja de sumarse.</p>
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
                      <Cell key={p.mes} fill={colorCosto(p.pct)} />
                    ))}
                    <LabelList dataKey="valor" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : `${n1.format(Number(v))}%`)} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h4 className="text-sm font-semibold text-slate-100">Evolución de ganancia / pérdida · {year}</h4>
            <p className="mb-3 text-xs text-slate-400">Recupero de flete − gastos del área, mes a mes. Verde: ganancia; rojo: pérdida. Pasá el mouse por una barra para ver los dos importes.</p>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serieResultado} margin={{ top: 20, right: 16, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={12} />
                  <YAxis stroke={t.axis} fontSize={12} width={64} padding={{ top: 8, bottom: 18 }} domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]} tickFormatter={(v) => `${v < 0 ? '−' : ''}$${n0.format(Math.abs(v) / 1_000_000)} M`} />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, _n, item) => {
                      const p = item.payload as PuntoGastos;
                      return [`${difM(Number(v))} · recupero ${pesosM(p.recupero)} − gastos ${pesosM(p.gastos)}`, 'Ganancia / pérdida'];
                    }}
                  />
                  <ReferenceLine y={0} stroke={t.axis} />
                  <Bar dataKey="resultado" isAnimationActive={false}>
                    {serieResultado.map((p) => (
                      <Cell key={p.mes} fill={colorDif(p.resultado) ?? 'rgb(var(--slate-600))'} />
                    ))}
                    <LabelList dataKey="resultado" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : difM(Number(v)).replace(' ', '\u00a0'))} />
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
              <Kpi label="% de ganancia / pérdida" color={colorDif(resultado)} exacto={`${signo(resultado)}${pctExacto(pctResultado === null ? null : Math.abs(pctResultado))}`} sub="Sobre la facturación despachada" hint={'(Recupero de flete − gastos del área) ÷ facturación despachada.\nGanancia o pérdida de flete respecto de la facturación.'}>
                {signo(resultado)}
                {pctTxt(pctResultado === null ? null : Math.abs(pctResultado), 2)}
              </Kpi>
            </div>
            <div className="flex flex-col gap-4">
              <ArbolGastos apuntes={d.periodo.apuntes} />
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
                    <td className={`${td} text-right font-semibold`} style={{ color: colorCosto(p.pct) }}>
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

/* ───────────────────────────── LOG-03 ───────────────────────────── */

function SeccionCostoM3({ q, per, year, desde, hasta, rango }: { q: ReturnType<typeof useApiQuery<CostoM3Resp>>; per: string; year: number; desde: number; hasta: number; rango?: RangoFechas }) {
  const t = useChartTheme();
  const d = q.data;
  const etiqueta = etiquetaPeriodo(per, year, desde, hasta, rango);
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
          Cuánto del costo real de los camiones se justifica con el costo ideal (camión lleno y recorrido tipo de la zona). 100 % = sin desperdicio; cuanto más bajo, más caro salió cada m³ respecto del ideal. Es el índice del Power BI de logística. Objetivo: {LOG03.objetivo} % o más.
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
              hint={'(Costo ideal + ajustes de carga) ÷ (costo real + fletes a clientes) de las cargas del período, por la fecha de la carga.\nObjetivo 95 %: fijo en la web hasta que haya una tabla de objetivos en Odoo.'}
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

          <TablaZonas cargas={d.porCarga} etiqueta={etiqueta} />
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
  const anio = year;
  const nMeses = anio === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? idxs[0]! : 0;
  const hasta = idxs.length ? idxs[idxs.length - 1]! : 0;
  const qs = `year=${anio}&desde=${desde}&hasta=${hasta}`;
  const costos = useApiQuery<CostosResp>(['logistica-costos', qs], `/api/logistica-costos?${qs}`);
  const costoM3 = useApiQuery<CostoM3Resp>(['logistica-costo-m3', qs], `/api/logistica-costo-m3?${qs}`);

  // Cabecera estándar del Tablero central: costo logístico (LOG-02) de cada mes del año contra su objetivo.
  const hoyMes = new Date().toISOString().slice(0, 7);
  const cab = resumenCabeceraIndicador(
    LOG02,
    LOG02.objetivo,
    Array.from({ length: 12 }, (_, i) => {
      const p = costos.data?.serie.find((x) => x.mes === `${anio}-${String(i + 1).padStart(2, '0')}`);
      return { valor: p?.pct ?? null, enCurso: p?.mes === hoyMes };
    }),
    nMeses,
    idxs,
  );

  return (
    <div className="flex flex-col gap-8">
      <CabeceraPeriodo
        titulo="Costos logísticos"
        anio={anio}
        onAnioChange={setYear}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador={`costo logístico vs objetivo ${LOG02.objetivo}%`}
        {...cab}
      semaforo={SEMAFORO_LOG02}
      />
      <div className="flex flex-wrap items-center justify-end gap-3">
        <LastUpdated dataUpdatedAt={Math.max(costos.dataUpdatedAt, costoM3.dataUpdatedAt)} />
        <LogisticaSyncButton />
      </div>
      <SeccionCostos q={costos} per={per} year={anio} desde={desde} hasta={hasta} />
      <SeccionCostoM3 q={costoM3} per={per} year={anio} desde={desde} hasta={hasta} />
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
