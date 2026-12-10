import { useApiQuery } from '@/components/dashboard/useApiQuery';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const TRIMESTRES: [string, number[]][] = [
  ['T1', [0, 1, 2]],
  ['T2', [3, 4, 5]],
  ['T3', [6, 7, 8]],
  ['T4', [9, 10, 11]],
];

/** Período con el que arrancan las pestañas: el mes en curso. */
export const periodoActual = () => `M${new Date().getMonth()}`;

export const anioActual = () => new Date().getFullYear();

/** Años del desplegable: desde que hay datos (2026) hasta el año que viene, para poder mirar los objetivos ya cargados. */
export function aniosDisponibles(): number[] {
  const hasta = anioActual() + 1;
  return Array.from({ length: hasta - 2026 + 1 }, (_, i) => 2026 + i);
}

/** Clave de cache + URL de la query de cada tab. El año en curso usa la clave/URL de siempre (así sigue valiendo la precarga del servidor). */
export function queryPorAnio(clave: string, anio: number): { key: string[]; path: string } {
  return anio === anioActual() ? { key: [clave], path: `/api/${clave}` } : { key: [clave, String(anio)], path: `/api/${clave}?year=${anio}` };
}

/** "ACU" (all elapsed months), "M<i>" (one month), or a TRIMESTRES key — shared across every Gerencia General tab with a period selector. */
export function idxsForPeriodo(periodo: string, nMeses: number): number[] {
  if (periodo === 'ACU') return Array.from({ length: nMeses }, (_, i) => i);
  if (periodo.startsWith('M')) {
    const i = Number(periodo.slice(1));
    return i < nMeses ? [i] : [];
  }
  const trimestre = TRIMESTRES.find(([key]) => key === periodo);
  return trimestre ? trimestre[1].filter((i) => i < nMeses) : [];
}

/**
 * Consensuado (objetivo sin prorratear) del período elegido: el mes o el
 * trimestre completo sumando la planilla mes a mes, y en "Acumulado" el total
 * del año (columna "Total" de la planilla).
 */
export function consensuadoDelPeriodo(periodo: string, mensual: number[] | undefined, anual: number | undefined): { label: string; valor: number } | undefined {
  if (!mensual || anual === undefined) return undefined;
  if (periodo === 'ACU') return { label: 'año', valor: anual };
  if (periodo.startsWith('M')) {
    const i = Number(periodo.slice(1));
    return { label: MESES[i]?.toLowerCase() ?? '', valor: mensual[i] ?? 0 };
  }
  const idxs = TRIMESTRES.find(([key]) => key === periodo)?.[1] ?? [];
  return { label: periodo, valor: idxs.reduce((a, i) => a + (mensual[i] ?? 0), 0) };
}

interface Props {
  nMeses: number;
  periodo: string;
  onChange: (p: string) => void;
  /** Índice (0-11) del primer mes con datos; los anteriores se muestran deshabilitados. */
  primerMes?: number;
  /** Si se pasan, muestra el desplegable de año a la izquierda de los meses. */
  anio?: number;
  onAnioChange?: (anio: number) => void;
}

export default function PeriodPicker({ nMeses, periodo, onChange, primerMes = 0, anio, onAnioChange }: Props) {
  // Además de la lista fija, se suman los años que ya tienen objetivos cargados en Odoo (p. ej. 2028).
  const { data: aniosOdoo } = useApiQuery<number[]>(['anios-objetivos'], '/api/anios-objetivos', { enabled: anio !== undefined });
  const anios = [...new Set([...aniosDisponibles(), ...(aniosOdoo ?? []), ...(anio !== undefined ? [anio] : [])])].sort((a, b) => a - b);
  const btnClass = (active: boolean, disabled: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
      disabled
        ? 'cursor-not-allowed border-slate-800 text-slate-700'
        : active
          ? 'border-brand-500 bg-brand-500 text-white'
          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-brand-500/50'
    }`;

  return (
    <div className="flex flex-wrap items-center gap-3">
      {anio !== undefined && onAnioChange && (
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Año</span>
          <select
            value={anio}
            onChange={(e) => onAnioChange(Number(e.target.value))}
            className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-slate-200 focus:border-brand-500 focus:outline-none"
          >
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Mes</span>
        {MESES.map((mes, i) => {
          const disabled = i >= nMeses || i < primerMes;
          return (
            <button
              key={mes}
              type="button"
              disabled={disabled}
              className={btnClass(periodo === `M${i}`, disabled)}
              onClick={() => onChange(`M${i}`)}
            >
              {mes}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Período</span>
        {TRIMESTRES.map(([key, idxs]) => {
          const disabled = !idxs.some((i) => i < nMeses && i >= primerMes);
          return (
            <button key={key} type="button" disabled={disabled} className={btnClass(periodo === key, disabled)} onClick={() => onChange(key)}>
              {key}
            </button>
          );
        })}
        <button type="button" className={btnClass(periodo === 'ACU', false)} onClick={() => onChange('ACU')}>
          Acumulado
        </button>
      </div>
    </div>
  );
}
