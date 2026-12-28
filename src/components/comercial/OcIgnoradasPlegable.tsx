// Lista plegable (cerrada) de las OC vencidas que el plan NO cuenta como «por llegar».
import { useMemo, useState } from 'react';
import Tip from '@/components/shared/Tip';
import type { OcIgnoradas } from '@/lib/plan-compras-mp-tipos';

const N = (v: number, d = 0) => v.toLocaleString('es-AR', { maximumFractionDigits: d });
const $ = (v: number) => `$${N(Math.round(v))}`;
const fecha = (f: string) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : '—');

export default function OcIgnoradasPlegable({ datos }: { datos?: OcIgnoradas }) {
  const [buscar, setBuscar] = useState('');
  const lineas = datos?.lineas ?? [];
  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return q ? lineas.filter((l) => `${l.orden} ${l.proveedor} ${l.insumo}`.toLowerCase().includes(q)) : lineas;
  }, [lineas, buscar]);
  if (!datos) return null;
  const nOc = new Set(lineas.map((l) => l.orden)).size;
  const total = lineas.reduce((s, l) => s + l.valor, 0);
  const conRemito = lineas.filter((l) => l.remito).length;

  return (
    <details className="group rounded-lg border border-slate-800">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-200">
        <span className="text-slate-500 transition-transform group-open:rotate-90">▸</span>
        <Tip
          text={`Estas OC se están ignorando: no cuentan como «OC por llegar», ni para el stock proyectado, el punto de pedido, lo que falta comprar, el pago ni el inventario. Sale de ${datos.fuente}: ${datos.motivo} Se saca toda línea pendiente de esas OC con fecha prevista ya pasada; si después le actualizan la fecha a una futura, vuelve a contar sola. Lo que está en remito abierto se descuenta del «entrante» de Odoo. Valor = pendiente × costo del producto.`}
          className="cursor-help border-b border-dotted border-slate-600"
        >
          OC vencidas que se están ignorando
        </Tip>
        <span className="text-xs font-normal text-slate-500">
          {N(lineas.length)} líneas de {N(nOc)} OC · {$(total)} a costo{conRemito > 0 && ` · ${N(conRemito)} con remito abierto`}
        </span>
      </summary>
      <div className="space-y-2 border-t border-slate-800 p-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <input type="search" aria-label="Buscar OC ignorada" className="w-64 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200" placeholder="Buscar OC, proveedor o insumo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          {datos.sinSaldo.length > 0 && (
            <Tip text={`OC de la lista que hoy no tienen saldo vencido en Odoo (se recibieron, se cancelaron o les actualizaron la fecha): ${datos.sinSaldo.join(', ')}.`} className="cursor-help border-b border-dotted border-slate-600">
              {N(datos.sinSaldo.length)} de las {N(datos.totalLista)} OC de la lista ya no tienen saldo vencido
            </Tip>
          )}
        </div>
        <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-900">
              <tr className="border-b border-slate-800 text-left text-slate-400">
                <th className="px-2 py-1.5 font-medium"><Tip text="Número de la orden de compra en Odoo." className="cursor-help border-b border-dotted border-slate-600">OC</Tip></th>
                <th className="px-2 py-1.5 font-medium"><Tip text="Proveedor de la OC en Odoo." className="cursor-help border-b border-dotted border-slate-600">Proveedor</Tip></th>
                <th className="px-2 py-1.5 font-medium"><Tip text="Producto de la línea de la OC en Odoo." className="cursor-help border-b border-dotted border-slate-600">Insumo</Tip></th>
                <th className="px-2 py-1.5 font-medium"><Tip text="Fecha prevista de llegada de la línea en Odoo (ya pasada)." className="cursor-help border-b border-dotted border-slate-600">Fecha prevista</Tip></th>
                <th className="px-2 py-1.5 text-right font-medium"><Tip text="Pedido − recibido, en la unidad del producto." className="cursor-help border-b border-dotted border-slate-600">Pendiente</Tip></th>
                <th className="px-2 py-1.5 text-right font-medium"><Tip text="Pendiente × costo del producto en Odoo." className="cursor-help border-b border-dotted border-slate-600">Valor a costo</Tip></th>
                <th className="px-2 py-1.5 font-medium"><Tip text="Remito de entrada abierto en Odoo para esa línea. Si tiene, Odoo lo sigue contando como entrante: el plan lo descuenta." className="cursor-help border-b border-dotted border-slate-600">Remito abierto</Tip></th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((l, i) => (
                <tr key={`${l.orden}-${l.insumo}-${i}`} className="border-b border-slate-800/60">
                  <td className="whitespace-nowrap px-2 py-1 text-slate-200">{l.orden}</td>
                  <td className="px-2 py-1 text-slate-400">{l.proveedor}</td>
                  <td className="px-2 py-1 text-slate-200">{l.insumo}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-slate-400">{fecha(l.fechaPrevista)}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-slate-300">{N(l.pendiente, 2)}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-slate-300">{$(l.valor)}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-slate-400">{l.remito || '—'}</td>
                </tr>
              ))}
              {filtradas.length === 0 && (
                <tr><td colSpan={7} className="px-2 py-3 text-center text-slate-500">Sin resultados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
