import { useEffect, useState } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { FAMILIAS_PLAZO, fueraDePlazo, limiteDe, MARGEN_DIAS, resumir, type FamiliaPlazo, type LimitesPlazo, type OrdenPlazo } from '@/lib/produccion-plazo';

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const mesTxt = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const th = 'px-2 py-2 text-right font-semibold [&:nth-child(-n+3)]:text-left';
const td = 'px-2 py-1.5 text-right tabular-nums [&:nth-child(-n+3)]:text-left';
const MAX_FILAS = 300;

/** Columnas del detalle con su explicación. */
const COLUMNAS: [string, string][] = [
  ['Producto', 'Producto de la orden de producción.\nDe Odoo: Fabricación > Órdenes de producción, campo Producto.'],
  ['Pedido', 'Pedido de venta para el que se fabricó. Si la orden cita varios, se usa el más antiguo.\nDe Odoo: campo Origen de la orden de producción.'],
  ['Orden de producción', 'Orden de producción terminada en el período.\nDe Odoo: Fabricación > Órdenes de producción, estado Hecho.'],
  ['Unid.', 'Unidades fabricadas en esa orden.\nDe Odoo: cantidad producida de la orden de producción.'],
  ['Fecha pedido', 'Fecha del pedido de venta.\nDe Odoo: Ventas > Pedidos, campo Fecha de la orden (date_order).'],
  ['Cierre producción', 'Día en que terminó la orden de producción.\nDe Odoo: campo Fin de la orden de producción (date_finished).'],
  ['Días', 'Días corridos entre las dos fechas.\nFórmula: cierre producción − fecha pedido.'],
  ['Límite', 'Máximo de días permitido en el mes del cierre.\nFórmula: promedio de pedido a remito del mes + 15 días en sillones o + 10 en colchones.\nEl promedio es el «Ponderado» por categoría de la tabla de arriba, que sale de los pedidos y remitos de Odoo.'],
];

/** La cuenta del límite de cada mes, para el hover. */
const cuentaLimites = (limites: LimitesPlazo, familia: FamiliaPlazo) =>
  Object.keys(limites).sort().flatMap((m) => {
    const l = limites[m]![familia];
    return l ? [`${mesTxt(m)}: promedio ${n1.format(l.promedio)}${l.mesPromedio === m ? '' : ` (de ${mesTxt(l.mesPromedio)}, sin remitos en el mes)`} + ${MARGEN_DIAS[familia]} = ${n1.format(l.dias)} días`] : [];
  });

