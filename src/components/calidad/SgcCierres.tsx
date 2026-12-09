import { useMemo, useState, type ReactNode } from 'react';
import type { CierreSgc, CierresSgc, Hallazgo, SgcDatos } from './sgc-types';
import { ESTADO_HALLAZGO, ESTADO_ITEM, TIPO_HALLAZGO, fmtPct, hoyIso, semaforo } from './sgc-calc';
import {
  compararActividades,
  compararChecklist,
  compararHallazgos,
  compararMatriz,
  finDeMes,
  indicadores,
  nombreMes,
  type CambioArea,
  type Tendencia,
} from './sgc-cierres-calc';
import { Barra, Chip, Dot, ESTADO_CELDA, PctSem, Section, btnCls, btnPrimCls, inputCls, useSgcEditable } from './sgc-ui';

const HOY = 'hoy';
type Matriz = 'general' | 'colchones';

const TENDENCIA: Record<Tendencia, { label: string; sem: 'verde' | 'rojo' | 'gris' | 'amarillo'; icon: string }> = {
  subio: { label: 'Subió', sem: 'verde', icon: '▲' },
  bajo: { label: 'Bajó', sem: 'rojo', icon: '▼' },
  igual: { label: 'Igual', sem: 'gris', icon: '=' },
  nueva: { label: 'Nueva', sem: 'amarillo', icon: '+' },
  quitada: { label: 'Quitada', sem: 'gris', icon: '−' },
};

