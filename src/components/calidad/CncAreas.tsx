import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import Tip from '@/components/shared/Tip';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { SEM_BG, SEM_TEXT } from './sgc-ui';

/** Vista por dueño del CNC: semáforo contra objetivo, reparto (torta) y rankings. Todo sale de las NC que ya trae Odoo. */

/** Colores por dueño, tomados del prototipo "CNC por área" (bermellón, azul, verde azulado, gris) en tonos medios que se leen en claro y oscuro. */
export const COLOR_DUENO: Record<string, string> = {
  Producción: '#f2552c',
  Comercial: '#3b6fd4',
  Logística: '#14a38f',
  Finanzas: '#9a8f88',
};
/** Para series que no son dueños (notas, clientes, "Otros"). */
const PALETA = ['#f2552c', '#3b6fd4', '#14a38f', '#e0a100', '#8e5bd0', '#d6336c', '#5c7cfa', '#9a8f88'];
export const colorDe = (clave: string, i: number) => COLOR_DUENO[clave] ?? PALETA[i % PALETA.length]!;

const money = (n: number) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const pctNum = (n: number, d = 2) => `${n.toLocaleString('es-AR', { maximumFractionDigits: d })}%`;

export interface Grupo {
  name: string;
  total: number;
  n: number;
}

