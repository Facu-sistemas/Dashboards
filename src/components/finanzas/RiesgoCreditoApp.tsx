import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import type { DocumentoExport } from './exportar-objetivo';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { EmpresaFinanzas } from '@/lib/odoo/reference';
import type { RiesgoCredito, ClaveTramo, ClienteVencido, Empresa, FotoDatos } from '@/lib/odoo/finanzas-credito';
import type { CarteraCorte, PuntoHistorico } from '@/lib/odoo/finanzas-credito-historico';
import type { FotoCredito } from '@/lib/supabase/finanzas-credito-fotos';
import {
  BotonSync,
  Explica,
  Grafico,
  MESES,
  Objetivo,
  Ordenable,
  Plegable,
  Resumen,
  SelectorEmpresa,
  Th,
  n0,
  pct,
  pesos,
  pesosM,
  plata,
  td,
  tdL,
  th,
  thL,
  tooltipProps,
  useForzarSync,
  type ValorOrden,
} from './objetivos-ui';

type Datos = RiesgoCredito & { fotosDisponible: boolean; fotos: FotoCredito[] };

/** Nombres y explicaciones de cada empresa (el selector es el mismo de Presupuestos y Liquidez: SelectorEmpresa). */
const EMPRESAS: { clave: Empresa; etiqueta: string; hint: string }[] = [
  { clave: 'todas', etiqueta: 'Ambas empresas', hint: 'Frontera Living (facturas) y Presupuesto juntas.' },
  { clave: 'factura', etiqueta: 'Frontera Living (facturas)', hint: 'Documentos de la compañía Frontera Living S.A: factura real, venta a plazo.' },
  { clave: 'presupuesto', etiqueta: 'Presupuesto', hint: 'Documentos de la compañía Presupuesto: se cobran contado, se trabajan distinto que una factura.' },
];
/** El selector compartido habla 'ambas / frontera / presupuesto'; la API de esta pestaña, 'todas / factura / presupuesto'. */
const EMPRESA_API: Record<EmpresaFinanzas, Empresa> = { ambas: 'todas', frontera: 'factura', presupuesto: 'presupuesto' };
const nombreEmpresa = (e: Empresa) => EMPRESAS.find((x) => x.clave === e)!.etiqueta;
/** Cartera de un corte semanal para la empresa elegida. */
const vista = (p: PuntoHistorico, e: Empresa): CarteraCorte => (e === 'todas' ? p : p.porEmpresa[e]);

/** Histórico semanal reconstruido desde Odoo (null mientras carga). En una misma fecha manda la foto congelada. */
type Hist = PuntoHistorico[] | null;
const NOTA_HIST = 'Lo reconstruido se calculó hacia atrás con los pagos y cheques que Odoo tiene hoy (cada semana desde enero); las fotos congeladas son el dato de ese día.';

interface FilaSerie {
  fecha: string;
  nombre: string;
  [k: string]: string | number | null;
}
function serie(hist: Hist, fotos: FotoCredito[], deHist: (p: PuntoHistorico) => Record<string, number | null>, deFoto: (f: FotoCredito) => Record<string, number | null>): FilaSerie[] {
  const filas = new Map<string, FilaSerie>();
  const fila = (fecha: string) => {
    let f = filas.get(fecha);
    if (!f) {
      f = { fecha, nombre: `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}` };
      filas.set(fecha, f);
    }
    return f;
  };
  for (const p of hist ?? []) Object.assign(fila(p.fecha), deHist(p));
  for (const f of fotos) Object.assign(fila(f.fecha), deFoto(f));
  return [...filas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}
/** Meta del tablero: cartera vencida de 15% o menos. */
const OBJETIVO_VENCIDA = 15;

/** Promedio de los cortes semanales de cada mes (así lo muestra el tablero: "promedio semanal por mes"). */
function promedioPorMes(hist: Hist, empresa: Empresa): { mes: string; pct: number; semanas: number }[] {
  const por = new Map<string, number[]>();
  for (const p of hist ?? []) {
    const v = vista(p, empresa).pctVencida;
    if (v !== null) por.set(p.fecha.slice(0, 7), [...(por.get(p.fecha.slice(0, 7)) ?? []), v]);
  }
  return [...por.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, v]) => ({ mes, pct: v.reduce((s, x) => s + x, 0) / v.length, semanas: v.length }));
}

const r2 = (v: number | null) => (v === null ? null : Number(v.toFixed(2)));
const rm = (v: number | null) => (v === null ? null : Math.round(v));
const pesosONada = (v: number | null) => (v === null ? '—' : pesos(v));
const numONada = (v: number | null) => (v === null ? '—' : n0.format(v));

const fechaCorta = (iso: string) => iso.split('-').reverse().join('/');
const mesLargo = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const millones = (v: unknown) => `${n0.format(Number(v) / 1_000_000)} M`;