function fmtDelta(d: number | null, unidad = ' pts'): string {
  if (d === null) return '—';
  const dec = unidad === ' pts' ? 2 : 1;
  const r = Math.round(d * 10 ** dec) / 10 ** dec;
  if (Math.abs(r) < 0.05 / 10 ** (dec - 1)) return `0${unidad}`;
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toLocaleString('es-AR', { minimumFractionDigits: dec === 2 ? 2 : 0, maximumFractionDigits: dec })}${unidad}`;
}
function Delta({ d, invertir = false, unidad }: { d: number | null; invertir?: boolean; unidad?: string }) {
  const bueno = d === null || Math.abs(d) < 0.05 ? null : invertir ? d < 0 : d > 0;
  return (
    <span className={`font-semibold tabular-nums ${bueno === null ? 'text-slate-400' : bueno ? 'text-status-green' : 'text-status-red'}`}>
      {d !== null && Math.abs(d) >= 0.05 && (d > 0 ? '▲ ' : '▼ ')}
      {fmtDelta(d, unidad)}
    </span>
  );
}

export default function SgcCierres({
  datos,
  cierres,
  mesActual,
  onCerrar,
  cerrando,
}: {
  datos: SgcDatos;
  cierres: CierresSgc | undefined;
  mesActual: string;
  onCerrar: (mes: string) => void;
  cerrando: boolean;
}) {
  const lista = cierres?.cierres ?? [];
  const editable = useSgcEditable();
  const [desde, setDesde] = useState<string | null>(null);
  const [hasta, setHasta] = useState<string>(HOY);
  const [matriz, setMatriz] = useState<Matriz>('general');
  const [soloCambios, setSoloCambios] = useState(true);

  // Por defecto: último cierre contra hoy (si el último cierre es del mes en curso y hay uno anterior, el anterior contra hoy).
  const desdeEf = desde ?? (lista.length ? (lista.at(-1)!.mes === mesActual && lista.length > 1 ? lista.at(-2)!.mes : lista.at(-1)!.mes) : null);
  const fotoA: CierreSgc | undefined = lista.find((c) => c.mes === desdeEf);
  const fotoB: Partial<SgcDatos> | undefined = hasta === HOY ? datos : lista.find((c) => c.mes === hasta)?.datos;
  const etiquetaA = desdeEf ? `Cierre ${nombreMes(desdeEf)}` : '';
  const etiquetaB = hasta === HOY ? 'Hoy' : `Cierre ${nombreMes(hasta)}`;

  const areas = useMemo(() => compararMatriz(fotoA?.datos[matriz], fotoB?.[matriz]), [fotoA, fotoB, matriz]);
  const acts = useMemo(() => compararActividades(fotoA?.datos[matriz], fotoB?.[matriz]), [fotoA, fotoB, matriz]);
  const ncs = useMemo(() => compararHallazgos(fotoA?.datos.hallazgos, fotoB?.hallazgos), [fotoA, fotoB]);
  const procs = useMemo(() => compararChecklist(fotoA?.datos.procedimientos, fotoB?.procedimientos), [fotoA, fotoB]);
  const indA = useMemo(() => (fotoA ? indicadores(fotoA.datos, finDeMes(fotoA.mes)) : null), [fotoA]);
  const indB = useMemo(() => (fotoB ? indicadores(fotoB, hasta === HOY ? hoyIso() : finDeMes(hasta)) : null), [fotoB, hasta]);

  const yaCerrado = lista.some((c) => c.mes === mesActual);
  const botonCerrar = (
    <button
      disabled={!cierres?.disponible || cerrando}
      onClick={() => {
        if (yaCerrado && !confirm(`${nombreMes(mesActual)} ya tiene cierre. ¿Reemplazarlo por la foto de hoy?`)) return;
        onCerrar(mesActual);
      }}
      className={`${yaCerrado ? btnCls : btnPrimCls} disabled:opacity-40`}
      title="Guarda la foto del tablero tal como está ahora como cierre del mes en curso. Igual se cierra solo el último día del mes a las 23 h."
    >
      {cerrando ? 'Cerrando…' : yaCerrado ? `Volver a cerrar ${nombreMes(mesActual)}` : `Cerrar ${nombreMes(mesActual)} ahora`}
    </button>
  );

  const cabecera = (
    <Section
      title="Cierres mensuales"
      subtitle="El último día de cada mes, a las 23 h, se guarda sola una foto del tablero. Comparando dos fotos se ve qué subió, qué bajó y qué es nuevo."
      actions={editable ? botonCerrar : undefined}
    >
      {!cierres?.disponible ? (
        <p className="rounded-md border border-status-yellow/30 bg-status-yellow/10 px-3 py-2 text-xs text-status-yellow">
          Falta crear la tabla de cierres en Supabase (docs/calidad-sgc-cierres-schema.sql). Hasta entonces no se guardan.
        </p>
      ) : lista.length === 0 ? (
        <p className="text-sm text-slate-400">
          Todavía no hay cierres. El primero se guarda solo el último día de {nombreMes(mesActual)}, o ahora con el botón.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {lista.map((c) => (
            <span
              key={c.mes}
              title={`Cerrado el ${new Date(c.cerradoEn).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })} por ${c.cerradoPor ?? '—'}${c.tardio ? '. Cierre tardío: puede incluir cambios de los primeros días del mes siguiente.' : ''}`}
              className="flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300"
            >
              <Dot sem={c.tardio ? 'amarillo' : 'verde'} className="h-1.5 w-1.5" />
              {nombreMes(c.mes)}
              <span className="text-slate-500">{c.automatico ? '· automático' : '· a mano'}</span>
            </span>
          ))}
        </div>
      )}
    </Section>
  );

  if (!fotoA || !fotoB || !indA || !indB) return <div className="flex flex-col gap-4">{cabecera}</div>;

  const cuenta = { subio: 0, bajo: 0, igual: 0, nueva: 0, quitada: 0 } as Record<Tendencia, number>;
  for (const a of areas) cuenta[a.tendencia]++;
  const conDelta = areas.filter((a) => a.delta !== null);
  const mejor = [...conDelta].sort((x, y) => y.delta! - x.delta!)[0];
  const peor = [...conDelta].sort((x, y) => x.delta! - y.delta!)[0];
  const pasaronTerminado = areas.reduce((s, a) => s + a.cambios.filter((c) => c.ahora === 'terminado').length, 0);
  const retrocesos = areas.reduce((s, a) => s + a.cambios.filter((c) => c.sentido === -1).length, 0);
  const totA = indA[matriz];
  const totB = indB[matriz];
  const deltaTot = totA !== null && totB !== null ? totB - totA : null;

  const frases: { sem: 'verde' | 'rojo' | 'amarillo' | 'gris'; texto: ReactNode }[] = [];
  if (mejor && mejor.delta! > 0.5) frases.push({ sem: 'verde', texto: <>Lo que más avanzó: <b>{mejor.nombre}</b> ({fmtDelta(mejor.delta)}, de {fmtPct(mejor.antes)} a {fmtPct(mejor.ahora)})</> });
  if (pasaronTerminado) frases.push({ sem: 'verde', texto: <><b>{pasaronTerminado}</b> {pasaronTerminado === 1 ? 'actividad pasó' : 'actividades pasaron'} a terminado</> });
  if (peor && peor.delta! < -0.5) frases.push({ sem: 'rojo', texto: <>Lo que más retrocedió: <b>{peor.nombre}</b> ({fmtDelta(peor.delta)}, de {fmtPct(peor.antes)} a {fmtPct(peor.ahora)})</> });
  if (retrocesos) frases.push({ sem: 'rojo', texto: <><b>{retrocesos}</b> {retrocesos === 1 ? 'casillero volvió' : 'casilleros volvieron'} para atrás</> });
  if (cuenta.nueva) frases.push({ sem: 'amarillo', texto: <>{cuenta.nueva} {cuenta.nueva === 1 ? 'área nueva' : 'áreas nuevas'} en la matriz</> });
  if (ncs.nuevos.length || ncs.cerrados.length)
    frases.push({ sem: ncs.cerrados.length >= ncs.nuevos.length ? 'verde' : 'amarillo', texto: <>No conformidades: <b>{ncs.nuevos.length}</b> {ncs.nuevos.length === 1 ? 'nueva' : 'nuevas'} y <b>{ncs.cerrados.length}</b> {ncs.cerrados.length === 1 ? 'cerrada' : 'cerradas'}</> });
  if (procs.cambios.length) frases.push({ sem: 'gris', texto: <>Procedimientos: {procs.cambios.length} cambiaron de estado ({fmtPct(procs.antes)} → {fmtPct(procs.ahora)})</> });
  if (!frases.length) frases.push({ sem: 'gris', texto: 'Sin cambios entre las dos fotos.' });

  const filas = (soloCambios ? areas.filter((a) => a.tendencia !== 'igual' || a.cambios.length) : areas).sort(
    (x, y) => Math.abs(y.delta ?? 100) - Math.abs(x.delta ?? 100)
  );
  const opcionesHasta = lista.filter((c) => c.mes > (desdeEf ?? ''));

  return (
    <div className="flex flex-col gap-4">
      {cabecera}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Comparar desde
          <select value={desdeEf ?? ''} onChange={(e) => { setDesde(e.target.value); if (hasta !== HOY && hasta <= e.target.value) setHasta(HOY); }} className={`${inputCls} w-auto`}>
            {lista.map((c) => (
              <option key={c.mes} value={c.mes}>Cierre {nombreMes(c.mes)}</option>
            ))}
          </select>
        </label>
        <span className="pb-2 text-slate-500">→</span>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          hasta
          <select value={hasta} onChange={(e) => setHasta(e.target.value)} className={`${inputCls} w-auto`}>
            <option value={HOY}>Hoy (en vivo)</option>
            {opcionesHasta.map((c) => (
              <option key={c.mes} value={c.mes}>Cierre {nombreMes(c.mes)}</option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex gap-1 rounded-lg border border-slate-800 p-1">
          {(['general', 'colchones'] as Matriz[]).map((m) => (
            <button key={m} onClick={() => setMatriz(m)} className={`rounded-md px-3 py-1 text-sm ${matriz === m ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
              Matriz {m}
            </button>
          ))}
        </div>
      </div>

      {/* ---------- resumen ---------- */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900 p-5 lg:col-span-2">
          <p className="text-xs uppercase tracking-wide text-slate-500" title="Promedio de avance de las áreas (ponderado por fase), en cada foto.">
            Implementación SGC {matriz}
          </p>
          <div className="flex items-end gap-4">
            <div>
              <p className="text-xs text-slate-500">{etiquetaA}</p>
              <PctSem pct={totA} className="text-3xl" />
            </div>
            <span className="pb-2 text-2xl text-slate-600">→</span>
            <div>
              <p className="text-xs text-slate-500">{etiquetaB}</p>
              <PctSem pct={totB} className="text-4xl" />
            </div>
            <div className="ml-auto pb-1 text-xl"><Delta d={deltaTot} /></div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Barra pct={totA} className="h-1.5 opacity-50" />
            <Barra pct={totB} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-3 lg:grid-cols-4">
          {(['subio', 'bajo', 'igual', 'nueva'] as Tendencia[]).map((t) => (
            <div key={t} className="flex flex-col gap-1 rounded-lg border border-slate-800 bg-slate-900 p-4" title={`Áreas que ${TENDENCIA[t].label.toLowerCase()} (más de medio punto de diferencia)`}>
              <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
                <Dot sem={TENDENCIA[t].sem} /> {t === 'nueva' ? 'Nuevas' : t === 'igual' ? 'Sin cambio' : TENDENCIA[t].label === 'Subió' ? 'Subieron' : 'Bajaron'}
              </p>
              <p className="text-3xl font-semibold tabular-nums text-slate-100">{cuenta[t]}</p>
              <p className="text-xs text-slate-500">{cuenta[t] === 1 ? 'área' : 'áreas'}{t === 'nueva' && cuenta.quitada ? ` · ${cuenta.quitada} quitadas` : ''}</p>
            </div>
          ))}
          <ul className="col-span-2 flex flex-col gap-1.5 rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-300 sm:col-span-4">
            {frases.map((f, i) => (
              <li key={i} className="flex items-start gap-2">
                <Dot sem={f.sem} className="mt-1.5" />
                <span>{f.texto}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* ---------- por área ---------- */}
      <Section
        title={`Por área — ${etiquetaA} contra ${etiquetaB}`}
        subtitle="Ordenado por cuánto cambió. Los puntos son la diferencia de % de avance del área."
        actions={
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" checked={soloCambios} onChange={(e) => setSoloCambios(e.target.checked)} />
            Solo áreas con cambios
          </label>
        }
      >
        {filas.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">Ningún área cambió.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="pb-2 pr-3 font-medium">Área</th>
                  <th className="pb-2 pr-3 font-medium" />
                  <th className="pb-2 pr-3 text-right font-medium">{etiquetaA}</th>
                  <th className="pb-2 pr-3 text-right font-medium">{etiquetaB}</th>
                  <th className="pb-2 pr-3 text-right font-medium" title="Diferencia en puntos porcentuales">Dif.</th>
                  <th className="pb-2 font-medium">Qué cambió</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filas.map((a) => (
                  <FilaArea key={a.nombre} a={a} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* ---------- por actividad ---------- */}
        <Section title="Por actividad" subtitle="Qué tan implementada está cada actividad en el conjunto de las áreas.">
          <div className="flex flex-col gap-1">
            {acts.map((x) => {
              const d = x.antes !== null && x.ahora !== null ? x.ahora - x.antes : null;
              return (
                <div key={x.actividad.id} className="grid grid-cols-[1fr_5rem_3rem_4.5rem] items-center gap-3 text-xs" title={x.actividad.nombre}>
                  <span className="truncate text-slate-300">{x.actividad.corto}</span>
                  <Barra pct={x.ahora} />
                  <PctSem pct={x.ahora} className="text-right" />
                  <span className="text-right"><Delta d={d} /></span>
                </div>
              );
            })}
          </div>
        </Section>

        {/* ---------- no conformidades ---------- */}
        <Section title="No conformidades" subtitle={`${etiquetaA}: ${indA.ncAbiertas} abiertas · ${etiquetaB}: ${indB.ncAbiertas} abiertas`}>
          <ListaNc titulo="Nuevas" sem="amarillo" items={ncs.nuevos.map((h) => ({ h, extra: ESTADO_HALLAZGO[h.estado].label }))} />
          <ListaNc titulo="Cerradas" sem="verde" items={ncs.cerrados.map((h) => ({ h }))} />
          <ListaNc titulo="Cambiaron de estado" sem="gris" items={ncs.movidos.map(({ h, antes }) => ({ h, extra: `${ESTADO_HALLAZGO[antes].label} → ${ESTADO_HALLAZGO[h.estado].label}` }))} />
          {ncs.quitados.length > 0 && <ListaNc titulo="Borradas" sem="rojo" items={ncs.quitados.map((h) => ({ h }))} />}
        </Section>
      </div>

      {/* ---------- evolución ---------- */}
      <Evolucion lista={lista} datos={datos} />
    </div>
  );
}

function FilaArea({ a }: { a: CambioArea }) {
  const t = TENDENCIA[a.tendencia];
  return (
    <tr className="align-top">
      <td className="py-2 pr-3">
        <span className="flex items-center gap-2 text-slate-200">
          <Dot sem={semaforo(a.ahora ?? a.antes)} />
          {a.nombre}
        </span>
      </td>
      <td className="py-2 pr-3"><Chip sem={t.sem}>{t.icon} {t.label}</Chip></td>
      <td className="py-2 pr-3 text-right"><PctSem pct={a.antes} /></td>
      <td className="py-2 pr-3 text-right"><PctSem pct={a.ahora} /></td>
      <td className="whitespace-nowrap py-2 pr-3 text-right"><Delta d={a.delta} /></td>
      <td className="py-2">
        {a.cambios.length === 0 ? (
          <span className="text-xs text-slate-600">{a.tendencia === 'nueva' ? 'Se agregó a la matriz' : a.tendencia === 'quitada' ? 'Se sacó de la matriz' : '—'}</span>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {a.cambios.map((c) => (
              <span
                key={c.actividad.id}
                title={`${c.actividad.nombre}: ${c.antes ? ESTADO_ITEM[c.antes].label : 'Sin cargar'} → ${c.ahora ? ESTADO_ITEM[c.ahora].label : 'Sin cargar'}`}
                className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] ${
                  c.sentido === 1 ? 'border-status-green/30 text-status-green' : c.sentido === -1 ? 'border-status-red/30 text-status-red' : 'border-slate-700 text-slate-400'
                }`}
              >
                {c.actividad.corto}
                <span className={`flex h-4 w-4 items-center justify-center rounded text-[9px] ${ESTADO_CELDA[c.antes ?? 'vacio'].cls}`}>{ESTADO_CELDA[c.antes ?? 'vacio'].icon}</span>
                →
                <span className={`flex h-4 w-4 items-center justify-center rounded text-[9px] ${ESTADO_CELDA[c.ahora ?? 'vacio'].cls}`}>{ESTADO_CELDA[c.ahora ?? 'vacio'].icon}</span>
              </span>
            ))}
          </div>
        )}
      </td>
    </tr>
  );
}

function ListaNc({ titulo, sem, items }: { titulo: string; sem: 'verde' | 'amarillo' | 'rojo' | 'gris'; items: { h: Hallazgo; extra?: string }[] }) {
  return (
    <div>
      <p className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-400">
        <Dot sem={sem} /> {titulo} <span className="text-slate-600">({items.length})</span>
      </p>
      {items.length === 0 ? (
        <p className="mb-2 pl-4 text-xs text-slate-600">Ninguna.</p>
      ) : (
        <ul className="mb-2 flex flex-col gap-1 pl-4">
          {items.map(({ h, extra }) => (
            <li key={h.id} className="text-xs text-slate-300" title={h.descripcion}>
              <span className="font-semibold text-slate-200">{TIPO_HALLAZGO[h.tipo].corto} {h.numero}</span> · {h.responsable || 'Sin responsable'}
              {extra && <span className="text-slate-500"> · {extra}</span>}
              <span className="block truncate text-slate-500">{h.descripcion}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Evolucion({ lista, datos }: { lista: CierreSgc[]; datos: SgcDatos }) {
  const filas = [
    ...lista.map((c) => ({ key: c.mes, label: `Cierre ${nombreMes(c.mes, true)}`, tardio: c.tardio, ind: indicadores(c.datos, finDeMes(c.mes)) })),
    { key: HOY, label: 'Hoy', tardio: false, ind: indicadores(datos, hoyIso()) },
  ];
  return (
    <Section title="Evolución mes a mes" subtitle="Cada fila es la foto de un cierre; la diferencia es contra el cierre anterior.">
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-right text-xs text-slate-500">
              <th className="pb-2 pr-3 text-left font-medium">Foto</th>
              <th className="pb-2 pr-3 font-medium" title="% de implementación de la matriz general">General</th>
              <th className="pb-2 pr-3 font-medium" />
              <th className="pb-2 pr-3 font-medium" title="% de implementación de la matriz de colchones">Colchones</th>
              <th className="pb-2 pr-3 font-medium" />
              <th className="pb-2 pr-3 font-medium" title="No conformidades no finalizadas">NC abiertas</th>
              <th className="pb-2 pr-3 font-medium" title="No conformidades sin tratamiento">Sin tratar</th>
              <th className="pb-2 font-medium" title="Avance de los procedimientos">Procedim.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filas.map((f, i) => {
              const p = filas[i - 1]?.ind;
              const dif = (a: number | null, b: number | null | undefined) => (a !== null && b !== null && b !== undefined ? a - b : null);
              return (
                <tr key={f.key} className={`text-right ${f.key === HOY ? 'text-slate-400' : ''}`}>
                  <td className="py-2 pr-3 text-left text-slate-200" title={f.tardio ? 'Cierre tardío' : undefined}>
                    {f.label}{f.tardio && <span className="text-status-yellow"> *</span>}
                  </td>
                  <td className="py-2 pr-3"><PctSem pct={f.ind.general} /></td>
                  <td className="py-2 pr-3 text-xs">{p && <Delta d={dif(f.ind.general, p.general)} />}</td>
                  <td className="py-2 pr-3"><PctSem pct={f.ind.colchones} /></td>
                  <td className="py-2 pr-3 text-xs">{p && <Delta d={dif(f.ind.colchones, p.colchones)} />}</td>
                  <td className="py-2 pr-3 tabular-nums">{f.ind.ncAbiertas}{p && <span className="ml-1.5 text-xs"><Delta d={f.ind.ncAbiertas - p.ncAbiertas} invertir unidad="" /></span>}</td>
                  <td className="py-2 pr-3 tabular-nums">{f.ind.ncSin}</td>
                  <td className="py-2"><PctSem pct={f.ind.procedimientos} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
