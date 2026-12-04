import { Fragment, useState } from 'react';
import Tip from '@/components/shared/Tip';
import type { ClienteMes, PrecioUnitarioVentasResult, SumasPrecio } from '@/lib/odoo/precio-unitario-ventas';
import { formatNumber } from './format';

const fullMoney = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });

interface Props {
  data: PrecioUnitarioVentasResult;
  /** Meses (0-11) del período elegido en el selector. */
  idxs: number[];
}

const TIP_LISTA =
  'Precio unitario de lista (price_unit de las líneas de pedido de venta confirmadas, sin descuento), promedio ponderado por cantidad. Odoo: sale.order.line de pedidos en estado «Pedido de venta», por fecha del pedido, categorías Lean/Tradicional/Deliveries (sillones) y Colchones. Las facturas no sirven para esto: no traen el descuento.';
const TIP_DESC =
  'Precio unitario con descuento (price_unit_discount): el precio de lista menos el «Desc.» y el «2° desc.» de la línea. Promedio ponderado por cantidad.';
const TIP_REC =
  'Precio unitario con descuento y con recargo (surcharge_price_unit). El recargo es el flete por región del cliente (el nombre que ve el cliente). Si el cliente no tiene recargo se toma el precio con descuento. Promedio ponderado por cantidad.';

function sumar(s: SumasPrecio, idxs: number[]) {
  const a = (arr: number[]) => idxs.reduce((acc, i) => acc + (arr[i] ?? 0), 0);
  return { cant: a(s.cant), lista: a(s.lista), conDescuento: a(s.conDescuento), conRecargo: a(s.conRecargo) };
}

/** Precio unitario promedio ponderado: Σ(precio × cantidad) ÷ Σ cantidad. null si no hubo unidades. */
function prom(total: number, cant: number): number | null {
  return cant > 0 ? total / cant : null;
}

const money = (v: number | null) => (v === null ? '—' : fullMoney.format(v));
const pct = (base: number | null, otro: number | null) => (base === null || otro === null || base === 0 ? null : (otro / base - 1) * 100);

/** Junta los meses del período por cliente. */
function porCliente(filas: ClienteMes[], idxs: number[]) {
  const m = new Map<number, { clienteId: number; cliente: string; region: string | null; recargoPct: number | null; cant: number; lista: number; conDescuento: number; conRecargo: number; pedidos: Set<string> }>();
  for (const f of filas) {
    if (!idxs.includes(f.mes)) continue;
    const c = m.get(f.clienteId) ?? { clienteId: f.clienteId, cliente: f.cliente, region: f.region, recargoPct: f.recargoPct, cant: 0, lista: 0, conDescuento: 0, conRecargo: 0, pedidos: new Set<string>() };
    c.cant += f.cant;
    c.lista += f.lista;
    c.conDescuento += f.conDescuento;
    c.conRecargo += f.conRecargo;
    f.pedidos.forEach((p) => c.pedidos.add(p));
    m.set(f.clienteId, c);
  }
  return [...m.values()].sort((a, b) => b.cant - a.cant);
}

