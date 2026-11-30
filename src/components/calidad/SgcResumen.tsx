import { useMemo, type ReactNode } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { SgcDatos } from './sgc-types';
import {
  UMBRAL_AMARILLO,
  UMBRAL_VERDE,
  avanceChecklist,
  fmtPct,
  hoyIso,
  resumenMatriz,
  semaforo,
  situacionAccion,
  type ResumenMatriz,
  type Semaforo,
} from './sgc-calc';
import { Barra, Dot, Kpi, PctSem, Section } from './sgc-ui';

export type Destino =
  | { vista: 'general' | 'colchones'; area?: string }
  | { vista: 'hallazgos'; filtro?: 'sin_tratamiento' | 'abiertos' | 'finalizado' }
  | { vista: 'acciones'; filtro?: 'vencida' | 'abiertas' | 'por_vencer' | 'finalizada' }
  | { vista: 'checklists' };

interface Punto {
  texto: ReactNode;
  detalle?: string;
  sem: Semaforo;
  ir: Destino;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export default function SgcResumen({ datos, ir }: { datos: SgcDatos; ir: (d: Destino) => void }) {
  const theme = useChartTheme();
  const gen = useMemo(() => resumenMatriz(datos.general), [datos.general]);
  const col = useMemo(() => resumenMatriz(datos.colchones), [datos.colchones]);
  const hoy = hoyIso();
  const acc = useMemo(() => datos.acciones.map((a) => situacionAccion(a, hoy)), [datos.acciones, hoy]);
  const vencidas = acc.filter((s) => s.sit === 'vencida').length;
  const porVencer = acc.filter((s) => s.sit === 'por_vencer').length;
  const accFin = acc.filter((s) => s.sit === 'finalizada').length;
  const ncSin = datos.hallazgos.filter((h) => h.estado === 'sin_tratamiento');
  const ncAbiertas = datos.hallazgos.filter((h) => h.estado !== 'finalizado').length;
  const ncCerradas = datos.hallazgos.length - ncAbiertas;
  const recall = avanceChecklist(datos.recall);
  const proced = avanceChecklist(datos.procedimientos);

  const { bien, mal } = useMemo(() => {
    const bien: Punto[] = [];
    const mal: Punto[] = [];
    const matrices: [string, 'general' | 'colchones', ResumenMatriz][] = [
      ['General', 'general', gen],
      ['Colchones', 'colchones', col],
    ];
    for (const [nombre, vista, r] of matrices) {
      const verdes = r.areas.filter((a) => semaforo(a.pct) === 'verde').sort((a, b) => b.pct! - a.pct!);
      const rojas = r.areas.filter((a) => semaforo(a.pct) === 'rojo').sort((a, b) => a.pct! - b.pct!);
      for (const a of verdes.slice(0, 4))
        bien.push({ texto: <><b>{a.area.nombre}</b> ({nombre}) al {fmtPct(a.pct)}</>, sem: 'verde', ir: { vista, area: a.area.id } });
      if (verdes.length > 4) bien.push({ texto: `y ${verdes.length - 4} áreas más en verde (${nombre})`, sem: 'verde', ir: { vista } });
      for (const a of rojas.slice(0, 5))
        mal.push({
          texto: <><b>{a.area.nombre}</b> ({nombre}) apenas al {fmtPct(a.pct)}</>,
          detalle: `${a.pendientes + a.sinCargar} actividades sin arrancar, ${a.enProceso} en proceso`,
          sem: 'rojo',
          ir: { vista, area: a.area.id },
        });
      if (rojas.length > 5) mal.push({ texto: `y ${rojas.length - 5} áreas más en rojo (${nombre})`, sem: 'rojo', ir: { vista } });
      const acts = r.actividades.filter((a) => a.pct !== null);
      const fuertes = acts.filter((a) => a.pct! >= UMBRAL_VERDE);
      const flojas = acts.filter((a) => a.pct! < 30).sort((a, b) => a.pct! - b.pct!);
      if (fuertes.length)
        bien.push({ texto: <>{nombre}: {fuertes.map((a) => a.actividad.corto).join(', ')} bien implementado en casi todas las áreas</>, sem: 'verde', ir: { vista } });
      if (flojas.length)
        mal.push({
          texto: <>{nombre}: casi nadie tiene <b>{flojas.slice(0, 3).map((a) => a.actividad.corto.toLowerCase()).join(', ')}</b></>,
          detalle: flojas.slice(0, 3).map((a) => `${a.actividad.nombre}: ${fmtPct(a.pct)}`).join(' · '),
          sem: 'rojo',
          ir: { vista },
        });
      const revisar = r.areas.reduce((s, a) => s + a.revisar, 0);
      if (revisar) mal.push({ texto: `${revisar} casilleros marcados "a revisar" en ${nombre}`, sem: 'amarillo', ir: { vista } });
    }
    if (ncSin.length) {
      const nc = ncSin.filter((h) => h.tipo === 'nc').length;
      mal.push({
        texto: <><b>{ncSin.length} hallazgos sin tratamiento</b>{nc ? `, ${nc} son no conformidades` : ''}</>,
        detalle: [...new Set(ncSin.map((h) => h.responsable))].join(', '),
        sem: 'rojo',
        ir: { vista: 'hallazgos', filtro: 'sin_tratamiento' },
      });
    }
    const noEficaces = datos.hallazgos.filter((h) => h.eficacia === 'no_satisfactoria' && h.estado !== 'finalizado');
    if (noEficaces.length)
      mal.push({
        texto: <><b>{noEficaces.length} {noEficaces.length === 1 ? 'no conformidad' : 'no conformidades'}</b> con acciones que no fueron eficaces</>,
        detalle: [...new Set(noEficaces.map((h) => h.responsable))].join(', '),
        sem: 'rojo',
        ir: { vista: 'hallazgos', filtro: 'abiertos' },
      });
    const conCosto = datos.hallazgos.filter((h) => h.costoNoCalidad === 'si' && h.estado !== 'finalizado');
    if (conCosto.length)
      mal.push({
        texto: <>{conCosto.length} desvíos abiertos con <b>costo de no calidad</b></>,
        detalle: [...new Set(conCosto.map((h) => h.responsable))].join(', '),
        sem: 'amarillo',
        ir: { vista: 'hallazgos', filtro: 'abiertos' },
      });
    if (ncCerradas) bien.push({ texto: `${ncCerradas} hallazgos de auditoría ya cerrados`, sem: 'verde', ir: { vista: 'hallazgos', filtro: 'finalizado' } });
    if (vencidas) mal.push({ texto: <><b>{vencidas} acciones vencidas</b> del plan de acción</>, sem: 'rojo', ir: { vista: 'acciones', filtro: 'vencida' } });
    if (porVencer) mal.push({ texto: `${porVencer} acciones vencen esta semana`, sem: 'amarillo', ir: { vista: 'acciones', filtro: 'por_vencer' } });
    if (accFin) bien.push({ texto: `${accFin} acciones del plan finalizadas`, sem: 'verde', ir: { vista: 'acciones', filtro: 'finalizada' } });
    if (recall !== null && recall < UMBRAL_AMARILLO)
      mal.push({ texto: `Ejercicio de recall al ${fmtPct(recall)}: hoy no estamos listos para un retiro de producto`, sem: 'rojo', ir: { vista: 'checklists' } });
    else if (recall !== null && recall >= UMBRAL_VERDE) bien.push({ texto: `Ejercicio de recall al ${fmtPct(recall)}`, sem: 'verde', ir: { vista: 'checklists' } });
    return { bien, mal };
  }, [gen, col, ncSin, ncCerradas, vencidas, porVencer, accFin, recall, datos.hallazgos]);

  const evolucion = useMemo(() => {
    const meses = [...new Set([...Object.keys(datos.general.historial), ...Object.keys(datos.colchones.historial)])].sort();
    return meses.map((m) => ({
      mes: `${MESES[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`,
      General: datos.general.historial[m] ?? null,
      Colchones: datos.colchones.historial[m] ?? null,
    }));
  }, [datos.general.historial, datos.colchones.historial]);

  const tooltip = {
    contentStyle: { background: theme.tooltipBg, border: `1px solid ${theme.tooltipBorder}`, borderRadius: 8 },
    labelStyle: { color: theme.tooltipText },
    itemStyle: { color: theme.tooltipText },
  };
  const hintAvance = `Promedio de las áreas. Cada área: terminado = 100%, en proceso = 50%, pendiente = 0%, no aplica no cuenta; ponderado por fase (sensibilización 15%, documentación 25%, ejecución y control 40%, verificación 20%). Verde ≥ ${UMBRAL_VERDE}%, amarillo ≥ ${UMBRAL_AMARILLO}%.`;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="SGC general" value={fmtPct(gen.total)} sem={semaforo(gen.total)} hint={hintAvance} sub={`${gen.conDatos} áreas`} onClick={() => ir({ vista: 'general' })} />
        <Kpi label="SGC colchones" value={fmtPct(col.total)} sem={semaforo(col.total)} hint={hintAvance} sub={`${col.conDatos} áreas`} onClick={() => ir({ vista: 'colchones' })} />
        <Kpi
          label="Hallazgos abiertos"
          value={ncAbiertas}
          sem={ncSin.length ? 'rojo' : ncAbiertas ? 'amarillo' : 'verde'}
          hint="No conformidades, observaciones y oportunidades de mejora que no están finalizadas (hojas Auditorías de celdas y Status auditorías)."
          sub={`${ncSin.length} sin tratamiento`}
          onClick={() => ir({ vista: 'hallazgos', filtro: 'abiertos' })}
        />
        <Kpi
          label="Acciones vencidas"
          value={vencidas}
          sem={vencidas ? 'rojo' : porVencer ? 'amarillo' : 'verde'}
          hint="Acciones del plan (hoja Minutas de trabajo) cuya fecha comprometida ya pasó y no están finalizadas."
          sub={`${porVencer} vencen esta semana`}
          onClick={() => ir({ vista: 'acciones', filtro: 'vencida' })}
        />
        <Kpi label="Ejercicio recall" value={fmtPct(recall)} sem={semaforo(recall)} hint="Avance de los pasos del ejercicio de trazabilidad y recall." onClick={() => ir({ vista: 'checklists' })} />
        <Kpi label="Procedimientos" value={fmtPct(proced)} sem={semaforo(proced)} hint="Avance de los procedimientos generales (ISO 9001) y operativos." onClick={() => ir({ vista: 'checklists' })} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Lista titulo="Lo que está bien" sem="verde" puntos={bien} vacio="Todavía no hay nada en verde." ir={ir} />
        <Lista titulo="Lo que no está bien" sem="rojo" puntos={mal} vacio="Nada para marcar. ¡Todo en orden!" ir={ir} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Evolución mensual" subtitle="% de implementación total, se registra solo cada mes al guardar cambios en la matriz.">
          {evolucion.length < 2 ? (
            <p className="py-8 text-center text-sm text-slate-500">Hace falta al menos dos meses de datos para ver la evolución.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={evolucion} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke={theme.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="mes" tick={{ fill: theme.axis, fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: theme.axis, fontSize: 11 }} unit="%" />
                  <Tooltip {...tooltip} formatter={(v: number) => `${v.toFixed(1)}%`} />
                  <ReferenceLine y={UMBRAL_VERDE} stroke="rgb(var(--status-green))" strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="General" stroke="rgb(var(--brand-500))" strokeWidth={2} dot connectNulls />
                  <Line type="monotone" dataKey="Colchones" stroke="rgb(var(--accent-amber))" strokeWidth={2} dot connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>
        <Ranking titulo="Áreas — general" r={gen} onArea={(id) => ir({ vista: 'general', area: id })} />
        <Ranking titulo="Áreas — colchones" r={col} onArea={(id) => ir({ vista: 'colchones', area: id })} />
      </div>
    </div>
  );
}

function Lista({ titulo, sem, puntos, vacio, ir }: { titulo: string; sem: Semaforo; puntos: Punto[]; vacio: string; ir: (d: Destino) => void }) {
  return (
    <Section title={titulo}>
      <span className={`-mt-2 h-0.5 w-12 rounded ${sem === 'verde' ? 'bg-status-green' : 'bg-status-red'}`} />
      {puntos.length === 0 ? (
        <p className="text-sm text-slate-500">{vacio}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {puntos.map((p, i) => (
            <li key={i}>
              <button onClick={() => ir(p.ir)} title={p.detalle ?? 'Ver detalle'} className="group flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-sm text-slate-300 hover:bg-slate-800/60">
                <Dot sem={p.sem} className="mt-1.5" />
                <span className="flex-1">
                  {p.texto}
                  {p.detalle && <span className="mt-0.5 block text-xs text-slate-500">{p.detalle}</span>}
                </span>
                <span className="text-slate-600 group-hover:text-slate-300">→</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Ranking({ titulo, r, onArea }: { titulo: string; r: ResumenMatriz; onArea: (id: string) => void }) {
  const filas = [...r.areas].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  return (
    <Section title={titulo} subtitle="De la más atrasada a la más avanzada. Tocá una para ver qué le falta.">
      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
        {filas.map((a) => (
          <button key={a.area.id} onClick={() => onArea(a.area.id)} className="flex items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-slate-800/60">
            <span className="w-40 truncate text-slate-300" title={a.area.nombre}>{a.area.nombre}</span>
            <Barra pct={a.pct} className="flex-1" />
            <PctSem pct={a.pct} className="w-9 text-right" />
          </button>
        ))}
      </div>
    </Section>
  );
}
