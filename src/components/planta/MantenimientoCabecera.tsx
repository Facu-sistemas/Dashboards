import type { ReactNode } from 'react';
import Tip from '@/components/shared/Tip';
import { COL } from '@/components/tablero-central/estilos';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe, type Estado } from '@/lib/tablero-central/semaforo';
import { etiquetaPeriodo, type Periodo } from '@/lib/tablero-central/periodo';
import { ALERTA_DISPONIBILIDAD, OBJETIVO_DISPONIBILIDAD, type DisponibilidadCriticas, type PrevVsCorr, type TipoMant } from '@/lib/mantenimiento';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nf1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hs = (v: number) => `${nf1.format(v)} hs`;

/** Indicador «Preventivo vs correctivo» del Tablero central: de ahí salen el objetivo, la dirección y la tolerancia. */
const IND_PREV = INDICADORES.find((i) => i.id === 'prev-vs-correctivo')!;

/** Semáforo de la disponibilidad de las críticas: verde desde el objetivo, amarillo hasta 5 puntos abajo, rojo más abajo. */
export function estadoDisponibilidad(v: number | null): Estado {
  if (v === null) return 'sin-dato';
  return v >= OBJETIVO_DISPONIBILIDAD ? 'verde' : v >= OBJETIVO_DISPONIBILIDAD - ALERTA_DISPONIBILIDAD ? 'amarillo' : 'rojo';
}

export interface PuntoSerie {
  mes: string;
  /** % de disponibilidad de las críticas ese mes; null si no hay dato. */
  disponibilidad: number | null;
  parcial: boolean;
}

export type Ambito = 'todas' | 'criticas';

const textoAmbito = (a: Ambito) => (a === 'todas' ? 'todas las máquinas' : 'las máquinas críticas');

interface CabeceraProps {
  mes: string;
  tipoPeriodo: Periodo;
  hoy: string;
  serie: PuntoSerie[];
  disp: DisponibilidadCriticas;
  colores: Record<TipoMant, string>;
  /** Filtro de tipo (aplica a las tablas y a los totales de abajo, no a la disponibilidad ni al indicador). */
  tipo: '' | TipoMant;
  onTipo: (t: '' | TipoMant) => void;
  /** Qué máquinas entran en lo disponible/parado: todas las activas de Odoo, o solo las marcadas como críticas. */
  ambito: Ambito;
  onAmbito: (a: Ambito) => void;
  nTodas: number;
  nCriticas: number;
  onPeriodo: (mes: string, tipo: Periodo) => void;
  actualizado: ReactNode;
}

