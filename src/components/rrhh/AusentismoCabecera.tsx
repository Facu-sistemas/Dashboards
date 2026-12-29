import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { fetchJson } from '@/components/dashboard/useApiQuery';
import { TRIMESTRES } from '@/components/gerencia/PeriodPicker';
import {
  INICIO_DATOS_CONFIABLES,
  repartirAusentismo,
  semaforoAusentismo,
  sumarRepartos,
  type RepartoAus,
} from '@/lib/rrhh-ausentismo';
import type { RrhhAusentismoResult } from '@/lib/odoo/rrhh-ausentismo';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CORTO = MESES.map((m) => m.slice(0, 3));
const CATEGORIAS = [
  { clave: 'controlableHs', nombre: 'Controlable', color: 'rgb(var(--brand-500))' },
  { clave: 'inevitableHs', nombre: 'Inevitable', color: 'rgb(var(--slate-400))' },
] as const;

const COLOR = { green: 'rgb(var(--status-green))', yellow: 'rgb(var(--status-yellow))', red: 'rgb(var(--status-red))' };
const colorDe = (v: number | null) => (v === null ? 'rgb(var(--slate-500))' : COLOR[semaforoAusentismo(v)]);
const pct1 = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')}%`);
const total = (r: RepartoAus) => (r.baseHs > 0 ? (r.controlableHs + r.inevitableHs) / r.baseHs : null);
const parte = (r: RepartoAus, horas: number) => {
  const aus = r.controlableHs + r.inevitableHs;
  return aus > 0 ? Math.round((horas / aus) * 100) : 0;
};

export function LeyendaCategorias() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
      {CATEGORIAS.map((c) => (
        <span key={c.clave} className="flex items-center gap-1.5">
          <i className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
          {c.nombre}
        </span>
      ))}
    </div>
  );
}

/** Barra apilada: el alto es el ausentismo (con su color de semáforo arriba) y cada tramo dice qué parte del total es. */
export function BarraCategorias({ reparto, tope, alto }: { reparto: RepartoAus; tope: number; alto: number }) {
  const t = total(reparto);
  return (
      <span className="flex w-full flex-col items-center justify-end" style={{ height: alto + 16 }}>
        <span className="mb-0.5 text-[10px] font-bold leading-none tabular-nums" style={{ color: colorDe(t) }}>
          {pct1(t)}
        </span>
        {/* Inevitable arriba, controlable apoyado en el eje. */}
        {[...CATEGORIAS].reverse().map((c) => {
          const h = reparto.baseHs > 0 ? (reparto[c.clave] / reparto.baseHs / tope) * alto : 0;
          return h > 0 ? (
            <i key={c.clave} className="flex w-full items-center justify-center overflow-hidden text-[9px] font-bold not-italic text-white first-of-type:rounded-t-sm" style={{ height: h, background: c.color }}>
              {h >= 11 ? `${parte(reparto, reparto[c.clave])}%` : ''}
            </i>
          ) : null;
        })}
      </span>
  );
}

const textoReparto = (r: RepartoAus) =>
  total(r) === null
    ? 'sin dato'
    : `${pct1(total(r))}. ${CATEGORIAS.map((c) => `${c.nombre}: ${pct1(r[c.clave] / r.baseHs)} (${parte(r, r[c.clave])}% del ausentismo)`).join('. ')}`;

interface Props {
  /** Mes elegido en la pestaña (YYYY-MM). */
  mes: string;
  /** Último día cerrado (ISO). */
  ayer: string;
  sector?: string;
  onMesChange: (mes: string) => void;
}

