import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import Tip from '@/components/shared/Tip';
import { COL } from '@/components/tablero-central/estilos';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { FilaMes } from '@/lib/productividad-calculo';

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const nombreMes = (mes: string) => `${MES_CORTO[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

/** Objetivo del indicador «Productividad de mano de obra» del Tablero central (PRO-05), con su misma tolerancia (5%). */
export const OBJETIVO_PRODUCTIVIDAD = 85;

function Bandas({ titulo, filas, mesElegido, mesEnCurso, onElegir }: {
  titulo: string;
  filas: FilaMes[];
  mesElegido: string;
  mesEnCurso: string;
  onElegir: (mes: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">{titulo}</span>
      <div className="flex max-w-full items-end gap-1 overflow-x-auto pt-1">
        {filas.map((f) => {
          const pct = f.pct === null ? null : Math.round(f.pct);
          const col = pct === null ? 'rgb(148 163 184)' : COL[estadoDe({ direccion: '+', tolerancia: 0.05 }, pct, OBJETIVO_PRODUCTIVIDAD)];
          const parcial = f.mes === mesEnCurso;
          const texto =
            pct === null
              ? `${nombreMes(f.mes)}: sin horas fichadas (en Odoo las fichadas por puesto existen desde noviembre 2026; para antes se cargan a mano abajo).`
              : `${nombreMes(f.mes)}: ${pct}% = ${n0.format(f.prod)} hs de producción ÷ ${n0.format(f.fich)} hs fichadas${f.historico ? ' (horas aproximadas del reloj anterior y el reporte de RRHH: pueden estar entre 2% y 4% arriba, por salidas anticipadas borradas del banco de horas, así que la productividad real es algo mayor)' : ''}. Objetivo ${OBJETIVO_PRODUCTIVIDAD}%.${parcial ? ' Mes en curso: todavía parcial.' : ''}`;
          return (
            <button
              key={f.mes}
              type="button"
              onClick={() => onElegir(f.mes)}
              title={texto}
              aria-label={texto}
              className={`flex w-8 shrink-0 flex-col items-center gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${f.mes === mesElegido ? 'bg-slate-800' : 'hover:bg-slate-800/60'}`}
            >
              <span className="text-[10px] font-bold tabular-nums text-slate-400">{pct === null ? '—' : `${pct}%`}</span>
              <i
                className="block w-4 rounded-sm"
                style={{
                  height: pct === null ? 4 : 8 + (Math.min(pct, 100) / 100) * 48,
                  background: parcial ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                  border: parcial ? `1px solid ${col}` : f.historico ? `1px dashed ${col}` : undefined,
                  opacity: f.historico ? 0.75 : 1,
                }}
              />
              <span className="text-[10px] font-bold text-slate-500">{MES_CORTO[Number(f.mes.slice(5, 7)) - 1]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Evolutivo mensual de la productividad (barras de semáforo, mes en curso rayado), igual que «% que cumplen» del Tablero central. */
export function ProductividadEvolutivo({ planta, living, colchones, mesElegido, mesEnCurso, onElegir }: {
  planta: FilaMes[];
  living: FilaMes[];
  colchones: FilaMes[];
  mesElegido: string;
  mesEnCurso: string;
  onElegir: (mes: string) => void;
}) {
  const hayHist = planta.some((f) => f.historico);
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip
        text={`Productividad mes contra mes, hasta el mes elegido (máximo 12). Cada barra es un mes: hs de producción (tiempo estándar de las órdenes terminadas) ÷ hs fichadas. El color es el semáforo contra el objetivo de ${OBJETIVO_PRODUCTIVIDAD}% del Tablero central (verde desde el objetivo, amarillo hasta 5% por debajo, rojo menos) y el mes en curso va rayado porque está parcial.\n\nLas fichadas por puesto en Odoo existen desde noviembre 2026. Enero a octubre usan las horas del reloj anterior, cargadas a mano y APROXIMADAS: salen del Excel de fichadas sin líderes, menos las ausencias de Odoo, y pueden estar entre 2% y 4% arriba porque antes se borraba la salida intermedia del banco de horas (barra con borde punteado). Si un mes no tiene horas aparece con «—».\n\nTocá una barra para ver ese mes.`}
        className="cursor-help border-b border-dotted border-slate-500"
      >
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Productividad · últimos {planta.length} meses</span>
      </Tip>
      <div className="flex flex-col items-center gap-4">
        <Bandas titulo="Planta" filas={planta} mesElegido={mesElegido} mesEnCurso={mesEnCurso} onElegir={onElegir} />
        <div className="flex flex-wrap items-start justify-center gap-x-10 gap-y-4">
          <Bandas titulo="Living" filas={living} mesElegido={mesElegido} mesEnCurso={mesEnCurso} onElegir={onElegir} />
          <Bandas titulo="Colchones y Espumado" filas={colchones} mesElegido={mesElegido} mesEnCurso={mesEnCurso} onElegir={onElegir} />
        </div>
      </div>
      <span className="text-[10px] text-slate-500">Objetivo {OBJETIVO_PRODUCTIVIDAD}% · rayado = mes en curso{hayHist ? ' · punteado = horas aproximadas del reloj anterior' : ''}</span>
    </div>
  );
}

export interface Reparto {
  nombre: string;
  valor: number;
}

function Torta({ titulo, ayuda, datos, unidad }: { titulo: string; ayuda: string; datos: Reparto[]; unidad: string }) {
  const tema = useChartTheme();
  const colores = [tema.primary, tema.secondary, tema.mutedBar];
  const total = datos.reduce((s, d) => s + d.valor, 0);
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <Tip text={ayuda} className="cursor-help border-b border-dotted border-slate-500">
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">{titulo}</span>
      </Tip>
      {total <= 0 ? (
        <p className="py-10 text-xs text-slate-500">Sin datos en el período</p>
      ) : (
        <>
          <div className="h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={datos} dataKey="valor" nameKey="nombre" innerRadius={34} outerRadius={60} paddingAngle={2} isAnimationActive={false} stroke="none">
                  {datos.map((d, i) => (
                    <Cell key={d.nombre} fill={colores[i % colores.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number, n: string) => [`${n0.format(v)} ${unidad} (${n0.format((v / total) * 100)}%)`, n]}
                  contentStyle={{ background: tema.tooltipBg, border: `1px solid ${tema.tooltipBorder}`, borderRadius: 8 }}
                  labelStyle={{ color: tema.tooltipText }}
                  itemStyle={{ color: tema.tooltipText }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex flex-col gap-0.5 text-[11px] text-slate-400">
            {datos.map((d, i) => (
              <li key={d.nombre} className="flex items-center gap-1.5">
                <i className="inline-block h-2 w-2 rounded-sm" style={{ background: colores[i % colores.length] }} />
                {d.nombre}: <strong className="font-semibold text-slate-200">{n0.format((d.valor / total) * 100)}%</strong> <span className="text-slate-500">({n0.format(d.valor)} {unidad})</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Participación por área en el período elegido: qué parte de las horas producidas y de las horas fichadas es de cada sector. */
export function ProductividadTortas({ produccion, fichado, etiquetaPeriodo }: { produccion: Reparto[]; fichado: Reparto[]; etiquetaPeriodo: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip
        text={`Participación de cada área en el período elegido (${etiquetaPeriodo}), acumulando sus meses. Sirve para ver si el peso de cada sector en lo producido coincide con su peso en las horas fichadas: si un sector tiene mucha más participación en producción que en fichadas, es el que está «tirando» el porcentaje de Planta para arriba.`}
        className="cursor-help border-b border-dotted border-slate-500"
      >
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Participación por área · {etiquetaPeriodo}</span>
      </Tip>
      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
        <Torta
          titulo="Hs de producción"
          unidad="hs"
          datos={produccion}
          ayuda="Reparto de las horas de producción (tiempo estándar de las órdenes terminadas, de la lista de materiales × cantidad) entre Living y Colchones y Espumado, sumando los meses del período. Cuenta solo producto terminado, más los bloques de poliéster (llevan el tiempo del espumado)."
        />
        <Torta
          titulo="Hs fichadas"
          unidad="hs"
          datos={fichado}
          ayuda="Reparto de las horas fichadas entre Living, Colchones y Espumado y Apoyo/almacén (los otros puestos de Producción), sumando los meses del período. Los meses sin reloj usan las horas del reporte de RRHH cargadas a mano."
        />
      </div>
    </div>
  );
}
