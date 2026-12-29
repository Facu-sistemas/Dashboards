import { useEffect, useState } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { FAMILIAS_PLAZO, fueraDePlazo, MAXIMO_DIAS, resumir, type FamiliaPlazo, type OrdenPlazo } from '@/lib/produccion-plazo';

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const th = 'px-2 py-2 text-right font-semibold [&:nth-child(-n+3)]:text-left';
const td = 'px-2 py-1.5 text-right tabular-nums [&:nth-child(-n+3)]:text-left';
const MAX_FILAS = 300;

/** Dos tarjetas de unidades fabricadas fuera de plazo (objetivo 0) y el detalle. */
export default function ProduccionPlazoSection({ year, desde, hasta, periodoTxt }: { year: number; desde: number; hasta: number; periodoTxt: string }) {
  const [sel, setSel] = useState<FamiliaPlazo | null>(null);
  // La tarjeta del Tablero central abre con ?familia=... para dejar su detalle ya filtrado.
  useEffect(() => {
    const familia = new URLSearchParams(location.search).get('familia');
    if (familia === 'sillones' || familia === 'colchones') setSel(familia);
  }, []);
  const q = useApiQuery<{ ordenes: OrdenPlazo[] }>(['logistica-produccion-plazo', year, desde, hasta], `/api/logistica-produccion-plazo?year=${year}&desde=${desde}&hasta=${hasta}`, { guardado: true });
  const ordenes = q.data?.ordenes ?? [];
  const r = resumir(ordenes);
  const lineas = fueraDePlazo(ordenes).filter((l) => sel === null || l.familia === sel);

  return (
    <div id="plazo-produccion" className="mt-4 flex flex-col gap-3">
      <h3 className="text-base font-semibold text-slate-100">Cumplimiento de plazo de producción · {periodoTxt}</h3>
      <p className="text-xs text-slate-400">Unidades fabricadas en el período cuyos días desde el pedido hasta el fin de la orden de producción superan el máximo. Solo órdenes hechas para un pedido de venta. Objetivo: 0 unidades. Tocá una tarjeta para filtrar el detalle.</p>
      {q.isError && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}{q.data && ' Lo que se ve abajo es lo último guardado.'}</p>}
      {q.isFetching && q.data && <p className="text-xs text-slate-500">Actualizando con Odoo…</p>}
      {q.isLoading && !q.data && <div className="h-32 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}
      {q.data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FAMILIAS_PLAZO.map(([k, n]) => {
              const { fuera, total } = r[k];
              const color = total === 0 ? 'rgb(var(--slate-500))' : fuera > 0 ? 'rgb(var(--status-red))' : 'rgb(var(--status-green))';
              return (
                <button key={k} type="button" aria-pressed={sel === k} onClick={() => setSel(sel === k ? null : k)} className={`rounded-lg border bg-slate-900 p-5 text-left ${sel === k ? 'border-slate-300' : 'border-slate-800'}`}>
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400"><i className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{n} · más de {MAXIMO_DIAS[k]} días</p>
                  <p className="mt-2 text-3xl font-semibold" style={{ color }}>{total === 0 ? '—' : `${n0.format(fuera)} u.`}</p>
                  <p className="mt-1 text-xs text-slate-400">{total === 0 ? 'Sin dato' : `${fuera > 0 ? 'No cumple' : 'Cumple'} · de ${n0.format(total)} fabricadas para pedido`}</p>
                </button>
              );
            })}
          </div>
          <div className="max-h-[30rem] overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-5">
            <table className="w-full text-sm text-slate-200">
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <tr>{['Producto', 'Pedido', 'Orden de producción', 'Unid.', 'Fecha pedido', 'Cierre producción', 'Días'].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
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
                    <td className={`${td} font-semibold`}>{l.dias}</td>
                  </tr>
                ))}
                {lineas.length === 0 && <tr><td className="px-2 py-2 text-slate-400" colSpan={7}>Ninguna unidad del período superó el máximo.</td></tr>}
              </tbody>
            </table>
            {lineas.length > MAX_FILAS && <p className="mt-2 text-xs text-slate-500">Se muestran las {MAX_FILAS} órdenes con más días, de {n0.format(lineas.length)}.</p>}
          </div>
        </>
      )}
    </div>
  );
}
