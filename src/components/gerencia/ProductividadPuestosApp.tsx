import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { useChartTheme } from '@/components/shared/useChartTheme';
import SelectorMesAnio from '@/components/shared/SelectorMesAnio';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { useMesDeUrl } from '@/lib/mes-desde-url';
import { calcularPorMes, mesesAtras, type Historicas } from '@/lib/productividad-calculo';
import { ProductividadEvolutivo, ProductividadTortas } from './ProductividadEvolutivo';
import { HS_UNIDAD_SOSPECHOSA } from '@/lib/productividad-constantes';
import type { PersonaProductividad, ProductividadPuestos, Sector } from '@/lib/productividad-puestos';
import ProductividadAnterior from './ProductividadApp';

type Vista = 'planta' | 'living' | 'colchones' | 'apoyo';

const VISTAS: { key: 'planta' | 'living' | 'colchones'; label: string; nota: string }[] = [
  { key: 'planta', label: 'Planta', nota: 'Todo lo producido ÷ lo fichado en Producción (incluye apoyo y almacén).' },
  { key: 'living', label: 'Living', nota: 'Sillones terminados (sin TAP ni piezas, que ya están dentro de su tiempo) ÷ fichado en Living.' },
  { key: 'colchones', label: 'Colchones y Espumado', nota: 'Colchones y bases terminados (sin semielaborados) más los bloques de poliéster (PI / Block Espuma, donde está cargado el tiempo del espumado) ÷ fichado en Colchones y Espumado.' },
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

const pad2 = (n: number) => String(n).padStart(2, '0');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
type Periodo = 'month' | 'q1' | 'q2' | 'q3' | 'q4' | 'ytd';
const PERIODOS: { key: Periodo; label: string; ayuda: string }[] = [
  { key: 'month', label: 'Mes', ayuda: 'Un mes: todo el detalle (día por día, quiénes ficharon, puestos).' },
  { key: 'q1', label: 'Q1', ayuda: 'Primer trimestre (enero a marzo) del año elegido. Suma los meses; no se promedian los porcentajes: es hs de producción ÷ hs fichadas de todo el trimestre.' },
  { key: 'q2', label: 'Q2', ayuda: 'Segundo trimestre (abril a junio) del año elegido.' },
  { key: 'q3', label: 'Q3', ayuda: 'Tercer trimestre (julio a septiembre) del año elegido.' },
  { key: 'q4', label: 'Q4', ayuda: 'Cuarto trimestre (octubre a diciembre) del año elegido.' },
  { key: 'ytd', label: 'Acumulado', ayuda: 'Desde enero hasta el mes elegido, del año elegido. Es hs de producción ÷ hs fichadas de todo ese tramo.' },
];

function Inner() {
  const mesActual = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const [anio, setAnio] = useState(Number(mesActual.slice(0, 4)));
  const [mesNum, setMesNum] = useState(Number(mesActual.slice(5, 7)));
  const [tipo, setTipo] = useState<Periodo>('month');
  const mes = `${anio}-${pad2(mesNum)}`;
  useMesDeUrl((m) => { setAnio(Number(m.slice(0, 4))); setMesNum(Number(m.slice(5, 7))); });
  const [vista, setVista] = useState<Vista>('planta');
  const [conLideres, setConLideres] = useState(false);
  const [conSospechosos, setConSospechosos] = useState(false);
  const [diaSel, setDiaSel] = useState<string | null>(null);
  const [puestoSel, setPuestoSel] = useState<string | null>(null);
  const [anterior, setAnterior] = useState(false);
  const tema = useChartTheme();

  // Rango de meses del período elegido (nunca más allá del mes en curso).
  const q = tipo.startsWith('q') ? Number(tipo[1]) : 0;
  let desde = q ? `${anio}-${pad2((q - 1) * 3 + 1)}` : tipo === 'ytd' ? `${anio}-01` : mes;
  let hasta = q ? `${anio}-${pad2(q * 3)}` : mes;
  if (hasta > mesActual) hasta = mesActual;
  if (desde > hasta) desde = hasta;
  const etiquetaPeriodo = tipo === 'month' ? `${MESES[mesNum - 1]} ${anio}` : q ? `Q${q} ${anio}` : `acumulado ${anio}`;

  // Se baja el año entero de una vez: de ahí salen el período, el evolutivo y las tortas (un mes suelto no alcanzaba).
  const inicioEvolutivo = (() => { const m = mesesAtras(hasta, 11); return m < '2025-01' ? '2025-01' : m; })();
  const anioPrevio = Number(inicioEvolutivo.slice(0, 4)) < anio;
  const query = useApiQuery<ProductividadPuestos>(['productividad-puestos', String(anio)], `/api/productividad-puestos?mes=${anio}`, { guardado: true });
  const previoQuery = useApiQuery<ProductividadPuestos>(['productividad-puestos', String(anio - 1)], `/api/productividad-puestos?mes=${anio - 1}`, { enabled: anioPrevio, guardado: true });
  const historicasQuery = useApiQuery<{ disponible: boolean; filas: Historicas }>(['productividad-historicas'], '/api/productividad-historicas');
  const hist: Historicas = historicasQuery.data?.filas ?? [];
  const anual = query.data?.mes === String(anio) ? query.data : undefined;
  const previo = anioPrevio && previoQuery.data?.mes === String(anio - 1) ? previoQuery.data : undefined;
  const enRango = (dia: string) => dia.slice(0, 7) >= desde && dia.slice(0, 7) <= hasta;
  const data: ProductividadPuestos | undefined = anual && {
    ...anual,
    mes: hasta,
    produccion: anual.produccion.filter((f) => enRango(f.dia)),
    personas: anual.personas
      .map((p) => ({ ...p, horas: Object.fromEntries(Object.entries(p.horas).filter(([d]) => enRango(d))), sinSalida: p.sinSalida.filter(enRango) }))
      .filter((p) => Object.keys(p.horas).length > 0 || p.sinSalida.length > 0),
  };

  const op = { conLideres, conSospechosos };
  const enVista = (v: Vista, s: Sector) => v === 'planta' || v === s;
  const gente = (v: Vista): PersonaProductividad[] => (data?.personas ?? []).filter((p) => enVista(v, p.sector) && (conLideres || !p.lider));
  // Hoy no entra: la jornada no terminó.
  const filasProd = (v: Vista) => (data?.produccion ?? []).filter((f) => enVista(v, f.sector) && f.dia < data!.hoy && (conSospechosos || !f.sospechoso));
  const horasCerradas = (p: PersonaProductividad) => Object.entries(p.horas).reduce((s, [d, h]) => (d < data!.hoy ? s + h : s), 0);
  // Mes por mes: un mes sin fichadas de Odoo usa las horas del reporte de RRHH cargadas a mano (ver el panel de abajo).
  const filasMes = (v: Vista, d: string, h: string) => (anual ? calcularPorMes(previo ? [previo, anual] : [anual], v, d, h, op, hist) : []);
  const totales = (v: Vista) => {
    const todos = filasMes(v, desde, hasta);
    // Un mes sin horas fichadas (antes del reloj y sin reporte cargado) no entra: sumaría producción sin su contraparte e inflaría el %.
    const f = todos.filter((r) => r.fich > 0);
    return { prod: f.reduce((s, r) => s + r.prod, 0), fich: f.reduce((s, r) => s + r.fich, 0), personas: new Set(gente(v).map((p) => p.id)).size, historico: f.some((r) => r.historico), sinHoras: todos.length - f.length };
  };
  const evolutivo = (v: Vista) => filasMes(v, inicioEvolutivo, hasta);
  const evPlanta = evolutivo('planta');
  const primero = Math.max(0, evPlanta.findIndex((r) => r.prod > 0 || r.fich > 0));
  const recorte = (f: ReturnType<typeof evolutivo>) => f.slice(primero);
  const sectorEnPeriodo = (v: Vista) => totales(v);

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
  // Horas de personas prestadas que ya pasaron al sector donde trabajaron (días cerrados del período), sin importar la vista elegida.
  const prestadas = (data?.personas ?? []).filter((p) => p.prestadoDe && (conLideres || !p.lider));
  const hsPrestadas = prestadas.reduce((s, p) => s + horasCerradas(p), 0);
  const personasPrestadas = new Set(prestadas.map((p) => p.id)).size;
  const diasSinFichada = porDia.filter((d) => d.produccion > 0 && d.fichado === 0);

  const detalleProd = diaSel ? prod.filter((f) => f.dia === diaSel).sort((a, b) => b.horas - a.horas) : [];
  const detalleGente = diaSel ? personas.filter((p) => p.horas[diaSel]).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <span role="group" aria-label="Período" className="inline-flex overflow-hidden rounded border border-slate-700">
            {PERIODOS.map((o) => {
              const deshabilitado = o.key.startsWith('q') && `${anio}-${pad2((Number(o.key[1]) - 1) * 3 + 1)}` > mesActual;
              return (
                <Tip key={o.key} text={o.ayuda}>
                  <button
                    type="button"
                    aria-pressed={tipo === o.key}
                    disabled={deshabilitado}
                    onClick={() => { setTipo(o.key); setDiaSel(null); }}
                    className={`px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${tipo === o.key ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`}
                  >
                    {o.label}
                  </button>
                </Tip>
              );
            })}
          </span>
          {q ? (
            <SelectorMesAnio anio={anio} onChange={(y) => { setAnio(y); setDiaSel(null); }} />
          ) : (
            <SelectorMesAnio anio={anio} mes={mesNum} onChange={(y, m) => { setAnio(y); setMesNum(m); setDiaSel(null); }} />
          )}
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={conLideres} onChange={(e) => setConLideres(e.target.checked)} />
            <Ayuda text={AYUDA_LIDERES}>Sumar horas de líderes</Ayuda>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={conSospechosos} onChange={(e) => setConSospechosos(e.target.checked)} />
            <Ayuda text={AYUDA_SOSPECHOSOS}>Incluir tiempos sospechosos</Ayuda>
          </label>
        </div>
        <LastUpdated dataUpdatedAt={query.dataUpdatedAt} actualizando={query.isFetching} />
      </div>

      {query.error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{(query.error as Error).message}{data && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {!data && !query.error && <p className="text-sm text-slate-400">Cruzando órdenes terminadas con asistencias de Odoo (se baja el año entero)…</p>}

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
                    <Ayuda text={`${v.nota}\n\nTiempo de producción ÷ tiempo fichado, sumando los días ya terminados del período elegido (hoy no entra). Los meses anteriores al reloj usan las horas del reporte de RRHH cargadas a mano, si las hay.${principal ? '\n\nEs el número principal: junta todos los sectores y todo el personal fichado en Producción, así los estándares de cada sector se compensan entre sí.' : '\n\nEs el detalle de Planta. Cada sector usa el tiempo estándar de su lista de materiales.'}\n\n${ORIGEN_PROD}\n\n${ORIGEN_HORAS}`}>{principal ? 'Productividad de Planta' : v.label}</Ayuda>
                  </span>
                  <span className={`mt-1 font-semibold text-slate-100 ${principal ? 'text-6xl' : 'text-3xl text-slate-300'}`}>{pct(t.prod, t.fich)}</span>
                  <span className="mt-1 text-xs text-slate-400">{n0.format(t.prod)} hs de producción ÷ {n0.format(t.fich)} hs fichadas{t.personas > 0 ? ` · ${t.personas} personas` : ''}</span>
                  {t.historico && <span className="mt-1 text-[11px] text-slate-500">Incluye horas del reporte de RRHH (meses sin reloj)</span>}
                  {t.sinHoras > 0 && <span className="mt-1 text-[11px] text-status-yellow">{t.sinHoras} {t.sinHoras === 1 ? 'mes sin horas fichadas no entra' : 'meses sin horas fichadas no entran'} en el cálculo</span>}
                  {resp.length > 0 && <span className="mt-2 text-xs text-slate-500">Responsable: {resp.join(' · ')}</span>}
                  {principal && <span className="mt-3 text-[11px] text-slate-500">Detalle por sector →</span>}
                </button>
              );
            })}
          </div>

          <p className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 text-xs text-slate-400">
            <Ayuda text={`Si una persona de Living trabaja en una línea de Colchones (o al revés) según «Líneas y dotación» (Producción > Más detalles), sus horas fichadas de ese día cuentan en el sector donde trabajó y no en el de su departamento de Odoo.\n\nDe dónde sale: cada vez que alguien abre esta pantalla o guarda Líneas y dotación se guarda una foto del día (tablas productividad_prestamos y productividad_prestamos_fotos en Supabase). Dotación no guarda horas, solo el día: el día prestado se cuenta completo, no por horas.\n\nLa última foto del día es la que vale.`}>Préstamos entre sectores</Ayuda>
            {': '}
            {!data.prestamos?.disponible
              ? 'todavía no se registran (falta crear las tablas en Supabase): las horas cuentan en el sector del departamento de Odoo de cada persona.'
              : data.prestamos.primeraFoto
                ? `${hsPrestadas > 0 ? `${n0.format(hsPrestadas)} hs de ${personasPrestadas} ${personasPrestadas === 1 ? 'persona' : 'personas'} pasaron al sector donde trabajaron en el período. ` : 'ninguna hora prestada en el período. '}Los días anteriores al ${data.prestamos.primeraFoto.split('-').reverse().join('/')} (primera foto) no tienen préstamo: ahí cada persona cuenta en el sector de su departamento.`
                : 'todavía no hay ninguna foto: desde que se tome la primera, el préstamo se tiene en cuenta; los días anteriores no tienen préstamo.'}
          </p>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ProductividadEvolutivo
              planta={recorte(evPlanta)}
              living={recorte(evolutivo('living'))}
              colchones={recorte(evolutivo('colchones'))}
              mesElegido={hasta}
              mesEnCurso={mesActual}
              onElegir={(m) => { setTipo('month'); setAnio(Number(m.slice(0, 4))); setMesNum(Number(m.slice(5, 7))); setDiaSel(null); }}
            />
            <ProductividadTortas
              etiquetaPeriodo={etiquetaPeriodo}
              produccion={[
                { nombre: 'Living', valor: sectorEnPeriodo('living').prod },
                { nombre: 'Colchones y Espumado', valor: sectorEnPeriodo('colchones').prod },
              ]}
              fichado={[
                { nombre: 'Living', valor: sectorEnPeriodo('living').fich },
                { nombre: 'Colchones y Espumado', valor: sectorEnPeriodo('colchones').fich },
                { nombre: 'Apoyo / almacén', valor: sectorEnPeriodo('apoyo').fich },
              ]}
            />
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

          {tipo === 'month' && (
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
                      <li key={`${p.id}-${p.sector}`} className="flex justify-between gap-3 border-b border-slate-800/50 py-1">
                        <span className="truncate text-slate-300">{p.nombre} <span className="text-slate-500">· {p.puesto}</span>{p.prestadoDe && <span title={`Su departamento en Odoo es de ${p.prestadoDe === 'living' ? 'Living' : 'Colchones'}; ese día trabajó en una línea de este sector según «Líneas y dotación», así que sus horas cuentan acá.`} className="ml-1 cursor-help rounded-full bg-status-yellow/20 px-1.5 text-status-yellow">prestado de {p.prestadoDe === 'living' ? 'Living' : 'Colchones'}</span>}</span>
                        <span className="shrink-0 font-mono text-slate-400">{n1.format(p.horas[diaSel]!)} h</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
          )}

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
                      <td className="py-1.5 pr-3 text-right font-mono">{new Set(g.lista.map((p) => p.id)).size}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{g.jornadas}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{n0.format(g.total)}</td>
                      <td className="py-1.5 text-right font-mono">{g.jornadas ? n1.format(g.total / g.jornadas) : '—'}</td>
                    </tr>,
                    ...(puestoSel === g.puesto
                      ? g.lista.map((p) => (
                          <tr key={`${p.id}-${p.sector}`} className="border-b border-slate-800/30 text-slate-400">
                            <td className="py-1 pl-6 pr-3">{p.nombre} <span className="text-slate-500">· {p.departamento}</span>{p.prestadoDe && <span title="Horas de los días en que estuvo prestado a otro sector (foto diaria de «Líneas y dotación»)." className="ml-1 cursor-help rounded-full bg-status-yellow/20 px-1.5 text-status-yellow">prestado a {p.sector === 'living' ? 'Living' : 'Colchones'}</span>}</td>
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

      {anual && (
        <HorasHistoricas
          anio={anio}
          mesActual={mesActual}
          sinReloj={calcularPorMes([anual], 'planta', `${anio}-01`, `${anio}-12`, op, []).filter((r) => r.fich <= 0 && r.mes <= mesActual).map((r) => r.mes)}
          hist={hist}
          disponible={historicasQuery.data?.disponible ?? true}
        />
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

const SECTORES_HIST: { key: 'living' | 'colchones' | 'apoyo'; label: string }[] = [
  { key: 'living', label: 'Living' },
  { key: 'colchones', label: 'Colchones y Espumado' },
  { key: 'apoyo', label: 'Apoyo / almacén' },
];

/** Carga a mano de las horas fichadas de los meses sin reloj (el reporte que completaba RRHH). */
function HorasHistoricas({ anio, mesActual, sinReloj, hist, disponible }: { anio: number; mesActual: string; sinReloj: string[]; hist: Historicas; disponible: boolean }) {
  const queryClient = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [edicion, setEdicion] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<Record<string, string>>({});
  const valor = (mes: string, sector: string) => edicion[`${mes}|${sector}`] ?? String(hist.find((h) => h.mes === mes && h.sector === sector)?.horas ?? '');
  const guardar = async (mes: string) => {
    setEstado((e) => ({ ...e, [mes]: 'Guardando…' }));
    const body: Record<string, unknown> = { mes };
    for (const s of SECTORES_HIST) {
      const t = valor(mes, s.key).trim().replace(',', '.');
      body[s.key] = t === '' ? null : Number(t);
      if (t !== '' && !Number.isFinite(Number(t))) { setEstado((e) => ({ ...e, [mes]: `«${t}» no es un número` })); return; }
    }
    const r = await fetch('/api/productividad-historicas', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!r.ok || !j.ok) { setEstado((e) => ({ ...e, [mes]: j.error ?? 'No se pudo guardar' })); return; }
    setEstado((e) => ({ ...e, [mes]: 'Guardado' }));
    await queryClient.invalidateQueries({ queryKey: ['productividad-historicas'] });
  };
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip text="Las fichadas por puesto en Odoo existen desde noviembre 2026. Para los meses anteriores las horas fichadas salen del reporte que completaba RRHH: se cargan acá a mano, una cifra por sector y mes, y entran al porcentaje, al evolutivo y a las tortas. Solo aparecen los meses del año elegido que no tienen fichadas en Odoo.">
        <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="text-sm font-medium text-slate-200 hover:text-white">
          {abierto ? '▾' : '▸'} Horas de meses anteriores al reloj (reporte de RRHH) · {anio}
        </button>
      </Tip>
      {abierto && (
        <div className="mt-3">
          {!disponible && <p className="mb-3 rounded border border-status-yellow/40 bg-status-yellow/10 p-2 text-xs text-status-yellow">Falta crear la tabla en Supabase: correr docs/productividad-horas-historicas.sql (y su grant a service_role).</p>}
          <p className="mb-3 text-xs text-slate-500">Horas fichadas totales del mes por sector, de personas de Producción sin líderes (igual que el cálculo por defecto). Dejá en blanco lo que no tengas.</p>
          {sinReloj.length === 0 ? (
            <p className="text-xs text-slate-500">Todos los meses de {anio} hasta {mesActual} tienen fichadas en Odoo.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-xs">
                <thead className="border-b border-slate-800 uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-3 text-left">Mes</th>
                    {SECTORES_HIST.map((s) => <th key={s.key} className="py-1.5 pr-3 text-right">{s.label} (hs)</th>)}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sinReloj.map((mes) => (
                    <tr key={mes} className="border-b border-slate-800/50 text-slate-300">
                      <td className="py-1.5 pr-3 capitalize">{MESES[Number(mes.slice(5, 7)) - 1]}</td>
                      {SECTORES_HIST.map((s) => (
                        <td key={s.key} className="py-1 pr-3 text-right">
                          <input
                            inputMode="decimal"
                            aria-label={`${s.label} ${mes}`}
                            value={valor(mes, s.key)}
                            onChange={(e) => setEdicion((x) => ({ ...x, [`${mes}|${s.key}`]: e.target.value }))}
                            className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-right font-mono text-slate-100 focus:border-brand-500 focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="py-1 text-right">
                        <button type="button" onClick={() => void guardar(mes)} className="rounded border border-slate-600 px-2 py-1 font-bold text-slate-200 hover:border-brand-500">Guardar</button>
                        {estado[mes] && <span className="ml-2 text-slate-500">{estado[mes]}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function ProductividadPuestosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
