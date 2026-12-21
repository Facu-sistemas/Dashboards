import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { useChartTheme } from '@/components/shared/useChartTheme';
import SelectorMesAnio from '@/components/shared/SelectorMesAnio';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { useMesDeUrl } from '@/lib/mes-desde-url';
import { HS_UNIDAD_SOSPECHOSA } from '@/lib/productividad-constantes';
import type { PersonaProductividad, ProductividadPuestos, Sector } from '@/lib/productividad-puestos';
import ProductividadAnterior from './ProductividadApp';

type Vista = 'planta' | 'living' | 'colchones';

const VISTAS: { key: Vista; label: string; nota: string }[] = [
  { key: 'planta', label: 'Planta', nota: 'Todo lo producido ÷ lo fichado en Producción (incluye apoyo y almacén).' },
  { key: 'living', label: 'Living', nota: 'Sillones terminados (sin TAP ni piezas, que ya están dentro de su tiempo) ÷ fichado en Living.' },
  { key: 'colchones', label: 'Colchones y Espumado', nota: 'Colchones y bases terminados (sin semielaborados) ÷ fichado en Colchones y Espumado.' },
];

const ORIGEN_PROD =
  'Tiempo de producción: «Tiempo estimado (hs)» de las órdenes de fabricación terminadas en Odoo (tiempo de la lista de materiales × cantidad). Cuenta el día en que la orden se cerró.';
const ORIGEN_HORAS =
  'Tiempo fichado: horas trabajadas de Asistencias de Odoo, de quienes en su ficha tienen puesto «Colaborador nivel 1 a 5» o «Responsable operativo». Una entrada sin salida no suma.';

const AYUDA_LIDERES =
  'Por defecto no se cuentan las horas fichadas de las personas con puesto «Líder»: no producen directamente. Si lo tildás se suman al tiempo fichado, y el porcentaje baja un poco.';
