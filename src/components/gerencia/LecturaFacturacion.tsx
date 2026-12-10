import { desvioFacturacion } from '@/lib/tablero-central/resolvers/calculos-comercial';

const pesos = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v);
const conSigno = (v: number) => `${v >= 0 ? '+' : '−'}${pesos(Math.abs(v))}`;
const num = (v: number, dec = 0) => v.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const pct = (ratio: number, dec = 1) => `${num(ratio * 100, dec)}%`;
/** "7,4% por encima" / "3,1% por debajo" de una razón real/objetivo. */
const arribaAbajo = (ratio: number) => (ratio >= 1 ? `${num((ratio - 1) * 100, 1)}% por encima` : `${num((1 - ratio) * 100, 1)}% por debajo`);

const NOMBRE = { sillones: 'Sillones (UE)', colchones: 'Colchones (u.)', block: 'Block (kg)', reventa: 'Reventa (u.)' } as const;

type Datos = Parameters<typeof desvioFacturacion>[0];

/**
 * «Por qué se llegó o no se llegó»: parte la diferencia entre lo facturado y el objetivo en lo que explica la cantidad y lo
 * que explica el precio (ticket), con una frase armada y la cuenta por categoría.
 */
export default function LecturaFacturacion({ data, idxs, otros }: { data: Datos; idxs: number[]; otros: number }) {
  const d = desvioFacturacion(data, idxs);
  if (d.filas.length === 0 || d.objetivo <= 0 || d.precioVsObjetivo === null || d.cantidadVsPlan === null) return null;

  const diff = d.real - d.objetivo;
  const cumplimiento = d.real / d.objetivo;
  const celda = 'p-2 text-right tabular-nums';
  const efecto = (v: number) => <span className={v >= 0 ? 'text-status-green' : 'text-status-red'}>{conSigno(v)}</span>;

  const cantidadFalto = d.cantidadVsPlan < 1;
  const precioArriba = d.precioVsObjetivo >= 1;
  let conclusion: string;
  if (diff >= 0) {
    conclusion = cantidadFalto
      ? 'Se llegó al objetivo gracias al precio: se vendieron menos unidades que el plan, pero a un ticket más alto.'
      : precioArriba
        ? 'Se llegó al objetivo por las dos vías: más unidades que el plan y a un ticket más alto.'
        : 'Se llegó al objetivo por cantidad: más unidades que el plan, aunque a un ticket más bajo.';
  } else if (cantidadFalto && precioArriba) {
    conclusion = 'No se llegó por cantidad: faltaron unidades. El ticket más alto compensó una parte, pero no alcanzó.';
  } else if (cantidadFalto) {
    conclusion = 'No se llegó por las dos vías: faltaron unidades y además el ticket quedó por debajo del objetivo.';
  } else {
    conclusion = 'No se llegó por precio: las unidades alcanzaron el plan, pero el ticket quedó por debajo del objetivo.';
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold text-slate-100">Por qué {diff >= 0 ? 'se llegó' : 'no se llegó'} a la facturación</h3>
      <p className="mt-2 text-sm text-slate-300">
        Las cuatro categorías facturaron <strong>{pesos(d.real)}</strong> contra un objetivo de <strong>{pesos(d.objetivo)}</strong> (proporcional a los días hábiles): {pct(cumplimiento)} del objetivo, {conSigno(diff)}.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">
        <li>
          <strong>Cantidad:</strong> se facturó el {pct(d.cantidadVsPlan)} de las unidades del plan ({efecto(d.efectoCantidad)}).
        </li>
        <li>
          <strong>Precio:</strong> el ticket estuvo {arribaAbajo(d.precioVsObjetivo)} del objetivo ({efecto(d.efectoPrecio)}).
        </li>
      </ul>
      <p className="mt-2 text-sm font-medium text-slate-100">{conclusion}</p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-xs text-slate-300">
          <thead>
            <tr className="border-b border-slate-800 text-slate-500">
              <th className="p-2 text-left font-medium">Categoría</th>
              <th className="p-2 text-right font-medium">Unidades reales</th>
              <th className="p-2 text-right font-medium">Unidades del plan</th>
              <th className="p-2 text-right font-medium">Ticket real</th>
              <th className="p-2 text-right font-medium">Ticket objetivo</th>
              <th className="p-2 text-right font-medium">Efecto cantidad</th>
              <th className="p-2 text-right font-medium">Efecto precio</th>
            </tr>
          </thead>
          <tbody>
            {d.filas.map((f) => (
              <tr key={f.clave} className="border-b border-slate-800/60">
                <td className="p-2">{NOMBRE[f.clave]}</td>
                <td className={celda}>{num(f.unidades)}</td>
                <td className={celda}>{num(f.planUnidades)}</td>
                <td className={celda}>{pesos(f.ticketReal)}</td>
                <td className={celda}>{pesos(f.ticketObjetivo)}</td>
                <td className={celda}>{efecto(f.efectoCantidad)}</td>
                <td className={celda}>{efecto(f.efectoPrecio)}</td>
              </tr>
            ))}
            <tr className="font-semibold text-slate-100">
              <td className="p-2" colSpan={5}>
                Diferencia contra el objetivo
              </td>
              <td className={celda}>{efecto(d.efectoCantidad)}</td>
              <td className={celda}>{efecto(d.efectoPrecio)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">
        Cantidad = (unidades facturadas − unidades del plan) × ticket objetivo. Precio = unidades facturadas × (ticket real − ticket objetivo). Las dos suman exactamente la diferencia contra el objetivo.
        El plan y el objetivo van proporcionales a los días hábiles transcurridos. Ticket real: con descuento y sin flete.
        {otros !== 0 && ` Aparte, «Otros» (Scrap, Materia Prima y Servicios) sumó ${pesos(otros)} y no tiene objetivo, por eso no entra en esta cuenta.`}
      </p>
    </div>
  );
}