export function MantenimientoCabecera({ mes, tipoPeriodo, hoy, serie, disp, colores, tipo, onTipo, ambito, onAmbito, nTodas, nCriticas, onPeriodo, actualizado }: CabeceraProps) {
  const [anioActual, mesActualNum] = hoy.slice(0, 7).split('-').map(Number) as [number, number];
  const anioSel = Number(mes.slice(0, 4));
  const mesSel = Number(mes.slice(5, 7));
  const anios = Array.from({ length: anioActual - 2025 + 1 }, (_, i) => 2025 + i);
  const elegir = (y: number, m: number, t: Periodo = tipoPeriodo) => {
    const tope = y === anioActual ? mesActualNum : 12;
    onPeriodo(`${y}-${String(Math.min(m, tope)).padStart(2, '0')}`, t);
  };
  const titulo = tipoPeriodo === 'mes' ? `${mayus(MESES[mesSel - 1]!)} ${anioSel}` : etiquetaPeriodo(tipoPeriodo, mes);
  const sel = 'rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100';
  const estado = estadoDisponibilidad(disp.disponibilidad);

  // Anillo: disponible / parado correctivo / parado preventivo, sobre las horas disponibles de las máquinas elegidas.
  const total = disp.horasDisponibles;
  const disponible = Math.max(0, total - disp.horasParada);
  const trozos = total > 0 ? [
    { k: 'Disponible', v: disponible, c: COL.verde },
    { k: 'Parado correctivo', v: disp.horasCorrectivo, c: colores.correctivo },
    { k: 'Parado preventivo', v: disp.horasPreventivo, c: colores.preventivo },
  ] : [];
  let acum = 0;
  const gradiente = trozos.length
    ? `conic-gradient(${trozos.map((t) => { const a = (acum / total) * 360; acum += t.v; return `${t.c} ${a}deg ${(acum / total) * 360}deg`; }).join(', ')}, ${COL.verde} ${(acum / total) * 360}deg 360deg)`
    : 'rgb(var(--slate-500) / 0.25)';

  return (
    <header className="grid items-center gap-x-8 gap-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)_auto]">
      <div className="space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Mantenimiento · {titulo}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
          <span>Período</span>
          <select aria-label="Año" value={anioSel} onChange={(e) => elegir(Number(e.target.value), mesSel)} className={sel}>
            {anios.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select aria-label="Mes" value={mesSel} onChange={(e) => elegir(anioSel, Number(e.target.value))} className={sel}>
            {MESES.map((nom, i) => (
              <option key={nom} value={i + 1} disabled={anioSel * 12 + i + 1 > anioActual * 12 + mesActualNum}>
                {mayus(nom)}
                {anioSel === anioActual && i + 1 === mesActualNum ? ' (en curso)' : ''}
              </option>
            ))}
          </select>
          <select aria-label="Tipo de mantenimiento" value={tipo} onChange={(e) => onTipo(e.target.value as '' | TipoMant)} className={sel} title="Filtra las tablas y los totales de más abajo. La disponibilidad y el indicador de preventivo vs correctivo siempre cuentan todos los tipos.">
            <option value="">Todos los tipos</option>
            <option value="preventivo">Preventivo</option>
            <option value="correctivo">Correctivo</option>
          </select>
          <select aria-label="Máquinas" value={ambito} onChange={(e) => onAmbito(e.target.value as Ambito)} className={sel} title="Qué máquinas cuentan para lo disponible y lo parado. «Críticas» es una selección opcional que se marca más abajo, en «Parada de máquinas críticas».">
            <option value="todas">Todas las máquinas ({nTodas})</option>
            <option value="criticas" disabled={nCriticas === 0}>{nCriticas === 0 ? 'Solo críticas (ninguna marcada)' : `Solo críticas (${nCriticas})`}</option>
          </select>
        </div>
        <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
          {(['mes', 1, 2, 3, 4, 'acumulado'] as const).map((k) => {
            const trim = typeof k === 'number';
            const activo = trim ? tipoPeriodo === 'trimestre' && Math.ceil(mesSel / 3) === k : tipoPeriodo === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={activo}
                disabled={trim && anioSel * 12 + k * 3 - 2 > anioActual * 12 + mesActualNum}
                onClick={() => (trim ? elegir(anioSel, k * 3, 'trimestre') : elegir(anioSel, mesSel, k))}
                title={trim ? `Trimestre ${k} de ${anioSel} (hasta el último mes disponible)` : k === 'mes' ? 'Solo el mes elegido' : 'De enero hasta el mes elegido'}
                className={`px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`}
              >
                {trim ? `Q${k}` : k === 'mes' ? 'Mes' : 'Acumulado'}
              </button>
            );
          })}
        </span>
        <div className="text-xs text-slate-500">{actualizado}</div>
      </div>

      <div className="flex min-w-0 flex-col items-center gap-1 text-center">
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">% de disponibilidad · {textoAmbito(ambito)} · últimos 12 meses</span>
        <div className="flex w-full max-w-xl items-end justify-between gap-0.5 pt-1">
          {serie.map((t) => {
            const p = t.disponibilidad;
            const e = estadoDisponibilidad(p);
            const col = e === 'sin-dato' ? 'rgb(var(--slate-500) / 0.35)' : COL[e];
            const titulo = p === null ? `${mayus(MESES[Number(t.mes.slice(5, 7)) - 1]!)} ${t.mes.slice(0, 4)}: sin dato (no hay solicitudes cargadas ni días hábiles ese mes)` : `${mayus(MESES[Number(t.mes.slice(5, 7)) - 1]!)} ${t.mes.slice(0, 4)}: ${nf1.format(p)}% disponible.${t.parcial ? ' Mes en curso: todavía parcial.' : ''}`;
            return (
              <button
                key={t.mes}
                type="button"
                onClick={() => elegir(Number(t.mes.slice(0, 4)), Number(t.mes.slice(5, 7)), 'mes')}
                title={titulo}
                aria-label={titulo}
                className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${t.mes === mes ? 'bg-slate-800' : 'hover:bg-slate-800/60'}`}
              >
                <span className="text-[10px] font-bold tabular-nums text-slate-400">{p === null ? '—' : `${Math.round(p)}%`}</span>
                <i
                  className="block w-3 rounded-sm"
                  style={{
                    // La escala empieza en 80 %: entre 95 y 100 % casi no se vería diferencia.
                    height: p === null ? 8 : 8 + (Math.min(1, Math.max(0, (p - 80) / 20))) * 48,
                    background: t.parcial && p !== null ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                    border: t.parcial && p !== null ? `1px solid ${col}` : undefined,
                  }}
                />
                <span className="text-[10px] font-bold text-slate-500">{MES_CORTO[Number(t.mes.slice(5, 7)) - 1]}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[10px] text-slate-500" title={`Disponibilidad = 100 % − horas de parada ÷ horas disponibles de ${textoAmbito(ambito)}. Verde desde ${OBJETIVO_DISPONIBILIDAD} %, amarillo desde ${OBJETIVO_DISPONIBILIDAD - ALERTA_DISPONIBILIDAD} %, rojo por debajo. Las barras arrancan en 80 %.`}>
          Objetivo ≥ {OBJETIVO_DISPONIBILIDAD}% · rayado = mes en curso · las barras arrancan en 80%
        </span>
      </div>

      <div className="flex items-center justify-end gap-4">
        <Tip text={`Anillo de ${textoAmbito(ambito)} en el período: verde = horas disponibles sin parada, naranja = parado correctivo, azul = parado preventivo.\nHoras disponibles = máquinas × días hábiles × jornada.`} className="cursor-help">
          <span className="relative inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: 88, height: 88, background: gradiente }}>
            <span className="absolute flex flex-col items-center justify-center rounded-full bg-slate-950 font-extrabold tabular-nums text-slate-100" style={{ inset: 10, fontSize: 22 }}>
              <span style={{ color: estado === 'sin-dato' ? undefined : COL[estado] }}>{disp.disponibilidad === null ? '—' : `${Math.round(disp.disponibilidad)}%`}</span>
              <small className="text-[8px] font-extrabold tracking-widest text-slate-500">DISPONIBLE</small>
            </span>
          </span>
        </Tip>
        <div className="flex flex-col gap-0.5 text-[13px] font-bold">
          {trozos.length === 0 ? (
            <span className="max-w-[11rem] text-xs font-normal text-slate-500">Sin máquinas ni días hábiles para calcular el período.</span>
          ) : (
            trozos.map((t) => (
              <span key={t.k} className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: t.c }} />
                <b className="min-w-[4.5rem] text-right text-sm tabular-nums text-slate-100">{hs(t.v)}</b>
                <span className="text-slate-500">{t.k.toLowerCase()}</span>
              </span>
            ))
          )}
        </div>
      </div>
    </header>
  );
}

function Kpi({ titulo, valor, detalle, tip, color, alerta }: { titulo: string; valor: string; detalle: string; tip: string; color?: string; alerta?: boolean }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip text={tip} className="inline-flex cursor-help items-center gap-1.5 text-xs uppercase tracking-wide text-slate-500">
        {titulo} <span className="opacity-60">ⓘ</span>
      </Tip>
      <p className={`mt-1 text-2xl font-semibold ${alerta ? 'text-amber-400' : 'text-slate-100'}`} style={color ? { color } : undefined}>{valor}</p>
      <p className="mt-0.5 text-xs text-slate-500">{detalle}</p>
    </div>
  );
}

interface ResumenProps {
  disp: DisponibilidadCriticas;
  diasHabiles: number;
  jornada: number;
  /** Todas las máquinas del período, sin filtrar por tipo. */
  prev: PrevVsCorr;
  paradasPrev: number;
  paradasCorr: number;
  periodo: string;
  ambito: Ambito;
}

/** Números resumen: lo disponible y lo parado, y el indicador «Preventivo vs correctivo» del Tablero central. */
export function MantenimientoResumen({ disp, diasHabiles, jornada, prev, paradasPrev, paradasCorr, periodo, ambito }: ResumenProps) {
  const estadoD = estadoDisponibilidad(disp.disponibilidad);
  const estadoP: Estado = estadoDe(IND_PREV, prev.pctPreventivo, IND_PREV.objetivo);
  const mttr = paradasCorr > 0 ? prev.horasCorrectivo / paradasCorr : null;
  const quien = textoAmbito(ambito);
  return (
    <section aria-label="Resumen de disponibilidad" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <Kpi
        titulo="Disponibilidad"
        valor={disp.disponibilidad === null ? '—' : `${nf1.format(disp.disponibilidad)}%`}
        detalle={`${ambito === 'todas' ? 'todas las máquinas' : 'máquinas críticas'} · objetivo ≥ ${OBJETIVO_DISPONIBILIDAD}%`}
        color={estadoD === 'sin-dato' ? undefined : COL[estadoD]}
        tip={`100 % − horas de parada ÷ horas disponibles de ${quien}, ${periodo}.\nVerde desde ${OBJETIVO_DISPONIBILIDAD} %, amarillo desde ${OBJETIVO_DISPONIBILIDAD - ALERTA_DISPONIBILIDAD} %, rojo por debajo (la pestaña ya marcaba alerta con más de 5 % de parada).`}
      />
      <Kpi
        titulo="Parado"
        valor={disp.pctParada === null ? '—' : `${nf1.format(disp.pctParada)}%`}
        detalle={`${hs(disp.horasParada)} de parada · ${ambito === 'todas' ? 'todas' : 'críticas'}`}
        tip={`Horas de parada de ${quien} ÷ horas disponibles de esas máquinas.\nHoras de parada = horas corridas entre la detección del problema y la reparación (Odoo › Mantenimiento › Solicitudes, campo Duración). Incluye preventivas y correctivas.`}
      />
      <Kpi
        titulo="Horas disponibles"
        valor={disp.horasDisponibles > 0 ? hs(disp.horasDisponibles) : '—'}
        detalle={`${disp.maquinas} máq. × ${diasHabiles} días hábiles × ${nf1.format(jornada)} hs`}
        tip={'Cantidad de máquinas × días hábiles del período × horas de la jornada.\nLos días hábiles salen del calendario laboral de Odoo (feriados incluidos); en el mes en curso cuentan hasta hoy. La jornada se cambia más abajo, en «Parada de máquinas críticas». Con «Todas las máquinas» se cuentan todas las activas de Odoo (muchas no paran nunca), por eso la disponibilidad sale más alta que la de las críticas.'}
      />
      <Kpi
        titulo="Paradas"
        valor={String(paradasPrev + paradasCorr)}
        detalle={`${paradasCorr} correctivas · ${paradasPrev} preventivas · todas las máquinas`}
        tip="Cantidad de solicitudes de mantenimiento detectadas en el período, de todas las máquinas (no solo las críticas)."
      />
      <Kpi
        titulo="Tiempo medio por correctivo"
        valor={mttr === null ? '—' : hs(mttr)}
        detalle="horas de parada ÷ correctivos · todas las máquinas"
        tip={'Horas de parada de las solicitudes correctivas ÷ cantidad de solicitudes correctivas del período.\nIncluye la espera hasta que el técnico llega: va de la detección a la reparación.'}
      />
      <Kpi
        titulo="Preventivo vs correctivo"
        valor={prev.pctPreventivo === null ? '—' : `${nf1.format(prev.pctPreventivo)}%`}
        detalle={prev.pctPreventivo === null ? 'sin horas de parada en el período' : `preventivo ${hs(prev.horasPreventivo)} de ${hs(prev.horasTotal)} · objetivo ≥ ${IND_PREV.objetivo}%`}
        color={estadoP === 'sin-dato' ? undefined : COL[estadoP]}
        tip={`Es el indicador «Preventivo vs correctivo» del Tablero central (Producción › Mantenimiento).\n${IND_PREV.formula}.\nObjetivo: ${IND_PREV.objetivo} % o más de las horas en preventivo. Verde si lo cumple, amarillo hasta ${Math.round(IND_PREV.tolerancia * 100)} % por debajo, rojo más abajo. Todas las máquinas y todos los tipos, sin importar el filtro de arriba.`}
      />
    </section>
  );
}
