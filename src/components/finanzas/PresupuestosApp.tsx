import { Fragment, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { useChartTheme } from '@/components/shared/useChartTheme';
import PeriodPicker, { anioActual, idxsForPeriodo } from '@/components/gerencia/PeriodPicker';
import { leerPeriodoDeUrl, usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import type { AreaPresupuesto, PresupuestoAreas } from '@/lib/odoo/presupuesto-areas';
import type { EmpresaFinanzas } from '@/lib/odoo/reference';
import { GERENCIAS, agruparPorGerencia } from '@/lib/presupuesto-gerencias';
import { mesesCerrados } from '@/lib/meses-cerrados';
import {
  BotonSync,
  Explica,
  Grafico,
  MESES,
  Resumen,
  SelectorEmpresa,
  colorEstado,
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
  type Estado,
  Ordenable,
  Th,
} from './objetivos-ui';

const NOMBRES: Record<string, string> = {
  ADMINISTRACION: 'Administración',
  COMERCIAL: 'Comercial',
  COMPRAS: 'Compras',
  'DISEÑO': 'Diseño',
  LOGISTICA: 'Logística',
  PRODUCCION: 'Producción',
  'RECURSOS HUMANOS': 'Recursos Humanos',
  FINANZAS: 'Finanzas',
  'GASTOS GENERALES': 'Gastos generales',
  DIRECTORIO: 'Directorio',
};
const nombre = (clave: string) => NOMBRES[clave] ?? clave;

/** Acá gastar de más es lo malo: verde hasta 100%, amarillo hasta 105% (la tolerancia del Tablero central), rojo arriba. */
const estadoUso = (p: number | null): Estado => (p === null ? 'sin-dato' : p <= 100 ? 'verde' : p <= 105 ? 'amarillo' : 'rojo');
const uso = (real: number, plan: number) => (plan > 0 ? (real / plan) * 100 : null);
const suma = (areas: AreaPresupuesto[], idxs: number[], campo: 'plan' | 'real') => areas.reduce((a, x) => a + idxs.reduce((b, i) => b + x.meses[i]![campo], 0), 0);

function Pct({ valor }: { valor: number | null }) {
  return (
    <span className="font-semibold" style={{ color: colorEstado(estadoUso(valor)) }}>
      {pct(valor, 1)}
    </span>
  );
}

/** Las áreas de arriba, juntadas en las 4 gerencias del Tablero central. Es la misma plata, sumada de otra forma. */
function TablaGerencias({ areas, idxs, acumulado }: { areas: AreaPresupuesto[]; idxs: number[]; acumulado: number[] }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const grupos = agruparPorGerencia(areas);
  const filas = [
    ...grupos.map((g) => ({ clave: g.gerencia.clave, nombre: g.gerencia.nombre, areas: g.areas })),
    ...(grupos.sinGerencia?.length ? [{ clave: 'SIN', nombre: 'Sin gerencia', areas: grupos.sinGerencia }] : []),
  ];
  const fila = (etiqueta: string, as: AreaPresupuesto[], opts: { sangria?: boolean; fuerte?: boolean; onClick?: () => void; marca?: string }) => {
    const p = suma(as, idxs, 'plan');
    const r = suma(as, idxs, 'real');
    return (
      <tr key={etiqueta + (opts.sangria ? 'sub' : '')} className={`border-t border-slate-800 ${opts.onClick ? 'cursor-pointer hover:bg-slate-800/40' : ''} ${opts.fuerte ? 'font-semibold text-slate-100' : ''} ${opts.sangria ? 'bg-slate-950/40 text-slate-400' : ''}`} onClick={opts.onClick}>
        <td className={`${tdL} ${opts.sangria ? 'pl-8' : ''}`}>
          {opts.marca && <span className="mr-1 text-slate-500">{opts.marca}</span>}
          {etiqueta}
        </td>
        <td className={td}>{pesos(p)}</td>
        <td className={td}>{pesos(r)}</td>
        <td className={td} style={p - r < 0 ? { color: colorEstado('rojo') } : undefined}>{pesos(p - r)}</td>
        <td className={td}><Pct valor={uso(r, p)} /></td>
        <td className={td}><Pct valor={uso(suma(as, acumulado, 'real'), suma(as, acumulado, 'plan'))} /></td>
      </tr>
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-semibold text-slate-100">Por gerencia</h3>
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 px-3 pb-3">
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <th className={thL}><Explica text="Las 4 gerencias del Tablero central. Comercial = Comercial + Diseño. Administración = Administración + Compras (Recursos Humanos, Finanzas, Gastos generales y Directorio ya están dentro de Administración). Click para ver las áreas de cada una.">Gerencia</Explica></th>
              <th className={th}><Explica text="Suma del presupuesto de las áreas de la gerencia en el período.">Presupuesto</Explica></th>
              <th className={th}><Explica text="Suma del gasto de las áreas de la gerencia, calculado igual que en la tabla de áreas.">Gasto</Explica></th>
              <th className={th}><Explica text="Presupuesto − gasto. En rojo, lo que se pasó.">Disponible</Explica></th>
              <th className={th}><Explica text="Gasto ÷ presupuesto del período. Verde hasta 100%, amarillo hasta 105%, rojo arriba.">% usado</Explica></th>
              <th className={th}><Explica text="Gasto ÷ presupuesto de enero al último mes del período, a mes vencido: el mes en curso no entra porque faltan gastos por cargar.">% acumulado</Explica></th>
            </tr>
          </thead>
          <tbody>
            {filas.flatMap((f) => [
              fila(f.nombre, f.areas, { onClick: () => setAbierta((v) => (v === f.clave ? null : f.clave)), marca: f.areas.length > 1 ? (abierta === f.clave ? '▾' : '▸') : '' }),
              ...(abierta === f.clave && f.areas.length > 1 ? f.areas.map((a) => fila(nombre(a.clave), [a], { sangria: true })) : []),
            ])}
            {fila('Total', filas.flatMap((f) => f.areas), { fuerte: true })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** El alquiler de camiones es lo que más pesa en Logística; se muestra aparte para no tener que abrir el área. */
function AlquilerCamiones({ areas, idxs }: { areas: AreaPresupuesto[]; idxs: number[] }) {
  const log = areas.find((a) => a.clave === 'LOGISTICA');
  if (!log) return null;
  let p = 0;
  let r = 0;
  let total = 0;
  for (const i of idxs) {
    total += log.meses[i]!.plan;
    for (const x of log.meses[i]!.posiciones) {
      if (x.posicion.toUpperCase().includes('ALQUILER DE CAMIONES')) {
        p += x.plan;
        r += x.real;
      }
    }
  }
  if (!p && !r) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3">
      <span className="font-semibold text-slate-100">
        <Explica text="Posición presupuestaria «Alquiler de camiones» dentro del plan Logística. Mismo cálculo de gasto que la tabla de áreas.">Alquiler de camiones · Logística</Explica>
      </span>
      <span className="text-slate-300">Presupuesto {plata(p)}</span>
      <span className="text-slate-300">Gasto {plata(r)}</span>
      <span><Pct valor={uso(r, p)} /> usado</span>
      <span className="text-sm text-slate-500">{total > 0 ? `${pct((p / total) * 100, 0)} del presupuesto de Logística` : ''}</span>
    </div>
  );
}

function Contenido() {
  const [year, setYear] = useState(anioActual);
  // Arranca en el acumulado a mes vencido: el mes en curso todavía no tiene todo el gasto contabilizado y bajaría el %.
  const [periodo, setPeriodo] = useState('ACU');
  const [empresa, setEmpresa] = useState<EmpresaFinanzas>('frontera');
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const t = useChartTheme();
  usePeriodoGerenciaDeUrl(setYear, setPeriodo);
  // Si se llega en «Acumulado» desde un mes pasado del Tablero central, el acumulado termina en ese mes, como la tarjeta. Al tocar el período o el año vuelve al último mes cerrado.
  const [topeAcum, setTopeAcum] = useState(12);
  const elegirPeriodo = (p: string) => { setTopeAcum(12); setPeriodo(p); };
  const elegirAnio = (y: number) => { setTopeAcum(12); setYear(y); };
  // El Tablero central entra con ?area=COMERCIAL,DISEÑO para mostrar las mismas áreas que su tarjeta.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const p = leerPeriodoDeUrl();
    if (p?.tipo === 'acumulado') setTopeAcum(p.mesIdx + 1);
    const a = q.get('area');
    if (a) setElegidas(a.split(','));
    if (q.get('empresa') === 'ambas') setEmpresa('ambas');
  }, []);

  const queryKey = ['finanzas-presupuestos', year, empresa];
  const url = `/api/finanzas-presupuestos?year=${year}&empresa=${empresa}`;
  const { data: d, error, isPending, dataUpdatedAt } = useApiQuery<PresupuestoAreas>(queryKey, url);
  const { sincronizando, errorSync, forzarSync } = useForzarSync<PresupuestoAreas>(queryKey, `${url}&refresh=1`);

  const controles = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <SelectorEmpresa empresa={empresa} onChange={setEmpresa} />
      <BotonSync sincronizando={sincronizando} onClick={forzarSync} title="Vuelve a leer Odoo" />
    </div>
  );
  if (error) return <div className="flex flex-col gap-4">{controles}<p className="text-status-red">{(error as Error).message}</p></div>;
  if (isPending || !d) return <div className="flex flex-col gap-4">{controles}<p className="text-slate-400">Cargando presupuestos desde Odoo…</p></div>;

  const mesHoy = d.hoy.slice(0, 7);
  const transcurridos = d.year < Number(mesHoy.slice(0, 4)) ? 12 : d.year > Number(mesHoy.slice(0, 4)) ? 0 : Number(mesHoy.slice(5, 7));
  // El acumulado va a mes vencido, igual que GEN-03 del Tablero central: el mes en curso solo se ve eligiéndolo (o en su trimestre).
  const cerrados = mesesCerrados(d.year, d.hoy);
  const idxs = idxsForPeriodo(periodo, periodo === 'ACU' ? Math.min(cerrados, topeAcum) : transcurridos);
  const hasta = idxs.length ? Math.max(...idxs) : -1;
  const acumulado = Array.from({ length: Math.min(hasta + 1, cerrados) }, (_, i) => i);
  const rangoAcum = acumulado.length ? `de enero a ${MESES[acumulado.length - 1]!} ${d.year}` : 'sin meses cerrados todavía';
  const principales = d.areas.filter((a) => !a.esSub);
  const vista = elegidas.length ? d.areas.filter((a) => elegidas.includes(a.clave)) : principales;
  const plan = suma(vista, idxs, 'plan');
  const real = suma(vista, idxs, 'real');
  const planAcum = suma(vista, acumulado, 'plan');
  const realAcum = suma(vista, acumulado, 'real');
  const sinArea = idxs.reduce((a, i) => a + d.sinArea[i]!, 0);
  const titulo = elegidas.length ? vista.map((a) => nombre(a.clave)).join(' + ') : 'Todas las áreas';
  const etiqueta = idxs.length === 0 ? (periodo === 'ACU' ? `${d.year} todavía no tiene meses cerrados` : 'sin meses transcurridos') : idxs.length === 1 ? `${MESES[idxs[0]!]} ${d.year}` : `${MESES[idxs[0]!]}–${MESES[hasta]} ${d.year}`;

  const porMes = MESES.map((mes, i) => {
    const p = suma(vista, [i], 'plan');
    return { mes, Presupuesto: Math.round(p), Gasto: i < transcurridos ? Math.round(suma(vista, [i], 'real')) : null };
  });
  const corriente = MESES.map((mes, i) => {
    const hastaI = Array.from({ length: i + 1 }, (_, k) => k);
    const u = i < cerrados ? uso(suma(vista, hastaI, 'real'), suma(vista, hastaI, 'plan')) : null;
    return { mes, Acumulado: u === null ? null : Math.round(u * 10) / 10, Mes: i < transcurridos ? Math.round((uso(suma(vista, [i], 'real'), suma(vista, [i], 'plan')) ?? 0) * 10) / 10 : null };
  });
  const porArea = principales.map((a) => ({ clave: a.clave, area: nombre(a.clave), pct: Math.round((uso(suma([a], idxs, 'real'), suma([a], idxs, 'plan')) ?? 0) * 10) / 10 }));

  const alternar = (clave: string) => setElegidas((v) => (v.includes(clave) ? v.filter((x) => x !== clave) : [...v, clave]));
  const boton = (activo: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition-colors ${activo ? 'border-brand-500 bg-brand-600 font-semibold text-white' : 'border-slate-700 text-slate-300 hover:border-brand-500'}`;

  return (
    <div className="flex flex-col gap-5">
      {controles}
      {errorSync && <p className="text-sm text-status-red">{errorSync}</p>}
      <PeriodPicker nMeses={transcurridos} periodo={periodo} onChange={elegirPeriodo} anio={year} onAnioChange={elegirAnio} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Área">
        <button type="button" aria-pressed={!elegidas.length} onClick={() => setElegidas([])} className={boton(!elegidas.length)}>
          Todas
        </button>
        {principales.map((a) => (
          <button key={a.clave} type="button" aria-pressed={elegidas.includes(a.clave)} onClick={() => alternar(a.clave)} className={boton(elegidas.includes(a.clave))}>
            {nombre(a.clave)}
          </button>
        ))}
        {d.areas
          .filter((a) => a.esSub)
          .map((a) => (
            <button key={a.clave} type="button" aria-pressed={elegidas.includes(a.clave)} onClick={() => setElegidas([a.clave])} className={boton(elegidas.includes(a.clave))}>
              ↳ {nombre(a.clave)}
            </button>
          ))}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Gerencia">
        <span className="text-sm text-slate-400">Gerencia:</span>
        {GERENCIAS.map((g) => {
          const activa = elegidas.length === g.areas.length && g.areas.every((x) => elegidas.includes(x));
          return (
            <button key={g.clave} type="button" aria-pressed={activa} title={`Suma ${g.areas.map(nombre).join(' + ')}`} onClick={() => setElegidas(g.areas)} className={boton(activa)}>
              {g.nombre}
            </button>
          );
        })}
      </div>
      {empresa !== 'frontera' && <p className="text-sm text-status-yellow">El presupuesto de la empresa Presupuesto está confirmado en Odoo pero no validado. Las tarjetas de presupuesto del Tablero central suman las dos empresas.</p>}

      <Resumen
        valor={pct(uso(real, plan), 1)}
        referencia={`del presupuesto usado · ${titulo} · ${etiqueta}`}
        detalle={`Gasto ${plata(real)} de ${plata(plan)} presupuestados.`}
        hint={'Gasto ÷ presupuesto × 100, en el período elegido.\nPresupuesto: líneas de presupuesto de Odoo cuyo "Plan analítico" es el área. Las cuentas con flecha (↳) se miden por su cuenta analítica y ya están dentro de Administración.\nGasto: asientos contables (debe − haber) de las cuentas de cada posición presupuestaria, repartidos por su distribución analítica. Sin el asiento de cierre de resultado.\n«Acumulado» va de enero al último mes cerrado: el mes en curso no entra porque faltan gastos por cargar. Es el mismo cálculo que «Presupuesto usado acumulado» del Tablero central.\nSi elegís el mes en curso, su presupuesto cuenta solo los días corridos.'}
        lateral={{ valor: pct(uso(realAcum, planAcum), 1), etiqueta: 'acumulado del año', hint: `Gasto ${plata(realAcum)} de ${plata(planAcum)} presupuestados, ${rangoAcum}. A mes vencido: el mes en curso no entra porque faltan gastos por cargar.` }}
      />

      <Grafico titulo={`Presupuesto contra gasto · ${titulo}`} ayuda="Mes a mes. Click en un mes para verlo solo." alto={340}>
        <BarChart data={porMes} onClick={(s: any) => typeof s?.activeTooltipIndex === 'number' && s.activeTooltipIndex < transcurridos && elegirPeriodo(`M${s.activeTooltipIndex}`)}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="mes" tick={{ fill: t.axis, fontSize: 13 }} />
          <YAxis width={70} tick={{ fill: t.axis, fontSize: 13 }} tickFormatter={(v: number) => `${n0.format(v / 1e6)} M`} />
          <Tooltip {...tooltipProps(t)} formatter={(v: any) => pesos(Number(v))} />
          <Legend />
          <Bar dataKey="Presupuesto" fill={t.mutedBar} radius={[4, 4, 0, 0]} />
          <Bar dataKey="Gasto" fill={t.primary} radius={[4, 4, 0, 0]} />
        </BarChart>
      </Grafico>

      <div className="grid gap-5 xl:grid-cols-2">
        <Grafico titulo="% usado por área" ayuda={`${etiqueta}. La línea punteada es el 100%. Click para ver el área.`} alto={320}>
          <BarChart data={porArea} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid stroke={t.grid} horizontal={false} />
            <XAxis type="number" tick={{ fill: t.axis, fontSize: 13 }} unit="%" />
            <YAxis type="category" dataKey="area" width={110} tick={{ fill: t.axis, fontSize: 13 }} />
            <Tooltip {...tooltipProps(t)} formatter={(v: any) => [`${v}%`, 'Usado']} />
            <ReferenceLine x={100} stroke={t.axis} strokeDasharray="4 4" />
            <Bar dataKey="pct" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(b: any) => setElegidas([b?.clave ?? b?.payload?.clave])}>
              {porArea.map((a) => (
                <Cell key={a.clave} fill={colorEstado(estadoUso(a.pct))} />
              ))}
            </Bar>
          </BarChart>
        </Grafico>
        <Grafico titulo={`% usado en el año · ${titulo}`} ayuda="Cada mes solo y acumulado desde enero hasta el último mes cerrado." alto={320}>
          <LineChart data={corriente}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis dataKey="mes" tick={{ fill: t.axis, fontSize: 13 }} />
            <YAxis tick={{ fill: t.axis, fontSize: 13 }} unit="%" />
            <Tooltip {...tooltipProps(t)} formatter={(v: any) => `${v}%`} />
            <Legend />
            <ReferenceLine y={100} stroke={t.axis} strokeDasharray="4 4" />
            <Line dataKey="Mes" stroke={t.axis} strokeWidth={2} />
            <Line dataKey="Acumulado" stroke={t.primary} strokeWidth={3} />
          </LineChart>
        </Grafico>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 px-3 pb-3">
        <Ordenable filas={vista} valores={{
          area: (a) => nombre(a.clave),
          plan: (a) => suma([a], idxs, 'plan'),
          real: (a) => suma([a], idxs, 'real'),
          disp: (a) => suma([a], idxs, 'plan') - suma([a], idxs, 'real'),
          uso: (a) => uso(suma([a], idxs, 'real'), suma([a], idxs, 'plan')),
          acum: (a) => uso(suma([a], acumulado, 'real'), suma([a], acumulado, 'plan')),
        }}>
        {(fs) => (
        <table className="w-full text-sm text-slate-300">
          <thead className="text-slate-400">
            <tr>
              <Th k="area" className={thL}>Área</Th>
              <Th k="plan" className={th}><Explica text="Líneas de presupuesto de Odoo del período. El mes en curso, proporcional a los días corridos.">Presupuesto</Explica></Th>
              <Th k="real" className={th}><Explica text="Asientos de las cuentas de las posiciones del área, según su distribución analítica.">Gasto</Explica></Th>
              <Th k="disp" className={th}><Explica text="Presupuesto − gasto. En rojo, lo que se pasó.">Disponible</Explica></Th>
              <Th k="uso" className={th}><Explica text="Gasto ÷ presupuesto del período. Verde hasta 100%, amarillo hasta 105%, rojo arriba.">% usado</Explica></Th>
              <Th k="acum" className={th}><Explica text="Gasto ÷ presupuesto de enero al último mes del período, a mes vencido: el mes en curso no entra porque faltan gastos por cargar.">% acumulado</Explica></Th>
            </tr>
          </thead>
          <tbody>
            {fs.map((a) => {
              const p = suma([a], idxs, 'plan');
              const r = suma([a], idxs, 'real');
              const posiciones = new Map<string, { plan: number; real: number }>();
              for (const i of idxs) {
                for (const x of a.meses[i]!.posiciones) {
                  const y = posiciones.get(x.posicion) ?? { plan: 0, real: 0 };
                  posiciones.set(x.posicion, { plan: y.plan + x.plan, real: y.real + x.real });
                }
              }
              return (
                <Fragment key={a.clave}>
                  <tr className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40" onClick={() => setAbierta((v) => (v === a.clave ? null : a.clave))}>
                    <td className={tdL}>
                      <span className="mr-1 text-slate-500">{abierta === a.clave ? '▾' : '▸'}</span>
                      {nombre(a.clave)}
                    </td>
                    <td className={td}>{pesos(p)}</td>
                    <td className={td}>{pesos(r)}</td>
                    <td className={td} style={p - r < 0 ? { color: colorEstado('rojo') } : undefined}>{pesos(p - r)}</td>
                    <td className={td}><Pct valor={uso(r, p)} /></td>
                    <td className={td}><Pct valor={uso(suma([a], acumulado, 'real'), suma([a], acumulado, 'plan'))} /></td>
                  </tr>
                  {abierta === a.clave &&
                    [...posiciones]
                      .sort((x, y) => y[1].real - x[1].real)
                      .map(([posicion, x]) => (
                        <tr key={posicion} className="bg-slate-950/40 text-slate-400">
                          <td className={`${tdL} pl-8`}>{posicion}</td>
                          <td className={td}>{pesos(x.plan)}</td>
                          <td className={td}>{pesos(x.real)}</td>
                          <td className={td} style={x.plan - x.real < 0 ? { color: colorEstado('rojo') } : undefined}>{pesos(x.plan - x.real)}</td>
                          <td className={td}><Pct valor={uso(x.real, x.plan)} /></td>
                          <td className={td} />
                        </tr>
                      ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        )}
        </Ordenable>
      </div>
      <TablaGerencias areas={principales} idxs={idxs} acumulado={acumulado} />
      <AlquilerCamiones areas={principales} idxs={idxs} />
      {d.manoObraDirecta && (
        <p className="text-sm text-slate-500">
          <Explica text="Desde 2027 el presupuesto es solo costo fijo. La mano de obra directa pertenece a la contribución y no se cuenta como gasto acá: son los sueldos, cargas, aguinaldo, vacaciones e incentivos de Producción con cuenta analítica Colchones, Living o Espumado. Se ve en Gerencia General > Estado de resultados.">
            Mano de obra directa que no entra en este presupuesto
          </Explica>
          : {pesos(idxs.reduce((a, i) => a + d.manoObraDirecta![i]!, 0))}
        </p>
      )}
      <p className="text-sm text-slate-500">
        <Explica text="Gasto en cuentas que sí tienen presupuesto, pero cuyo asiento no tiene distribución analítica de ningún área. No está sumado en ninguna: si es alto, los porcentajes quedan más bajos que la realidad.">
          Gasto sin área asignada en el período
        </Explica>
        : {pesos(sinArea)} ({pesosM(sinArea)})
      </p>
      <LastUpdated dataUpdatedAt={dataUpdatedAt} />
    </div>
  );
}

export default function PresupuestosApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
