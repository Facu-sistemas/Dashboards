import { Fragment, useState } from 'react';
import Tip from '@/components/shared/Tip';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import type { CategoriaAdm, CategoriaPesos, DetalleClienteFila, FacturacionGerenciaResult, FacturacionPesosDetalle } from '@/lib/odoo/facturacion-gerencia';
import { queryPorAnio } from './PeriodPicker';

const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const mny = (v: number | null) => (v === null ? '—' : money.format(v));
const num1 = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 });

const TIP_UNID =
  'Unidades facturadas en el período. Sillones va en unidades equivalentes (UE: cada modelo pesa según su campo «equivalente de producción»), Colchones y Reventa en unidades y Block en kg. Incluye accesorios y resta bonificaciones y notas de crédito. Odoo: account.move.line de facturas y N/C de cliente posteadas.';
const TIP_LISTA =
  'Precio de lista por unidad (price_unit del pedido de venta), promedio ponderado de los renglones facturados que tienen pedido. Solo Sillones y Colchones.';
const TIP_DESC =
  'Precio por unidad con descuento y SIN recargo de flete = ventas netas ÷ unidades. Es el «ticket promedio» de la categoría.';
const TIP_REC =
  'Precio por unidad con descuento y CON el recargo de flete incluido = facturado ÷ unidades. El recargo es el flete por región del cliente (cada región trae su %, ej. «CORDOBA - 5%»).';
const TIP_NETAS =
  'Facturado sin IVA menos el recargo de flete: neto = facturado ÷ (1 + % de la región del cliente). Las bonificaciones restan sin recargo. Es el mismo número de las tarjetas y de las barras de cumplimiento.';

interface Fila {
  clave: CategoriaPesos;
  label: string;
  unidad: string;
  tip: string;
}
const FILAS: Fila[] = [
  { clave: 'sillones', label: 'Sillones (Living)', unidad: 'UE', tip: 'Sillones Lean, Tradicional y Deliveries + accesorios − bonificaciones, en unidades equivalentes.' },
  { clave: 'colchones', label: 'Colchones', unidad: 'u.', tip: 'Colchones (Espuma, Eps, Bases, Resorte) − bonificaciones.' },
  { clave: 'block', label: 'Block', unidad: 'kg', tip: 'Block de espuma, en kg. No lleva recargo de flete.' },
  { clave: 'reventa', label: 'Reventa', unidad: 'u.', tip: 'Almohadas, mesas y sillones de reventa.' },
];

type Suma = { unidades: number; facturado: number; neto: number; listaImporte: number; listaUnidades: number };
const div = (a: number, b: number) => (b > 0 ? a / b : null);

function sumar(c: CategoriaAdm, idxs: number[]): Suma {
  const a = (arr: number[]) => idxs.reduce((acc, i) => acc + (arr[i] ?? 0), 0);
  return { unidades: a(c.unidades), facturado: a(c.facturado), neto: a(c.neto), listaImporte: a(c.listaImporte), listaUnidades: a(c.listaUnidades) };
}

function Columnas({ s }: { s: Suma }) {
  return (
    <>
      <td className="px-3 py-2.5 text-center text-slate-300">{mny(s.listaUnidades > 0 ? div(s.listaImporte, s.listaUnidades) : null)}</td>
      <td className="px-3 py-2.5 text-center font-semibold text-slate-100">{mny(div(s.neto, s.unidades))}</td>
      <td className="px-3 py-2.5 text-center font-semibold text-slate-100">{mny(div(s.facturado, s.unidades))}</td>
      <td className="px-3 py-2.5 text-center text-slate-100">{money.format(s.neto)}</td>
    </>
  );
}

