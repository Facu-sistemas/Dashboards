import type { KeyboardEvent } from 'react';
import Tip from '@/components/shared/Tip';
import { TOLERANCIA_INDICE_MIX, type IndiceMixPeriodo } from '@/lib/tablero-central/resolvers/calculos-comercial';
import { ETIQUETA, estadoDe, type Estado } from '@/lib/tablero-central/semaforo';

const pesos = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);
const num = (v: number, dec = 0) => v.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

const NOMBRE = { sillones: 'Sillones (UE)', colchones: 'Colchones (u.)', block: 'Block (kg)', reventa: 'Reventa (u.)' } as const;
const COLOR: Record<Estado, string> = {
  verde: 'bg-status-green/15 text-status-green',
  amarillo: 'bg-status-yellow/15 text-status-yellow',
  rojo: 'bg-status-red/15 text-status-red',
  'sin-dato': 'bg-slate-800 text-slate-400',
};

const ID_DETALLE = 'indice-mix-detalle';
const irAlDetalle = () => document.getElementById(ID_DETALLE)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

const TIP =
  'Índice a mix constante = unidades del plan de venta × ticket real ÷ las mismas unidades × ticket objetivo. Es el mismo indicador del Tablero central.\n\n' +
  'Ticket real: $ facturados sin IVA, con descuento y sin flete ÷ unidades facturadas.\n' +
  'Ticket objetivo: consensuado en $ (hoja «Facturacion($)» del tablero de gestión de Odoo) ÷ unidades del plan de venta (hoja «Gerencia General»).\n\n' +
  'Objetivo: 100%. No se prorratea por días hábiles, porque un precio no depende de cuánto va del mes. El detalle por categoría está más abajo.';

export function IndiceMixCard({ indice }: { indice: IndiceMixPeriodo }) {
  const valor = indice.indice === null ? null : indice.indice * 100;
  const estado = estadoDe({ direccion: '+', tolerancia: TOLERANCIA_INDICE_MIX }, valor, 100);
  const conDetalle = valor !== null;
  return (
    <div
      {...(conDetalle && {
        role: 'button',
        tabIndex: 0,
        title: 'Ver cómo se calcula',
        onClick: irAlDetalle,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          irAlDetalle();
        },
      })}
      className={`rounded-lg border border-slate-800 bg-slate-900 p-4 ${conDetalle ? 'cursor-pointer transition-colors hover:border-brand-500/60 hover:bg-slate-800/60' : ''}`}
    >
      <p className="text-xs uppercase tracking-wide text-slate-500">
        <Tip text={TIP} className="cursor-help border-b border-dotted border-slate-500">
          Índice a mix constante
        </Tip>
      </p>
      <p className="mt-1 text-xl font-semibold text-slate-100">{valor === null ? '—' : `${num(valor, 2)}%`}</p>
      <p className="mt-0.5 text-xs text-slate-500">objetivo 100%</p>
      <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${COLOR[estado]}`}>{ETIQUETA[estado]}</span>
      <p className="mt-2 text-[10px] italic text-slate-500">
        {valor === null ? 'Faltan el plan de venta o las ventas del período.' : `Plan al ticket real ${pesos(indice.real)} ÷ plan al ticket objetivo ${pesos(indice.objetivo)}`}
      </p>
      {conDetalle && <p className="mt-2 text-[10px] font-semibold text-brand-500">Ver cómo se calcula ↓</p>}
    </div>
  );
}

/** La cuenta completa, con las mismas columnas que la planilla de Gerencia. */
export function IndiceMixDetalle({ indice }: { indice: IndiceMixPeriodo }) {
  if (indice.indice === null) return null;
  const afuera = indice.filas.filter((f) => f.afuera > 0);
  const celda = 'p-2 text-right tabular-nums';
  return (
    <div id={ID_DETALLE} className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-slate-100">Cómo se calcula el índice a mix constante</h3>
      <p className="mt-1 text-xs text-slate-400">
        Toma las unidades del plan de venta y las valúa dos veces: al ticket objetivo y al ticket real. Como las unidades son las mismas, la diferencia es solo de precio:
        no cambia por haber vendido más de un producto que de otro. Arriba de 100% se está vendiendo más caro que lo planeado; abajo, más barato.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs text-slate-300">
          <thead>
            <tr className="border-b border-slate-800 text-slate-500">
              <th className="p-2 text-left font-medium">Categoría</th>
              <th className="p-2 text-right font-medium">Unidades del plan</th>
              <th className="p-2 text-right font-medium">Ticket objetivo</th>
              <th className="p-2 text-right font-medium">Ticket real</th>
              <th className="p-2 text-right font-medium">Plan al ticket objetivo</th>
              <th className="p-2 text-right font-medium">Plan al ticket real</th>
              <th className="p-2 text-right font-medium">Real ÷ objetivo</th>
            </tr>
          </thead>
          <tbody>
            {indice.filas.map((f) => (
              <tr key={f.clave} className="border-b border-slate-800/60">
                <td className="p-2">{NOMBRE[f.clave]}</td>
                <td className={celda}>{f.plan > 0 ? num(f.plan) : '—'}</td>
                <td className={celda}>{f.plan > 0 ? pesos(f.objetivo / f.plan) : '—'}</td>
                <td className={celda}>{f.plan > 0 ? pesos(f.real / f.plan) : '—'}</td>
                <td className={celda}>{f.plan > 0 ? pesos(f.objetivo) : '—'}</td>
                <td className={celda}>{f.plan > 0 ? pesos(f.real) : '—'}</td>
                <td className={celda}>{f.objetivo > 0 ? `${num((f.real / f.objetivo) * 100, 2)}%` : '—'}</td>
              </tr>
            ))}
            <tr className="font-semibold text-slate-100">
              <td className="p-2" colSpan={4}>
                Índice a mix constante
              </td>
              <td className={celda}>{pesos(indice.objetivo)}</td>
              <td className={celda}>{pesos(indice.real)}</td>
              <td className={celda}>{num(indice.indice * 100, 2)}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">
        Ticket real: con descuento y sin flete. Si el período tiene varios meses, la cuenta se hace mes a mes y se suma; los tickets de la tabla son el promedio según las unidades del plan.
        {afuera.length > 0 && ` No entran los meses sin plan o sin ventas: ${afuera.map((f) => `${NOMBRE[f.clave]}, ${f.afuera} ${f.afuera === 1 ? 'mes' : 'meses'}`).join('; ')}.`}
      </p>
    </div>
  );
}