/** Tabla ordenable armada desde una lista de columnas: cada una dice cómo se muestra y con qué dato se ordena. */
interface Col<T> {
  k: string;
  titulo: string;
  hint?: string;
  izq?: boolean;
  valor: (f: T) => ValorOrden;
  ver?: (f: T) => ReactNode;
}
function Tabla<T>({ filas, cols, clave, vacio }: { filas: T[]; cols: Col<T>[]; clave: (f: T) => string | number; vacio?: string }) {
  if (filas.length === 0) return <p className="px-3 py-4 text-sm text-slate-500">{vacio ?? 'Sin datos.'}</p>;
  return (
    <Ordenable filas={filas} valores={Object.fromEntries(cols.map((c) => [c.k, c.valor]))}>
      {(fs) => (
        <table className="w-full text-[15px] text-slate-300">
          <thead className="text-slate-400">
            <tr>
              {cols.map((c) => (
                <Th key={c.k} k={c.k} className={c.izq ? thL : th}>
                  {c.hint ? <Explica text={c.hint}>{c.titulo}</Explica> : c.titulo}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {fs.map((f) => (
              <tr key={clave(f)}>
                {cols.map((c) => (
                  <td key={c.k} className={c.izq ? tdL : td}>
                    {c.ver ? c.ver(f) : (c.valor(f) as ReactNode)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Ordenable>
  );
}

const tramoColor = (t: ReturnType<typeof useChartTheme>): Record<ClaveTramo, string> => ({ d30: t.mutedBar, d60: t.warn, d90: t.secondary, d90mas: t.danger });
const TRAMO_NOMBRE: Record<ClaveTramo, string> = { d30: '1 a 30 días', d60: '31 a 60 días', d90: '61 a 90 días', d90mas: 'Más de 90 días' };

/* ───────────────────────────── 3.0 Incobrabilidad ───────────────────────────── */

function Incobrabilidad({ d, hist, congelar, empresa }: { d: Datos; hist: Hist; congelar: ReactNode; empresa: Empresa }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const c = d.cartera;
  const meses = d.meses;
  const promMes = promedioPorMes(hist, empresa);
  const filtrada = empresa !== 'todas';
  const ultimo = hist && hist.length > 0 ? hist[hist.length - 1]! : null;
  const exportar = (): DocumentoExport => ({
    archivo: 'incobrabilidad',
    titulo: 'Gestión de riesgo crediticio: incobrabilidad',
    subtitulo: `Cartera al ${fechaCorta(d.asOf)} · ${nombreEmpresa(empresa)}`,
    resumen: [
      ['Cartera vencida sobre cartera total', pct(c.pctVencida, 2)],
      ['Cartera vencida', plata(c.vencida)],
      ['Cartera total abierta', plata(c.abierta)],
      ['Facturas vencidas / abiertas', `${n0.format(c.facturasVencidas)} / ${n0.format(c.facturasAbiertas)}`],
    ],
    tablas: [
      {
        nombre: 'Promedio semanal por mes',
        columnas: [{ titulo: 'Mes' }, { titulo: '% vencida (promedio)', formato: 'pct' }, { titulo: 'Objetivo', formato: 'pct' }, { titulo: 'Semanas', formato: 'num' }],
        filas: promMes.map((m) => [mesLargo(m.mes), m.pct, OBJETIVO_VENCIDA, m.semanas]),
      },
      {
        nombre: 'Por mes de factura',
        columnas: [{ titulo: 'Mes' }, { titulo: 'Facturado', formato: 'pesos' }, { titulo: 'Sin cobrar hoy', formato: 'pesos' }, { titulo: 'Vencido hoy', formato: 'pesos' }, { titulo: '% vencido', formato: 'pct' }],
        filas: meses.map((m) => [mesLargo(m.mes), m.facturado, m.abiertoHoy, m.vencidoHoy, m.pct]),
      },
      {
        nombre: 'Semana a semana (reconstruido)',
        columnas: [{ titulo: 'Fecha' }, { titulo: 'Cartera total', formato: 'pesos' }, { titulo: 'Vencida', formato: 'pesos' }, { titulo: '% vencida', formato: 'pct' }],
        filas: (hist ?? []).map((p) => [fechaCorta(p.fecha), vista(p, empresa).carteraAbierta, vista(p, empresa).vencida, vista(p, empresa).pctVencida]),
      },
      {
        nombre: 'Fotos congeladas',
        columnas: [{ titulo: 'Fecha' }, { titulo: 'Cartera total', formato: 'pesos' }, { titulo: 'Vencida', formato: 'pesos' }, { titulo: '% vencida', formato: 'pct' }, { titulo: 'Congelada por' }],
        filas: filtrada ? [] : d.fotos.map((f) => [fechaCorta(f.fecha), f.datos.carteraAbierta, f.datos.vencida, f.datos.pctVencida, f.creadoPor]),
      },
    ],
  });
  const semanal = serie(hist, filtrada ? [] : d.fotos.filter((f) => !f.datos.reconstruida), (p) => ({ recon: r2(vista(p, empresa).pctVencida) }), (f) => ({ foto: r2(f.datos.pctVencida) }));

  return (
    <Objetivo numero="Objetivo 3.0" titulo="Gestión de riesgo crediticio" subtitulo="Qué porcentaje de lo que nos deben ya está vencido, mes a mes y semana a semana." exportar={exportar}>
      <Resumen
        valor={pct(c.pctVencida, 2)}
        referencia={`de la cartera está vencida (objetivo ${OBJETIVO_VENCIDA}% o menos)`}
        detalle={`${plata(c.vencida)} vencidos de ${plata(c.abierta)} que nos deben, en ${n0.format(c.facturasVencidas)} de ${n0.format(c.facturasAbiertas)} facturas abiertas.`}
        hint={`Cartera vencida ÷ cartera total. Cartera = facturas de clientes publicadas con pago pendiente o parcial (saldo sin cobrar). Vencida = las que tienen vencimiento anterior a hoy (${fechaCorta(d.asOf)}). Mismos criterios que el filtro "Vencidas por cliente" de Odoo: no cuenta a los clientes que ese filtro excluye ni a las empresas del grupo.`}
        lateral={{ valor: n0.format(c.clientesVencidos), etiqueta: 'clientes con deuda vencida', hint: `De ${n0.format(c.clientesConDeuda)} clientes con facturas abiertas, cuántos tienen al menos una vencida.` }}
      />
      {ultimo && (
        <div className="grid gap-3 sm:grid-cols-2">
          {(['factura', 'presupuesto'] as const).map((k) => {
            const v = ultimo.porEmpresa[k];
            return (
              <div key={k} className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3">
                <p className="text-sm font-semibold text-slate-300">
                  <Explica text={EMPRESAS.find((x) => x.clave === k)!.hint}>{nombreEmpresa(k)}</Explica>
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-100">{pct(v.pctVencida, 1)} <span className="text-base font-normal text-slate-400">vencida</span></p>
                <p className="text-sm text-slate-400">{plata(v.vencida)} de {plata(v.carteraAbierta)}</p>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-400">
        <p>
          El número de arriba se mueve todos los días (si se cobra una factura grande baja). Para dejar registro, <strong className="text-slate-200">congelá los datos</strong> una vez por semana: queda la foto de ese día{filtrada ? ' (siempre del total, aunque estés mirando una sola empresa)' : ''}.
        </p>
        {congelar}
      </div>

      <Grafico
        titulo={`% de cartera vencida, promedio semanal por mes${filtrada ? ` · ${nombreEmpresa(empresa)}` : ''}`}
        ayuda={`Promedio de los cortes semanales de cada mes (cartera vencida ÷ cartera total). Objetivo: ${OBJETIVO_VENCIDA}% o menos. El mes en curso promedia las semanas que van. ${NOTA_HIST}`}
        alto={320}
      >
        <BarChart data={promMes.map((m) => ({ nombre: mesLargo(m.mes), pct: Number(m.pct.toFixed(1)) }))} margin={{ top: 18, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={14} />
          <YAxis stroke={t.axis} fontSize={14} width={48} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v) => [pct(Number(v), 1), '% vencida (promedio)']} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <ReferenceLine y={OBJETIVO_VENCIDA} stroke={t.warn} strokeDasharray="5 4" label={{ value: `Objetivo ${OBJETIVO_VENCIDA}%`, fill: t.warn, fontSize: 12, position: 'insideTopRight' }} />
          <Bar dataKey="pct" name="% vencida (promedio)" fill={t.danger} isAnimationActive={false} />
        </BarChart>
      </Grafico>

      <Grafico
        titulo="Evolución semana a semana"
        ayuda={`Cartera vencida sobre cartera total cada semana desde enero. ${NOTA_HIST}`}
        alto={300}
      >
        <LineChart data={semanal} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={13} interval="preserveStartEnd" minTickGap={18} />
          <YAxis stroke={t.axis} fontSize={14} width={48} tickFormatter={(v) => `${v}%`} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pct(Number(v), 2), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Line type="monotone" dataKey="recon" name="Reconstruido" stroke={t.axisSecondary} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey="foto" name="Foto congelada" stroke={t.danger} strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
        </LineChart>
      </Grafico>

      <Plegable titulo="Detalle por mes de factura" abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <Tabla
          filas={meses}
          clave={(m) => m.mes}
          cols={[
            { k: 'mes', titulo: 'Mes', izq: true, valor: (m) => m.mes, ver: (m) => mesLargo(m.mes) },
            { k: 'fac', titulo: 'Facturado', hint: 'Facturas de clientes publicadas en el mes, con IVA.', valor: (m) => m.facturado, ver: (m) => pesos(m.facturado) },
            { k: 'ab', titulo: 'Sin cobrar hoy', hint: 'Lo que falta cobrar de esas facturas, vencido o no.', valor: (m) => m.abiertoHoy, ver: (m) => pesos(m.abiertoHoy) },
            { k: 'ven', titulo: 'Vencido hoy', hint: 'Lo que falta cobrar de esas facturas y ya pasó su vencimiento.', valor: (m) => m.vencidoHoy, ver: (m) => pesos(m.vencidoHoy) },
            { k: 'pct', titulo: '% vencido', hint: 'Vencido hoy ÷ facturado ese mes.', valor: (m) => m.pct, ver: (m) => pct(m.pct, 2) },
          ]}
        />
      </Plegable>
    </Objetivo>
  );
}

/** Cartera vencida por cliente; cada fila se abre y muestra sus facturas y presupuestos vencidos (con el mes de la factura). */
/** Padding horizontal más chico para la tabla de clientes (tiene 9 columnas y se pasaba del ancho del panel). */
const compacto = (c: string) => c.replace('px-3', 'px-2');
function ClientesVencidos({ clientes }: { clientes: ClienteVencido[] }) {
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const alternar = (id: number) =>
    setAbiertos((a) => {
      const n = new Set(a);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  if (clientes.length === 0) return <p className="px-3 py-4 text-sm text-slate-500">Ningún cliente con deuda vencida.</p>;
  const cols: Col<ClienteVencido>[] = [
    { k: 'cli', titulo: 'Cliente', izq: true, hint: 'Click en la fila para ver sus facturas y presupuestos vencidos.', valor: (c) => c.nombre },
    { k: 'ab', titulo: 'Cartera abierta', hint: 'Todo lo que el cliente debe en facturas y presupuestos, vencido o no.', valor: (c) => c.carteraAbierta, ver: (c) => pesos(c.carteraAbierta) },
    { k: 'ven', titulo: 'Vencida', valor: (c) => c.vencida, ver: (c) => pesos(c.vencida) },
    { k: 'd30', titulo: '1–30', valor: (c) => c.d30, ver: (c) => pesos(c.d30) },
    { k: 'd60', titulo: '31–60', valor: (c) => c.d60, ver: (c) => pesos(c.d60) },
    { k: 'd90', titulo: '61–90', valor: (c) => c.d90, ver: (c) => pesos(c.d90) },
    { k: 'd90m', titulo: '+90', valor: (c) => c.d90mas, ver: (c) => pesos(c.d90mas) },
    { k: 'dias', titulo: 'Atraso máx.', hint: 'Días de atraso de su documento vencido más viejo.', valor: (c) => c.diasMaxVencido, ver: (c) => `${n0.format(c.diasMaxVencido)} d` },
    { k: 'pct', titulo: '% vencido', hint: 'Vencida ÷ cartera abierta del cliente.', valor: (c) => c.pctVencido, ver: (c) => pct(c.pctVencido, 1) },
  ];
  return (
    <Ordenable filas={clientes} valores={Object.fromEntries(cols.map((c) => [c.k, c.valor]))}>
      {(fs) => (
        <table className="w-full text-[15px] text-slate-300">
          <thead className="text-slate-400">
            <tr>
              {cols.map((c) => (
                <Th key={c.k} k={c.k} className={compacto(c.izq ? thL : th)}>
                  {c.hint ? <Explica text={c.hint}>{c.titulo}</Explica> : c.titulo}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {fs.map((c) => {
              const abierto = abiertos.has(c.partnerId);
              return (
                <>
                  <tr key={c.partnerId} onClick={() => alternar(c.partnerId)} className="cursor-pointer hover:bg-slate-800/40" aria-expanded={abierto}>
                    {cols.map((col, i) => (
                      <td key={col.k} className={compacto(col.izq ? tdL : td)}>
                        {i === 0 && <span className={`mr-2 inline-block text-slate-500 transition-transform ${abierto ? 'rotate-90' : ''}`}>›</span>}
                        {col.ver ? col.ver(c) : (col.valor(c) as ReactNode)}
                      </td>
                    ))}
                  </tr>
                  {abierto && (
                    <tr key={`${c.partnerId}-det`}>
                      <td colSpan={cols.length} className="bg-slate-950/50 px-3 py-3">
                        <table className="w-full text-[15px] text-slate-300">
                          <thead className="text-slate-400">
                            <tr>
                              <th className={compacto(thL)}>Tipo</th>
                              <th className={compacto(thL)}>Número</th>
                              <th className={compacto(thL)}>Mes de la factura</th>
                              <th className={compacto(thL)}>Vence</th>
                              <th className={compacto(th)}>Atraso</th>
                              <th className={compacto(th)}>Saldo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {c.documentos.map((x) => (
                              <tr key={x.id}>
                                <td className={compacto(tdL)}>
                                  <span className={`rounded px-2 py-0.5 text-sm font-medium ${x.tipo === 'Presupuesto' ? 'bg-status-yellow/25 text-slate-100' : 'bg-brand-500/20 text-slate-100'}`}>{x.tipo}</span>
                                </td>
                                <td className={compacto(tdL)}>{x.numero}</td>
                                <td className={compacto(tdL)}>{x.mes ? mesLargo(x.mes) : '—'}</td>
                                <td className={compacto(tdL)}>{fechaCorta(x.vence)}</td>
                                <td className={compacto(td)}>{n0.format(x.atraso)} d</td>
                                <td className={compacto(td)}>{pesos(x.saldo)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      )}
    </Ordenable>
  );
}

/* ───────────────────────────── 3.1 Cartera vencida por antigüedad ───────────────────────────── */

function CarteraPorAntiguedad({ d, hist, empresa }: { d: Datos; hist: Hist; empresa: Empresa }) {
  const t = useChartTheme();
  const colores = tramoColor(t);
  const [abierto, setAbierto] = useState(false);
  const mas90 = d.tramos.find((x) => x.clave === 'd90mas')!;
  const exportar = (): DocumentoExport => ({
    archivo: 'cartera-vencida-antiguedad',
    titulo: 'Cartera vencida por antigüedad',
    subtitulo: `Cartera al ${fechaCorta(d.asOf)} · ${nombreEmpresa(empresa)}`,
    resumen: [
      ['Vencida más de 90 días', `${plata(mas90.monto)} (${pct(mas90.pct, 2)} de la cartera)`],
      ...d.tramos.map((x) => [x.etiqueta, `${plata(x.monto)} · ${pct(x.pct, 2)} · ${n0.format(x.facturas)} facturas`] as [string, string]),
    ],
    tablas: [
      {
        nombre: 'Por tramo',
        columnas: [{ titulo: 'Tramo' }, { titulo: 'Monto', formato: 'pesos' }, { titulo: 'Facturas', formato: 'num' }, { titulo: '% de la cartera', formato: 'pct' }],
        filas: d.tramos.map((x) => [x.etiqueta, x.monto, x.facturas, x.pct]),
      },
      {
        nombre: 'Por cliente',
        columnas: [{ titulo: 'Cliente' }, { titulo: 'Cartera abierta', formato: 'pesos' }, { titulo: 'Vencida', formato: 'pesos' }, { titulo: '1 a 30', formato: 'pesos' }, { titulo: '31 a 60', formato: 'pesos' }, { titulo: '61 a 90', formato: 'pesos' }, { titulo: 'Más de 90', formato: 'pesos' }, { titulo: 'Días de atraso máx.', formato: 'num' }, { titulo: '% vencido', formato: 'pct' }],
        filas: d.clientesVencidos.map((c) => [c.nombre, c.carteraAbierta, c.vencida, c.d30, c.d60, c.d90, c.d90mas, c.diasMaxVencido, c.pctVencido]),
      },
      {
        nombre: 'Documentos vencidos',
        columnas: [{ titulo: 'Cliente' }, { titulo: 'Tipo' }, { titulo: 'Número' }, { titulo: 'Mes de la factura' }, { titulo: 'Vencimiento' }, { titulo: 'Días de atraso', formato: 'num' }, { titulo: 'Saldo', formato: 'pesos' }],
        filas: d.clientesVencidos.flatMap((c) => c.documentos.map((x) => [c.nombre, x.tipo, x.numero, x.mes ? mesLargo(x.mes) : '—', fechaCorta(x.vence), x.atraso, x.saldo])),
      },
      {
        nombre: 'Semana a semana (reconstruido)',
        columnas: [{ titulo: 'Fecha' }, { titulo: '1 a 30', formato: 'pesos' }, { titulo: '31 a 60', formato: 'pesos' }, { titulo: '61 a 90', formato: 'pesos' }, { titulo: 'Más de 90', formato: 'pesos' }],
        filas: (hist ?? []).map((p) => [fechaCorta(p.fecha), vista(p, empresa).tramos.d30, vista(p, empresa).tramos.d60, vista(p, empresa).tramos.d90, vista(p, empresa).tramos.d90mas]),
      },
      {
        nombre: 'Fotos congeladas',
        columnas: [{ titulo: 'Fecha' }, { titulo: '1 a 30', formato: 'pesos' }, { titulo: '31 a 60', formato: 'pesos' }, { titulo: '61 a 90', formato: 'pesos' }, { titulo: 'Más de 90', formato: 'pesos' }],
        filas: empresa !== 'todas' ? [] : d.fotos.map((f) => [fechaCorta(f.fecha), f.datos.tramos.d30, f.datos.tramos.d60, f.datos.tramos.d90, f.datos.tramos.d90mas]),
      },
    ],
  });
  const porTramo = serie(hist, empresa !== 'todas' ? [] : d.fotos.filter((f) => !f.datos.reconstruida), (p) => ({ ...vista(p, empresa).tramos }), (f) => ({ ...f.datos.tramos }));

  return (
    <Objetivo numero="Objetivo 3.1" titulo="Cartera vencida por antigüedad" subtitulo="Lo mismo que el 3.0, abierto en tramos: no es igual deber hace 30 días que hace más de 90." exportar={exportar}>
      <Resumen
        valor={pct(mas90.pct, 2)}
        referencia="de la cartera vencida hace más de 90 días"
        detalle={`${plata(mas90.monto)} en ${n0.format(mas90.facturas)} facturas. Vencida en total: ${plata(d.cartera.vencida)}.`}
        hint={`Facturas abiertas con más de 90 días de atraso (hoy menos su fecha de vencimiento) ÷ cartera total abierta. Es lo más grave de la cartera: si es mucha plata, estamos mal.`}
        lateral={{ valor: pesosM(mas90.monto), etiqueta: 'a más de 90 días', hint: 'Saldo sin cobrar de las facturas con más de 90 días de atraso.' }}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Grafico titulo="Cartera vencida por tramo" ayuda="Monto vencido según los días de atraso de cada factura." alto={300}>
          <BarChart data={d.tramos.map((x) => ({ nombre: x.etiqueta, monto: Math.round(x.monto), clave: x.clave }))} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
            <XAxis dataKey="nombre" stroke={t.axis} fontSize={13} />
            <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={millones} />
            <Tooltip {...tooltipProps(t)} formatter={(v) => [pesos(Number(v)), 'Vencido']} />
            <Bar dataKey="monto" name="Vencido" fill={t.danger} isAnimationActive={false} />
          </BarChart>
        </Grafico>
        <Grafico titulo="Evolución por tramo" ayuda={`Cómo se movió cada tramo semana a semana. ${NOTA_HIST}`} alto={300}>
          <BarChart data={porTramo} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
            <XAxis dataKey="nombre" stroke={t.axis} fontSize={13} interval="preserveStartEnd" minTickGap={18} />
            <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={millones} />
            <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pesos(Number(v)), n]} />
            <Legend wrapperStyle={{ fontSize: 14 }} />
            {(['d30', 'd60', 'd90', 'd90mas'] as ClaveTramo[]).map((k) => (
              <Bar key={k} dataKey={k} name={TRAMO_NOMBRE[k]} stackId="a" fill={colores[k]} isAnimationActive={false} />
            ))}
          </BarChart>
        </Grafico>
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-900">
        <Tabla
          filas={d.tramos}
          clave={(x) => x.clave}
          cols={[
            { k: 'tr', titulo: 'Tramo', izq: true, valor: (x) => d.tramos.indexOf(x), ver: (x) => x.etiqueta },
            { k: 'monto', titulo: 'Monto vencido', hint: 'Saldo sin cobrar de las facturas con ese atraso.', valor: (x) => x.monto, ver: (x) => pesos(x.monto) },
            { k: 'fac', titulo: 'Facturas', valor: (x) => x.facturas, ver: (x) => n0.format(x.facturas) },
            { k: 'pct', titulo: '% de la cartera', hint: 'Monto del tramo ÷ cartera total abierta.', valor: (x) => x.pct, ver: (x) => pct(x.pct, 2) },
          ]}
        />
      </div>

      <Plegable titulo={`Cartera vencida por cliente (${n0.format(d.clientesVencidos.length)})`} abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <ClientesVencidos clientes={d.clientesVencidos} />
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 3.2 Exposición crediticia ───────────────────────────── */

function Exposicion({ d, hist, empresa }: { d: Datos; hist: Hist; empresa: Empresa }) {
  const t = useChartTheme();
  const [abierto, setAbierto] = useState(false);
  const e = d.exposicion;
  const filtrada = empresa !== 'todas';
  const porEmp = [
    { clave: 'factura' as const, nombre: nombreEmpresa('factura'), ...e.porEmpresa.factura },
    { clave: 'presupuesto' as const, nombre: nombreEmpresa('presupuesto'), ...e.porEmpresa.presupuesto },
  ];
  const semanal = serie(hist, d.fotos.filter((f) => !f.datos.reconstruida), (p) => ({ porCobrar: rm(p.porCobrar), cheques: rm(p.cheques), pedidos: 0 }), (f) => ({ porCobrar: rm(f.datos.exposicion.porCobrar), cheques: rm(f.datos.exposicion.cheques), pedidos: rm(f.datos.exposicion.pedidos) ?? 0 }));
  const exportar = (): DocumentoExport => ({
    archivo: 'exposicion-crediticia',
    titulo: 'Exposición crediticia por cliente',
    subtitulo: `Al ${fechaCorta(d.asOf)} · ${nombreEmpresa(empresa)}`,
    resumen: [
      ['Crédito total otorgado', plata(e.total)],
      ['Por cobrar', plata(e.porCobrar)],
      ['Cheques en cartera', plata(e.cheques)],
      ['Pedidos sin entregar', plata(e.pedidos)],
      ...(filtrada ? [] : [['Límite de crédito (suma)', plata(e.limite)] as [string, string]]),
    ],
    tablas: [
      {
        nombre: 'Por empresa',
        columnas: [{ titulo: 'Empresa' }, { titulo: 'Por cobrar', formato: 'pesos' }, { titulo: 'Cheques', formato: 'pesos' }, { titulo: 'Pedidos pendientes', formato: 'pesos' }, { titulo: 'Total crédito', formato: 'pesos' }, { titulo: 'Clientes', formato: 'num' }],
        filas: porEmp.map((x) => [x.nombre, x.porCobrar, x.cheques, x.pedidos, x.total, x.clientes]),
      },
      {
        nombre: 'Por cliente',
        columnas: [{ titulo: 'Cliente' }, { titulo: 'Por cobrar', formato: 'pesos' }, { titulo: 'Cheques', formato: 'pesos' }, { titulo: 'Pedidos pendientes', formato: 'pesos' }, { titulo: 'Total crédito', formato: 'pesos' }, { titulo: 'Límite', formato: 'pesos' }],
        filas: e.clientes.map((c) => [c.nombre, c.porCobrar, c.cheques, c.pedidos, c.total, c.limite]),
      },
      {
        nombre: 'Semana a semana (reconstruido)',
        columnas: [{ titulo: 'Fecha' }, { titulo: 'Por cobrar', formato: 'pesos' }, { titulo: 'Cheques', formato: 'pesos' }],
        filas: (hist ?? []).map((p) => [fechaCorta(p.fecha), p.porCobrar, p.cheques]),
      },
      {
        nombre: 'Fotos congeladas',
        columnas: [{ titulo: 'Fecha' }, { titulo: 'Total', formato: 'pesos' }, { titulo: 'Por cobrar', formato: 'pesos' }, { titulo: 'Cheques', formato: 'pesos' }, { titulo: 'Pedidos', formato: 'pesos' }, { titulo: 'Límite', formato: 'pesos' }],
        filas: d.fotos.map((f) => [fechaCorta(f.fecha), f.datos.exposicion.total, f.datos.exposicion.porCobrar, f.datos.exposicion.cheques, f.datos.exposicion.pedidos, f.datos.exposicion.limite]),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 3.2" titulo="Exposición crediticia por cliente" subtitulo="Cuánto crédito tenemos otorgado en total y cómo evoluciona: es un dato que se mueve todos los días." exportar={exportar}>
      <Resumen
        valor={pesos(e.total)}
        valorCorto={pesosM(e.total)}
        referencia="de crédito otorgado"
        detalle={`Por cobrar ${pesosM(e.porCobrar)} + cheques en cartera ${pesosM(e.cheques)} + pedidos sin entregar ${pesosM(e.pedidos)}.`}
        hint="Es el mismo total de Finanzas > Crédito y Cheques: saldo por cobrar (incluye Presupuesto) + cheques de terceros en cartera con fecha de pago de hoy en adelante + pedidos confirmados sin entregar, sin las empresas del grupo."
        lateral={filtrada ? undefined : { valor: pesosM(e.limite), etiqueta: 'límite de crédito (suma)', hint: 'Suma del límite de crédito cargado en cada cliente en Odoo.' }}
      />
      <div className="rounded-lg border border-slate-800 bg-slate-900">
        <Tabla
          filas={porEmp}
          clave={(x) => x.clave}
          cols={[
            { k: 'emp', titulo: 'Empresa', izq: true, hint: 'El límite de crédito no se muestra por empresa: es del cliente (lo que debe en las dos juntas).', valor: (x) => x.nombre },
            { k: 'cob', titulo: 'Por cobrar', valor: (x) => x.porCobrar, ver: (x) => pesos(x.porCobrar) },
            { k: 'che', titulo: 'Cheques', hint: 'Cheques de terceros en cartera, según la compañía que los recibió.', valor: (x) => x.cheques, ver: (x) => pesos(x.cheques) },
            { k: 'ped', titulo: 'Pedidos pendientes', hint: 'Lo que falta facturar de pedidos confirmados sin entregar, según la empresa que factura cada línea.', valor: (x) => x.pedidos, ver: (x) => pesos(x.pedidos) },
            { k: 'tot', titulo: 'Total crédito', valor: (x) => x.total, ver: (x) => pesos(x.total) },
            { k: 'cli', titulo: 'Clientes', valor: (x) => x.clientes, ver: (x) => n0.format(x.clientes) },
          ]}
        />
      </div>
      {filtrada ? (
        <p className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-400">
          El crédito semana a semana se arma con los saldos de todas las empresas juntas; elegí "Ambas empresas" para verlo.
        </p>
      ) : (
      <Grafico
        titulo="Crédito otorgado, semana a semana"
        ayuda={`Por cobrar y cheques en cartera cada semana desde enero. Los pedidos sin entregar solo aparecen en las fotos congeladas (Odoo no guarda cuándo se entregó cada pedido). ${NOTA_HIST}`}
        alto={320}
      >
        <BarChart data={semanal} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
          <XAxis dataKey="nombre" stroke={t.axis} fontSize={13} interval="preserveStartEnd" minTickGap={18} />
          <YAxis stroke={t.axis} fontSize={14} width={64} tickFormatter={millones} />
          <Tooltip {...tooltipProps(t)} formatter={(v, n) => [pesos(Number(v)), n]} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          <Bar dataKey="porCobrar" name="Por cobrar" stackId="a" fill={t.primary} isAnimationActive={false} />
          <Bar dataKey="cheques" name="Cheques en cartera" stackId="a" fill={t.secondary} isAnimationActive={false} />
          <Bar dataKey="pedidos" name="Pedidos sin entregar (solo fotos)" stackId="a" fill={t.mutedBar} isAnimationActive={false} />
        </BarChart>
      </Grafico>
      )}
      <Plegable titulo={`Exposición por cliente (${n0.format(e.clientes.length)})`} abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
        <Tabla
          filas={e.clientes}
          clave={(c) => c.partnerId}
          cols={[
            { k: 'cli', titulo: 'Cliente', izq: true, valor: (c) => c.nombre },
            { k: 'cob', titulo: 'Por cobrar', hint: `Saldo abierto en deudores por ventas (${empresa === 'todas' ? 'Frontera Living + Presupuesto' : nombreEmpresa(empresa)}).`, valor: (c) => c.porCobrar, ver: (c) => pesos(c.porCobrar) },
            { k: 'che', titulo: 'Cheques', hint: 'Cheques de terceros en cartera con fecha de pago de hoy en adelante.', valor: (c) => c.cheques, ver: (c) => pesos(c.cheques) },
            { k: 'ped', titulo: 'Pedidos pendientes', hint: 'Lo que falta facturar de pedidos confirmados sin entregar.', valor: (c) => c.pedidos, ver: (c) => pesos(c.pedidos) },
            { k: 'tot', titulo: 'Total crédito', valor: (c) => c.total, ver: (c) => pesos(c.total) },
            ...(filtrada ? [] : [{ k: 'lim', titulo: 'Límite', valor: (c: (typeof e.clientes)[number]) => c.limite, ver: (c: (typeof e.clientes)[number]) => (c.limite > 0 ? pesos(c.limite) : '—') }]),
          ]}
        />
      </Plegable>
    </Objetivo>
  );
}

/* ───────────────────────────── 3.3 y 3.4 ───────────────────────────── */

function CreditoEvaluado() {
  return (
    <Objetivo numero="Objetivo 3.3" titulo="Clientes con crédito evaluado" subtitulo="En pausa: se arma el plan de trabajo y la capacitación de crédito en enero, después se define cómo medirlo.">
      <p className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-6 text-sm text-slate-400">Sin datos por ahora.</p>
    </Objetivo>
  );
}

function ExcesoLimite({ d }: { d: Datos }) {
  const x = d.exceso;
  if (!x.aplica)
    return (
      <Objetivo numero="Objetivo 3.4" titulo="Exceso de límite de crédito" subtitulo="Clientes cuyo crédito otorgado supera el límite que tienen cargado.">
        <p className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-6 text-sm text-slate-400">
          El límite de crédito es del cliente, no de cada empresa: se compara contra lo que debe en Frontera Living y Presupuesto juntas. Elegí "Ambas empresas" arriba para ver los clientes excedidos.
        </p>
      </Objetivo>
    );
  const exportar = (): DocumentoExport => ({
    archivo: 'exceso-limite-credito',
    titulo: 'Exceso de límite de crédito',
    subtitulo: `Al ${fechaCorta(d.asOf)}`,
    resumen: [
      ['Clientes excedidos', n0.format(x.cantidad)],
      ['Monto total excedido', plata(x.monto)],
      ['Clientes con límite cargado', n0.format(x.conLimite)],
      ['Clientes con crédito y sin límite cargado', n0.format(x.sinLimite)],
    ],
    tablas: [
      {
        nombre: 'Clientes excedidos',
        columnas: [{ titulo: 'Cliente' }, { titulo: 'Total crédito', formato: 'pesos' }, { titulo: 'Límite', formato: 'pesos' }, { titulo: 'Exceso', formato: 'pesos' }, { titulo: '% sobre el límite', formato: 'pct' }],
        filas: x.clientes.map((c) => [c.nombre, c.totalCredito, c.limite, c.exceso, c.excesoPct]),
      },
    ],
  });
  return (
    <Objetivo numero="Objetivo 3.4" titulo="Exceso de límite de crédito" subtitulo="Clientes cuyo crédito otorgado supera el límite que tienen cargado." exportar={exportar}>
      <Resumen
        valor={n0.format(x.cantidad)}
        referencia="clientes excedidos"
        detalle={`${plata(x.monto)} por encima de los límites. ${n0.format(x.sinLimite)} clientes con crédito no tienen límite cargado y no se pueden medir.`}
        hint="Exceso = crédito total otorgado del cliente (por cobrar + cheques en cartera + pedidos sin entregar) − su límite de crédito de Odoo. Solo cuenta clientes con límite mayor a cero."
        lateral={{ valor: pesosM(x.monto), etiqueta: 'monto excedido', hint: 'Suma de los excesos de todos los clientes excedidos.' }}
      />
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
        <Tabla
          filas={x.clientes}
          clave={(c) => c.partnerId}
          vacio="Ningún cliente supera su límite."
          cols={[
            { k: 'cli', titulo: 'Cliente', izq: true, valor: (c) => c.nombre },
            { k: 'tot', titulo: 'Total crédito', hint: 'Por cobrar + cheques en cartera + pedidos sin entregar.', valor: (c) => c.totalCredito, ver: (c) => pesos(c.totalCredito) },
            { k: 'lim', titulo: 'Límite', hint: 'Límite de crédito cargado en el cliente en Odoo.', valor: (c) => c.limite, ver: (c) => pesos(c.limite) },
            { k: 'exc', titulo: 'Exceso', hint: 'Total crédito − límite.', valor: (c) => c.exceso, ver: (c) => pesos(c.exceso) },
            { k: 'pct', titulo: '% sobre el límite', valor: (c) => c.excesoPct, ver: (c) => pct(c.excesoPct, 0) },
          ]}
        />
      </div>
    </Objetivo>
  );
}

/* ───────────────────────────── Fotos congeladas ───────────────────────────── */

function Fotos({ d, onBorrar }: { d: Datos; onBorrar: (fecha: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <Plegable titulo={`Fotos congeladas (${n0.format(d.fotos.length)})`} abierto={abierto} onToggle={() => setAbierto((v) => !v)}>
      <Tabla
        filas={[...d.fotos].reverse()}
        clave={(f) => f.fecha}
        vacio="Todavía no se congeló ningún día."
        cols={[
          { k: 'fecha', titulo: 'Fecha', izq: true, valor: (f) => f.fecha, ver: (f) => (f.datos.reconstruida ? <Explica text="Foto armada hacia atrás con los datos que Odoo tiene hoy (pagos conciliados y cheques). No incluye pedidos sin entregar, límite ni excedidos.">{fechaCorta(f.fecha)} · reconstruida</Explica> : fechaCorta(f.fecha)) },
          { k: 'pct', titulo: '% vencida', valor: (f) => f.datos.pctVencida, ver: (f) => pct(f.datos.pctVencida, 2) },
          { k: 'ven', titulo: 'Vencida', valor: (f) => f.datos.vencida, ver: (f) => pesos(f.datos.vencida) },
          { k: 'car', titulo: 'Cartera total', valor: (f) => f.datos.carteraAbierta, ver: (f) => pesos(f.datos.carteraAbierta) },
          { k: 'exp', titulo: 'Crédito otorgado', valor: (f) => f.datos.exposicion.total, ver: (f) => pesos(f.datos.exposicion.total) },
          { k: 'exc', titulo: 'Clientes excedidos', valor: (f) => f.datos.clientesExcedidos, ver: (f) => numONada(f.datos.clientesExcedidos) },
          { k: 'por', titulo: 'Congelada por', izq: true, valor: (f) => f.creadoPor ?? '', ver: (f) => f.creadoPor ?? '—' },
          {
            k: 'del',
            titulo: '',
            valor: () => null,
            ver: (f) => (
              <button
                type="button"
                onClick={() => window.confirm(`¿Borrar la foto del ${fechaCorta(f.fecha)}?`) && onBorrar(f.fecha)}
                className="text-xs text-slate-500 hover:text-status-red"
                title="Borra esta foto (por si se congeló por error)"
              >
                Borrar
              </button>
            ),
          },
        ]}
      />
    </Plegable>
  );
}

/* ───────────────────────────── Pestaña ───────────────────────────── */

function Inner() {
  const [empresaUi, setEmpresaUi] = useState<EmpresaFinanzas>('ambas');
  const empresa = EMPRESA_API[empresaUi];
  const q = useApiQuery<Datos>(['finanzas-credito', empresa], `/api/finanzas-credito?empresa=${empresa}`);
  const d = q.data;
  const hq = useApiQuery<PuntoHistorico[]>(['finanzas-credito-historico'], '/api/finanzas-credito?historico=1');
  const hist = hq.data ?? null;
  const { sincronizando, errorSync, forzarSync } = useForzarSync<Datos>(['finanzas-credito', empresa], `/api/finanzas-credito?refresh=1&empresa=${empresa}`);
  const [congelando, setCongelando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function llamar(metodo: 'POST' | 'DELETE', cuerpo?: object) {
    const res = await fetch('/api/finanzas-credito', { method: metodo, headers: { 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const body = (await res.json()) as { ok: boolean; error?: string };
    if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo guardar.');
  }
  async function refrescar() {
    const res = await fetch('/api/finanzas-credito');
    const body = (await res.json()) as { ok: boolean; data?: Datos };
    if (body.ok && body.data) q.refetch();
  }
  async function congelar() {
    setCongelando(true);
    setAviso(null);
    try {
      await llamar('POST');
      await refrescar();
      setAviso('Listo: quedó guardada la foto de hoy.');
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo congelar.');
    } finally {
      setCongelando(false);
    }
  }
  async function borrar(fecha: string) {
    try {
      await llamar('DELETE', { fecha });
      await refrescar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo borrar.');
    }
  }

  const botonCongelar = (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={congelar}
        disabled={congelando || !d?.fotosDisponible}
        title="Guarda cómo está hoy la cartera vencida, la antigüedad y el crédito otorgado, para armar el histórico. Una foto por día: si se congela dos veces el mismo día, queda la última."
        className="flex h-9 items-center gap-2 whitespace-nowrap rounded border border-brand-500 bg-brand-500/10 px-3 text-sm font-medium text-brand-400 transition-colors hover:bg-brand-500/20 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {congelando ? 'Congelando…' : 'Congelar datos'}
      </button>
      {aviso && <p className="text-xs text-slate-400">{aviso}</p>}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <SelectorEmpresa empresa={empresaUi} onChange={setEmpresaUi} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-col items-end gap-2">
          <BotonSync sincronizando={sincronizando} onClick={forzarSync} title="Vuelve a leer de Odoo (facturas, cheques y pedidos) sin esperar los 10 minutos de la caché." />
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        </div>
      </div>
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-400">Leyendo facturas, cheques y pedidos de Odoo…</p>
          <div className="h-72 w-full animate-pulse-slow rounded-xl bg-slate-800/60" />
        </div>
      )}
      {d && (
        <>
          {!d.fotosDisponible && (
            <p className="rounded border border-yellow-900 bg-yellow-950/40 p-3 text-sm text-yellow-200">
              Falta crear la tabla de fotos en Supabase (docs/finanzas-credito-fotos.sql). Hasta entonces no se puede congelar datos; el resto funciona igual.
            </p>
          )}
          <div className="flex flex-col gap-8">
            <Incobrabilidad d={d} hist={hist} congelar={botonCongelar} empresa={empresa} />
            <CarteraPorAntiguedad d={d} hist={hist} empresa={empresa} />
            <Exposicion d={d} hist={hist} empresa={empresa} />
            <CreditoEvaluado />
            <ExcesoLimite d={d} />
            <Fotos d={d} onBorrar={borrar} />
          </div>
        </>
      )}
    </div>
  );
}

export default function RiesgoCreditoApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}

export type { FotoDatos };
