import { Fragment, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import type { DocumentoExport } from './exportar-objetivo';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme, type ChartTheme } from '@/components/shared/useChartTheme';
import CabeceraPeriodo from '@/components/gerencia/CabeceraPeriodo';
import { idxsForPeriodo, TRIMESTRES } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { ClienteDso, MesNumeros, NumerosFinanzas, ContadoProveedor } from '@/lib/odoo/finanzas-numeros';
import type { EmpresaFinanzas } from '@/lib/odoo/reference';
import {
  BotonSync,
  Explica,
  Grafico,
  Objetivo,
  SelectorEmpresa,
  plata,
  Plegable,
  Resumen,
  colorEstado,
  diasTxt,
  estadoCumplimiento,
  etiquetaMes,
  indiceClick,
  n0,
  n1,
  n2,
  pct,
  pesos,
  pesosM,
  tasa,
  td,
  tdL,
  th,
  thL,
  tooltipProps,
  useForzarSync,
  Ordenable,
  Th,
  nombreEmpresa,
} from './objetivos-ui';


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


/* ───────────────────────────── Cabecera ───────────────────────────── */

/** Evolutivo mensual, anillo del acumulado y trimestres del costo financiero sobre facturación (objetivo 1). */
function CabeceraCosto({ d, year, nMeses, per, idxs, onYear, onPer }: { d: NumerosFinanzas | undefined; year: number; nMeses: number; per: string; idxs: number[]; onYear: (y: number) => void; onPer: (p: string) => void }) {
  const meta = d?.metaCostoFinanciero ?? 3.5;
  const meses = Array.from({ length: 12 }, (_, i) => (i < nMeses ? d?.meses[i] : undefined));
  // El acumulado corta en el último mes cerrado, igual que las tarjetas de abajo.
  const ultimoCerrado = meses.reduce((u, m, i) => (m && !m.futuro && !m.enCurso ? i : u), 0);
  const hasta = per === 'ACU' ? ultimoCerrado : Math.min(idxs.length ? idxs[idxs.length - 1]! : ultimoCerrado, ultimoCerrado);
  // Ponderado (costo total ÷ facturación total), no promedio de porcentajes.
  const ponderado = (is: number[]) => {
    const ms = is.map((i) => meses[i]).filter((m): m is MesNumeros => !!m && !m.futuro);
    return ms.length ? agregar(ms, year).pctCosto : null;
  };
  const rango = hasta > 0 ? `Ene–${etiquetaMes(d?.meses[hasta]?.mes ?? `${year}-01`)}` : 'Ene';
  return (
    <CabeceraPeriodo
      titulo="Costo financiero"
      anio={year}
      onAnioChange={onYear}
      nMeses={nMeses}
      periodo={per}
      onChange={onPer}
      indicador="% de la facturación mensual"
      meses={meses.map((m) => ({ pct: null, enCurso: !!m?.enCurso }))}
      acumulado={{ hasta, pct: null, detalle: [] }}
      valores={{
        limite: meta,
        decimales: 2,
        estado: (v) => {
          const e = estadoCumplimiento((meta / Math.max(v, 0.0001)) * 100);
          return e === 'verde' ? 'cumple' : e === 'amarillo' ? 'alerta' : 'no-cumple';
        },
        leyenda: `Verde = hasta ${pct(meta, 2)} · amarillo = hasta ${pct(meta / 0.9, 2)} · rojo = más`,
        meses: meses.map((m) => ({ valor: !m || m.futuro ? null : m.pctCosto, detalle: m ? `${plata(m.costo.total)} de costo ÷ ${plata(m.ventas)} facturados` : '' })),
        resumen: {
          acumulado: ponderado(Array.from({ length: hasta + 1 }, (_, i) => i)),
          trimestres: TRIMESTRES.map(([, is]) => ponderado(is)),
          etiqueta: `Acum. ${rango}`,
          ayuda: 'Costo financiero total ÷ facturación total del período × 100. El acumulado llega hasta el último mes cerrado; cada trimestre incluye todos sus meses con datos.',
        },
      }}
    />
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

  const exportar = (): DocumentoExport => ({
    archivo: 'costo-financiero',
    titulo: 'Optimización del costo financiero',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Costo financiero sobre facturación', pct(p.pctCosto)],
      ['Meta', `${pct(meta, 1)} o menos`],
      ['Cumplimiento', cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`],
      ['Costo financiero del período', plata(p.costo)],
      ['Facturación del período', plata(p.ventas)],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Banco', formato: 'pesos' }, { titulo: 'Clientes', formato: 'pesos' }, { titulo: 'Proveedores', formato: 'pesos' }, { titulo: 'Total', formato: 'pesos' }, { titulo: 'Facturación', formato: 'pesos' }, { titulo: '% de la facturación', formato: 'pct' }],
        filas: d.meses.filter((m) => !m.futuro).map((m) => [`${etiquetaMes(m.mes)}${m.enCurso ? ' (en curso)' : ''}`, m.costo.banco, m.costo.clientes, m.costo.proveedores, m.costo.total, m.ventas, m.pctCosto]),
      },
      {
        nombre: 'Por cuenta',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cuenta' }, { titulo: 'Nombre' }, { titulo: 'Monto', formato: 'pesos' }],
        filas: d.meses.filter((m) => !m.futuro).flatMap((m) => m.costo.cuentas.map((c) => [etiquetaMes(m.mes), c.codigo, c.nombre, c.monto])),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 1" exportar={exportar} titulo="Optimización del costo financiero" subtitulo={`Costo financiero total como % de la facturación del mes. Meta: ${pct(meta, 1)} o menos.`}>
      <Resumen
        valor={pct(p.pctCosto)}
        referencia={`real / meta ${pct(meta, 1)}`}
        detalle={`acumulado ${p.etiqueta} · ${plata(p.costo)} de costo sobre ${plata(p.ventas)} facturados`}
        cumplimiento={cumplimiento}
        hint={
          'Σ saldo (debe − haber) de las cuentas 4.2.0.50.001, .002, .003, .004, .007, .008 (Banco), .011 Descuentos concedidos (Clientes) y .009 Diferencia de cambio (Proveedores), menos 4.1.0.20.006 Intereses a clientes (resta en Clientes), de la empresa elegida, sin el asiento de cierre de ejercicio\n÷ facturación del período (sin IVA, neta de notas de crédito: la de Gerencia General > Facturación ($)) × 100.'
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
        <Ordenable filas={d.meses.filter((m) => !m.futuro)} valores={{
          mes: (m) => m.mes,
          banco: (m) => m.costo.banco,
          clientes: (m) => m.costo.clientes,
          proveedores: (m) => m.costo.proveedores,
          total: (m) => m.costo.total,
          ventas: (m) => m.ventas,
          pct: (m) => m.pctCosto,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="banco" className={th}><Explica text="Cuentas 4.2.0.50.001/.002/.003/.004/.007/.008: intereses por préstamos y por descuento, intereses y recargo impositivo, débitos y comisiones bancarias e impuesto a los débitos y créditos.">Banco</Explica></Th>
              <Th k="clientes" className={th}><Explica text="Cuenta 4.2.0.50.011 Descuentos concedidos menos 4.1.0.20.006 Intereses a clientes.">Clientes</Explica></Th>
              <Th k="proveedores" className={th}><Explica text="Cuenta 4.2.0.50.009 Diferencia de cambio. Depende del mercado: no se juzga como buena o mala gestión.">Proveedores</Explica></Th>
              <Th k="total" className={th}><Explica text="Banco + Clientes + Proveedores.">Total</Explica></Th>
              <Th k="ventas" className={th}><Explica text="Facturación del mes sin IVA, neta de notas de crédito (Gerencia General > Facturación ($)).">Facturación</Explica></Th>
              <Th k="pct" className={th}><Explica text="Total ÷ facturación del mes × 100.">% de la facturación</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => (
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
        )}
        </Ordenable>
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

  const exportar = (): DocumentoExport => ({
    archivo: 'tasa-venta-de-valores',
    titulo: 'Tasa promedio ponderada de financiación',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Tasa efectiva de venta de valores', tasa(p.vvTasa)],
      ['BADLAR', tasa(p.badlar)],
      ['Cumplimiento', cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`],
      ['Volumen vendido', plata(p.vvVolumen)],
      ['Costo (intereses por descuento)', plata(p.vvCosto)],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cheques', formato: 'num' }, { titulo: 'Volumen', formato: 'pesos' }, { titulo: 'Plazo prom.', formato: 'dias' }, { titulo: 'Costo', formato: 'pesos' }, { titulo: 'Tasa efectiva', formato: 'pct' }, { titulo: 'BADLAR', formato: 'pct' }, { titulo: 'Diferencia (pp)', formato: 'dec' }],
        filas: d.meses.filter((m) => !m.futuro).map((m) => [`${etiquetaMes(m.mes)}${m.enCurso ? ' (en curso)' : ''}`, m.vv.cheques, m.vv.volumen, m.vv.plazo, m.vv.costo, m.vv.tasa === null ? null : m.vv.tasa * 100, m.badlar === null ? null : m.badlar * 100, m.vv.tasa !== null && m.badlar !== null ? (m.badlar - m.vv.tasa) * 100 : null]),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 1.1" exportar={exportar} titulo="Tasa promedio ponderada de financiación" subtitulo="Costo real anualizado del descuento de cheques (venta de valores) contra la BADLAR del mes.">
      <Resumen
        valor={tasa(p.vvTasa)}
        referencia={`real / BADLAR ${tasa(p.badlar)}`}
        detalle={`tasa efectiva vs BADLAR · ${p.etiqueta} · ${plata(p.vvVolumen)} vendidos`}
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
        <Ordenable filas={d.meses.filter((m) => !m.futuro)} valores={{
          mes: (m) => m.mes,
          cheques: (m) => m.vv.cheques,
          volumen: (m) => m.vv.volumen,
          plazo: (m) => m.vv.plazo,
          costo: (m) => m.vv.costo,
          tasa: (m) => m.vv.tasa,
          badlar: (m) => m.badlar,
          dif: (m) => (m.vv.tasa !== null && m.badlar !== null ? m.badlar - m.vv.tasa : null),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="cheques" className={th}><Explica text="Cheques de terceros en estado Vendido con fecha de venta en el mes.">Cheques</Explica></Th>
              <Th k="volumen" className={th}><Explica text="Σ monto de los cheques vendidos en el mes.">Volumen</Explica></Th>
              <Th k="plazo" className={th}><Explica text="Promedio de los días entre la fecha de venta y la fecha de pago, ponderado por monto.">Plazo prom.</Explica></Th>
              <Th k="costo" className={th}><Explica text="Debe de la cuenta 4.2.0.50.002 Intereses por descuento del mes.">Costo</Explica></Th>
              <Th k="tasa" className={th}><Explica text="Costo × 365 ÷ Σ (monto de cada cheque × días entre la venta y la fecha de pago).">Tasa efectiva</Explica></Th>
              <Th k="badlar" className={th}><Explica text="Promedio del mes de la BADLAR bancos privados (BCRA).">BADLAR</Explica></Th>
              <Th k="dif" className={th}><Explica text="BADLAR − tasa efectiva. Positiva: la BADLAR era más cara que descontar; negativa: el descuento salió más caro.">Diferencia</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => {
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
        )}
        </Ordenable>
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

  const exportar = (): DocumentoExport => ({
    archivo: 'costo-financiacion-clientes',
    titulo: 'Costo de financiación a mis clientes',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Costo de financiar a los clientes', pct(p.costoClientes === null ? null : p.costoClientes * 100)],
      ['Promedio de los meses cerrados', pct(promedio === null ? null : promedio * 100)],
      ['Cumplimiento', cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`],
      ['DSO efectivo', diasTxt(p.dsoEfectivo)],
      ['DSO comercial', diasTxt(p.dsoComercial)],
      ['Tasa de venta de valores', tasa(p.vvTasa)],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'DSO comercial', formato: 'dias' }, { titulo: 'DSO efectivo', formato: 'dias' }, { titulo: 'Espera cheques', formato: 'dias' }, { titulo: 'Tasa VV', formato: 'pct' }, { titulo: 'Costo', formato: 'pct' }],
        filas: d.meses.filter((m) => !m.futuro).map((m) => [`${etiquetaMes(m.mes)}${m.enCurso ? ' (en curso)' : ''}`, m.dso.cobrado, m.dso.comercial, m.dso.efectivo, m.dso.efectivo !== null && m.dso.comercial !== null ? m.dso.efectivo - m.dso.comercial : null, m.vv.tasa === null ? null : m.vv.tasa * 100, m.costoClientes === null ? null : m.costoClientes * 100]),
      },
      {
        nombre: 'Por cliente',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cliente' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'Plazo acordado', formato: 'dias' }, { titulo: 'DSO comercial', formato: 'dias' }, { titulo: 'DSO efectivo', formato: 'dias' }, { titulo: 'Mora real', formato: 'dias' }],
        filas: p.meses.flatMap((m) =>
          (d.clientes[m.mes] ?? []).map((c) => {
            const plazo = c.montoPlazo > 0 ? c.diasPlazo / c.montoPlazo : null;
            const conPlazo = c.montoPlazo > 0 ? c.diasEfectivoPlazo / c.montoPlazo : null;
            return [etiquetaMes(m.mes), c.cliente, c.cobrado, plazo, c.cobrado > 0 ? c.diasComercial / c.cobrado : null, c.cobrado > 0 ? c.diasEfectivo / c.cobrado : null, plazo !== null && conPlazo !== null ? conPlazo - plazo : null];
          }),
        ),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 1.2" exportar={exportar} titulo="Costo de financiación a mis clientes" subtitulo="(Tasa de venta de valores ÷ 365) × DSO efectivo: lo que cuesta financiar a los clientes desde que se factura hasta que la plata está disponible.">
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
        <Ordenable filas={d.meses.filter((m) => !m.futuro)} valores={{
          mes: (m) => m.mes,
          cobrado: (m) => m.dso.cobrado,
          comercial: (m) => m.dso.comercial,
          efectivo: (m) => m.dso.efectivo,
          espera: (m) => (m.dso.efectivo !== null && m.dso.comercial !== null ? m.dso.efectivo - m.dso.comercial : null),
          tasa: (m) => m.vv.tasa,
          costo: (m) => m.costoClientes,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="cobrado" className={th}><Explica text="Σ monto imputado a facturas en los recibos del mes.">Cobrado</Explica></Th>
              <Th k="comercial" className={th}><Explica text="Días entre la factura y el recibo, ponderado por monto imputado.">DSO comercial</Explica></Th>
              <Th k="efectivo" className={th}><Explica text="Días entre la factura y la disponibilidad de la plata (fecha de pago de los cheques), ponderado por monto imputado.">DSO efectivo</Explica></Th>
              <Th k="espera" className={th}><Explica text="DSO efectivo − DSO comercial: lo que se espera por los cheques diferidos.">Espera cheques</Explica></Th>
              <Th k="tasa" className={th}><Explica text="Tasa efectiva de venta de valores del mes (objetivo 1.1).">Tasa VV</Explica></Th>
              <Th k="costo" className={th}><Explica text="Tasa VV ÷ 365 × DSO efectivo.">Costo</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => (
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
        )}
        </Ordenable>
        {mesSel && (
          <div className="mt-4">
            <p className="mb-2 px-3 text-sm font-semibold text-slate-300">
              Clientes de {etiquetaMes(mesSel)} {mesSel.slice(0, 4)} · ordenados por monto cobrado · {clientes.length} clientes
            </p>
            <div className="max-h-96 overflow-y-auto">
              <Ordenable filas={clientes} valores={{
          cliente: (c) => c.cliente,
          cobrado: (c) => c.cobrado,
          plazo: (c) => (c.montoPlazo > 0 ? c.diasPlazo / c.montoPlazo : null),
          comercial: (c) => (c.cobrado > 0 ? c.diasComercial / c.cobrado : null),
          efectivo: (c) => (c.cobrado > 0 ? c.diasEfectivo / c.cobrado : null),
          mora: (c) => (c.montoPlazo > 0 ? c.diasEfectivoPlazo / c.montoPlazo - c.diasPlazo / c.montoPlazo : null),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    <Th k="cliente" className={thL}>Cliente</Th>
                    <Th k="cobrado" className={th}>Cobrado</Th>
                    <Th k="plazo" className={th}><Explica text="Plazo pactado con el cliente: lo que dice el nombre del término de pago de cada factura ('30, 60 y 90 días' = 60), ponderado por monto. Se lee del nombre porque la definición contable de los términos en Odoo no es confiable.">Plazo acordado</Explica></Th>
                    <Th k="comercial" className={th}><Explica text="Días entre la factura y el recibo.">DSO comercial</Explica></Th>
                    <Th k="efectivo" className={th}><Explica text="Días entre la factura y la disponibilidad de la plata (fecha de pago de los cheques).">DSO efectivo</Explica></Th>
                    <Th k="mora" className={th}><Explica text="DSO efectivo − plazo acordado, calculado sobre las mismas facturas (las que tienen término de pago legible): días de más que tarda la plata respecto de lo pactado.">Mora real</Explica></Th>
                  </tr>
                </thead>
                <tbody>
                  {fs.map((c) => {
                    const plazo = c.montoPlazo > 0 ? c.diasPlazo / c.montoPlazo : null;
                    const efectivo = c.cobrado > 0 ? c.diasEfectivo / c.cobrado : null;
                    const efectivoConPlazo = c.montoPlazo > 0 ? c.diasEfectivoPlazo / c.montoPlazo : null;
                    const mora = plazo !== null && efectivoConPlazo !== null ? efectivoConPlazo - plazo : null;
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
        )}
        </Ordenable>
            </div>
          </div>
        )}
      </Plegable>
    </Objetivo>
  );
}

const sumar = (filas: ContadoProveedor[], f: (x: ContadoProveedor) => number) => filas.reduce((a, x) => a + f(x), 0);

function Card({ titulo, monto, tip }: { titulo: string; monto: number; tip: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-6 py-5">
      <p className="text-xs uppercase tracking-wide text-slate-500">
        <Explica text={tip}>{titulo}</Explica>
      </p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-100">{pesos(monto)}</p>
      <p className="mt-1 text-sm tabular-nums text-slate-400">≈ {pesosM(monto)}</p>
    </div>
  );
}

/** Proveedor químico y mes: notas de débito contra lo que habría costado pagar de contado. */
function DetalleContado({ filas }: { filas: ContadoProveedor[] }) {
  const [abierto, setAbierto] = useState(false);
  const color = (v: number) => (v === 0 ? undefined : colorEstado(v > 0 ? 'rojo' : 'verde'));
  const lectura = (v: number) => (v > 0 ? `perdió ${pesos(v)}` : v < 0 ? `ahorró ${pesos(-v)}` : '—');
  const total = sumar(filas, (x) => x.notasDebito - x.costoContado);
  return (
    <Plegable titulo="¿Convenía pagar de contado? · proveedores químicos (Tibex y G.P.V)" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
      {filas.length === 0 ? (
        <p className="px-3 pt-3 text-sm text-slate-400">No hay pagos ni notas de débito de químicos en el período para esta empresa.</p>
      ) : (
        <Ordenable filas={filas} valores={{
          mes: (x) => x.mes,
          proveedor: (x) => x.proveedor,
          pagado: (x) => x.pagado,
          dias: (x) => x.dias,
          nd: (x) => x.notasDebito,
          contado: (x) => x.costoContado,
          perdido: (x) => x.notasDebito - x.costoContado,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="proveedor" className={thL}>Proveedor</Th>
              <Th k="pagado" className={th}><Explica text="Facturas del proveedor pagadas con órdenes de pago del mes, sin contar las propias notas de débito.">Pagado</Explica></Th>
              <Th k="dias" className={th}><Explica text="Días entre la factura y el cobro de los cheques entregados (o la orden de pago), ponderado por importe.">Plazo</Explica></Th>
              <Th k="nd" className={th}><Explica text="Diferencia de cambio facturada por el proveedor en el mes, neta de IVA y menos notas de crédito.">Notas de débito</Explica></Th>
              <Th k="contado" className={th}><Explica text="Importe × tasa de venta de valores del mes × días ÷ 365.">Costo de contado</Explica></Th>
              <Th k="perdido" className={th}><Explica text="Notas de débito − costo de contado. En rojo: convenía pagar de contado; en verde: convino el plazo.">Perdido / ahorrado</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((x) => (
              <tr key={`${x.mes}-${x.proveedor}`} className="border-t border-slate-800">
                <td className={tdL}>{etiquetaMes(x.mes)}</td>
                <td className={tdL}>{x.proveedor}</td>
                <td className={td}>{pesos(x.pagado)}</td>
                <td className={td}>{diasTxt(x.dias)}</td>
                <td className={td}>{pesos(x.notasDebito)}</td>
                <td className={td}>{pesos(x.costoContado)}</td>
                <td className={`${td} font-semibold`} style={{ color: color(x.notasDebito - x.costoContado) }}>{lectura(x.notasDebito - x.costoContado)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-700 font-semibold text-slate-200">
            <tr>
              <td className={tdL} colSpan={2}>Total</td>
              <td className={td}>{pesos(sumar(filas, (x) => x.pagado))}</td>
              <td className={td} />
              <td className={td}>{pesos(sumar(filas, (x) => x.notasDebito))}</td>
              <td className={td}>{pesos(sumar(filas, (x) => x.costoContado))}</td>
              <td className={td} style={{ color: color(total) }}>{lectura(total)}</td>
            </tr>
          </tfoot>
        </table>
        )}
        </Ordenable>
      )}
      <p className="px-3 pt-3 text-xs text-slate-500">
        Odoo no vincula la nota de débito con su factura: se compara por proveedor y mes. Como la nota suele llegar después del pago, mirá el total del período más que un mes suelto.
      </p>
    </Plegable>
  );
}

/* ───────────────────────────── 1.3 Reducción del costo financiero (proveedores) ───────────────────────────── */

function Proveedores({ d, p }: { d: NumerosFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const anio = d.meses.filter((m) => !m.futuro).reduce((a, m) => a + m.difCambio, 0);
  const delPeriodo = new Set(p.meses.map((m) => m.mes));
  const quimicos = d.contadoQuimicos.filter((x) => delPeriodo.has(x.mes));
  const notas = sumar(quimicos, (x) => x.notasDebito);
  const contado = sumar(quimicos, (x) => x.costoContado);
  const datos = d.meses.map((m) => ({
    nombre: etiquetaMes(m.mes),
    dolar: m.dolar.tna60 === null ? null : Math.round(m.dolar.tna60 * 1000) / 10,
    vv: m.vv.tasa === null ? null : Math.round(m.vv.tasa * 1000) / 10,
  }));
  const lectura = (m: MesNumeros) => (m.dolar.tna60 === null || m.vv.tasa === null ? null : m.dolar.tna60 < m.vv.tasa ? 'plazo' : 'antes');

  const exportar = (): DocumentoExport => ({
    archivo: 'costo-financiero-proveedores',
    titulo: 'Reducción del costo financiero · proveedores',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Notas de débito de químicos', plata(notas)],
      ['Costo de haber pagado de contado', plata(contado)],
      ['Diferencia de cambio del período', plata(p.difCambio)],
      [`Diferencia de cambio acumulada ${d.year}`, plata(anio)],
    ],
    tablas: [
      {
        nombre: 'Contado vs plazo',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Proveedor' }, { titulo: 'Pagado', formato: 'pesos' }, { titulo: 'Plazo', formato: 'dias' }, { titulo: 'Notas de débito', formato: 'pesos' }, { titulo: 'Costo de contado', formato: 'pesos' }, { titulo: 'Perdido (+) / ahorrado (-)', formato: 'pesos' }],
        filas: quimicos.map((x) => [etiquetaMes(x.mes), x.proveedor, x.pagado, x.dias, x.notasDebito, x.costoContado, x.notasDebito - x.costoContado]),
      },
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Dif. de cambio', formato: 'pesos' }, { titulo: 'Dólar cierre', formato: 'dec' }, { titulo: 'Dólar 60 d antes', formato: 'dec' }, { titulo: 'Dólar TNA 60 d', formato: 'pct' }, { titulo: 'Venta de valores', formato: 'pct' }, { titulo: 'Lectura' }],
        filas: d.meses.filter((m) => !m.futuro).map((m) => [`${etiquetaMes(m.mes)}${m.enCurso ? ' (en curso)' : ''}`, m.difCambio, m.dolar.cotizacion, m.dolar.cotizacionBase, m.dolar.tna60 === null ? null : m.dolar.tna60 * 100, m.vv.tasa === null ? null : m.vv.tasa * 100, lectura(m) === 'plazo' ? 'Convenía pagar a plazo' : lectura(m) === 'antes' ? 'Convenía pagar antes con venta de valores' : null]),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 1.3" exportar={exportar} titulo="Reducción del costo financiero · proveedores" subtitulo="¿Convenía pagarle al proveedor en dólares a plazo, o pagarle antes descontando cheques? TNA implícita del dólar a 60 días contra la tasa de venta de valores.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card titulo={`Notas de débito de químicos · ${p.etiqueta.toLowerCase()}`} monto={notas} tip="Diferencia de cambio facturada por Tibex y G.P.V en el período (cuenta 4.2.0.50.009, neta de IVA, menos las notas de crédito): lo que costó pagarles a plazo." />
        <Card titulo={`Costo de haber pagado de contado · ${p.etiqueta.toLowerCase()}`} monto={contado} tip="Lo que habría costado vender valores para pagar esas compras el día de la factura: importe pagado × tasa de venta de valores × días hasta el cobro de los cheques entregados ÷ 365. Si es menor que las notas de débito, convenía pagar de contado." />
        <Card titulo={`Diferencia de cambio · ${p.etiqueta.toLowerCase()}`} monto={p.difCambio} tip="Saldo de la cuenta 4.2.0.50.009 Diferencia de cambio en el período elegido (empresa elegida, sin el asiento de cierre)." />
        <Card titulo={`Diferencia de cambio · acumulado ${d.year}`} monto={anio} tip={`Saldo de la cuenta 4.2.0.50.009 Diferencia de cambio de enero a hoy de ${d.year}.`} />
      </div>
      <DetalleContado filas={quimicos} />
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
        <Ordenable filas={d.meses.filter((m) => !m.futuro)} valores={{
          mes: (m) => m.mes,
          dif: (m) => m.difCambio,
          cierre: (m) => m.dolar.cotizacion,
          base: (m) => m.dolar.cotizacionBase,
          tna: (m) => m.dolar.tna60,
          vv: (m) => m.vv.tasa,
          lectura: (m) => lectura(m),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="dif" className={th}><Explica text="Saldo de la cuenta 4.2.0.50.009 del mes.">Dif. de cambio</Explica></Th>
              <Th k="cierre" className={th}><Explica text="Cotización del dólar en Odoo (Contabilidad > Monedas, USD) al cierre del mes, o hoy si el mes está en curso.">Dólar cierre</Explica></Th>
              <Th k="base" className={th}><Explica text="Cotización del dólar 60 días antes.">Dólar 60 d antes</Explica></Th>
              <Th k="tna" className={th}><Explica text="(dólar cierre − dólar 60 d antes) ÷ dólar 60 d antes × 365 ÷ 60.">Dólar TNA 60 d</Explica></Th>
              <Th k="vv" className={th}><Explica text="Tasa efectiva de venta de valores del mes (objetivo 1.1).">Venta de valores</Explica></Th>
              <Th k="lectura" className={thL}><Explica text="Compara la TNA del dólar a 60 días contra la tasa de venta de valores del mes.">Lectura</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => {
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
        )}
        </Ordenable>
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
  const [empresa, setEmpresa] = useState<EmpresaFinanzas>('ambas');
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : year < thisYear ? 12 : 0;
  // "Acumulado" corta en el último mes cerrado (como en el proyecto de Anto): el mes en curso todavía no tiene todos
  // los gastos bancarios, ventas de cheques ni recibos. Se sigue pudiendo mirar eligiéndolo como mes.
  const idxs = per === 'ACU' && year === thisYear && nMeses > 1 ? idxsForPeriodo(per, nMeses - 1) : idxsForPeriodo(per, nMeses);
  const url = `/api/finanzas-numeros?year=${year}&empresa=${empresa}`;
  const q = useApiQuery<NumerosFinanzas>(['finanzas-numeros', year, empresa], url, { guardado: true });
  const d = q.data;
  const { sincronizando, errorSync, forzarSync } = useForzarSync<NumerosFinanzas>(['finanzas-numeros', year, empresa], `${url}&refresh=1`);
  const p = d ? agregar(idxs.map((i) => d.meses[i]!).filter(Boolean), year) : null;

  return (
    <div className="flex flex-col gap-6">
      <SelectorEmpresa empresa={empresa} onChange={setEmpresa} />
      <CabeceraCosto d={d} year={year} nMeses={nMeses} per={per} idxs={idxs} onYear={setYear} onPer={setPer} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="ml-auto flex flex-col items-end gap-2">
          <BotonSync
            sincronizando={sincronizando}
            onClick={forzarSync}
            title="Vuelve a leer de Odoo (cuentas, cheques y recibos) y la BADLAR del BCRA, sin esperar los 10 minutos de la caché. Tarda unos 15 segundos."
          />
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} actualizando={q.isFetching} />
        </div>
      </div>
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{d && ' Lo que se ve abajo es lo último guardado.'}</p>}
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