/** Dos tarjetas de unidades fabricadas fuera de plazo (objetivo 0) y el detalle. */
export default function ProduccionPlazoSection({ year, desde, hasta, periodoTxt }: { year: number; desde: number; hasta: number; periodoTxt: string }) {
  const [sel, setSel] = useState<FamiliaPlazo | null>(null);
  // La tarjeta del Tablero central abre con ?familia=... para dejar su detalle ya filtrado.
  useEffect(() => {
    const familia = new URLSearchParams(location.search).get('familia');
    if (familia === 'sillones' || familia === 'colchones') setSel(familia);
  }, []);
  const q = useApiQuery<{ ordenes: OrdenPlazo[]; limites: LimitesPlazo }>(['logistica-produccion-plazo', year, desde, hasta], `/api/logistica-produccion-plazo?year=${year}&desde=${desde}&hasta=${hasta}`, { guardado: true });
  const ordenes = q.data?.ordenes ?? [];
  const limites = q.data?.limites ?? {};
  const r = resumir(ordenes, limites);
  const lineas = fueraDePlazo(ordenes, limites).filter((l) => sel === null || l.familia === sel);

  return (
    <div id="plazo-produccion" className="mt-4 flex flex-col gap-3">
      <h3 className="text-base font-semibold text-slate-100">Cumplimiento de plazo de producción · {periodoTxt}</h3>
      <p className="text-xs text-slate-400">Unidades fabricadas en el período cuyos días desde el pedido hasta el fin de la orden de producción superan el límite del mes. El límite es el promedio de pedido a remito de ese mes más 15 días en sillones y más 10 en colchones. Solo órdenes hechas para un pedido de venta. Objetivo: 0 unidades. Tocá una tarjeta para filtrar el detalle.</p>
      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{q.data && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {q.isFetching && q.data && <p className="text-xs text-slate-500">Actualizando con Odoo…</p>}
      {q.isLoading && !q.data && <div className="h-32 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}
      {q.data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FAMILIAS_PLAZO.map(([k, n]) => {
              const { fuera, total } = r[k];
              const cuentas = cuentaLimites(limites, k);
              const unico = desde === hasta ? Object.values(limites)[0]?.[k] : undefined;
              const ayuda = `Unidades de ${n.toLowerCase()} de órdenes de producción terminadas en el período, hechas para un pedido, con más días que el límite del mes en que terminaron.\nLímite = promedio de pedido a remito (ponderado por unidades) + ${MARGEN_DIAS[k]} días:\n${cuentas.join('\n')}\nDe Odoo: órdenes de producción, pedidos de venta y remitos.`;
              const color = total === 0 ? 'rgb(var(--slate-500))' : fuera > 0 ? 'rgb(var(--status-red))' : 'rgb(var(--status-green))';
              return (
                <button key={k} type="button" title={ayuda} aria-pressed={sel === k} onClick={() => setSel(sel === k ? null : k)} className={`rounded-lg border bg-slate-900 p-5 text-left ${sel === k ? 'border-slate-300' : 'border-slate-800'}`}>
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400"><i className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{n} · {unico ? `más de ${n1.format(unico.dias)} días` : `más que el promedio de cada mes + ${MARGEN_DIAS[k]} días`}</p>
                  <p className="mt-2 text-3xl font-semibold" style={{ color }}>{total === 0 ? '—' : `${n0.format(fuera)} u.`}</p>
                  <p className="mt-1 text-xs text-slate-400">{total === 0 ? 'Sin dato' : `${fuera > 0 ? 'No cumple' : 'Cumple'} · de ${n0.format(total)} fabricadas para pedido`}</p>
                  {unico && <p className="mt-1 text-xs text-slate-500">Límite: promedio {n1.format(unico.promedio)} + {MARGEN_DIAS[k]} días</p>}
                </button>
              );
            })}
          </div>
          <div className="max-h-[30rem] overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-5">
            <table className="w-full text-sm text-slate-200">
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <tr>{COLUMNAS.map(([h, ayuda]) => <th key={h} title={ayuda} className={`${th} cursor-help`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {lineas.slice(0, MAX_FILAS).map((l) => (
                  <tr key={l.mo} className="border-t border-slate-800">
                    <td className={td}>{l.producto}</td>
                    <td className={td}>{l.pedido}</td>
                    <td className={td}>{l.mo}</td>
                    <td className={td}>{n0.format(l.cant)}</td>
                    <td className={td}>{fecha(l.fechaPedido)}</td>
                    <td className={td}>{fecha(l.cierre)}</td>
                    <td className={`${td} font-semibold`} title={`${fecha(l.cierre)} − ${fecha(l.fechaPedido)} = ${l.dias} días`}>{l.dias}</td>
                    <td className={`${td} text-slate-400`} title={cuentaLimites({ [l.cierre.slice(0, 7)]: limites[l.cierre.slice(0, 7)]! }, l.familia).join('')}>{n1.format(limiteDe(l, limites)!.dias)}</td>
                  </tr>
                ))}
                {lineas.length === 0 && <tr><td className="px-2 py-2 text-slate-400" colSpan={COLUMNAS.length}>Ninguna unidad del período superó el límite.</td></tr>}
              </tbody>
            </table>
            {lineas.length > MAX_FILAS && <p className="mt-2 text-xs text-slate-500">Se muestran las {MAX_FILAS} órdenes con más días, de {n0.format(lineas.length)}.</p>}
          </div>
        </>
      )}
    </div>
  );
}
