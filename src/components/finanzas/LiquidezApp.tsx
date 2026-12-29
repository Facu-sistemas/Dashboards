import { Fragment, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import type { DocumentoExport } from './exportar-objetivo';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import PeriodPicker, { idxsForPeriodo } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { LiquidezFinanzas, MesLiquidez, MesPresupuestoMp } from '@/lib/odoo/finanzas-liquidez';
import type { TerminoDso } from '@/lib/odoo/finanzas-numeros';
import type { EmpresaFinanzas } from '@/lib/odoo/reference';
import {
  BotonSync,
  Grafico,
  Objetivo,
  Plegable,
  Resumen,
  SelectorEmpresa,
  colorEstado,
  diasTxt,
  estadoCumplimiento,
  etiquetaMes,
  indiceClick,
  n0,
  n2,
  pct,
  pesos,
  pesosM,
  plata,
  Explica,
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
  meses: MesLiquidez[];
  etiqueta: string;
  incluyeEnCurso: boolean;
  previsto: number;
  desvio: number;
  precision: number | null;
  pagadoUrgente: number;
  compradoUrgente: number;
  pagosProveedores: number;
  cierre: MesLiquidez | null;
  fondoOcioso: number | null;
  mp: MesPresupuestoMp[];
  mpPresupuestado: number;
  mpReal: number;
  plazo: number | null;
  efectivo: number | null;
  cobradoPlazo: number;
  enPlazo: number;
  /** DSO por término de pago (plazo pactado), sumado sobre los meses del período. */
  terminos: TerminoDso[];
}

/** Suma el DSO de cada término de pago (agrupado por plazo pactado) a lo largo de varios meses. */
function juntarTerminos(porMes: TerminoDso[][]): TerminoDso[] {
  const g = new Map<number, TerminoDso & { nombres: Map<string, number> }>();
  for (const lista of porMes) {
    for (const t of lista) {
      const x = g.get(t.plazo) ?? { ...t, cobrado: 0, diasEfectivo: 0, enPlazo: 0, nombres: new Map<string, number>() };
      x.cobrado += t.cobrado;
      x.diasEfectivo += t.diasEfectivo;
      x.enPlazo += t.enPlazo;
      x.nombres.set(t.nombre, (x.nombres.get(t.nombre) ?? 0) + t.cobrado);
      g.set(t.plazo, x);
    }
  }
  return [...g.values()]
    .map(({ nombres, ...t }) => ({ ...t, nombre: [...nombres.entries()].sort((a, b) => b[1] - a[1])[0]![0] }))
    .sort((a, b) => a.plazo - b.plazo);
}

function agregar(meses: MesLiquidez[], d: LiquidezFinanzas): Periodo {
  const m = meses.filter((x) => !x.futuro);
  const primero = m[0];
  const ultimo = m[m.length - 1];
  const rango = !primero || !ultimo ? 'sin datos' : primero === ultimo ? `${etiquetaMes(primero.mes)} ${d.year}` : `${etiquetaMes(primero.mes)}–${etiquetaMes(ultimo.mes)} ${d.year}`;
  const previsto = m.reduce((a, x) => a + x.cobrosPrevistos + x.pagosPrevistos, 0);
  const desvio = m.reduce((a, x) => a + Math.abs(x.cobrosReales - x.cobrosPrevistos) + Math.abs(x.pagosReales - x.pagosPrevistos), 0);
  const dias = m.reduce((a, x) => a + (x.fondoOcioso === null ? 0 : x.diasFondo), 0);
  const claves = new Set(m.map((x) => x.mes));
  const mp = d.presupuestoMp.filter((x) => claves.has(x.mes));
  const montoPlazo = m.reduce((a, x) => a + x.montoPlazo, 0);
  const cobrado = m.reduce((a, x) => a + x.cobradoDso, 0);
  return {
    meses: m,
    etiqueta: rango.toUpperCase(),
    incluyeEnCurso: m.some((x) => x.enCurso),
    previsto,
    desvio,
    precision: previsto > 0 ? Math.max(0, 100 - (desvio / previsto) * 100) : null,
    pagadoUrgente: m.reduce((a, x) => a + x.pagadoUrgente, 0),
    compradoUrgente: m.reduce((a, x) => a + x.compradoUrgente, 0),
    pagosProveedores: m.reduce((a, x) => a + x.ordenesProveedor, 0),
    cierre: ultimo ?? null,
    fondoOcioso: dias > 0 ? m.reduce((a, x) => a + (x.fondoOcioso ?? 0) * x.diasFondo, 0) / dias : null,
    mp,
    mpPresupuestado: mp.reduce((a, x) => a + x.presupuestado, 0),
    mpReal: mp.reduce((a, x) => a + x.real, 0),
    plazo: montoPlazo > 0 ? m.reduce((a, x) => a + x.diasPlazo, 0) / montoPlazo : null,
    efectivo: cobrado > 0 ? m.reduce((a, x) => a + x.diasEfectivo, 0) / cobrado : null,
    cobradoPlazo: cobrado,
    enPlazo: m.reduce((a, x) => a + x.enPlazo, 0),
    terminos: juntarTerminos(m.map((x) => d.terminosDso[x.mes] ?? [])),
  };
}

const redondear = (v: number | null, d = 2) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
const mesesConDatos = (d: LiquidezFinanzas) => d.meses.filter((m) => !m.futuro);
const filaMes = (abierto: boolean) => `cursor-pointer border-t border-slate-800 hover:bg-slate-800/40 ${abierto ? 'bg-slate-800/40' : ''}`;
function CeldaMes({ m, abierto }: { m: MesLiquidez | { mes: string; enCurso?: boolean }; abierto: boolean }) {
  return (
    <td className={tdL}>
      <span className="mr-1 text-slate-500">{abierto ? '▾' : '▸'}</span>
      {etiquetaMes(m.mes)}
      {'enCurso' in m && m.enCurso && <span className="ml-1 text-status-yellow">(en curso)</span>}
    </td>
  );
}

/** Estado común: plegable abierto + mes desplegado, y abrir un mes desde el click en el gráfico. */
function useDetalle(meses: { mes: string; futuro?: boolean }[]) {
  const [abierto, setAbierto] = useState(false);
  const [mesAbierto, setMesAbierto] = useState<string | null>(null);
  const abrirMes = (i: number | null) => {
    const m = i === null ? null : meses[i];
    if (!m || m.futuro) return;
    setAbierto(true);
    setMesAbierto(m.mes);
  };
  const alternarMes = (mes: string) => setMesAbierto((v) => (v === mes ? null : mes));
  return { abierto, setAbierto, mesAbierto, abrirMes, alternarMes };
}

/* ───────────────────────────── 2.1 Precisión del cash flow ───────────────────────────── */

const precisionDe = (previsto: number, real: number) => (previsto > 0 ? Math.max(0, 100 - (Math.abs(real - previsto) / previsto) * 100) : null);

function PrecisionCashFlow({ d, p }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const det = useDetalle(d.meses);
  const datos = d.meses.map((m) => ({
    nombre: etiquetaMes(m.mes),
    total: m.enCurso ? null : redondear(m.precision, 1),
    cobros: m.futuro || m.enCurso ? null : redondear(precisionDe(m.cobrosPrevistos, m.cobrosReales), 1),
    pagos: m.futuro || m.enCurso ? null : redondear(precisionDe(m.pagosPrevistos, m.pagosReales), 1),
  }));
  const exportar = (): DocumentoExport => ({
    archivo: 'precision-cash-flow',
    titulo: 'Precisión del cash flow',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Precisión', pct(p.precision, 1)],
      ['Precisión de cobros', pct(precisionDe(p.meses.reduce((a, x) => a + x.cobrosPrevistos, 0), p.meses.reduce((a, x) => a + x.cobrosReales, 0)), 1)],
      ['Desvío', plata(p.desvio)],
      ['Previsto (cobros + pagos)', plata(p.previsto)],
    ],
    tablas: [
      {
        nombre: 'Previsto contra real',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cobros previstos', formato: 'pesos' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'Pagos previstos', formato: 'pesos' }, { titulo: 'Pagado', formato: 'pesos' }, { titulo: 'Precisión', formato: 'pct' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.cobrosPrevistos, m.cobrosReales, m.pagosPrevistos, m.pagosReales, m.precision]),
      },
      {
        nombre: 'Real por medio',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cobrado en efectivo', formato: 'pesos' }, { titulo: 'Cobrado por banco', formato: 'pesos' }, { titulo: 'Cobrado en cheques', formato: 'pesos' }, { titulo: 'Pagado en efectivo', formato: 'pesos' }, { titulo: 'Pagado por banco', formato: 'pesos' }, { titulo: 'Pagado con cheques', formato: 'pesos' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.cobrado.efectivo, m.cobrado.banco, m.cobrado.cheque, m.pagado.efectivo, m.pagado.banco, m.pagado.cheque]),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.1" exportar={exportar} titulo="Precisión del cash flow" subtitulo="Qué tan cerca estuvo la plata que entró y salió de lo que se esperaba para el mes, con cada cliente a su plazo pactado (30, 60, 90, 120 días…). 100% = entró y salió exactamente lo previsto.">
      <Resumen
        valor={pct(p.precision, 1)}
        referencia="de precisión"
        detalle={`acumulado ${p.etiqueta} · desvío ${plata(p.desvio)} sobre ${plata(p.previsto)} previstos`}
        hint={
          'Cobros previstos: cada factura de cliente repartida en las cuotas de su término de pago pactado (el plazo se lee del nombre del término, ver 2.6). Las notas de crédito y las facturas sin plazo legible van a su vencimiento.\nPagos previstos: cuotas de las facturas de proveedor por su vencimiento, más el presupuesto de lo que se paga por asiento (sueldos, cargas…).\nReal: la base de tesorería (efectivo, banco y cheques), con los filtros de Apuntes contables que usa Finanzas. Los préstamos no cuentan como cobranza.\nPrecisión = 100 − (|cobros reales − previstos| + |pagos reales − previstos|) ÷ (cobros previstos + pagos previstos) × 100.'
        }
        lateral={{
          valor: pct(p.previsto > 0 ? precisionDe(p.meses.reduce((a, x) => a + x.cobrosPrevistos, 0), p.meses.reduce((a, x) => a + x.cobrosReales, 0)) : null, 0),
          etiqueta: 'precisión de cobros',
          hint: 'Solo cobranzas: 100 − |cobros reales − cobros previstos según el plazo pactado| ÷ cobros previstos × 100.',
        }}
      />
      <Grafico titulo={`Precisión mes a mes ${d.year}`} ayuda="Total, solo cobros y solo pagos. El mes en curso no se dibuja (está en la tabla). Mirá la tabla de abajo para ver previsto contra real de cada mes.">
        <LineChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => det.abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pct(v == null ? null : Number(v), 1), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Line dataKey="total" name="Total" stroke={t.primary} strokeWidth={2.5} dot={{ r: 5 }} isAnimationActive={false} />
          <Line dataKey="cobros" name="Cobros" stroke={t.axisSecondary} strokeWidth={1.5} strokeDasharray="5 4" dot={{ r: 3 }} isAnimationActive={false} />
          <Line dataKey="pagos" name="Pagos" stroke={t.warn} strokeWidth={1.5} strokeDasharray="5 4" dot={{ r: 3 }} isAnimationActive={false} />
        </LineChart>
      </Grafico>
      {(
        [
          { titulo: 'Cobros: previsto contra real', ayuda: 'Lo que había que cobrar según el plazo de cada factura, contra lo cobrado en efectivo, banco y cheques (por su fecha de pago).', prev: 'cobrosPrevistos', real: 'cobrosReales' },
          { titulo: 'Pagos: previsto contra real', ayuda: 'Cuotas de proveedores y presupuesto de sueldos y cargas, contra todo lo pagado en efectivo, banco y cheques.', prev: 'pagosPrevistos', real: 'pagosReales' },
        ] as const
      ).map((g) => (
        <Grafico key={g.titulo} titulo={`${g.titulo} ${d.year}`} ayuda={g.ayuda} alto={320}>
          <BarChart data={d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), previsto: m.futuro ? null : Math.round(m[g.prev]), real: m.futuro ? null : Math.round(m[g.real]) }))} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
            <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
            <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={(v) => `${n0.format(Number(v) / 1_000_000)} M`} />
            <Tooltip {...tooltipProps(t)} formatter={(v, n) => [v == null ? '—' : pesos(Number(v)), n]} />
            <Legend wrapperStyle={{ fontSize: 14 }} />
            <Bar dataKey="previsto" name="Previsto" fill={t.axisSecondary} isAnimationActive={false} />
            <Bar dataKey="real" name="Real" fill={t.primary} isAnimationActive={false} />
          </BarChart>
        </Grafico>
      ))}
      <Plegable titulo="Previsto contra real por mes" abierto={det.abierto} onToggle={() => det.setAbierto((v) => !v)}>
        <Ordenable filas={mesesConDatos(d)} valores={{
          mes: (m) => m.mes,
          cobrosPrev: (m) => m.cobrosPrevistos,
          cobrado: (m) => m.cobrosReales,
          pagosPrev: (m) => m.pagosPrevistos,
          pagado: (m) => m.pagosReales,
          precision: (m) => m.precision,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="cobrosPrev" className={th}><Explica text="Facturas de clientes en las cuotas de su plazo pactado.">Cobros previstos</Explica></Th>
              <Th k="cobrado" className={th}><Explica text="Cobrado en efectivo, banco y cheques (por fecha de pago del cheque). Click en la fila para verlo por medio.">Cobrado</Explica></Th>
              <Th k="pagosPrev" className={th}><Explica text="Cuotas de facturas de proveedor que vencen en el mes más el presupuesto de lo que se paga por asiento.">Pagos previstos</Explica></Th>
              <Th k="pagado" className={th}><Explica text="Todo lo pagado en efectivo, banco y cheques. Click en la fila para verlo por medio.">Pagado</Explica></Th>
              <Th k="precision" className={th}>Precisión</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => (
              <Fragment key={m.mes}>
                <tr className={filaMes(det.mesAbierto === m.mes)} onClick={() => det.alternarMes(m.mes)}>
                  <CeldaMes m={m} abierto={det.mesAbierto === m.mes} />
                  <td className={td}>{pesos(m.cobrosPrevistos)}</td>
                  <td className={td}>{pesos(m.cobrosReales)}</td>
                  <td className={td}>{pesos(m.pagosPrevistos)}</td>
                  <td className={td}>{pesos(m.pagosReales)}</td>
                  <td className={`${td} font-semibold`} style={{ color: colorEstado(estadoCumplimiento(m.precision === null ? null : m.precision >= 90 ? 100 : m.precision >= 80 ? 95 : 0)) }}>
                    {pct(m.precision, 1)}
                  </td>
                </tr>
                {det.mesAbierto === m.mes &&
                  (
                    [
                      ['Efectivo', 'efectivo'],
                      ['Banco', 'banco'],
                      ['Cheques', 'cheque'],
                    ] as const
                  ).map(([nombre, medio]) => (
                    <tr key={medio} className="bg-slate-950/40 text-slate-400">
                      <td className={`${tdL} pl-6`} colSpan={2}>{nombre}</td>
                      <td className={td}>{pesos(m.cobrado[medio])}</td>
                      <td className={td} />
                      <td className={td}>{pesos(m.pagado[medio])}</td>
                      <td className={td} />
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

/* ───────────────────────────── 2.2 Financiación no planificada ───────────────────────────── */

function FinanciacionNoPlanificada({ d, p }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const datos = d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), comprado: m.futuro ? null : Math.round(m.compradoUrgente), pagado: m.futuro ? null : Math.round(m.pagadoUrgente) }));
  const primera = d.urgentes.length ? d.urgentes[d.urgentes.length - 1]!.fecha : null;
  const exportar = (): DocumentoExport => ({
    archivo: 'financiacion-no-planificada',
    titulo: 'Financiación no planificada',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Pagado de compras urgentes', plata(p.pagadoUrgente)],
      ['Comprado urgente', plata(p.compradoUrgente)],
      ['Pagado a proveedores en total', plata(p.pagosProveedores)],
      ['% de lo pagado a proveedores', pct(p.pagosProveedores > 0 ? (p.pagadoUrgente / p.pagosProveedores) * 100 : null, 2)],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Comprado urgente', formato: 'pesos' }, { titulo: 'Pagado urgente', formato: 'pesos' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.compradoUrgente, m.pagadoUrgente]),
      },
      {
        nombre: 'Órdenes urgentes',
        columnas: [{ titulo: 'Orden' }, { titulo: 'Fecha' }, { titulo: 'Proveedor' }, { titulo: 'Motivo' }, { titulo: 'Comprado', formato: 'pesos' }, { titulo: 'Pagado', formato: 'pesos' }, { titulo: 'Pagos' }],
        filas: d.urgentes.map((o) => [o.orden, o.fecha.split('-').reverse().join('/'), o.proveedor, o.motivo || null, o.comprado, o.pagado, o.pagos.map((x) => `${x.fecha.split('-').reverse().join('/')} ${pesos(x.monto)}`).join(' · ') || 'sin pagos']),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.2" exportar={exportar} titulo="Financiación no planificada" subtitulo="Cuánto se pagó de las compras no planificadas (órdenes de compra marcadas como urgentes). Una cosa es comprar y otra es pagar.">
      <Resumen
        valor={pesos(p.pagadoUrgente)}
        valorCorto={pesosM(p.pagadoUrgente)}
        referencia={`pagados · ${pct(p.pagosProveedores > 0 ? (p.pagadoUrgente / p.pagosProveedores) * 100 : null, 2)} de lo pagado a proveedores`}
        detalle={`acumulado ${p.etiqueta} · ${plata(p.pagosProveedores)} pagados a proveedores en total`}
        hint={
          'Órdenes de compra confirmadas con "Urgencia" = Sí (campo de Studio x_studio_urgencia, el mismo de la card Compras urgentes del Tablero central).\nPagado: lo conciliado de sus facturas de proveedor, por fecha de la conciliación con la orden de pago.\n% = pagado de urgentes ÷ total de órdenes de pago a proveedores del período.'
        }
        lateral={{ valor: pesos(p.compradoUrgente), etiqueta: 'comprado urgente', hint: 'Total de las órdenes de compra urgentes del período, por fecha de la orden, en pesos (las de dólares, al tipo de cambio de la orden).' }}
      />
      {primera && primera > `${d.year}-01-31` && (
        <p className="text-sm text-status-yellow">La marca de urgencia en las órdenes de compra se usa desde el {primera.split('-').reverse().join('/')}: los meses anteriores dan 0 porque no hay órdenes marcadas, no porque no haya habido compras urgentes.</p>
      )}
      <Grafico titulo={`Comprado y pagado de urgencia ${d.year}`} ayuda="Comprado por fecha de la orden; pagado por fecha del pago.">
        <BarChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={(v) => `${n0.format(Number(v) / 1_000_000)} M`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [v == null ? '—' : pesos(Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Bar dataKey="comprado" name="Comprado" fill={t.axisSecondary} isAnimationActive={false} />
          <Bar dataKey="pagado" name="Pagado" fill={t.primary} isAnimationActive={false} />
        </BarChart>
      </Grafico>
      <Plegable titulo={`Órdenes urgentes (${d.urgentes.length})`} abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <Ordenable filas={d.urgentes} valores={{
          orden: (o) => o.orden,
          fecha: (o) => o.fecha,
          proveedor: (o) => o.proveedor,
          motivo: (o) => o.motivo,
          comprado: (o) => o.comprado,
          pagado: (o) => o.pagado,
          pagos: (o) => o.pagos[0]?.fecha,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="orden" className={thL}>Orden</Th>
              <Th k="fecha" className={thL}>Fecha</Th>
              <Th k="proveedor" className={thL}>Proveedor</Th>
              <Th k="motivo" className={thL}><Explica text="Motivo que cargó el comprador en la orden (x_studio_motivo).">Motivo</Explica></Th>
              <Th k="comprado" className={th}>Comprado</Th>
              <Th k="pagado" className={th}>Pagado</Th>
              <Th k="pagos" className={thL}><Explica text="Fecha de cada pago conciliado con las facturas de la orden.">Pagos</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((o) => (
              <tr key={o.orden} className="border-t border-slate-800">
                <td className={`${tdL} font-mono text-xs`}>{o.orden}</td>
                <td className={tdL}>{o.fecha.split('-').reverse().join('/')}</td>
                <td className={`${tdL} max-w-[16rem] truncate`} title={o.proveedor}>{o.proveedor}</td>
                <td className={`${tdL} max-w-[16rem] truncate`} title={o.motivo}>{o.motivo || '—'}</td>
                <td className={td}>{pesos(o.comprado)}</td>
                <td className={td}>{o.pagado > 0 ? pesos(o.pagado) : '—'}</td>
                <td className={`${tdL} text-xs text-slate-400`}>{o.pagos.map((x) => `${x.fecha.split('-').reverse().join('/')} ${pesos(x.monto)}`).join(' · ') || 'sin pagos'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
        </Ordenable>
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 2.3 Cobertura de liquidez ───────────────────────────── */

function CoberturaLiquidez({ d, p }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const det = useDetalle(d.meses);
  const c = p.cierre;
  const datos = d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), coeficiente: m.enCurso ? null : redondear(m.coeficiente) }));
  const entra = (m: MesLiquidez) => m.efectivoInicial + m.cobertura.cobros;
  const sale = (m: MesLiquidez) => m.cobertura.salidas;
  const exportar = (): DocumentoExport => ({
    archivo: 'cobertura-de-liquidez',
    titulo: 'Cobertura de liquidez',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Cobertura', c?.coeficiente == null ? '—' : n2.format(c.coeficiente)],
      ['Mes', c ? `${etiquetaMes(c.mes)} (${c.esReal ? 'real' : 'proyectado'})` : '—'],
      ['Efectivo al empezar el mes', c ? plata(c.efectivoInicial) : '—'],
      ['Entra', c ? plata(c.cobertura.cobros) : '—'],
      ['Sale', c ? plata(c.cobertura.salidas) : '—'],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Efectivo inicial', formato: 'pesos' }, { titulo: 'Entra', formato: 'pesos' }, { titulo: 'Sale', formato: 'pesos' }, { titulo: 'Sobra / falta', formato: 'pesos' }, { titulo: 'Cobertura', formato: 'dec' }, { titulo: 'Base' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.efectivoInicial, m.cobertura.cobros, m.cobertura.salidas, entra(m) - sale(m), m.coeficiente, m.esReal ? 'Real' : 'Proyectado']),
      },
      {
        nombre: 'Por concepto',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Concepto' }, { titulo: 'Entra', formato: 'pesos' }, { titulo: 'Sale', formato: 'pesos' }],
        filas: p.meses.flatMap((m) =>
          m.esReal
            ? [
                [etiquetaMes(m.mes), 'Cobrado en efectivo', m.cobrado.efectivo, null],
                [etiquetaMes(m.mes), 'Cobrado por banco', m.cobrado.banco, null],
                [etiquetaMes(m.mes), 'Cobrado en cheques', m.cobrado.cheque, null],
                [etiquetaMes(m.mes), 'Préstamos', m.prestamos, null],
                [etiquetaMes(m.mes), 'Pagado en efectivo', null, m.pagado.efectivo],
                [etiquetaMes(m.mes), 'Pagado por banco', null, m.pagado.banco],
                [etiquetaMes(m.mes), 'Pagado con cheques', null, m.pagado.cheque],
              ]
            : m.partidas.map((x) => [etiquetaMes(m.mes), `Presupuesto: ${x.nombre}`, null, x.monto]),
        ),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.3" exportar={exportar} titulo="Cobertura de liquidez" subtitulo="Con lo que había en caja más lo que entra en el mes, cuántas veces se cubre lo que sale. Los meses cerrados con lo real; el mes en curso, con lo proyectado. Por debajo de 1 no alcanza.">
      <Resumen
        valor={c?.coeficiente == null ? '—' : n2.format(c.coeficiente)}
        referencia={c ? `en ${etiquetaMes(c.mes)} (${c.esReal ? 'real' : 'proyectado'})` : ''}
        detalle={c ? `disponible ${plata(entra(c))} ÷ a pagar ${plata(sale(c))}` : 'sin datos'}
        hint={
          '(Efectivo al empezar el mes + lo que entra) ÷ lo que sale.\nMeses cerrados (real): la base de tesorería, con los préstamos incluidos en lo que entra.\nMes en curso (proyectado): cobros y pagos previstos del 2.1.\nEfectivo: cuenta 1.1.0.10.001 de las dos empresas.\nEn un período de varios meses se muestra el último.'
        }
      />
      <Grafico titulo={`Cobertura de liquidez ${d.year}`} ayuda="Mes a mes. La línea punteada marca 1: alcanza justo. Click en un mes para ver el detalle.">
        <LineChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => det.abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} domain={[0, 'auto']} tickFormatter={(v) => n2.format(Number(v))} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [v == null ? '—' : n2.format(Number(v)), n]} />
          <ReferenceLine y={1} stroke={t.warn} strokeDasharray="4 4" label={{ value: '1,00', fill: t.warn, fontSize: 13, position: 'insideTopRight' }} />
          <Line dataKey="coeficiente" name="Cobertura" stroke={t.primary} strokeWidth={2.5} dot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </Grafico>
      <Plegable titulo="Lo que entra y lo que sale por mes" abierto={det.abierto} onToggle={() => det.setAbierto((v) => !v)}>
        <Ordenable filas={mesesConDatos(d)} valores={{
          mes: (m) => m.mes,
          inicial: (m) => m.efectivoInicial,
          entra: (m) => m.cobertura.cobros,
          sale: (m) => m.cobertura.salidas,
          sobra: (m) => entra(m) - sale(m),
          cobertura: (m) => m.coeficiente,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="inicial" className={th}><Explica text="Saldo de la cuenta Efectivo de las dos empresas al empezar el mes.">Efectivo inicial</Explica></Th>
              <Th k="entra" className={th}><Explica text="Mes cerrado: cobrado en efectivo, banco y cheques, más préstamos. Proyectado: cobros previstos.">Entra</Explica></Th>
              <Th k="sale" className={th}><Explica text="Mes cerrado: todo lo pagado. Proyectado: cuotas de proveedores más presupuesto de sueldos y cargas.">Sale</Explica></Th>
              <Th k="sobra" className={th}><Explica text="Efectivo inicial + lo que entra − lo que sale.">Sobra / falta</Explica></Th>
              <Th k="cobertura" className={th}>Cobertura</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => (
              <Fragment key={m.mes}>
                <tr className={filaMes(det.mesAbierto === m.mes)} onClick={() => det.alternarMes(m.mes)}>
                  <CeldaMes m={m} abierto={det.mesAbierto === m.mes} />
                  <td className={td}>{pesos(m.efectivoInicial)}</td>
                  <td className={td}>{pesos(m.cobertura.cobros)}</td>
                  <td className={td}>{pesos(m.cobertura.salidas)}</td>
                  <td className={td} style={{ color: colorEstado(entra(m) >= sale(m) ? 'verde' : 'rojo') }}>{pesos(entra(m) - sale(m))}</td>
                  <td className={`${td} font-semibold text-slate-100`}>{m.coeficiente === null ? '—' : n2.format(m.coeficiente)}</td>
                </tr>
                {det.mesAbierto === m.mes &&
                  (m.esReal
                    ? [
                        ['Cobrado en efectivo', m.cobrado.efectivo, null],
                        ['Cobrado por banco', m.cobrado.banco, null],
                        ['Cobrado en cheques', m.cobrado.cheque, null],
                        ['Préstamos', m.prestamos, null],
                        ['Pagado en efectivo', null, m.pagado.efectivo],
                        ['Pagado por banco', null, m.pagado.banco],
                        ['Pagado con cheques', null, m.pagado.cheque],
                      ]
                    : m.partidas.map((x) => [`Presupuesto: ${x.nombre}`, null, x.monto])
                  ).map(([nombre, ingreso, egreso]) => (
                    <tr key={String(nombre)} className="bg-slate-950/40 text-slate-400">
                      <td className={`${tdL} pl-6`} colSpan={2}>{nombre}</td>
                      <td className={td}>{typeof ingreso === 'number' ? pesos(ingreso) : ''}</td>
                      <td className={td}>{typeof egreso === 'number' ? pesos(egreso) : ''}</td>
                      <td className={td} colSpan={2} />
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

/* ───────────────────────────── 2.4 Fondo ocioso promedio ───────────────────────────── */

function FondoOcioso({ d, p }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const det = useDetalle(d.meses);
  const datos = d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), fondo: m.fondoOcioso === null ? null : Math.round(m.fondoOcioso) }));
  const exportar = (): DocumentoExport => ({
    archivo: 'fondo-ocioso',
    titulo: 'Fondo ocioso promedio',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Saldo diario promedio', p.fondoOcioso === null ? '—' : plata(p.fondoOcioso)],
      ['Cuentas', d.cuentasFondo.map((x) => `${x.codigo} ${x.nombre}`).join(', ')],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Días', formato: 'num' }, { titulo: 'Promedio', formato: 'pesos' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.diasFondo, m.fondoOcioso]),
      },
      {
        nombre: 'Por empresa',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cuenta' }, { titulo: 'Promedio', formato: 'pesos' }],
        filas: p.meses.flatMap((m) => m.fondoPorCuenta.map((c) => [etiquetaMes(m.mes), `${c.codigo} ${c.nombre}`, c.promedio])),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.4" exportar={exportar} titulo="Fondo ocioso promedio" subtitulo="Saldo promedio de cada día del mes de la cuenta Efectivo de Frontera Living más la de Presupuesto. Sin objetivo: es el cálculo.">
      <Resumen
        valor={p.fondoOcioso === null ? '—' : pesos(p.fondoOcioso)}
        valorCorto={p.fondoOcioso === null ? undefined : pesosM(p.fondoOcioso)}
        referencia="saldo diario promedio"
        detalle={`${p.etiqueta}${p.incluyeEnCurso ? ' (el mes en curso, hasta hoy)' : ''}`}
        hint={`Cuenta ${d.cuentasFondo.map((c) => `${c.codigo} ${c.nombre}`).join(', ')} de Frontera Living S.A más la de Presupuesto. Una da negativo y la otra positivo: la diferencia es la plata disponible.\nSe reconstruye el saldo al cierre de cada día (saldo inicial + movimientos confirmados) y se promedia sobre los días del período, incluidos fines de semana y feriados.`}
      />
      <Grafico titulo={`Fondo ocioso promedio por mes ${d.year}`} ayuda="Click en un mes para ver el promedio de cada empresa.">
        <BarChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => det.abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={(v) => `${n0.format(Number(v) / 1_000_000)} M`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [v == null ? '—' : pesos(Number(v)), n]} />
          <Bar dataKey="fondo" name="Fondo ocioso promedio" fill={t.primary} isAnimationActive={false} />
        </BarChart>
      </Grafico>
      <Plegable titulo="Promedio por mes y por empresa" abierto={det.abierto} onToggle={() => det.setAbierto((v) => !v)}>
        <Ordenable filas={mesesConDatos(d)} valores={{
          mes: (m) => m.mes,
          dias: (m) => m.diasFondo,
          promedio: (m) => m.fondoOcioso,
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="dias" className={th}><Explica text="Días que entran en el promedio (todos los del mes; el mes en curso, hasta hoy).">Días</Explica></Th>
              <Th k="promedio" className={th}>Promedio</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => (
              <Fragment key={m.mes}>
                <tr className={filaMes(det.mesAbierto === m.mes)} onClick={() => det.alternarMes(m.mes)}>
                  <CeldaMes m={m} abierto={det.mesAbierto === m.mes} />
                  <td className={td}>{m.diasFondo}</td>
                  <td className={`${td} font-semibold text-slate-100`}>{m.fondoOcioso === null ? '—' : pesos(m.fondoOcioso)}</td>
                </tr>
                {det.mesAbierto === m.mes &&
                  m.fondoPorCuenta.map((c) => (
                    <tr key={c.nombre} className="bg-slate-950/40 text-slate-400">
                      <td className={`${tdL} pl-6`} colSpan={2}>
                        <span className="mr-2 font-mono text-xs text-slate-500">{c.codigo}</span>
                        {c.nombre}
                      </td>
                      <td className={td}>{pesos(c.promedio)}</td>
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

/* ───────────────────────────── 2.5 Cumplimiento del presupuesto de compra ───────────────────────────── */

function PresupuestoCompra({ d, p }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  const det = useDetalle(d.presupuestoMp);
  const cumplimiento = p.mpReal > 0 ? (p.mpPresupuestado / p.mpReal) * 100 : null;
  const datos = d.presupuestoMp.map((m) => ({ nombre: `${etiquetaMes(m.mes)}${m.tipo === 'retro' ? '*' : ''}`, presupuestado: Math.round(m.presupuestado), real: Math.round(m.real) }));
  const exportar = (): DocumentoExport => ({
    archivo: 'cumplimiento-presupuesto-de-compra',
    titulo: 'Cumplimiento del presupuesto de compra',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['Comprado (real)', p.mp.length ? plata(p.mpReal) : '—'],
      ['Presupuestado', p.mp.length ? plata(p.mpPresupuestado) : '—'],
      ['Cumplimiento', cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`],
    ],
    tablas: [
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Base' }, { titulo: 'Presupuestado', formato: 'pesos' }, { titulo: 'Real', formato: 'pesos' }, { titulo: 'Cumplimiento', formato: 'pct' }],
        filas: d.presupuestoMp.map((m) => [etiquetaMes(m.mes), m.tipo === 'retro' ? 'Prueba retrospectiva' : m.version ?? 'Versión aprobada', m.presupuestado, m.real, m.real > 0 ? (m.presupuestado / m.real) * 100 : null]),
      },
      {
        nombre: 'Por categoría',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Categoría' }, { titulo: 'Presupuestado', formato: 'pesos' }, { titulo: 'Real', formato: 'pesos' }],
        filas: d.presupuestoMp.flatMap((m) => m.categorias.map((x) => [etiquetaMes(m.mes), x.categoria, x.presupuestado, x.real])),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.5" exportar={exportar} titulo="Cumplimiento del presupuesto de compra" subtitulo="Solo materia prima. Presupuestado ÷ real × 100, de los meses que mide Compras > Presupuesto y cumplimiento MP.">
      <Resumen
        valor={p.mp.length ? pesos(p.mpReal) : '—'}
        valorCorto={p.mp.length ? pesosM(p.mpReal) : undefined}
        referencia={p.mp.length ? `comprado / ${plata(p.mpPresupuestado)} presupuestado` : 'sin meses medidos en el período'}
        detalle={p.mp.length ? `meses medidos: ${p.mp.map((m) => etiquetaMes(m.mes)).join(', ')}` : 'el presupuesto de MP se mide desde julio 2026'}
        cumplimiento={cumplimiento}
        hint={`Datos del tablero Compras > Presupuesto y cumplimiento MP (${d.presupuestoMpOrigen === 'publicado' ? 'última versión publicada' : 'foto del libro de Compras'}).\nPresupuestado: compra aprobada del mes + lo entrante comprometido al aprobar, a costo de la versión.\nReal: llegadas físicas del mes.\nJulio a septiembre son prueba retrospectiva (lo que el modelo habría indicado, sin presupuesto aprobado); desde octubre, contra la versión aprobada vigente.`}
        hintCumplimiento="Presupuestado ÷ real × 100. Más de 100% = se compró menos de lo presupuestado. El tablero de Compras lo muestra al revés (real ÷ presupuestado)."
      />
      <Grafico titulo="Presupuestado contra real por mes" ayuda="* prueba retrospectiva (sin presupuesto aprobado). Click en un mes para ver el detalle por categoría.">
        <BarChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => det.abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={(v) => `${n0.format(Number(v) / 1_000_000)} M`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [v == null ? '—' : pesos(Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Bar dataKey="presupuestado" name="Presupuestado" fill={t.axisSecondary} isAnimationActive={false} />
          <Bar dataKey="real" name="Real" fill={t.primary} isAnimationActive={false} />
        </BarChart>
      </Grafico>
      <Plegable titulo="Detalle por mes y por categoría" abierto={det.abierto} onToggle={() => det.setAbierto((v) => !v)}>
        <Ordenable filas={d.presupuestoMp} valores={{
          mes: (m) => m.mes,
          base: (m) => (m.tipo === 'retro' ? 'Prueba retrospectiva' : m.version ?? 'Versión aprobada'),
          presupuestado: (m) => m.presupuestado,
          real: (m) => m.real,
          cumplimiento: (m) => (m.real > 0 ? m.presupuestado / m.real : null),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes</Th>
              <Th k="base" className={thL}>Base</Th>
              <Th k="presupuestado" className={th}>Presupuestado</Th>
              <Th k="real" className={th}>Real</Th>
              <Th k="cumplimiento" className={th}>Cumplimiento</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => {
              const c = m.real > 0 ? (m.presupuestado / m.real) * 100 : null;
              return (
                <Fragment key={m.mes}>
                  <tr className={filaMes(det.mesAbierto === m.mes)} onClick={() => det.alternarMes(m.mes)}>
                    <CeldaMes m={m} abierto={det.mesAbierto === m.mes} />
                    <td className={`${tdL} text-slate-400`}>{m.tipo === 'retro' ? 'Prueba retrospectiva' : m.version ?? 'Versión aprobada'}</td>
                    <td className={td}>{pesos(m.presupuestado)}</td>
                    <td className={td}>{pesos(m.real)}</td>
                    <td className={`${td} font-semibold`} style={{ color: colorEstado(estadoCumplimiento(c)) }}>
                      {c === null ? '—' : `${n0.format(c)}%`}
                    </td>
                  </tr>
                  {det.mesAbierto === m.mes &&
                    m.categorias.map((x) => (
                      <tr key={x.categoria} className="bg-slate-950/40 text-slate-400">
                        <td className={`${tdL} pl-6`} colSpan={2}>
                          {x.categoria}
                        </td>
                        <td className={td}>{pesos(x.presupuestado)}</td>
                        <td className={td}>{pesos(x.real)}</td>
                        <td className={td}>{x.real > 0 ? `${n0.format((x.presupuestado / x.real) * 100)}%` : '—'}</td>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        )}
        </Ordenable>
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 2.6 Cumplimiento de plazos acordados ───────────────────────────── */

/** Cumplimiento = plazo pactado ÷ días que tardó la plata en estar disponible (100% o más = llegó dentro del plazo). */
const cumplimientoPlazo = (plazo: number | null, efectivo: number | null) => (plazo !== null && efectivo !== null && efectivo > 0 ? (plazo / efectivo) * 100 : null);
const etiquetaPlazo = (dias: number) => (dias === 0 ? 'Contado' : `${n0.format(dias)} d`);

function PlazosAcordados({ d, p: delTab }: { d: LiquidezFinanzas; p: Periodo }) {
  const t = useChartTheme();
  // Filtro propio de mes; vacío = el período elegido arriba.
  const [mesFiltro, setMesFiltro] = useState('');
  const elegido = d.meses.find((m) => m.mes === mesFiltro && !m.futuro);
  const p = elegido ? agregar([elegido], d) : delTab;
  const det = useDetalle(d.meses);
  const [abiertoTerminos, setAbiertoTerminos] = useState(false);
  const cumplimiento = cumplimientoPlazo(p.plazo, p.efectivo);
  const datos = d.meses.map((m) => ({ nombre: etiquetaMes(m.mes), plazo: m.enCurso ? null : redondear(m.plazoAcordado, 1), efectivo: m.enCurso ? null : redondear(m.dsoEfectivo, 1) }));
  const porTermino = p.terminos.map((x) => ({
    nombre: etiquetaPlazo(x.plazo),
    termino: x.nombre,
    plazo: x.plazo,
    efectivo: x.cobrado > 0 ? redondear(x.diasEfectivo / x.cobrado, 1) : null,
    cobrado: x.cobrado,
  }));
  const pctEnPlazo = p.cobradoPlazo > 0 ? (p.enPlazo / p.cobradoPlazo) * 100 : null;
  const exportar = (): DocumentoExport => ({
    archivo: 'cumplimiento-plazos-acordados',
    titulo: 'Cumplimiento de plazos acordados',
    subtitulo: `${nombreEmpresa(d.empresa)} · ${p.etiqueta}`,
    resumen: [
      ['DSO efectivo', diasTxt(p.efectivo)],
      ['Plazo acordado', diasTxt(p.plazo)],
      ['Cumplimiento', cumplimiento === null ? '—' : `${n0.format(cumplimiento)}%`],
      ['Cobrado dentro del plazo', pct(pctEnPlazo, 0)],
    ],
    tablas: [
      {
        nombre: 'Por término de pago',
        columnas: [{ titulo: 'Término de pago' }, { titulo: 'Plazo acordado', formato: 'dias' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'DSO efectivo', formato: 'dias' }, { titulo: 'Mora', formato: 'dias' }, { titulo: 'Dentro del plazo', formato: 'pct' }, { titulo: 'Cumplimiento', formato: 'pct' }],
        filas: p.terminos.map((x) => {
          const ef = x.cobrado > 0 ? x.diasEfectivo / x.cobrado : null;
          return [x.nombre, x.plazo, x.cobrado, ef, ef !== null ? ef - x.plazo : null, x.cobrado > 0 ? (x.enPlazo / x.cobrado) * 100 : null, cumplimientoPlazo(x.plazo, ef)];
        }),
      },
      {
        nombre: 'Por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'Plazo acordado', formato: 'dias' }, { titulo: 'DSO efectivo', formato: 'dias' }, { titulo: 'Mora', formato: 'dias' }, { titulo: 'Dentro del plazo', formato: 'pct' }, { titulo: 'Cumplimiento', formato: 'pct' }],
        filas: p.meses.map((m) => [etiquetaMes(m.mes), m.cobradoDso, m.plazoAcordado, m.dsoEfectivo, m.plazoAcordado !== null && m.dsoEfectivo !== null ? m.dsoEfectivo - m.plazoAcordado : null, m.cobradoDso > 0 ? (m.enPlazo / m.cobradoDso) * 100 : null, cumplimientoPlazo(m.plazoAcordado, m.dsoEfectivo)]),
      },
      {
        nombre: 'Por cliente',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Cliente' }, { titulo: 'Cobrado', formato: 'pesos' }, { titulo: 'Plazo acordado', formato: 'dias' }, { titulo: 'DSO efectivo', formato: 'dias' }, { titulo: 'Mora', formato: 'dias' }],
        filas: p.meses.flatMap((m) =>
          (d.clientesDso[m.mes] ?? [])
            .filter((x) => x.montoPlazo > 0)
            .map((x) => [etiquetaMes(m.mes), x.cliente, x.montoPlazo, x.diasPlazo / x.montoPlazo, x.diasEfectivoPlazo / x.montoPlazo, x.diasEfectivoPlazo / x.montoPlazo - x.diasPlazo / x.montoPlazo]),
        ),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 2.6" exportar={exportar} titulo="Cumplimiento de plazos acordados" subtitulo="Plazo pactado con cada cliente (30, 60, 90, 120 días…) contra el DSO efectivo: días desde la factura hasta que la plata está disponible.">
      <label className="flex w-fit items-center gap-2 text-sm text-slate-400">
        Mes
        <select value={mesFiltro} onChange={(e) => setMesFiltro(e.target.value)} className="h-9 rounded border border-slate-700 bg-slate-900 px-2 text-sm text-slate-200">
          <option value="">Período de arriba ({delTab.etiqueta.toLowerCase()})</option>
          {mesesConDatos(d).map((m) => (
            <option key={m.mes} value={m.mes}>
              {etiquetaMes(m.mes)} {d.year}
              {m.enCurso ? ' (en curso)' : ''}
            </option>
          ))}
        </select>
      </label>
      <Resumen
        valor={diasTxt(p.efectivo)}
        referencia={`real / plazo acordado ${diasTxt(p.plazo)}`}
        detalle={`acumulado ${p.etiqueta} · ${p.plazo !== null && p.efectivo !== null ? `${n0.format(p.efectivo - p.plazo)} días de mora promedio` : ''} · ${pct(pctEnPlazo, 0)} de lo cobrado llegó dentro del plazo`}
        cumplimiento={cumplimiento}
        hint={
          'Los mismos recibos de clientes que Finanzas > Costos financieros (empresa elegida), por mes del recibo, y solo las facturas cuyo término de pago dice un plazo.\nPlazo acordado: el que dice el NOMBRE del término de pago de cada factura (promedio de sus cuotas: "30, 60, 90 y 120 días" = 75 d), ponderado por el monto imputado. Se lee del nombre porque la definición contable de los términos en Odoo no es confiable ("30 Days" está definido a 20 días y los de varias cuotas, a una sola cuota de 20 días).\nDSO efectivo: días entre la factura y la disponibilidad del recibo (fecha de cobro de sus cheques, o la del recibo para la parte que no es cheque), ponderado por el monto imputado, de esas mismas facturas.\n"Dentro del plazo": monto cuyo DSO efectivo fue menor o igual al plazo de su factura.'
        }
        hintCumplimiento="Plazo acordado ÷ DSO efectivo × 100. 100% o más = la plata llega dentro del plazo acordado."
      />
      <Grafico titulo={`Plazo acordado contra DSO efectivo ${d.year}`} ayuda="Promedio ponderado de todos los clientes, mes a mes. El mes en curso no se dibuja (está en la tabla). Click en un mes para ver el detalle por cliente.">
        <LineChart data={datos} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} onClick={(s) => det.abrirMes(indiceClick(s))} style={{ cursor: 'pointer' }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} tickFormatter={(v) => `${v} d`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [diasTxt(v == null ? null : Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Line dataKey="plazo" name="Plazo acordado (meta)" stroke={t.warn} strokeDasharray="5 4" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
          <Line dataKey="efectivo" name="DSO efectivo (real)" stroke={t.primary} strokeWidth={2.5} dot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </Grafico>
      <Grafico
        titulo={`Por término de pago · ${p.etiqueta}`}
        ayuda="Cada grupo de clientes según lo que se pactó: contado, 30, 60, 90, 120 días… Para cada uno, el plazo pactado contra los días que tardó de verdad la plata. Ancho de la barra de abajo = qué parte de lo cobrado es de ese término."
        alto={340}
      >
        <BarChart data={porTermino} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={52} tickFormatter={(v) => `${v} d`} />
          <Tooltip
            {...tooltipProps(t)}
            labelFormatter={(_, items) => {
              const x = items?.[0]?.payload as { termino?: string; cobrado?: number } | undefined;
              return x ? `${x.termino} · ${pesosM(x.cobrado ?? 0)} cobrados` : '';
            }}
            formatter={(v, n) => [diasTxt(v == null ? null : Number(v)), n]}
          />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Bar dataKey="plazo" name="Plazo acordado" fill={t.warn} isAnimationActive={false} />
          <Bar dataKey="efectivo" name="DSO efectivo" fill={t.primary} isAnimationActive={false} />
        </BarChart>
      </Grafico>
      <Plegable titulo="Detalle por término de pago" abierto={abiertoTerminos} onToggle={() => setAbiertoTerminos((v) => !v)}>
        <Ordenable filas={p.terminos} valores={{
          termino: (x) => x.nombre,
          plazo: (x) => x.plazo,
          cobrado: (x) => x.cobrado,
          pctCobrado: (x) => x.cobrado,
          dso: (x) => (x.cobrado > 0 ? x.diasEfectivo / x.cobrado : null),
          mora: (x) => (x.cobrado > 0 ? x.diasEfectivo / x.cobrado - x.plazo : null),
          enPlazo: (x) => (x.cobrado > 0 ? x.enPlazo / x.cobrado : null),
          cumplimiento: (x) => cumplimientoPlazo(x.plazo, (x.cobrado > 0 ? x.diasEfectivo / x.cobrado : null)),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="termino" className={thL}><Explica text="Nombre del término de pago más usado dentro del grupo (los términos con el mismo plazo promedio van juntos).">Término de pago</Explica></Th>
              <Th k="plazo" className={th}>Plazo acordado</Th>
              <Th k="cobrado" className={th}><Explica text="Monto imputado a facturas de ese término en los recibos del período.">Cobrado</Explica></Th>
              <Th k="pctCobrado" className={th}>% del cobrado</Th>
              <Th k="dso" className={th}>DSO efectivo</Th>
              <Th k="mora" className={th}><Explica text="DSO efectivo − plazo acordado. Positivo = la plata llegó después del plazo.">Mora</Explica></Th>
              <Th k="enPlazo" className={th}><Explica text="Monto cuyo DSO efectivo fue menor o igual al plazo pactado de su factura.">Dentro del plazo</Explica></Th>
              <Th k="cumplimiento" className={th}>Cumplimiento</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((x) => {
              const ef = x.cobrado > 0 ? x.diasEfectivo / x.cobrado : null;
              const c = cumplimientoPlazo(x.plazo, ef);
              return (
                <tr key={x.plazo} className="border-t border-slate-800">
                  <td className={`${tdL} max-w-[22rem] truncate`} title={x.nombre}>
                    {x.nombre}
                  </td>
                  <td className={td}>{diasTxt(x.plazo)}</td>
                  <td className={td}>{pesos(x.cobrado)}</td>
                  <td className={td}>{pct(p.cobradoPlazo > 0 ? (x.cobrado / p.cobradoPlazo) * 100 : null, 1)}</td>
                  <td className={td}>{diasTxt(ef)}</td>
                  <td className={td}>{ef !== null ? diasTxt(ef - x.plazo) : '—'}</td>
                  <td className={td}>{pct(x.cobrado > 0 ? (x.enPlazo / x.cobrado) * 100 : null, 0)}</td>
                  <td className={`${td} font-semibold`} style={{ color: colorEstado(estadoCumplimiento(c)) }}>
                    {c === null ? '—' : `${n0.format(c)}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
        </Ordenable>
      </Plegable>
      <Plegable titulo="Detalle por mes y por cliente" abierto={det.abierto} onToggle={() => det.setAbierto((v) => !v)}>
        <Ordenable filas={mesesConDatos(d)} valores={{
          mes: (m) => m.mes,
          cobrado: (m) => m.cobradoDso,
          plazo: (m) => m.plazoAcordado,
          dso: (m) => m.dsoEfectivo,
          mora: (m) => (m.plazoAcordado !== null && m.dsoEfectivo !== null ? m.dsoEfectivo - m.plazoAcordado : null),
          enPlazo: (m) => (m.cobradoDso > 0 ? m.enPlazo / m.cobradoDso : null),
          cumplimiento: (m) => cumplimientoPlazo(m.plazoAcordado, m.dsoEfectivo),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="mes" className={thL}>Mes / cliente</Th>
              <Th k="cobrado" className={th}><Explica text="Monto imputado a facturas con término de pago legible, en los recibos del mes.">Cobrado</Explica></Th>
              <Th k="plazo" className={th}>Plazo acordado</Th>
              <Th k="dso" className={th}>DSO efectivo</Th>
              <Th k="mora" className={th}><Explica text="DSO efectivo − plazo acordado. Positivo = la plata llegó después del plazo.">Mora</Explica></Th>
              <Th k="enPlazo" className={th}><Explica text="Monto cuyo DSO efectivo fue menor o igual al plazo pactado de su factura.">Dentro del plazo</Explica></Th>
              <Th k="cumplimiento" className={th}>Cumplimiento</Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((m) => {
              const c = cumplimientoPlazo(m.plazoAcordado, m.dsoEfectivo);
              return (
                <Fragment key={m.mes}>
                  <tr className={filaMes(det.mesAbierto === m.mes)} onClick={() => det.alternarMes(m.mes)}>
                    <CeldaMes m={m} abierto={det.mesAbierto === m.mes} />
                    <td className={td}>{pesos(m.cobradoDso)}</td>
                    <td className={td}>{diasTxt(m.plazoAcordado)}</td>
                    <td className={td}>{diasTxt(m.dsoEfectivo)}</td>
                    <td className={td}>{m.plazoAcordado !== null && m.dsoEfectivo !== null ? diasTxt(m.dsoEfectivo - m.plazoAcordado) : '—'}</td>
                    <td className={td}>{pct(m.cobradoDso > 0 ? (m.enPlazo / m.cobradoDso) * 100 : null, 0)}</td>
                    <td className={`${td} font-semibold`} style={{ color: colorEstado(estadoCumplimiento(c)) }}>
                      {c === null ? '—' : `${n0.format(c)}%`}
                    </td>
                  </tr>
                  {det.mesAbierto === m.mes &&
                    (d.clientesDso[m.mes] ?? [])
                      .filter((x) => x.montoPlazo > 0)
                      .slice(0, 40)
                      .map((x) => {
                        const plazo = x.diasPlazo / x.montoPlazo;
                        const ef = x.diasEfectivoPlazo / x.montoPlazo;
                        const cc = cumplimientoPlazo(plazo, ef);
                        return (
                          <tr key={x.cliente} className="bg-slate-950/40 text-slate-400">
                            <td className={`${tdL} max-w-[20rem] truncate pl-6`} title={x.cliente}>
                              {x.cliente}
                            </td>
                            <td className={td}>{pesos(x.montoPlazo)}</td>
                            <td className={td}>{diasTxt(plazo)}</td>
                            <td className={td}>{diasTxt(ef)}</td>
                            <td className={td}>{diasTxt(ef - plazo)}</td>
                            <td className={td} />
                            <td className={td} style={{ color: colorEstado(estadoCumplimiento(cc)) }}>
                              {cc === null ? '—' : `${n0.format(cc)}%`}
                            </td>
                          </tr>
                        );
                      })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        )}
        </Ordenable>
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
  // Como en Números: "Acumulado" corta en el último mes cerrado; el mes en curso se puede mirar eligiéndolo.
  const idxs = per === 'ACU' && year === thisYear && nMeses > 1 ? idxsForPeriodo(per, nMeses - 1) : idxsForPeriodo(per, nMeses);
  const url = `/api/finanzas-liquidez?year=${year}&empresa=${empresa}`;
  const q = useApiQuery<LiquidezFinanzas>(['finanzas-liquidez', year, empresa], url, { guardado: true });
  const d = q.data;
  const { sincronizando, errorSync, forzarSync } = useForzarSync<LiquidezFinanzas>(['finanzas-liquidez', year, empresa], `${url}&refresh=1`);
  const p = d ? agregar(idxs.map((i) => d.meses[i]!).filter(Boolean), d) : null;

  return (
    <div className="flex flex-col gap-6">
      <SelectorEmpresa empresa={empresa} onChange={setEmpresa} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker nMeses={nMeses} periodo={per} onChange={setPer} anio={year} onAnioChange={setYear} />
        <div className="flex flex-col items-end gap-2">
          <BotonSync
            sincronizando={sincronizando}
            onClick={forzarSync}
            title="Vuelve a leer de Odoo (facturas, pagos, libro mayor, órdenes de compra y recibos) sin esperar los 10 minutos de la caché. Tarda unos 20 segundos."
          />
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} actualizando={q.isFetching} />
        </div>
      </div>
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{d && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {q.isLoading && !d && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-400">Leyendo facturas, pagos, libro mayor y recibos de Odoo (tarda unos 20 segundos la primera vez)…</p>
          <div className="h-72 w-full animate-pulse-slow rounded-xl bg-slate-800/60" />
        </div>
      )}
      {d && p && (
        <>
          {p.incluyeEnCurso && <p className="text-xs text-status-yellow">El período incluye el mes en curso: los pagos, recibos y saldos se siguen cargando, así que los valores pueden cambiar.</p>}
          <div className="flex flex-col gap-8">
            <PrecisionCashFlow d={d} p={p} />
            <FinanciacionNoPlanificada d={d} p={p} />
            <CoberturaLiquidez d={d} p={p} />
            <FondoOcioso d={d} p={p} />
            <PresupuestoCompra d={d} p={p} />
            <PlazosAcordados d={d} p={p} />
          </div>
        </>
      )}
    </div>
  );
}

export default function LiquidezApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
