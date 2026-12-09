import { Fragment, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import type { InsumoEscondido, PiezaSinOrden } from '@/lib/odoo/alertas-planificacion';

type Vista = 'insumos' | 'piezas';
interface Datos {
  insumos: InsumoEscondido[] | null;
  piezas: PiezaSinOrden[] | null;
  leidoEn: string;
}

const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const fecha = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '—');
const thCls = 'px-3 py-2 font-medium';

function Th({ label, tip, right }: { label: string; tip: string; right?: boolean }) {
  return (
    <th scope="col" className={`${thCls} ${right ? 'text-right' : 'text-left'}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">
        {label}
      </Tip>
    </th>
  );
}

const TIPS_INSUMOS = {
  insumo: 'Producto comprable (product.product con "Se puede comprar") que consumen órdenes de fabricación sin planificar.',
  stock: 'Stock a mano en Odoo hoy (qty_available, todas las ubicaciones internas).',
  entrante: 'Lo que está por entrar: compras y fabricaciones pendientes (incoming_qty).',
  saliente: 'Todo lo que Odoo descuenta como salida (outgoing_qty): lo que tiene fecha real más el consumo sin planificar. Pronóstico = Stock + Entrante − Saliente.',
  sinPlan:
    'Consumo de órdenes de fabricación sin planificar: movimientos de componentes abiertos con fecha 01/01/2100.\nEsa fecha la ponen la fecha planificada "sin planificar" y la automatización que la copia al inicio de la orden.',
  pronostico: 'El "Pronosticado" de Odoo (virtual_available): stock + entrante − todo lo que sale, incluido lo sin planificar.',
  visible:
    'Lo que ve el reabastecimiento: pronóstico + consumo sin planificar.\nLas reglas de reabastecimiento miran unos días hacia adelante y no llegan a 2100, así que no cuentan ese consumo.',
  minimo:
    'Mínimo de la regla de reabastecimiento (stock.warehouse.orderpoint): el nivel de pronóstico por debajo del cual Odoo sugiere comprar. NO es una cantidad mínima de compra.\nLa compra mínima del proveedor está aparte (ficha del producto > Compra > proveedor). Pasá el mouse por el mínimo para ver la regla.',
  aComprar: 'Lo que Odoo sugiere comprar para volver al máximo de la regla: máximo − pronóstico. Si el máximo es 1 y el pronóstico −22, sugiere 23.',
  estado: 'Falta: el pronóstico total da negativo.\nBajo el mínimo: queda debajo del mínimo de la regla.\nEn los dos casos, sin el consumo sin planificar estaría bien: por eso el reabastecimiento no lo avisa.',
};

const TIPS_PIEZAS = {
  mo: 'Orden de fabricación abierta (confirmada o en curso) que necesita la pieza.',
  producto: 'Lo que fabrica esa orden.',
  origen: 'Documento que originó la orden: venta, regla de reabastecimiento u orden padre.',
  creada: 'Fecha de creación de la orden en Odoo.',
  pieza:
    'Pieza intermedia (tiene la ruta "Fabricar sobre pedido") que la orden toma del stock, pero no tiene stock ni una orden de fabricación que la produzca.\nPasa cuando al crear la orden había stock sobrante y después otra orden se lo llevó.',
  necesita: 'Cantidad de la pieza que consume la orden (movimiento de componente).',
  reservado: 'Cantidad de la pieza ya reservada para esta orden.',
  pronostico: 'Pronosticado de la pieza en Odoo (virtual_available). Negativo = no alcanza ni con lo que está en camino.',
};

function Insumos({ filas }: { filas: InsumoEscondido[] }) {
  const [abierto, setAbierto] = useState<number | null>(null);
  if (!filas.length)
    return <p className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">Sin insumos con consumo escondido: el reabastecimiento ve toda la demanda.</p>;
  return (
    <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900" role="region" aria-label="Insumos con consumo sin planificar" tabIndex={0}>
      <table className="w-full min-w-[60rem] text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <Th label="Insumo" tip={TIPS_INSUMOS.insumo} />
            <Th label="Estado" tip={TIPS_INSUMOS.estado} />
            <Th label="Stock hoy" tip={TIPS_INSUMOS.stock} right />
            <Th label="Entrante" tip={TIPS_INSUMOS.entrante} right />
            <Th label="Saliente" tip={TIPS_INSUMOS.saliente} right />
            <Th label="Pronóstico" tip={TIPS_INSUMOS.pronostico} right />
            <Th label="Sin planificar" tip={TIPS_INSUMOS.sinPlan} right />
            <Th label="Ve el reabast." tip={TIPS_INSUMOS.visible} right />
            <Th label="Mínimo" tip={TIPS_INSUMOS.minimo} right />
            <Th label="Sugiere comprar" tip={TIPS_INSUMOS.aComprar} right />
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <Fragment key={f.productId}>
              <tr className="border-t border-slate-800 hover:bg-slate-800/40">
                <th scope="row" className="px-3 py-2 text-left font-medium text-slate-200">
                  <button
                    type="button"
                    className="text-left hover:text-slate-50"
                    aria-expanded={abierto === f.productId}
                    onClick={() => setAbierto(abierto === f.productId ? null : f.productId)}
                  >
                    <span aria-hidden="true" className="mr-1 inline-block w-3 text-slate-500">{abierto === f.productId ? '▾' : '▸'}</span>
                    {f.nombre}
                  </button>
                </th>
                <td className="px-3 py-2">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${f.estado === 'falta' ? 'bg-red-950 text-status-red' : 'bg-amber-950 text-status-yellow'}`}>
                    {f.estado === 'falta' ? 'Falta' : 'Bajo el mínimo'}
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(f.stock)} {f.uom}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(f.entrante)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(f.saliente)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${f.pronostico < 0 ? 'text-status-red' : 'text-slate-300'}`}>{num.format(f.pronostico)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-status-yellow" title="Parte del saliente que corresponde a órdenes sin planificar (fecha 2100)">{num.format(f.sinPlanificar)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-400">{num.format(f.pronosticoVisible)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-400" title={f.reglas.map((r) => `${r.nombre}: mín ${num.format(r.minimo)} / máx ${num.format(r.maximo)}, múltiplo ${num.format(r.multiplo)}, disparo ${r.disparo}`).join('\n') || 'Sin regla de reabastecimiento'}>{num.format(f.minimo)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-200">{num.format(f.aComprar)}</td>
              </tr>
              {abierto === f.productId && (
                <tr className="bg-slate-950/40">
                  <td colSpan={10} className="px-6 py-3">
                    <div className="mb-3 rounded border border-slate-800 p-3 text-xs text-slate-300">
                      <p className="mb-1 font-semibold text-slate-200">Cómo nace el pronóstico de {f.nombre}</p>
                      <p className="tabular-nums">
                        Stock {num.format(f.stock)} + Entrante {num.format(f.entrante)} − Saliente {num.format(f.saliente)} = <b className={f.pronostico < 0 ? 'text-status-red' : ''}>{num.format(f.pronostico)}</b>
                      </p>
                      <p className="tabular-nums text-slate-400">
                        Saliente {num.format(f.saliente)} = {num.format(f.salientePlanificado)} con fecha real + {num.format(f.sinPlanificar)} de órdenes sin planificar (fecha 2100, abajo).
                        Sin esas últimas, el reabastecimiento ve {num.format(f.pronosticoVisible)}.
                      </p>
                      {f.reglas.length ? (
                        f.reglas.map((r) => (
                          <p key={r.nombre} className="mt-1 tabular-nums text-slate-400">
                            Regla {r.nombre}: mínimo {num.format(r.minimo)}, máximo {num.format(r.maximo)}, múltiplo {num.format(r.multiplo)}, disparo {r.disparo}. Odoo sugiere comprar máx − pronóstico = {num.format(r.maximo)} − ({num.format(f.pronostico)}) = {num.format(Math.max(0, r.maximo - f.pronostico))}.
                            {r.proveedores ? ` Proveedores: ${r.proveedores}.` : ''}
                          </p>
                        ))
                      ) : (
                        <p className="mt-1 text-slate-400">Sin regla de reabastecimiento.</p>
                      )}
                      <p className="mt-1 text-slate-500">El "1" del mínimo es el nivel de la regla, no una compra mínima: para tapar el faltante hay que comprar {num.format(Math.max(0, -f.pronostico))} como mínimo.</p>
                    </div>
                    <p className="mb-2 text-xs text-slate-400">
                      Órdenes sin planificar que consumen {f.nombre} ({f.ordenes.length}):
                    </p>
                    <table className="w-full text-xs">
                      <thead className="text-slate-500">
                        <tr>
                          <th className="py-1 text-left font-medium">Orden</th>
                          <th className="py-1 text-left font-medium">Fabrica</th>
                          <th className="py-1 text-left font-medium">Origen</th>
                          <th className="py-1 text-left font-medium">Creada</th>
                          <th className="py-1 text-right font-medium">Consume</th>
                        </tr>
                      </thead>
                      <tbody>
                        {f.ordenes.map((o, i) => (
                          <tr key={`${o.mo}-${i}`} className="border-t border-slate-800/60 text-slate-300">
                            <td className="py-1">{o.mo}</td>
                            <td className="py-1">{o.producto}</td>
                            <td className="py-1 text-slate-400">{o.origen ?? '—'}</td>
                            <td className="py-1 text-slate-400">{fecha(o.creada)}</td>
                            <td className="py-1 text-right tabular-nums">{num.format(o.cantidad)} {f.uom}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Piezas({ filas }: { filas: PiezaSinOrden[] }) {
  if (!filas.length)
    return (
      <p className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
        Sin casos: todas las piezas intermedias que necesitan las órdenes abiertas tienen stock u orden de fabricación.
      </p>
    );
  return (
    <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900" role="region" aria-label="Piezas sin orden de fabricación" tabIndex={0}>
      <table className="w-full min-w-[60rem] text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <Th label="Orden" tip={TIPS_PIEZAS.mo} />
            <Th label="Fabrica" tip={TIPS_PIEZAS.producto} />
            <Th label="Origen" tip={TIPS_PIEZAS.origen} />
            <Th label="Creada" tip={TIPS_PIEZAS.creada} />
            <Th label="Pieza sin orden" tip={TIPS_PIEZAS.pieza} />
            <Th label="Necesita" tip={TIPS_PIEZAS.necesita} right />
            <Th label="Reservado" tip={TIPS_PIEZAS.reservado} right />
            <Th label="Pronóstico pieza" tip={TIPS_PIEZAS.pronostico} right />
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.moveId} className="border-t border-slate-800 hover:bg-slate-800/40">
              <th scope="row" className="px-3 py-2 text-left font-medium text-slate-200">{f.mo}</th>
              <td className="px-3 py-2 text-slate-300">{f.moProducto}</td>
              <td className="px-3 py-2 text-slate-400">{f.moOrigen ?? '—'}</td>
              <td className="px-3 py-2 text-slate-400">{fecha(f.moCreada)}</td>
              <td className="px-3 py-2 font-medium text-status-yellow">{f.pieza}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(f.necesita)} {f.uom}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-400">{num.format(f.reservado)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-status-red">{num.format(f.pronosticoPieza)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Contenido({ vista }: { vista: Vista }) {
  const q = useApiQuery<Datos>(['alertas-planificacion'], '/api/alertas-planificacion');
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
      </div>
      {q.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar las alertas: {(q.error as Error).message}</p>
      )}
      {q.isLoading ? (
        <div className="h-32 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : q.data ? (
        vista === 'insumos' ? <Insumos filas={q.data.insumos ?? []} /> : <Piezas filas={q.data.piezas ?? []} />
      ) : null}
    </div>
  );
}

export default function AlertasPlanificacionApp({ vista }: { vista: Vista }) {
  return (
    <QueryProvider>
      <Contenido vista={vista} />
    </QueryProvider>
  );
}
