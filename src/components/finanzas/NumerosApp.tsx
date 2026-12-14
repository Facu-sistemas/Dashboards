import { Fragment, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme, type ChartTheme } from '@/components/shared/useChartTheme';
import PeriodPicker, { idxsForPeriodo } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { ClienteDso, MesNumeros, NumerosFinanzas } from '@/lib/odoo/finanzas-numeros';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pesos = (v: number) => `$${n0.format(v)}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
/** Porcentaje que ya viene en % (3,18). */
const pct = (v: number | null, d = 2) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
/** Tasa que viene como fracción (0,258 → 25,8%). */
const tasa = (v: number | null, d = 1) => (v === null ? '—' : pct(v * 100, d));
const diasTxt = (v: number | null) => (v === null ? '—' : `${n1.format(v)} d`);
const etiquetaMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1]!;

type Estado = 'verde' | 'amarillo' | 'rojo' | 'sin-dato';
/** Cumplimiento = objetivo ÷ real (en todos los indicadores de esta pantalla, menos es mejor). Verde desde 100%, amarillo desde 90%. */
const estadoCumplimiento = (c: number | null): Estado => (c === null ? 'sin-dato' : c >= 100 ? 'verde' : c >= 90 ? 'amarillo' : 'rojo');
const colorEstado = (e: Estado) =>
  e === 'verde' ? 'rgb(var(--status-green))' : e === 'amarillo' ? 'rgb(var(--status-yellow))' : e === 'rojo' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-500))';

/* ───────────────────────────── Agregado del período ───────────────────────────── */

interface Periodo {
  meses: MesNumeros[];
  etiqueta: string;
  incluyeEnCurso: boolean;
  costo: number;
  ventas: number;
  pctCosto: number | null;
  vvCosto: number;
  vvVolumen: number;
  vvVolumenDias: number;
  vvTasa: number | null;
  badlar: number | null;
  dsoComercial: number | null;
  dsoEfectivo: number | null;
  costoClientes: number | null;
  difCambio: number;
}

function agregar(meses: MesNumeros[], year: number): Periodo {
  const m = meses.filter((x) => !x.futuro);
  const costo = m.reduce((a, x) => a + x.costo.total, 0);
  const ventas = m.reduce((a, x) => a + x.ventas, 0);
  // Como en el proyecto de Anto: la tasa del período solo suma los meses que tienen tasa (costo y cheques vendidos).
  const conTasa = m.filter((x) => x.vv.tasa !== null);
  const vvCosto = conTasa.reduce((a, x) => a + x.vv.costo, 0);
  const vvVolumenDias = conTasa.reduce((a, x) => a + x.vv.volumenDias, 0);
  const vvVolumen = conTasa.reduce((a, x) => a + x.vv.volumen, 0);
  const conBadlar = conTasa.filter((x) => x.badlar !== null);
  const volBadlar = conBadlar.reduce((a, x) => a + x.vv.volumen, 0);
  const cobrado = m.reduce((a, x) => a + x.dso.cobrado, 0);
  const vvTasa = vvVolumenDias > 0 ? (vvCosto * 365) / vvVolumenDias : null;
  const dsoEfectivo = cobrado > 0 ? m.reduce((a, x) => a + x.dso.diasEfectivo, 0) / cobrado : null;
  const primero = m[0];
  const ultimo = m[m.length - 1];
  const rango = !primero || !ultimo ? 'sin datos' : primero === ultimo ? `${etiquetaMes(primero.mes)} ${year}` : `${etiquetaMes(primero.mes)}–${etiquetaMes(ultimo.mes)} ${year}`;
  return {
    meses: m,
    etiqueta: rango.toUpperCase(),
    incluyeEnCurso: m.some((x) => x.enCurso),
    costo,
    ventas,
    pctCosto: ventas > 0 ? (costo / ventas) * 100 : null,
    vvCosto,
    vvVolumen,
    vvVolumenDias,
    vvTasa,
    badlar: volBadlar > 0 ? conBadlar.reduce((a, x) => a + x.badlar! * x.vv.volumen, 0) / volBadlar : null,
    dsoComercial: cobrado > 0 ? m.reduce((a, x) => a + x.dso.diasComercial, 0) / cobrado : null,
    dsoEfectivo,
    costoClientes: vvTasa !== null && dsoEfectivo !== null ? (vvTasa / 365) * dsoEfectivo : null,
    difCambio: m.reduce((a, x) => a + x.difCambio, 0),
  };
}

/* ───────────────────────────── Piezas comunes ───────────────────────────── */

const th = 'px-3 py-2.5 text-right font-semibold whitespace-nowrap';
const thL = 'px-3 py-2.5 text-left font-semibold whitespace-nowrap';
const td = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';
const tdL = 'px-3 py-2 text-left whitespace-nowrap';

function Objetivo({ numero, titulo, subtitulo, children }: { numero: string; titulo: string; subtitulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:p-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">{numero}</p>
        <h3 className="mt-1 text-2xl font-semibold text-slate-100">{titulo}</h3>
        <p className="mt-1 text-sm text-slate-400">{subtitulo}</p>
      </div>
      {children}
    </section>
  );
}

/** Caja resumen del objetivo: valor real contra la referencia, a la derecha el cumplimiento con su color. */
function Resumen({ valor, referencia, detalle, cumplimiento, hint, hintCumplimiento }: { valor: string; referencia: string; detalle: string; cumplimiento: number | null; hint: string; hintCumplimiento: string }) {
  const color = colorEstado(estadoCumplimiento(cumplimiento));
  return (
    <div className="flex items-center justify-between gap-6 rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5">
      <div title={hint} className="cursor-help">
        <p className="text-slate-100">
          <span className="text-5xl font-semibold tabular-nums">{valor}</span> <span className="text-lg text-slate-400">{referencia}</span>
        </p>
        <p className="mt-1 text-sm text-slate-500">{detalle}</p>
      </div>
      <div title={hintCumplimiento} className="cursor-help text-right">
        <p className="text-5xl font-semibold tabular-nums" style={{ color }}>
          {cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`}
        </p>
        <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">cumplimiento</p>
      </div>
    </div>
  );
}

