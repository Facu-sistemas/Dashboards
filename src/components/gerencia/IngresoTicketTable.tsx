import Tip from '@/components/shared/Tip';
import type { FilaIngresoTicket } from '@/lib/equivalente-por-monto';

const pesos = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);
const num = (v: number, dec = 0) => v.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

const NOMBRE = { sillones: 'Sillones (UE)', colchones: 'Colchones (u.)', block: 'Block (kg)', reventa: 'Reventa (u.)' } as const;

interface Props {
  titulo: string;
  /** De dónde sale el ingreso (nota de venta o factura), para el pie. */
  fuente: string;
  filas: FilaIngresoTicket[];
  /** Ticket objetivo de sillón del último mes del período, para mostrar con qué se divide. */
  ticketSillon: number | null;
  /** Si la columna «Eq. en sillones» no sale de dividir el ingreso, cómo se calcula. */
  notaEq?: string;
}

/** Ingreso $, ticket promedio y equivalente en sillones por categoría: es la cuenta del «Total equivalente». */
export default function IngresoTicketTable({ titulo, fuente, filas, ticketSillon, notaEq }: Props) {
  const celda = 'p-2 text-right tabular-nums';
  const totalIngreso = filas.reduce((s, f) => s + f.ingreso, 0);
  const totalEq = filas.reduce((s, f) => s + f.eq, 0);
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-slate-100">{titulo}</h3>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs text-slate-300">
          <thead>
            <tr className="border-b border-slate-800 text-slate-500">
              <th className="p-2 text-left font-medium">Categoría</th>
              <th className="p-2 text-right font-medium">Unidades</th>
              <th className="p-2 text-right font-medium">Ingreso $</th>
              <th className="p-2 text-right font-medium">Ticket promedio</th>
              <th className="p-2 text-right font-medium">Ticket objetivo</th>
              <th className="p-2 text-right font-medium">
                <Tip text={notaEq ?? 'Ingreso $ de la categoría ÷ ticket objetivo de un sillón. La suma de esta columna es el Total equivalente en sillones.'} className="cursor-help border-b border-dotted border-slate-500">
                  Eq. en sillones
                </Tip>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.clave} className="border-b border-slate-800/60">
                <td className="p-2">{NOMBRE[f.clave]}</td>
                <td className={celda}>{f.unidades > 0 ? num(f.unidades) : '—'}</td>
                <td className={celda}>{f.ingreso > 0 ? pesos(f.ingreso) : '—'}</td>
                <td className={celda}>{f.ticketReal !== null ? pesos(f.ticketReal) : '—'}</td>
                <td className={celda}>{f.ticketObjetivo !== null ? pesos(f.ticketObjetivo) : '—'}</td>
                <td className={celda}>{f.eq > 0 ? num(f.eq, 1) : '—'}</td>
              </tr>
            ))}
            <tr className="font-semibold text-slate-100">
              <td className="p-2" colSpan={2}>
                Total
              </td>
              <td className={celda}>{pesos(totalIngreso)}</td>
              <td className={celda} colSpan={2} />
              <td className={celda}>{num(totalEq, 1)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">
        {fuente} El ticket promedio es ingreso ÷ unidades (los sillones, por UE). El ticket objetivo sale de la planilla de objetivos de Odoo (consensuado $ ÷ unidades del plan);
        si el período tiene varios meses, es el promedio ponderado por las unidades vendidas.
        {notaEq && ` ${notaEq}`}
        {ticketSillon !== null && ` El equivalente en sillones divide cada ingreso por el ticket objetivo de un sillón (${pesos(ticketSillon)}).`}
      </p>
    </div>
  );
}