/** Suma `val` por `key` y ordena de mayor a menor. */
export function agrupar<T>(items: T[], key: (t: T) => string, val: (t: T) => number): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const it of items) {
    const k = key(it);
    const g = m.get(k) ?? { name: k, total: 0, n: 0 };
    g.total += val(it);
    g.n += 1;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/** Verde si la pérdida no pasa el objetivo; amarillo si lo pasa hasta un 10%; rojo más allá. */
const UMBRAL_VERDE = 100;
const UMBRAL_AMARILLO = 90;

/** Cumplimiento = objetivo ÷ pérdida real × 100, ambos en $ (la pérdida es "menos es mejor"). null si no hay objetivo. */
function cumplimiento(real: number, objetivo: number | null): number | null {
  if (objetivo === null || objetivo <= 0) return null;
  return real <= 0 ? Infinity : (objetivo / real) * 100;
}

const colorSemaforo = (cump: number) => (cump >= UMBRAL_VERDE ? 'verde' : cump >= UMBRAL_AMARILLO ? 'amarillo' : 'rojo');

function Luz({ cump }: { cump: number }) {
  const sem = colorSemaforo(cump);
  const texto = { verde: 'Verde', amarillo: 'Amarillo', rojo: 'Rojo' }[sem];
  return <span role="img" className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${SEM_BG[sem]}`} title={texto} aria-label={texto} />;
}

export interface ItemSemaforo {
  nombre: string;
  /** Pérdida ponderada del período, en $. */
  total: number;
  cant: number;
  /** CNC ÷ facturación neta, en puntos porcentuales (0,6 = 0,6%). */
  realPct: number | null;
  /** Objetivo del período en $ (suma de los meses), o null si no está cargado en la hoja CNC de Odoo. */
  objetivo: number | null;
  seleccionado: boolean;
}

export function Semaforo({ items, onSelect }: { items: ItemSemaforo[]; onSelect: (nombre: string) => void }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-slate-200">
        <Tip
          className="cursor-help border-b border-dotted border-slate-500"
          text={`Pérdida ponderada del período contra el objetivo en $ cargado en Odoo (dashboard Reunión de equipo de gestión, hoja CNC: una fila por dueño y una de la empresa). Con varios meses se suman los objetivos de cada mes.\nNúmeros grandes, con el color del semáforo: pérdida en $ y cumplimiento (objetivo ÷ pérdida real). Abajo, en chico: pérdida ÷ facturación neta y objetivo en $. Verde ≥ ${UMBRAL_VERDE}%, amarillo ≥ ${UMBRAL_AMARILLO}%, rojo debajo.\nEl mes en curso se compara contra el objetivo del mes completo.\nUn dueño sin fila en la hoja (hoy Finanzas) no tiene luz.\nClick en una tarjeta para filtrar.`}
        >
          Semáforo contra objetivo
        </Tip>
      </h3>
      <p className="mb-3 text-xs text-slate-500">Click en una tarjeta para filtrar por ese dueño. Los objetivos en $ vienen de la hoja CNC de Odoo.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {items.map((it) => {
          const cump = cumplimiento(it.total, it.objetivo);
          const grande = `whitespace-nowrap text-xl font-semibold tabular-nums sm:text-2xl ${cump === null ? 'text-slate-100' : SEM_TEXT[colorSemaforo(cump)]}`;
          return (
            <button
              key={it.nombre}
              type="button"
              aria-pressed={it.seleccionado}
              title={`${it.cant} NC en el período`}
              onClick={() => onSelect(it.nombre)}
              className={`flex flex-col rounded-lg border p-4 text-left transition-colors ${
                it.seleccionado ? 'border-purple-500 bg-purple-500/10' : 'border-slate-700 bg-slate-800/60 hover:border-slate-500'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-slate-200">
                {it.nombre}
                {cump !== null && <Luz cump={cump} />}
              </div>
              <div className={`mt-2 ${grande}`}>{money(it.total)}</div>
              <div className={grande}>{cump === null || cump === Infinity ? '—' : `${Math.round(cump).toLocaleString('es-AR')}%`}</div>
              <div className="mt-2 text-xs text-slate-400">{it.realPct === null ? '—' : `${pctNum(it.realPct)} de la facturación`}</div>
              <div className="mt-1 text-xs text-slate-400">
                {it.objetivo === null
                  ? 'Sin objetivo en Odoo'
                  : `Objetivo ${money(it.objetivo)}`}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Reparto({ titulo, grupos }: { titulo: string; grupos: Grupo[] }) {
  const t = useChartTheme();
  const total = grupos.reduce((s, g) => s + g.total, 0);
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-4">
      <h4 className="mb-2 text-center text-sm font-semibold text-slate-200">{titulo}</h4>
      {total <= 0 ? (
        <p className="py-16 text-center text-sm text-slate-500">Sin notas que cuenten en este período.</p>
      ) : (
        <div className="grid items-center gap-4 sm:grid-cols-2">
          <div className="relative h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={grupos} dataKey="total" nameKey="name" innerRadius="58%" outerRadius="95%" stroke={t.tooltipBg} strokeWidth={2} isAnimationActive={false}>
                  {grupos.map((g, i) => (
                    <Cell key={g.name} fill={colorDe(g.name, i)} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                  labelStyle={{ color: t.tooltipText }}
                  itemStyle={{ color: t.tooltipText }}
                  formatter={(v, name) => [`${money(Number(v))} (${pctNum((Number(v) / total) * 100, 1)})`, String(name)]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xs text-slate-400">Total</span>
              <span className="text-lg font-semibold tabular-nums text-slate-100">{money(total)}</span>
            </div>
          </div>
          <ul className="space-y-2 text-sm">
            {grupos.map((g, i) => (
              <li key={g.name} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorDe(g.name, i) }} />
                <span className="truncate text-slate-200" title={g.name}>
                  {g.name}
                </span>
                <b className="tabular-nums text-slate-100">{pctNum((g.total / total) * 100, 1)}</b>
                <span />
                <span className="col-span-2 text-xs text-slate-500">
                  {money(g.total)} · {g.n} NC
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Ranking({ titulo, tip, grupos, color }: { titulo: string; tip: string; grupos: Grupo[]; color: (g: Grupo, i: number) => string }) {
  const max = grupos[0]?.total || 1;
  const total = grupos.reduce((s, g) => s + g.total, 0) || 1;
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-slate-200">
        <Tip className="cursor-help border-b border-dotted border-slate-500" text={tip}>
          {titulo}
        </Tip>
      </h3>
      {grupos.length === 0 ? (
        <p className="text-sm text-slate-500">Sin notas en este período.</p>
      ) : (
        <ol className="space-y-3">
          {grupos.map((g, i) => (
            <li key={g.name} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
              <span className="text-lg font-semibold text-slate-500">{i + 1}</span>
              <span className="truncate text-sm font-medium text-slate-200" title={g.name}>
                {g.name}
              </span>
              <span className="text-sm font-semibold tabular-nums text-slate-100">{money(g.total)}</span>
              <span />
              <span className="col-span-2 h-2.5 overflow-hidden rounded bg-slate-800">
                <span className="block h-full rounded" style={{ width: `${Math.max(2, (g.total / max) * 100)}%`, background: color(g, i) }} />
              </span>
              <span />
              <span className="col-span-2 text-xs text-slate-500">
                {g.n} NC · {pctNum((g.total / total) * 100, 1)} del total
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