function Grafico({ titulo, ayuda, alto = 380, children }: { titulo: string; ayuda: string; alto?: number; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
      <h4 className="text-lg font-semibold text-slate-100">{titulo}</h4>
      <p className="mb-4 text-sm text-slate-400">{ayuda}</p>
      <div style={{ height: alto }}>
        <ResponsiveContainer width="100%" height="100%">
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const tooltipProps = (t: ChartTheme) => ({
  contentStyle: { background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8, fontSize: 14 },
  labelStyle: { color: t.tooltipText },
});

/** Índice del mes clickeado en un gráfico de recharts (null si se clickeó fuera de una barra). */
const indiceClick = (s: unknown): number | null => {
  const i = (s as { activeTooltipIndex?: number } | null)?.activeTooltipIndex;
  return typeof i === 'number' ? i : null;
};

function Plegable({ titulo, abierto, onToggle, children }: { titulo: string; abierto: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900">
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between px-5 py-4 text-left text-base font-semibold text-slate-200 hover:text-white">
        {titulo}
        <span className={`text-xl text-slate-500 transition-transform ${abierto ? 'rotate-90' : ''}`}>›</span>
      </button>
      {abierto && <div className="overflow-x-auto border-t border-slate-800 px-3 pb-4">{children}</div>}
    </div>
  );
}

/* ───────────────────────────── 1. Costo financiero ───────────────────────────── */

function CostoFinanciero({ d, p }: { d: NumerosFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const [mesAbierto, setMesAbierto] = useState<string | null>(null);
  const meta = d.metaCostoFinanciero;
  const cumplimiento = p.pctCosto !== null && p.pctCosto > 0 ? (meta / p.pctCosto) * 100 : null;
  const datos = d.meses.map((m) => ({
    nombre: etiquetaMes(m.mes),
    actual: m.pctCosto === null || m.enCurso ? null : Math.round(m.pctCosto * 100) / 100,
    anterior: m.pctCostoAnioAnterior === null ? null : Math.round(m.pctCostoAnioAnterior * 100) / 100,
  }));
  const abrirMes = (i: number | null) => {
    const m = i === null ? null : d.meses[i];
    if (!m || m.futuro) return;
    setAbierto(true);
    setMesAbierto(m.mes);
  };

  return (
    <Objetivo numero="Objetivo 1" titulo="Optimización del costo financiero" subtitulo={`Costo financiero total como % de la facturación del mes. Meta: ${pct(meta, 1)} o menos.`}>
      <Resumen
        valor={pct(p.pctCosto)}
        referencia={`real / meta ${pct(meta, 1)}`}
        detalle={`acumulado ${p.etiqueta} · ${pesosM(p.costo)} de costo sobre ${pesosM(p.ventas)} facturados`}
        cumplimiento={cumplimiento}
        hint={
          'Σ saldo (debe − haber) de las cuentas 4.2.0.50.001, .002, .003, .004, .007, .008 (Banco), .011 Descuentos concedidos (Clientes) y .009 Diferencia de cambio (Proveedores), de las dos empresas, sin el asiento de cierre de ejercicio\n÷ facturación del período (sin IVA, neta de notas de crédito: la de Gerencia General > Facturación ($)) × 100.'
        }
        hintCumplimiento={`Meta ÷ real × 100 (${pct(meta, 1)} ÷ ${pct(p.pctCosto)}). Más de 100% = por debajo de la meta.`}
      />
      <Grafico titulo={`Evolución ${d.year} vs ${d.year - 1}`} ayuda={`% de la facturación que se va en costo financiero, mes a mes. La línea punteada es la meta; el mes en curso no se dibuja (está en la tabla). Click en un mes para ver el desglose por cuenta.${d.year - 1 === 2025 ? ' 2025 son los valores fijos del proyecto de Anto (Odoo arrancó en abril de 2025).' : ''}`}>
        <LineChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pct(v == null ? null : Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <ReferenceLine y={meta} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Meta ${pct(meta, 1)}`, fill: t.warn, fontSize: 13, position: 'insideTopRight' }} />
          <Line dataKey="anterior" name={String(d.year - 1)} stroke={t.axis} strokeDasharray="5 4" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
          <Line dataKey="actual" name={String(d.year)} stroke={t.primary} strokeWidth={2.5} dot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </Grafico>
      <Plegable titulo="Desglose por mes y por cuenta" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className={thL}>Mes</th>
              <th className={th} title="Cuentas 4.2.0.50.001/.002/.003/.004/.007/.008: intereses por préstamos y por descuento, intereses y recargo impositivo, débitos y comisiones bancarias e impuesto a los débitos y créditos.">Banco</th>
              <th className={th} title="Cuenta 4.2.0.50.011 Descuentos concedidos.">Clientes</th>
              <th className={th} title="Cuenta 4.2.0.50.009 Diferencia de cambio. Depende del mercado: no se juzga como buena o mala gestión.">Proveedores</th>
              <th className={th}>Total</th>
              <th className={th} title="Facturación del mes sin IVA, neta de notas de crédito (Gerencia General > Facturación ($)).">Facturación</th>
              <th className={th}>% de la facturación</th>
            </tr>
          </thead>
          <tbody>
            {d.meses
              .filter((m) => !m.futuro)
              .map((m) => (
                <Fragment key={m.mes}>
                  <tr className={`cursor-pointer border-t border-slate-800 hover:bg-slate-800/40 ${mesAbierto === m.mes ? 'bg-slate-800/40' : ''}`} onClick={() => setMesAbierto((v) => (v === m.mes ? null : m.mes))}>
                    <td className={tdL}>
                      <span className="mr-1 text-slate-500">{mesAbierto === m.mes ? '▾' : '▸'}</span>
                      {etiquetaMes(m.mes)}
                      {m.enCurso && <span className="ml-1 text-status-yellow">(en curso)</span>}
                    </td>
                    <td className={td}>{pesos(m.costo.banco)}</td>
                    <td className={td}>{pesos(m.costo.clientes)}</td>
                    <td className={td}>{pesos(m.costo.proveedores)}</td>
                    <td className={`${td} font-semibold text-slate-100`}>{pesos(m.costo.total)}</td>
                    <td className={td}>{pesos(m.ventas)}</td>
                    <td className={`${td} font-semibold`} style={{ color: m.pctCosto === null ? undefined : colorEstado(estadoCumplimiento((meta / Math.max(m.pctCosto, 0.0001)) * 100)) }}>
                      {pct(m.pctCosto)}
                    </td>
                  </tr>
                  {mesAbierto === m.mes &&
                    m.costo.cuentas.map((c) => (
                      <tr key={c.codigo} className="bg-slate-950/40 text-slate-400">
                        <td className={`${tdL} pl-6`} colSpan={4}>
                          <span className="mr-2 font-mono text-xs text-slate-500">{c.codigo}</span>
                          {c.nombre}
                        </td>
                        <td className={td}>{pesos(c.monto)}</td>
                        <td className={td} />
                        <td className={td}>{m.ventas > 0 ? pct((c.monto / m.ventas) * 100) : '—'}</td>
                      </tr>
                    ))}
                </Fragment>
              ))}
          </tbody>
        </table>
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 1.1 Tasa de venta de valores ───────────────────────────── */

function TasaVentaValores({ d, p }: { d: NumerosFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const cumplimiento = p.vvTasa !== null && p.badlar !== null && p.vvTasa > 0 ? (p.badlar / p.vvTasa) * 100 : null;
  const datos = d.meses.map((m) => ({
    nombre: etiquetaMes(m.mes),
    tasa: m.vv.tasa === null ? null : Math.round(m.vv.tasa * 1000) / 10,
    badlar: m.badlar === null ? null : Math.round(m.badlar * 1000) / 10,
    plazo: m.vv.plazo === null ? null : Math.round(m.vv.plazo),
  }));

  return (
    <Objetivo numero="Objetivo 1.1" titulo="Tasa promedio ponderada de financiación" subtitulo="Costo real anualizado del descuento de cheques (venta de valores) contra la BADLAR del mes.">
      <Resumen
        valor={tasa(p.vvTasa)}
        referencia={`real / BADLAR ${tasa(p.badlar)}`}
        detalle={`tasa efectiva vs BADLAR · ${p.etiqueta} · ${pesosM(p.vvVolumen)} vendidos`}
        cumplimiento={cumplimiento}
        hint={
          'Tasa efectiva = costo × 365 ÷ Σ (monto de cada cheque vendido × días entre la fecha de venta y la fecha de pago del cheque).\nCosto = Debe de la cuenta 4.2.0.50.002 Intereses por descuento (sin restar el Haber).\nCheques: Tesorería > Cheques de terceros en estado Vendido, por mes de la fecha de venta. Ponderada por monto y plazo, como en el proyecto de Anto.'
        }
        hintCumplimiento={'BADLAR ÷ tasa efectiva × 100. Más de 100% = descontar cheques salió más barato que la BADLAR.\nBADLAR: promedio del mes de la tasa BADLAR de bancos privados (API del BCRA, variable 7), ponderado por el volumen vendido de cada mes.'}
      />
      {!d.badlarDisponible && <p className="text-xs text-status-yellow">No se pudo consultar la BADLAR al BCRA: la comparación queda sin dato hasta el próximo intento.</p>}
      <Grafico titulo="Tasa efectiva, BADLAR y plazo" ayuda="Barras: tasa efectiva del mes. Línea: BADLAR del mes. Puntos grises (eje derecho): plazo promedio ponderado de los cheques vendidos, en días.">
        <ComposedChart data={datos} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis yAxisId="t" stroke={t.axis} fontSize={14} width={52} tickFormatter={(v) => `${v}%`} />
          <YAxis yAxisId="d" orientation="right" stroke={t.axis} fontSize={13} width={52} tickFormatter={(v) => `${v} d`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => (n === 'Plazo' ? [`${v} días`, n] : [pct(v == null ? null : Number(v), 1), n])} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Bar yAxisId="t" dataKey="tasa" name="Tasa efectiva" isAnimationActive={false}>
            {datos.map((x, i) => (
              <Cell key={i} fill={x.tasa !== null && x.badlar !== null ? colorEstado(estadoCumplimiento((x.badlar / x.tasa) * 100)) : t.mutedBar} />
            ))}
            <LabelList dataKey="tasa" position="top" fontSize={12} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : `${n1.format(Number(v))}%`)} />
          </Bar>
          <Line yAxisId="t" dataKey="badlar" name="BADLAR" stroke={t.primary} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} connectNulls isAnimationActive={false} />
          <Line yAxisId="d" dataKey="plazo" name="Plazo" stroke={t.axis} strokeWidth={0} dot={{ r: 3, fill: t.axis }} isAnimationActive={false} />
        </ComposedChart>
      </Grafico>
      <Plegable titulo="Detalle por mes" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className={thL}>Mes</th>
              <th className={th} title="Cheques de terceros en estado Vendido con fecha de venta en el mes.">Cheques</th>
              <th className={th} title="Σ monto de los cheques vendidos en el mes.">Volumen</th>
              <th className={th} title="Promedio de los días entre la fecha de venta y la fecha de pago, ponderado por monto.">Plazo prom.</th>
              <th className={th} title="Debe de la cuenta 4.2.0.50.002 Intereses por descuento del mes.">Costo</th>
              <th className={th}>Tasa efectiva</th>
              <th className={th} title="Promedio del mes de la BADLAR bancos privados (BCRA).">BADLAR</th>
              <th className={th} title="BADLAR − tasa efectiva. Positiva: la BADLAR era más cara que descontar; negativa: el descuento salió más caro.">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {d.meses
              .filter((m) => !m.futuro)
              .map((m) => {
                const dif = m.vv.tasa !== null && m.badlar !== null ? m.badlar - m.vv.tasa : null;
                return (
                  <tr key={m.mes} className="border-t border-slate-800">
                    <td className={tdL}>
                      {etiquetaMes(m.mes)}
                      {m.enCurso && <span className="ml-1 text-status-yellow">(en curso)</span>}
                    </td>
                    <td className={td} title={m.vv.excluidos ? `${m.vv.excluidos} cheque(s) excluido(s): la fecha de pago es anterior a la de venta.` : undefined}>
                      {n0.format(m.vv.cheques)}
                      {m.vv.excluidos > 0 && <span className="text-status-yellow">*</span>}
                    </td>
                    <td className={td}>{pesos(m.vv.volumen)}</td>
                    <td className={td}>{diasTxt(m.vv.plazo)}</td>
                    <td className={td}>{pesos(m.vv.costo)}</td>
                    <td className={`${td} font-semibold text-slate-100`}>{tasa(m.vv.tasa)}</td>
                    <td className={td}>{tasa(m.badlar)}</td>
                    <td className={td} style={{ color: dif === null ? undefined : colorEstado(dif >= 0 ? 'verde' : 'rojo') }}>
                      {dif === null ? '—' : `${dif > 0 ? '+' : ''}${n1.format(dif * 100)} pp`}
                    </td>
                  </tr>
                );
              })}
          </tbody>
          <tfoot className="border-t-2 border-slate-700 font-semibold text-slate-200">
            <tr>
              <td className={tdL}>Período {p.etiqueta.toLowerCase()}</td>
              <td className={td} />
              <td className={td}>{pesos(p.vvVolumen)}</td>
              <td className={td}>{diasTxt(p.vvVolumen > 0 ? p.vvVolumenDias / p.vvVolumen : null)}</td>
              <td className={td}>{pesos(p.vvCosto)}</td>
              <td className={td}>{tasa(p.vvTasa)}</td>
              <td className={td}>{tasa(p.badlar)}</td>
              <td className={td}>{p.vvTasa !== null && p.badlar !== null ? `${p.badlar - p.vvTasa > 0 ? '+' : ''}${n1.format((p.badlar - p.vvTasa) * 100)} pp` : '—'}</td>
            </tr>
          </tfoot>
        </table>
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 1.2 Costo de financiar a los clientes ───────────────────────────── */

function CostoClientes({ d, p }: { d: NumerosFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const [mesSel, setMesSel] = useState<string | null>(null);
  // Promedio de los meses cerrados del año (el mes en curso todavía no tiene todos los cobros).
  const cerrados = d.meses.filter((m) => !m.futuro && !m.enCurso && m.costoClientes !== null);
  const promedio = cerrados.length ? cerrados.reduce((a, m) => a + m.costoClientes!, 0) / cerrados.length : null;
  const cumplimiento = promedio !== null && p.costoClientes ? (promedio / p.costoClientes) * 100 : null;
  const datos = d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), costo: m.costoClientes === null ? null : Math.round(m.costoClientes * 10000) / 100 }));
  const clientes: ClienteDso[] = mesSel ? (d.clientes[mesSel] ?? []) : [];
  const elegir = (i: number | null) => {
    const m = i === null ? null : d.meses[i];
    if (!m || m.futuro) return;
    setAbierto(true);
    setMesSel(m.mes);
  };

  return (
    <Objetivo numero="Objetivo 1.2" titulo="Costo de financiación a mis clientes" subtitulo="(Tasa de venta de valores ÷ 365) × DSO efectivo: lo que cuesta financiar a los clientes desde que se factura hasta que la plata está disponible.">
      <Resumen
        valor={pct(p.costoClientes === null ? null : p.costoClientes * 100)}
        referencia={`${p.etiqueta.toLowerCase()} / prom. ${pct(promedio === null ? null : promedio * 100)}`}
        detalle={`DSO efectivo ${diasTxt(p.dsoEfectivo)} (comercial ${diasTxt(p.dsoComercial)}) × tasa ${tasa(p.vvTasa)} ÷ 365`}
        cumplimiento={cumplimiento}
        hint={
          'Costo = tasa efectiva de venta de valores del período ÷ 365 × DSO efectivo.\nDSO efectivo = días entre la fecha de cada factura y la disponibilidad del recibo que la cobra, ponderado por el monto imputado. Disponibilidad del recibo = fecha de pago de sus cheques (ponderada por monto) y la fecha del recibo para lo que no es cheque.\nRecibos de clientes publicados de Frontera Living S.A, con sus Documentos imputados; mes = fecha del recibo.'
        }
        hintCumplimiento={'Promedio de los meses cerrados del año ÷ valor del período × 100. Más de 100% = el período está por debajo del promedio.'}
      />
      <Grafico titulo="Costo de financiar a los clientes, mes a mes" ayuda="Barras: costo del mes. Línea punteada: promedio de los meses cerrados. Click en un mes para ver el detalle por cliente.">
        <BarChart data={datos} margin={{ top: 16, right: 16, left: 0, bottom: 0 }} onClick={(s) => elegir(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v) => [pct(v == null ? null : Number(v)), 'Costo']} />
          {promedio !== null && <ReferenceLine y={Math.round(promedio * 10000) / 100} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Prom. ${pct(promedio * 100)}`, fill: t.warn, fontSize: 13, position: 'insideTopRight' }} />}
          <Bar dataKey="costo" isAnimationActive={false}>
            {d.meses.map((m) => (
              <Cell key={m.mes} fill={mesSel === m.mes ? t.primary : promedio !== null && m.costoClientes !== null ? colorEstado(estadoCumplimiento((promedio / m.costoClientes) * 100)) : t.mutedBar} />
            ))}
            <LabelList dataKey="costo" position="top" fontSize={12} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : `${n1.format(Number(v))}%`)} />
          </Bar>
        </BarChart>
      </Grafico>
      <Plegable titulo="Detalle por mes" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className={thL}>Mes</th>
              <th className={th} title="Σ monto imputado a facturas en los recibos del mes.">Cobrado</th>
              <th className={th} title="Días entre la factura y el recibo, ponderado por monto imputado.">DSO comercial</th>
              <th className={th} title="Días entre la factura y la disponibilidad de la plata (fecha de pago de los cheques), ponderado por monto imputado.">DSO efectivo</th>
              <th className={th} title="DSO efectivo − DSO comercial: lo que se espera por los cheques diferidos.">Espera cheques</th>
              <th className={th}>Tasa VV</th>
              <th className={th}>Costo</th>
            </tr>
          </thead>
          <tbody>
            {d.meses
              .filter((m) => !m.futuro)
              .map((m) => (
                <tr key={m.mes} className={`cursor-pointer border-t border-slate-800 hover:bg-slate-800/40 ${mesSel === m.mes ? 'bg-slate-800/40' : ''}`} onClick={() => setMesSel((v) => (v === m.mes ? null : m.mes))}>
                  <td className={tdL}>
                    <span className="mr-1 text-slate-500">{mesSel === m.mes ? '▾' : '▸'}</span>
                    {etiquetaMes(m.mes)}
                    {m.enCurso && <span className="ml-1 text-status-yellow">(en curso)</span>}
                  </td>
                  <td className={td} title={m.dso.excluidos ? `${m.dso.excluidos} imputación(es) excluida(s): factura posterior al cobro (anticipos).` : undefined}>
                    {pesos(m.dso.cobrado)}
                    {m.dso.excluidos > 0 && <span className="text-status-yellow">*</span>}
                  </td>
                  <td className={td}>{diasTxt(m.dso.comercial)}</td>
                  <td className={td}>{diasTxt(m.dso.efectivo)}</td>
                  <td className={td}>{m.dso.efectivo !== null && m.dso.comercial !== null ? diasTxt(m.dso.efectivo - m.dso.comercial) : '—'}</td>
                  <td className={td}>{tasa(m.vv.tasa)}</td>
                  <td className={`${td} font-semibold text-slate-100`}>{pct(m.costoClientes === null ? null : m.costoClientes * 100)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {mesSel && (
          <div className="mt-4">
            <p className="mb-2 px-3 text-sm font-semibold text-slate-300">
              Clientes de {etiquetaMes(mesSel)} {mesSel.slice(0, 4)} · ordenados por monto cobrado · {clientes.length} clientes
            </p>
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-sm text-slate-300">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    <th className={thL}>Cliente</th>
                    <th className={th}>Cobrado</th>
                    <th className={th} title="Días entre la fecha de la factura y su vencimiento (término de pago), ponderado por monto.">Plazo acordado</th>
                    <th className={th}>DSO comercial</th>
                    <th className={th}>DSO efectivo</th>
                    <th className={th} title="DSO efectivo − plazo acordado: días de más que tarda la plata respecto de lo pactado.">Mora real</th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((c) => {
                    const plazo = c.montoPlazo > 0 ? c.diasPlazo / c.montoPlazo : null;
                    const efectivo = c.cobrado > 0 ? c.diasEfectivo / c.cobrado : null;
                    const mora = plazo !== null && efectivo !== null ? efectivo - plazo : null;
                    return (
                      <tr key={c.cliente} className="border-t border-slate-800">
                        <td className={`${tdL} max-w-[18rem] truncate`} title={c.cliente}>
                          {c.cliente}
                        </td>
                        <td className={td}>{pesos(c.cobrado)}</td>
                        <td className={td}>{diasTxt(plazo)}</td>
                        <td className={td}>{diasTxt(c.cobrado > 0 ? c.diasComercial / c.cobrado : null)}</td>
                        <td className={td}>{diasTxt(efectivo)}</td>
                        <td className={td} style={{ color: mora === null ? undefined : colorEstado(mora <= 0 ? 'verde' : mora <= 15 ? 'amarillo' : 'rojo') }}>
                          {mora === null ? '—' : `${mora > 0 ? '+' : ''}${n1.format(mora)} d`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 1.3 Reducción del costo financiero (proveedores) ───────────────────────────── */

function Proveedores({ d, p }: { d: NumerosFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const anio = d.meses.filter((m) => !m.futuro).reduce((a, m) => a + m.difCambio, 0);
  const datos = d.meses.map((m) => ({
    nombre: etiquetaMes(m.mes),
    dolar: m.dolar.tna60 === null ? null : Math.round(m.dolar.tna60 * 1000) / 10,
    vv: m.vv.tasa === null ? null : Math.round(m.vv.tasa * 1000) / 10,
  }));
  const lectura = (m: MesNumeros) => (m.dolar.tna60 === null || m.vv.tasa === null ? null : m.dolar.tna60 < m.vv.tasa ? 'plazo' : 'antes');

  return (
    <Objetivo numero="Objetivo 1.3" titulo="Reducción del costo financiero · proveedores" subtitulo="¿Convenía pagarle al proveedor en dólares a plazo, o pagarle antes descontando cheques? TNA implícita del dólar a 60 días contra la tasa de venta de valores.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="cursor-help rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5" title="Saldo de la cuenta 4.2.0.50.009 Diferencia de cambio en el período elegido (dos empresas, sin el asiento de cierre).">
          <p className="text-xs uppercase tracking-wide text-slate-500">Diferencia de cambio · {p.etiqueta.toLowerCase()}</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums text-slate-100">{pesosM(p.difCambio)}</p>
        </div>
        <div className="cursor-help rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5" title={`Saldo de la cuenta 4.2.0.50.009 Diferencia de cambio de enero a hoy de ${d.year}.`}>
          <p className="text-xs uppercase tracking-wide text-slate-500">Acumulado {d.year}</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums text-slate-100">{pesosM(anio)}</p>
        </div>
        <div className="cursor-help rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5" title="Meses del período en que la TNA del dólar a 60 días quedó por debajo de la tasa de venta de valores (convenía pagar a plazo).">
          <p className="text-xs uppercase tracking-wide text-slate-500">Meses en que convenía pagar a plazo</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums text-slate-100">
            {p.meses.filter((m) => lectura(m) === 'plazo').length} <span className="text-sm text-slate-400">de {p.meses.filter((m) => lectura(m) !== null).length}</span>
          </p>
        </div>
      </div>
      <Grafico titulo="Dólar a 60 días vs venta de valores" ayuda="TNA implícita de la suba del dólar en los 60 días anteriores al cierre de cada mes, contra la tasa efectiva de venta de valores del mismo mes. Si el dólar sube menos que lo que cuesta descontar, conviene pagar a plazo.">
        <LineChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={56} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pct(v == null ? null : Number(v), 1), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <ReferenceLine y={0} stroke={t.axis} />
          <Line dataKey="dolar" name="Dólar (TNA 60 d)" stroke={t.warn} strokeWidth={2} dot={{ r: 5 }} isAnimationActive={false} />
          <Line dataKey="vv" name="Venta de valores (TNA)" stroke={t.primary} strokeWidth={2} dot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </Grafico>
      <Plegable titulo="Detalle por mes" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className={thL}>Mes</th>
              <th className={th} title="Saldo de la cuenta 4.2.0.50.009 del mes.">Dif. de cambio</th>
              <th className={th} title="Cotización del dólar en Odoo (Contabilidad > Monedas, USD) al cierre del mes, o hoy si el mes está en curso.">Dólar cierre</th>
              <th className={th} title="Cotización del dólar 60 días antes.">Dólar 60 d antes</th>
              <th className={th} title="(dólar cierre − dólar 60 d antes) ÷ dólar 60 d antes × 365 ÷ 60.">Dólar TNA 60 d</th>
              <th className={th}>Venta de valores</th>
              <th className={thL}>Lectura</th>
            </tr>
          </thead>
          <tbody>
            {d.meses
              .filter((m) => !m.futuro)
              .map((m) => {
                const l = lectura(m);
                return (
                  <tr key={m.mes} className="border-t border-slate-800">
                    <td className={tdL}>
                      {etiquetaMes(m.mes)}
                      {m.enCurso && <span className="ml-1 text-status-yellow">(en curso)</span>}
                    </td>
                    <td className={td}>{pesos(m.difCambio)}</td>
                    <td className={td} title={m.dolar.fecha ?? undefined}>{m.dolar.cotizacion === null ? '—' : `$${n2.format(m.dolar.cotizacion)}`}</td>
                    <td className={td} title={m.dolar.fechaBase ?? undefined}>{m.dolar.cotizacionBase === null ? '—' : `$${n2.format(m.dolar.cotizacionBase)}`}</td>
                    <td className={td}>{tasa(m.dolar.tna60)}</td>
                    <td className={td}>{tasa(m.vv.tasa)}</td>
                    <td className={tdL} style={{ color: l === null ? undefined : colorEstado(l === 'plazo' ? 'verde' : 'rojo') }}>
                      {l === 'plazo' ? 'Convenía pagar a plazo' : l === 'antes' ? 'Convenía pagar antes con venta de valores' : '—'}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        <p className="px-3 pt-3 text-xs text-slate-500">Mira hacia atrás, ya sabiendo cómo se movió el dólar: sirve para entender el patrón, no garantiza lo que va a pasar el mes que viene.</p>
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── Pestaña ───────────────────────────── */

function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState('ACU');
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : year < thisYear ? 12 : 0;
  // "Acumulado" corta en el último mes cerrado (como en el proyecto de Anto): el mes en curso todavía no tiene todos
  // los gastos bancarios, ventas de cheques ni recibos. Se sigue pudiendo mirar eligiéndolo como mes.
  const idxs = per === 'ACU' && year === thisYear && nMeses > 1 ? idxsForPeriodo(per, nMeses - 1) : idxsForPeriodo(per, nMeses);
  const q = useApiQuery<NumerosFinanzas>(['finanzas-numeros', year], `/api/finanzas-numeros?year=${year}`);
  const d = q.data;
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState<string | null>(null);

  /** Descarta la caché del servidor (10 min) y vuelve a leer de Odoo y del BCRA. */
  async function forzarSync() {
    setSincronizando(true);
    setErrorSync(null);
    try {
      const res = await fetch(`/api/finanzas-numeros?year=${year}&refresh=1`, { headers: { Accept: 'application/json' } });
      const body = (await res.json()) as { ok: boolean; data?: NumerosFinanzas; error?: string };
      if (!res.ok || !body.ok || !body.data) throw new Error(body.error ?? 'No se pudo sincronizar con Odoo.');
      queryClient.setQueryData(['finanzas-numeros', year], body.data);
    } catch (err) {
      setErrorSync(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }
  const p = d ? agregar(idxs.map((i) => d.meses[i]!).filter(Boolean), year) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker nMeses={nMeses} periodo={per} onChange={setPer} anio={year} onAnioChange={setYear} />
        <div className="flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={forzarSync}
            disabled={sincronizando}
            title="Vuelve a leer de Odoo (cuentas, cheques y recibos) y la BADLAR del BCRA, sin esperar los 10 minutos de la caché. Tarda unos 15 segundos."
            className="flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${sincronizando ? 'animate-spin' : ''}`} aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
          </button>
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        </div>
      </div>
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-400">Leyendo cuentas contables, cheques vendidos y recibos de Odoo (tarda unos 15 segundos la primera vez)…</p>
          <div className="h-72 w-full animate-pulse-slow rounded-xl bg-slate-800/60" />
        </div>
      )}
      {d && p && (
        <>
          {p.incluyeEnCurso && (
            <p className="text-xs text-status-yellow">
              El período incluye el mes en curso: los gastos bancarios, las ventas de cheques y los recibos se siguen cargando, así que los valores pueden cambiar.
            </p>
          )}
          <div className="flex flex-col gap-8">
            <CostoFinanciero d={d} p={p} />
            <TasaVentaValores d={d} p={p} />
            <CostoClientes d={d} p={p} />
            <Proveedores d={d} p={p} />
          </div>
        </>
      )}
    </div>
  );
}

export default function NumerosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