const AYUDA_SOSPECHOSOS =
  `Hay órdenes cuyo tiempo en la lista de materiales supera las ${HS_UNIDAD_SOSPECHOSA} hs por unidad: casi seguro es un tiempo mal cargado. Por defecto no se suman a la producción; si lo tildás entran y el porcentaje sube.`;

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const pct = (prod: number, fich: number) => (fich > 0 ? `${n0.format((prod / fich) * 100)}%` : '—');
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function etiquetaDia(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${DIAS_SEMANA[new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()]} ${d}/${m}`;
}
function Ayuda({ text, children }: { text: string; children: string }) {
  return (
    <Tip text={text} className="cursor-help border-b border-dotted border-slate-500">
      {children}
    </Tip>
  );
}

function Inner() {
  const mesActual = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const [mes, setMes] = useState(mesActual);
  useMesDeUrl(setMes);
  const [vista, setVista] = useState<Vista>('planta');
  const [conLideres, setConLideres] = useState(false);
  const [conSospechosos, setConSospechosos] = useState(false);
  const [diaSel, setDiaSel] = useState<string | null>(null);
  const [puestoSel, setPuestoSel] = useState<string | null>(null);
  const [anterior, setAnterior] = useState(false);
  const tema = useChartTheme();

  const query = useApiQuery<ProductividadPuestos>(['productividad-puestos', mes], `/api/productividad-puestos?mes=${mes}`);
  const data = query.data?.mes === mes ? query.data : undefined;

  const enVista = (v: Vista, s: Sector) => v === 'planta' || v === s;
  const gente = (v: Vista): PersonaProductividad[] => (data?.personas ?? []).filter((p) => enVista(v, p.sector) && (conLideres || !p.lider));
  // Hoy no entra: la jornada no terminó.
  const filasProd = (v: Vista) => (data?.produccion ?? []).filter((f) => enVista(v, f.sector) && f.dia < data!.hoy && (conSospechosos || !f.sospechoso));
  const horasCerradas = (p: PersonaProductividad) => Object.entries(p.horas).reduce((s, [d, h]) => (d < data!.hoy ? s + h : s), 0);
  const totales = (v: Vista) => ({
    prod: filasProd(v).reduce((s, f) => s + f.horas, 0),
    fich: data ? gente(v).reduce((s, p) => s + horasCerradas(p), 0) : 0,
    personas: gente(v).length,
  });

  const prod = filasProd(vista);
  const personas = gente(vista);
  const dias = data
    ? [...new Set([...prod.map((f) => f.dia), ...personas.flatMap((p) => Object.keys(p.horas))])].filter((d) => d < data.hoy).sort()
    : [];
  const porDia = dias.map((dia) => {
    const produccion = prod.filter((f) => f.dia === dia).reduce((s, f) => s + f.horas, 0);
    const fichado = personas.reduce((s, p) => s + (p.horas[dia] ?? 0), 0);
    return { dia, etiqueta: etiquetaDia(dia), produccion: Math.round(produccion * 10) / 10, fichado: Math.round(fichado * 10) / 10, pct: fichado > 0 ? Math.round((produccion / fichado) * 100) : null };
  });

  const puestos = [...new Set(personas.map((p) => p.puesto))].sort().map((puesto) => {
    const lista = personas.filter((p) => p.puesto === puesto).map((p) => {
      const dp = Object.keys(p.horas).filter((d) => d < data!.hoy);
      return { ...p, dias: dp.length, total: horasCerradas(p) };
    });
    return { puesto, lista: lista.sort((a, b) => b.total - a.total), total: lista.reduce((s, p) => s + p.total, 0), jornadas: lista.reduce((s, p) => s + p.dias, 0) };
  });

  const sospechosos = (data?.produccion ?? []).filter((f) => f.sospechoso && f.dia < data!.hoy);
  const sospechososPorProducto = [...new Set(sospechosos.map((f) => f.producto))].map((producto) => {
    const f = sospechosos.filter((x) => x.producto === producto);
    const horas = f.reduce((s, x) => s + x.horas, 0);
    return { producto, horas, porUnidad: horas / f.reduce((s, x) => s + x.cantidad, 0), ordenes: f.reduce((s, x) => s + x.ordenes, 0) };
  });
  const sinTiempo = prod.reduce((s, f) => s + f.sinTiempo, 0);
  const totalOrdenes = prod.reduce((s, f) => s + f.ordenes, 0);
  const sinSalida = personas.reduce((s, p) => s + p.sinSalida.filter((d) => d < data!.hoy).length, 0);
  const diasSinFichada = porDia.filter((d) => d.produccion > 0 && d.fichado === 0);

  const detalleProd = diaSel ? prod.filter((f) => f.dia === diaSel).sort((a, b) => b.horas - a.horas) : [];
  const detalleGente = diaSel ? personas.filter((p) => p.horas[diaSel]).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <SelectorMesAnio
            anio={Number(mes.slice(0, 4))}
            mes={Number(mes.slice(5, 7))}
            onChange={(y, m) => { setMes(`${y}-${String(m).padStart(2, '0')}`); setDiaSel(null); }}
          />
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={conLideres} onChange={(e) => setConLideres(e.target.checked)} />
            <Ayuda text={AYUDA_LIDERES}>Sumar horas de líderes</Ayuda>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={conSospechosos} onChange={(e) => setConSospechosos(e.target.checked)} />
            <Ayuda text={AYUDA_SOSPECHOSOS}>Incluir tiempos sospechosos</Ayuda>
          </label>
        </div>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
      </div>

      {query.error && !data && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{(query.error as Error).message}</p>}
      {!data && !query.error && <p className="text-sm text-slate-400">Cruzando órdenes terminadas con asistencias de Odoo…</p>}

      {data && (
        <>
          {/* Planta es el número principal; los sectores son el detalle (cada uno usa el tiempo estándar de su lista de materiales, así que entre sí no se comparan tan directo). */}
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
            {VISTAS.map((v) => {
              const t = totales(v.key);
              const resp = v.key === 'planta' ? [] : data.responsables[v.key];
              const principal = v.key === 'planta';
              return (
                <button key={v.key} type="button" onClick={() => { setVista(v.key); setPuestoSel(null); }} className={`flex flex-col rounded-lg border bg-slate-900 p-4 text-left ${principal ? 'md:py-6' : ''} ${vista === v.key ? 'border-brand-500' : 'border-slate-800 hover:border-slate-600'}`}>
                  <span className="text-xs uppercase tracking-wide text-slate-500">
                    <Ayuda text={`${v.nota}\n\nTiempo de producción ÷ tiempo fichado, sumando los días del mes ya terminados (hoy no entra).${principal ? '\n\nEs el número principal: junta todos los sectores y todo el personal fichado en Producción, así los estándares de cada sector se compensan entre sí.' : '\n\nEs el detalle de Planta. Cada sector usa el tiempo estándar de su lista de materiales.'}\n\n${ORIGEN_PROD}\n\n${ORIGEN_HORAS}`}>{principal ? 'Productividad de Planta' : v.label}</Ayuda>
                  </span>
                  <span className={`mt-1 font-semibold text-slate-100 ${principal ? 'text-6xl' : 'text-3xl text-slate-300'}`}>{pct(t.prod, t.fich)}</span>
                  <span className="mt-1 text-xs text-slate-400">{n0.format(t.prod)} hs de producción ÷ {n0.format(t.fich)} hs fichadas · {t.personas} personas</span>
                  {resp.length > 0 && <span className="mt-2 text-xs text-slate-500">Responsable: {resp.join(' · ')}</span>}
                  {principal && <span className="mt-3 text-[11px] text-slate-500">Detalle por sector →</span>}
                </button>
              );
            })}
          </div>

          {(sospechososPorProducto.length > 0 || sinTiempo > 0 || sinSalida > 0 || diasSinFichada.length > 0) && (
            <div className="rounded-lg border border-status-yellow/40 bg-status-yellow/10 p-4 text-xs text-slate-300">
              <p className="mb-1 font-medium text-status-yellow"><Ayuda text="Cosas de los datos de Odoo que pueden torcer el porcentaje: tiempos mal cargados en la lista de materiales, órdenes sin tiempo, fichadas sin salida y días con producción pero sin nadie fichado.">A revisar antes de sacar conclusiones</Ayuda></p>
              <ul className="list-disc space-y-1 pl-4">
                {sospechososPorProducto.map((s) => (
                  <li key={s.producto}>
                    <strong>{s.producto}</strong>: {n1.format(s.porUnidad)} hs por unidad en su lista de materiales ({s.ordenes} órdenes, {n0.format(s.horas)} hs). {conSospechosos ? 'Está incluido.' : 'No se está sumando.'}
                  </li>
                ))}
                {sinTiempo > 0 && <li>{n0.format(sinTiempo)} de {n0.format(totalOrdenes)} órdenes terminadas no tienen tiempo cargado: suman 0 hs.</li>}
                {sinSalida > 0 && <li>{sinSalida} fichadas sin salida no suman horas.</li>}
                {diasSinFichada.length > 0 && <li>{diasSinFichada.length} días con producción y ninguna fichada ({diasSinFichada.map((d) => d.etiqueta).join(', ')}): inflan el porcentaje.</li>}
              </ul>
            </div>
          )}

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200">
              <Ayuda text={`${ORIGEN_PROD}\n\n${ORIGEN_HORAS}`}>Día por día</Ayuda>
            </h3>
            <p className="mb-3 text-xs text-slate-500">Barras en horas, línea en %. Tocá un día en la tabla para ver qué se terminó y quiénes ficharon.</p>
            <div className="overflow-x-auto">
              <div style={{ minWidth: porDia.length * 56, height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={porDia} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={tema.grid} />
                    <XAxis dataKey="etiqueta" stroke={tema.axis} fontSize={11} />
                    <YAxis yAxisId="hs" stroke={tema.axis} fontSize={12} width={50} />
                    <YAxis yAxisId="pct" orientation="right" stroke={tema.axisSecondary} fontSize={12} width={45} unit="%" />
                    <Tooltip contentStyle={{ background: tema.tooltipBg, border: `1px solid ${tema.tooltipBorder}`, borderRadius: 8 }} labelStyle={{ color: tema.tooltipText }} />
                    <Legend
                      formatter={(value: string) => (
                        <Ayuda
                          text={
                            value === 'Hs de producción'
                              ? `Barra: horas estándar de las órdenes terminadas ese día.\n\n${ORIGEN_PROD}`
                              : value === 'Hs fichadas'
                                ? `Barra: horas fichadas ese día.\n\n${ORIGEN_HORAS}`
                                : 'Línea (eje derecho): hs de producción ÷ hs fichadas del día. Un día suelto puede dar muy alto o muy bajo: una orden se cuenta el día que se cierra, aunque se haya trabajado antes.'
                          }
                        >
                          {value}
                        </Ayuda>
                      )}
                    />
                    <Bar yAxisId="hs" dataKey="produccion" name="Hs de producción" fill={tema.primary} isAnimationActive={false} />
                    <Bar yAxisId="hs" dataKey="fichado" name="Hs fichadas" fill={tema.mutedBar} isAnimationActive={false} />
                    <Line yAxisId="pct" dataKey="pct" name="Productividad %" stroke={tema.warn} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="mt-3 max-h-72 overflow-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead className="border-b border-slate-800 uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-3 text-left"><Ayuda text="Día calendario. Solo aparecen los días del mes con producción o con fichadas; hoy no entra porque la jornada no terminó. Tocá un día para ver el detalle.">Día</Ayuda></th>
                    <th className="py-1.5 pr-3 text-right"><Ayuda text={ORIGEN_PROD}>Hs producción</Ayuda></th>
                    <th className="py-1.5 pr-3 text-right"><Ayuda text={ORIGEN_HORAS}>Hs fichadas</Ayuda></th>
                    <th className="py-1.5 text-right"><Ayuda text="Hs de producción ÷ hs fichadas del día. Una orden puede haberse trabajado en días anteriores al de su cierre: un día suelto puede dar muy alto o muy bajo.">Productividad</Ayuda></th>
                  </tr>
                </thead>
                <tbody>
                  {porDia.map((d) => (
                    <tr key={d.dia} onClick={() => setDiaSel(diaSel === d.dia ? null : d.dia)} className={`cursor-pointer border-b border-slate-800/50 text-slate-300 hover:bg-slate-800/50 ${diaSel === d.dia ? 'bg-slate-800' : ''}`}>
                      <td className="py-1.5 pr-3">
                        <button type="button" aria-expanded={diaSel === d.dia}>{d.etiqueta}</button>
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono">{n1.format(d.produccion)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{n1.format(d.fichado)}</td>
                      <td className="py-1.5 text-right font-mono">{d.pct === null ? '—' : `${d.pct}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {diaSel && (
              <div className="mt-4 grid gap-4 rounded-md border border-slate-800 bg-slate-950/40 p-3 md:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-400"><Ayuda text={`Órdenes de fabricación que se cerraron ese día, con sus horas estándar (tiempo de la lista de materiales × cantidad). «sin tiempo» = el producto no tiene tiempo cargado: suma 0 hs.\n\n${ORIGEN_PROD}`}>{`Qué se terminó el ${etiquetaDia(diaSel)} · hs de producción`}</Ayuda></p>
                  <ul className="max-h-64 overflow-y-auto text-xs">
                    {detalleProd.length === 0 && <li className="text-slate-500">Nada terminado.</li>}
                    {detalleProd.map((f) => (
                      <li key={`${f.producto}${f.sector}${f.sospechoso}`} className="flex justify-between gap-3 border-b border-slate-800/50 py-1">
                        <span className="truncate text-slate-300">{f.producto} <span className="text-slate-500">× {n1.format(f.cantidad)}</span></span>
                        <span className={`shrink-0 font-mono ${f.horas ? 'text-slate-400' : 'text-status-yellow'}`}>{f.horas ? `${n1.format(f.horas)} h` : 'sin tiempo'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-400"><Ayuda text={`Personas que ficharon ese día y cuántas horas suma cada una (entrada a salida). Solo puestos Colaborador nivel 1 a 5 y Responsable operativo.\n\n${ORIGEN_HORAS}`}>{`Quiénes ficharon (${detalleGente.length})`}</Ayuda></p>
                  <ul className="max-h-64 overflow-y-auto text-xs">
                    {detalleGente.map((p) => (
                      <li key={p.id} className="flex justify-between gap-3 border-b border-slate-800/50 py-1">
                        <span className="truncate text-slate-300">{p.nombre} <span className="text-slate-500">· {p.puesto}</span></span>
                        <span className="shrink-0 font-mono text-slate-400">{n1.format(p.horas[diaSel]!)} h</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-medium text-slate-200"><Ayuda text={`Cómo se reparten las horas fichadas del mes entre los puestos de la ficha del empleado en Odoo. Respeta el sector elegido arriba y la opción de sumar líderes.\n\n${ORIGEN_HORAS}`}>Tiempo fichado por puesto de trabajo</Ayuda></h3>
            <p className="mb-3 text-xs text-slate-500">Las órdenes de Odoo no dicen quién las hizo: el porcentaje es por sector y acá se ve cómo se reparten las horas. Tocá un puesto para ver las personas.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-xs">
                <thead className="border-b border-slate-800 uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-3 text-left"><Ayuda text="Campo «Puesto de trabajo» de la ficha del empleado en Odoo.">Puesto</Ayuda></th>
                    <th className="py-1.5 pr-3 text-right"><Ayuda text="Personas con ese puesto que ficharon en el mes.">Personas</Ayuda></th>
                    <th className="py-1.5 pr-3 text-right"><Ayuda text="Suma de días fichados (con entrada y salida) de esas personas.">Jornadas</Ayuda></th>
                    <th className="py-1.5 pr-3 text-right"><Ayuda text={ORIGEN_HORAS}>Hs fichadas</Ayuda></th>
                    <th className="py-1.5 text-right"><Ayuda text="Hs fichadas ÷ jornadas.">Hs por jornada</Ayuda></th>
                  </tr>
                </thead>
                <tbody>
                  {puestos.flatMap((g) => [
                    <tr key={g.puesto} onClick={() => setPuestoSel(puestoSel === g.puesto ? null : g.puesto)} className="cursor-pointer border-b border-slate-800/50 text-slate-200 hover:bg-slate-800/50">
                      <td className="py-1.5 pr-3">
                        <button type="button" aria-expanded={puestoSel === g.puesto}>{puestoSel === g.puesto ? '▾' : '▸'} {g.puesto}</button>
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono">{g.lista.length}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{g.jornadas}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{n0.format(g.total)}</td>
                      <td className="py-1.5 text-right font-mono">{g.jornadas ? n1.format(g.total / g.jornadas) : '—'}</td>
                    </tr>,
                    ...(puestoSel === g.puesto
                      ? g.lista.map((p) => (
                          <tr key={p.id} className="border-b border-slate-800/30 text-slate-400">
                            <td className="py-1 pl-6 pr-3">{p.nombre} <span className="text-slate-500">· {p.departamento}</span></td>
                            <td />
                            <td className="py-1 pr-3 text-right font-mono">{p.dias}</td>
                            <td className="py-1 pr-3 text-right font-mono">{n1.format(p.total)}</td>
                            <td className="py-1 text-right font-mono">{p.dias ? n1.format(p.total / p.dias) : '—'}</td>
                          </tr>
                        ))
                      : []),
                  ])}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <div>
        <Tip text="La vista que había antes de medir por puesto: unidades equivalentes producidas por hora y por máquina. Se deja acá para comparar.">
          <button type="button" onClick={() => setAnterior(!anterior)} aria-expanded={anterior} className="text-xs text-slate-500 hover:text-slate-200">
            {anterior ? '▾' : '▸'} Vista anterior (unidades equivalentes por hora y máquinas)
          </button>
        </Tip>
        {anterior && <div className="mt-4"><ProductividadAnterior /></div>}
      </div>
    </div>
  );
}

export default function ProductividadPuestosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