function DetalleClientes({ filas, idxs, unidad }: { filas: DetalleClienteFila[]; idxs: number[]; unidad: string }) {
  const m = new Map<number, Suma & { cliente: string; region: string | null }>();
  for (const f of filas) {
    if (!idxs.includes(f.mes)) continue;
    const c = m.get(f.clienteId) ?? { cliente: f.cliente, region: f.region, unidades: 0, facturado: 0, neto: 0, listaImporte: 0, listaUnidades: 0 };
    c.unidades += f.unidades;
    c.facturado += f.facturado;
    c.neto += f.neto;
    c.listaImporte += f.listaImporte;
    c.listaUnidades += f.listaUnidades;
    m.set(f.clienteId, c);
  }
  const clientes = [...m.values()].sort((a, b) => b.neto - a.neto);
  if (clientes.length === 0) return <p className="px-3 py-3 text-xs text-slate-500">Sin ventas en el período.</p>;
  const tot = clientes.reduce((a, c) => ({ unidades: a.unidades + c.unidades, facturado: a.facturado + c.facturado, neto: a.neto + c.neto, listaImporte: a.listaImporte + c.listaImporte, listaUnidades: a.listaUnidades + c.listaUnidades }), { unidades: 0, facturado: 0, neto: 0, listaImporte: 0, listaUnidades: 0 });
  return (
    <div className="mx-auto max-h-96 max-w-5xl overflow-auto rounded border border-slate-800 bg-slate-950/40">
      <table className="w-full min-w-[860px] text-xs">
        <thead className="sticky top-0 bg-slate-900">
          <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium">Cliente</th>
            <th className="px-3 py-2 font-medium">Región (recargo de flete)</th>
            <th className="px-3 py-2 text-center font-medium">Unid. ({unidad})</th>
            <th className="px-3 py-2 text-center font-medium">Precio de lista</th>
            <th className="px-3 py-2 text-center font-medium">Con descuento</th>
            <th className="px-3 py-2 text-center font-medium">Con recargo</th>
            <th className="px-3 py-2 text-center font-medium">Ventas netas</th>
          </tr>
        </thead>
        <tbody>
          {clientes.map((c, i) => (
            <tr key={i} className="border-t border-slate-800/60">
              <td className="px-3 py-1.5 text-slate-200">{c.cliente}</td>
              <td className="px-3 py-1.5 text-slate-400">{c.region ?? <span className="text-slate-600">sin región</span>}</td>
              <td className="px-3 py-1.5 text-center text-slate-400">{num1(c.unidades)}</td>
              <td className="px-3 py-1.5 text-center text-slate-300">{mny(c.listaUnidades > 0 ? div(c.listaImporte, c.listaUnidades) : null)}</td>
              <td className="px-3 py-1.5 text-center text-slate-300">{mny(div(c.neto, c.unidades))}</td>
              <td className="px-3 py-1.5 text-center text-slate-300">{mny(div(c.facturado, c.unidades))}</td>
              <td className="px-3 py-1.5 text-center font-semibold text-slate-100">{money.format(c.neto)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 bg-slate-900">
          <tr className="border-t border-slate-700 text-slate-200">
            <td className="px-3 py-1.5 font-semibold" colSpan={2}>Total · {clientes.length} clientes</td>
            <td className="px-3 py-1.5 text-center">{num1(tot.unidades)}</td>
            <td className="px-3 py-1.5 text-center">{mny(tot.listaUnidades > 0 ? div(tot.listaImporte, tot.listaUnidades) : null)}</td>
            <td className="px-3 py-1.5 text-center">{mny(div(tot.neto, tot.unidades))}</td>
            <td className="px-3 py-1.5 text-center">{mny(div(tot.facturado, tot.unidades))}</td>
            <td className="px-3 py-1.5 text-center font-semibold">{money.format(tot.neto)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Unidades y precios por categoría, de las facturas: una sola tabla con las mismas cifras de las tarjetas. Al desplegar una
 * categoría se ve qué clientes la compraron (región, precio y recargo); las filas suman exactamente el total de la categoría.
 */
export default function FacturacionCategoriasTable({ data, idxs }: { data: FacturacionGerenciaResult; idxs: number[] }) {
  const [abierta, setAbierta] = useState<CategoriaPesos | null>(null);
  const q = queryPorAnio('facturacion-pesos-detalle', data.year);
  // El detalle por cliente es pesado: se pide recién al desplegar una categoría.
  const detalle = useApiQuery<FacturacionPesosDetalle>(q.key, q.path, { enabled: abierta !== null });
  const sumas = FILAS.map((f) => ({ f, s: sumar(data.real.categoriasAdm[f.clave], idxs) }));
  const totalNeto = sumas.reduce((a, { s }) => a + s.neto, 0);
  const totalFact = sumas.reduce((a, { s }) => a + s.facturado, 0);

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="mb-1 text-sm font-medium text-slate-200">Unidades y precios por categoría</h3>
      <p className="mb-3 text-xs text-slate-500">De las facturas del período, con las mismas cifras de las tarjetas. Hacé click en una categoría para ver los clientes que la compraron.</p>
      <div className="overflow-x-auto">
        <table className="mx-auto w-full max-w-6xl min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium">Categoría</th>
              <th className="px-3 py-2 text-center font-medium"><Tip text={TIP_UNID} className="cursor-help border-b border-dotted border-slate-600">Unidades</Tip></th>
              <th className="px-3 py-2 text-center font-medium"><Tip text={TIP_LISTA} className="cursor-help border-b border-dotted border-slate-600">Precio de lista</Tip></th>
              <th className="px-3 py-2 text-center font-medium"><Tip text={TIP_DESC} className="cursor-help border-b border-dotted border-slate-600">Con descuento</Tip></th>
              <th className="px-3 py-2 text-center font-medium"><Tip text={TIP_REC} className="cursor-help border-b border-dotted border-slate-600">Con recargo</Tip></th>
              <th className="px-3 py-2 text-center font-medium"><Tip text={TIP_NETAS} className="cursor-help border-b border-dotted border-slate-600">Ventas netas</Tip></th>
            </tr>
          </thead>
          <tbody>
            {sumas.map(({ f, s }) => {
              const abierto = abierta === f.clave;
              return (
                <Fragment key={f.clave}>
                  <tr
                    onClick={() => setAbierta(abierto ? null : f.clave)}
                    title={abierto ? 'Ocultar el detalle por cliente' : 'Ver qué clientes compraron, con su región y recargo'}
                    className="cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/50"
                  >
                    <td className="py-2.5 pr-3 text-slate-300">
                      <Tip text={f.tip} className="cursor-pointer">
                        <span className="mr-1.5 inline-block w-3 text-[10px] text-slate-500">{abierto ? '▼' : '▶'}</span>
                        {f.label}
                      </Tip>
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-400">
                      {num1(s.unidades)} <span className="text-[10px] text-slate-500">{f.unidad}</span>
                    </td>
                    <Columnas s={s} />
                  </tr>
                  {abierto && (
                    <tr>
                      <td colSpan={6} className="px-0 pb-3 pt-1">
                        {detalle.data ? (
                          <DetalleClientes filas={detalle.data.categorias[f.clave]} idxs={idxs} unidad={f.unidad} />
                        ) : detalle.isError ? (
                          <p className="px-3 py-3 text-xs text-red-300">No se pudo cargar el detalle: {(detalle.error as Error).message}</p>
                        ) : (
                          <div className="h-24 w-full animate-pulse-slow rounded bg-slate-800/60" />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            <tr className="bg-brand-500/5">
              <td className="py-2.5 pr-3 font-bold text-slate-100">Total categorías</td>
              <td />
              <td />
              <td />
              <td className="px-3 py-2.5 text-center font-semibold text-slate-100">{money.format(totalFact)}</td>
              <td className="px-3 py-2.5 text-center font-bold text-slate-100">{money.format(totalNeto)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[10px] text-slate-500">
        Con descuento = ventas netas ÷ unidades (sin recargo, es el ticket promedio de la categoría). Con recargo = facturado ÷ unidades (el flete de la región del cliente va incluido).
        El total de «Con recargo» es lo facturado de las cuatro categorías; el Total de las tarjetas suma además Scrap, Materia Prima y Servicios.
      </p>
    </div>
  );
}