function DetalleClientes({ filas, idxs }: { filas: ClienteMes[]; idxs: number[] }) {
  const clientes = porCliente(filas, idxs);
  if (clientes.length === 0) return <p className="px-3 py-3 text-xs text-slate-500">Sin ventas en el período.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded border border-slate-800 bg-slate-950/40">
      <table className="w-full min-w-[820px] text-xs">
        <thead className="sticky top-0 bg-slate-900">
          <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium">Cliente</th>
            <th className="px-3 py-2 font-medium">Región (recargo de flete)</th>
            <th className="px-3 py-2 text-right font-medium">Unid.</th>
            <th className="px-3 py-2 text-right font-medium">Precio unitario</th>
            <th className="px-3 py-2 text-right font-medium">Con descuento</th>
            <th className="px-3 py-2 text-right font-medium">Con recargo</th>
            <th className="px-3 py-2 font-medium">Pedidos</th>
          </tr>
        </thead>
        <tbody>
          {clientes.map((c) => {
            const lista = prom(c.lista, c.cant);
            const desc = prom(c.conDescuento, c.cant);
            const rec = prom(c.conRecargo, c.cant);
            const recargoReal = desc && rec ? (rec / desc - 1) * 100 : null;
            return (
              <tr key={c.clienteId} className="border-t border-slate-800/60">
                <td className="px-3 py-1.5 text-slate-200">{c.cliente}</td>
                <td className="px-3 py-1.5 text-slate-400">
                  {c.region ?? <span className="text-slate-600">sin región</span>}
                  {recargoReal !== null && recargoReal > 0.05 && <span className="ml-2 text-[10px] text-slate-500">+{recargoReal.toFixed(1)}%</span>}
                </td>
                <td className="px-3 py-1.5 text-right text-slate-400">{formatNumber(c.cant)}</td>
                <td className="px-3 py-1.5 text-right text-slate-300">{money(lista)}</td>
                <td className="px-3 py-1.5 text-right text-slate-300">{money(desc)}</td>
                <td className="px-3 py-1.5 text-right font-semibold text-slate-100">{money(rec)}</td>
                <td className="px-3 py-1.5 text-[10px] text-slate-500">{[...c.pedidos].slice(0, 6).join(', ')}{c.pedidos.size > 6 ? ` +${c.pedidos.size - 6}` : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function PrecioUnitarioTable({ data, idxs }: Props) {
  const [abierta, setAbierta] = useState<'sillones' | 'colchones' | null>(null);
  const sil = sumar(data.sillones, idxs);
  const col = sumar(data.colchones, idxs);
  const tot = { cant: sil.cant + col.cant, lista: sil.lista + col.lista, conDescuento: sil.conDescuento + col.conDescuento, conRecargo: sil.conRecargo + col.conRecargo };
  const filas = [
    { label: 'Sillones', s: sil, clave: 'sillones' as const },
    { label: 'Colchones', s: col, clave: 'colchones' as const },
    { label: 'Total', s: tot, destacado: true, clave: null },
  ];

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="mb-3 text-sm font-medium text-slate-200">Precio unitario promedio de lo vendido</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium">Categoría</th>
              <th className="px-3 py-2 text-right font-medium">Unidades</th>
              <th className="px-3 py-2 text-right font-medium">
                <Tip text={TIP_LISTA} className="cursor-help border-b border-dotted border-slate-600">
                  Precio unitario
                </Tip>
              </th>
              <th className="px-3 py-2 text-right font-medium">
                <Tip text={TIP_DESC} className="cursor-help border-b border-dotted border-slate-600">
                  Con descuento
                </Tip>
              </th>
              <th className="px-3 py-2 text-right font-medium">
                <Tip text={TIP_REC} className="cursor-help border-b border-dotted border-slate-600">
                  Con recargo
                </Tip>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ label, s, destacado, clave }) => {
              const lista = prom(s.lista, s.cant);
              const desc = prom(s.conDescuento, s.cant);
              const rec = prom(s.conRecargo, s.cant);
              const celda = (v: number | null) => (
                <>
                  <span className="font-semibold text-slate-100">{money(v)}</span>
                  {v !== null && lista !== null && v !== lista && <span className="ml-2 text-[10px] text-slate-500">{pct(lista, v)! > 0 ? '+' : ''}{pct(lista, v)!.toFixed(1)}%</span>}
                </>
              );
              const abierto = clave !== null && abierta === clave;
              return (
                <Fragment key={label}>
                <tr
                  onClick={clave ? () => setAbierta(abierto ? null : clave) : undefined}
                  title={clave ? (abierto ? 'Ocultar el detalle por cliente' : 'Ver qué clientes compraron, con su región y recargo') : undefined}
                  className={`border-b border-slate-800/60 last:border-0 ${destacado ? 'bg-brand-500/5' : ''} ${clave ? 'cursor-pointer hover:bg-slate-800/50' : ''}`}
                >
                  <td className={`py-2.5 pr-3 ${destacado ? 'font-bold text-slate-100' : 'text-slate-300'}`}>
                    {clave && <span className="mr-1.5 inline-block w-3 text-[10px] text-slate-500">{abierto ? '▼' : '▶'}</span>}
                    {label}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{formatNumber(s.cant)}</td>
                  <td className="px-3 py-2.5 text-right">{celda(lista)}</td>
                  <td className="px-3 py-2.5 text-right">{celda(desc)}</td>
                  <td className="px-3 py-2.5 text-right">{celda(rec)}</td>
                </tr>
                {abierto && clave && (
                  <tr>
                    <td colSpan={5} className="px-0 pb-3 pt-1">
                      <DetalleClientes filas={data.detalle[clave]} idxs={idxs} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[10px] text-slate-500">
        Promedio ponderado por unidad de los pedidos de venta confirmados del período (no de las facturas: ahí no figura el descuento). El % es contra el precio
        de lista. El recargo es el flete por región del cliente (cada región trae su %, ej. «CORDOBA - 5%»). Hacé click en Sillones o Colchones para ver el detalle por cliente.
      </p>
    </div>
  );
}