/** Cabecera: selector de período + evolutivo mensual por categoría + torta del acumulado con semáforo. */
export default function AusentismoCabecera({ mes, ayer, sector, onMesChange }: Props) {
  const [periodo, setPeriodo] = useState<'MES' | 'ACU' | 'T1' | 'T2' | 'T3' | 'T4'>('ACU');
  const anio = Number(mes.slice(0, 4));
  const mesSel = Number(mes.slice(5)) - 1;
  const claveDe = (a: number, i: number) => `${a}-${String(i + 1).padStart(2, '0')}`;
  const mesInicio = INICIO_DATOS_CONFIABLES.slice(0, 7);
  const hayDatos = (clave: string) => clave >= mesInicio && clave <= ayer.slice(0, 7);
  const anios = Array.from({ length: Number(ayer.slice(0, 4)) - Number(mesInicio.slice(0, 4)) + 1 }, (_, i) => Number(mesInicio.slice(0, 4)) + i);

  /** Último mes con datos de un año: al cambiar de año se cae ahí. */
  const ultimoDe = (a: number) => (claveDe(a, 11) < ayer.slice(0, 7) ? claveDe(a, 11) : ayer.slice(0, 7));

  // Un pedido por mes, igual al de la pestaña: así la barra coincide con la tarjeta «Mes» y se comparte la respuesta.
  const consultas = useQueries({
    queries: MESES.map((_, i) => {
      const clave = claveDe(anio, i);
      const desde = `${clave}-01`;
      const hasta = new Date(Date.UTC(anio, i + 1, 0)).toISOString().slice(0, 10);
      return {
        queryKey: ['rrhh-ausentismo', desde, hasta],
        queryFn: () => fetchJson<RrhhAusentismoResult>(`/api/rrhh-ausentismo?desde=${desde}&hasta=${hasta}`),
        enabled: hayDatos(clave),
      };
    }),
  });
  const meses: (RepartoAus | null)[] = consultas.map((c, i) => {
    const desde = `${claveDe(anio, i)}-01`;
    return c.data ? repartirAusentismo(c.data.base, c.data.eventos, desde, `${claveDe(anio, i)}-31`, sector) : null;
  });
  const cargando = consultas.some((c) => c.isLoading);
  const fallo = consultas.some((c) => c.isError);

  const idxs =
    periodo === 'MES' ? [mesSel] : periodo === 'ACU' ? Array.from({ length: mesSel + 1 }, (_, i) => i) : TRIMESTRES.find(([k]) => k === periodo)![1];
  const conDato = idxs.filter((i) => (meses[i]?.baseHs ?? 0) > 0);
  const acum = sumarRepartos(conDato.map((i) => meses[i]!));
  const totalAcum = cargando || fallo ? null : total(acum);
  const gradosControlable = totalAcum === null || totalAcum === 0 ? 0 : (acum.controlableHs / (acum.controlableHs + acum.inevitableHs)) * 360;

  const nombreRango = conDato.length === 0 ? 'Sin datos' : conDato.length === 1 ? CORTO[conDato[0]!] : `${CORTO[conDato[0]!]}–${CORTO[conDato[conDato.length - 1]!]}`;
  const tituloPeriodo = periodo === 'MES' ? `${MESES[mesSel]} ${anio}` : periodo === 'ACU' ? `Acumulado ${anio}` : `Q${periodo.slice(1)} ${anio}`;

  const ALTO = 96;
  // La escala deja siempre a la vista las líneas de 4% y 5%.
  const tope = Math.max(0.06, ...meses.map((r) => (r ? (total(r) ?? 0) : 0)));
  const boton = (activo: boolean) =>
    `px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`;
  const select = 'rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100';

  return (
    <header className="grid items-center gap-x-8 gap-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4 xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Ausentismo · {tituloPeriodo}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
          <span>Período</span>
          <select aria-label="Año" value={anio} onChange={(e) => onMesChange(ultimoDe(Number(e.target.value)))} className={select}>
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select aria-label="Mes" value={mesSel} onChange={(e) => onMesChange(claveDe(anio, Number(e.target.value)))} className={select}>
            {MESES.map((m, i) => (
              <option key={m} value={i} disabled={!hayDatos(claveDe(anio, i))}>
                {m}
                {claveDe(anio, i) === ayer.slice(0, 7) ? ' (en curso)' : ''}
              </option>
            ))}
          </select>
        </div>
        <span role="group" aria-label="Período de la torta" className="inline-flex overflow-hidden rounded border border-slate-700">
          <button type="button" aria-pressed={periodo === 'MES'} className={boton(periodo === 'MES')} onClick={() => setPeriodo('MES')}>
            Mes
          </button>
          {TRIMESTRES.map(([k, ms], n) => (
            <button key={k} type="button" aria-pressed={periodo === k} disabled={!ms.some((i) => hayDatos(claveDe(anio, i)))} className={boton(periodo === k)} onClick={() => setPeriodo(k as 'T1')}>
              Q{n + 1}
            </button>
          ))}
          <button type="button" aria-pressed={periodo === 'ACU'} className={boton(periodo === 'ACU')} onClick={() => setPeriodo('ACU')}>
            Acumulado
          </button>
        </span>
      </div>

      <div className="flex min-w-0 flex-col items-center gap-1">
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Ausentismo mensual · controlable e inevitable · {anio}</span>
        <div className="max-w-full overflow-x-auto">
          <div className="relative flex w-max items-end gap-1 pt-1">
            {meses.map((r, i) => {
              const texto = `${MESES[i]} ${anio}: ${r ? textoReparto(r) : 'sin dato'}`;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={!hayDatos(claveDe(anio, i))}
                  onClick={() => onMesChange(claveDe(anio, i))}
                  title={texto}
                  aria-label={texto}
                  className={`flex w-10 shrink-0 flex-col items-center rounded-md px-1 pt-0.5 ${i === mesSel ? 'bg-slate-800' : 'enabled:hover:bg-slate-800/60'}`}
                >
                  {r && r.baseHs > 0 ? <BarraCategorias reparto={r} tope={tope} alto={ALTO} /> : <span style={{ height: ALTO + 16 }} />}
                  <span className="flex h-5 items-center text-[10px] font-bold leading-none text-slate-500">{CORTO[i]}</span>
                </button>
              );
            })}
            {/* 20px = alto de la fila de meses (h-5), donde apoyan las barras. */}
            {[0.04, 0.05].map((l) => (
              <i key={l} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-dashed" style={{ bottom: 20 + (l / tope) * ALTO, borderColor: l === 0.04 ? COLOR.green : COLOR.red }} />
            ))}
          </div>
        </div>
        <LeyendaCategorias />
        <span className="text-[10px] text-slate-500">
          Semáforo: verde menos de 4% · amarillo 4 a 5% · rojo más de 5% · líneas = 4% y 5% · se mide desde el {INICIO_DATOS_CONFIABLES.split('-').reverse().join('/')}
        </span>
        {fallo && <span className="text-xs text-rose-400">No se pudieron cargar todos los meses.</span>}
      </div>

      <div className="flex items-center justify-start gap-4 xl:justify-end">
        <div className="flex flex-col items-center gap-1">
          <span
            className="relative inline-flex h-[120px] w-[120px] shrink-0 rounded-full"
            style={{
              background:
                totalAcum === null
                  ? 'rgb(var(--slate-500) / 0.3)'
                  : `conic-gradient(${CATEGORIAS[0].color} 0deg ${gradosControlable}deg, ${CATEGORIAS[1].color} ${gradosControlable}deg 360deg)`,
            }}
          >
            <span className="absolute inset-[14px] flex items-center justify-center rounded-full bg-slate-950 text-2xl font-extrabold tabular-nums" style={{ color: colorDe(totalAcum) }}>
              {cargando ? '…' : pct1(totalAcum)}
            </span>
          </span>
          <span className="whitespace-nowrap text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
            {periodo === 'ACU' ? `Acum. ${nombreRango}` : tituloPeriodo}
          </span>
        </div>
        <div className="flex flex-col gap-2 text-[13px] font-bold">
          {CATEGORIAS.map((c) => {
            const v = totalAcum === null ? null : acum[c.clave] / acum.baseHs;
            return (
              <div key={c.clave}>
                <div className="flex items-center gap-1.5 text-slate-400">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
                  {c.nombre}
                </div>
                <div className="flex items-center gap-2">
                  <i className="h-2.5 w-2.5 rounded-full" style={{ background: colorDe(v) }} />
                  <b className="text-base tabular-nums text-slate-100">{pct1(v)}</b>
                  <span className="text-[11px] font-semibold text-slate-500">{v === null ? '' : `${parte(acum, acum[c.clave])}% del total`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </header>
  );
}
