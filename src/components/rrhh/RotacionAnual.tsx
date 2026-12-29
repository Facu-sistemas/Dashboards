import { dentroDelLimite } from '@/components/gerencia/CabeceraPeriodo';
import type { AnioRotacion } from '@/lib/rrhh-rotacion';

const n1 = (v: number) => v.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ALTO = 150;

interface Props {
  anual: AnioRotacion[];
  /** Objetivo del Tablero central, por mes. El del año es este por la cantidad de meses. */
  limiteMensual: number;
  anio: number;
  onElegir: (anio: number) => void;
}

/** Evolutivo año contra año, al pie de la pestaña. */
export default function RotacionAnual({ anual, limiteMensual, anio, onElegir }: Props) {
  if (anual.length === 0) return null;
  const limiteAnual = limiteMensual * 12;
  const tope = Math.max(limiteAnual, ...anual.map((a) => a.indice)) || 1;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-slate-200">Evolutivo anual de rotación</h3>
      <p className="mb-3 text-xs text-slate-500">
        Bajas para índice del año ÷ dotación promedio. Verde = hasta {n1(limiteMensual)}% por mes ({n1(limiteAnual)}% en el año completo) · rojo = más. Tocá un año para verlo arriba.
      </p>
      <div className="flex items-end justify-center gap-6 overflow-x-auto">
        {anual.map((a) => {
          const limite = limiteMensual * a.meses;
          const color = dentroDelLimite(a.indice, limite) ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))';
          return (
            <button
              key={a.anio}
              type="button"
              onClick={() => onElegir(a.anio)}
              title={`${a.anio}: ${n1(a.indice)}% (${a.bajasIndice} bajas ÷ ${n1(a.promedio)} personas). Objetivo para ${a.meses} ${a.meses === 1 ? 'mes' : 'meses'}: hasta ${n1(limite)}%. Altas ${a.altas}, bajas totales ${a.bajas}.`}
              className={`flex w-28 shrink-0 flex-col items-center rounded-md px-2 py-1 ${a.anio === anio ? 'bg-slate-800' : 'hover:bg-slate-800/60'}`}
            >
              <span className="flex flex-col items-center justify-end" style={{ height: ALTO + 22 }}>
                <span className="mb-1 text-sm font-bold tabular-nums" style={{ color }}>
                  {n1(a.indice)}%
                </span>
                <i
                  className="block w-12 rounded-t-sm"
                  style={{
                    height: Math.max(2, (a.indice / tope) * ALTO),
                    background: a.enCurso ? `repeating-linear-gradient(45deg, ${color} 0 4px, transparent 4px 7px)` : color,
                    border: a.enCurso ? `1px solid ${color}` : undefined,
                  }}
                />
              </span>
              <span className="pt-1 text-xs font-bold text-slate-300">
                {a.anio}
                {a.enCurso ? ' (en curso)' : ''}
              </span>
              <span className="text-[11px] text-slate-500">
                {a.bajasIndice} bajas
                <br />
                dot. {n1(a.promedio)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
