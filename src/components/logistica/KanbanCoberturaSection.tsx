import { useMemo, useState } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { ETIQUETA_CLASE, MIN_UNIDADES_HISTORIAL, CONCENTRACION_EXCLUSIVO, accionExclusivo, cobertura, filasExclusivos, type ClaseExclusividad, type ProductoClasificado } from '@/lib/kanban-cobertura';

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';

function Tarjeta({ label, valor, sub, hint, color }: { label: string; valor: string; sub: string; hint: string; color?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={hint}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-slate-100" style={color ? { color } : undefined}>
        {valor}
      </p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}

const csvCelda = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

/** Cobertura de demanda a 90 días (total y elegible) y cuadro de exclusivos confirmados o probables. */
export default function KanbanCoberturaSection({ corte }: { corte: string }) {
  const q = useApiQuery<{ corte: string; productos: ProductoClasificado[]; ventanaDias: number }>(['logistica-kanban-cobertura', corte || 'hoy'], `/api/logistica-kanban-cobertura${corte ? `?corte=${corte}` : ''}`);
  const [clase, setClase] = useState<'todos' | ClaseExclusividad>('todos');
  const [texto, setTexto] = useState('');
  const productos = q.data?.productos ?? [];
  const cob = useMemo(() => cobertura(productos), [productos]);
  const filas = useMemo(() => filasExclusivos(productos).filter((p) => (clase === 'todos' || p.clase === clase) && (!texto || p.nombre.toLowerCase().includes(texto.toLowerCase()))), [productos, clase, texto]);
  const fecha = q.data ? q.data.corte.split('-').reverse().join('/') : '';

  const exportar = () => {
    const cab = ['Producto', 'Política actual', 'Clasificación', 'Origen', 'Cliente / grupo principal', 'Demanda 90 d', 'Flujo diario (un/día)', 'Clientes 12 m', 'Concentración %', 'Motivo', 'Acción'];
    const lineas = filas.map((p) => [p.nombre, p.kanban ? 'Kanban' : 'No Kanban', ETIQUETA_CLASE[p.clase], p.origen === 'manual' ? 'Manual' : 'Inferido', p.clientePrincipal ?? '', p.demanda90, Number(p.flujoDiario.toFixed(4)), p.nClientes12m, p.concentracion == null ? '' : Number(p.concentracion.toFixed(1)), p.motivo, accionExclusivo(p)]);
    const csv = [cab, ...lineas].map((l) => l.map(csvCelda).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `kanban-exclusivos-${q.data?.corte ?? 'hoy'}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-sm font-medium text-slate-200" title="Unidades pedidas en pedidos de venta confirmados de la macro Colchones (espuma, EPS, resortes y bases), por fecha de confirmación, en la ventana móvil de 90 días que incluye el corte. Es lo pedido, no lo despachado: un quiebre no oculta demanda.">
        Cobertura de demanda · últimos 90 días
      </h3>
      {q.isLoading && <p className="text-sm text-slate-400">Calculando la demanda de 90 días y el historial de clientes…</p>}
      {q.isError && <p className="text-sm text-red-300">No se pudo consultar Odoo ({(q.error as Error).message}).</p>}
      {q.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tarjeta
              label="Cobertura 90 d"
              valor={cob.pctTotal == null ? 'Sin datos' : `${n1.format(cob.pctTotal)} %`}
              sub={`${n0.format(cob.numTotal)} / ${n0.format(cob.denTotal)} pedidas`}
              color="rgb(var(--status-blue, 96 165 250))"
              hint={`Unidades pedidas de los SKU Kanban actuales ÷ unidades pedidas de TODOS los SKU de Colchones, incluidos los exclusivos, al ${fecha}. El denominador no cambia por qué productos sean Kanban. No afirma que se haya despachado desde stock.`}
            />
            <Tarjeta
              label="Cobertura elegible"
              valor={cob.pctElegible == null ? 'Sin datos' : `${n1.format(cob.pctElegible)} %`}
              sub="Excluye exclusivos y dudosos"
              color="rgb(var(--status-blue, 96 165 250))"
              hint={`Unidades pedidas de Kanban dentro del universo elegible (${n0.format(cob.numElegible)}) ÷ unidades pedidas de todos los elegibles (${n0.format(cob.denElegible)}). Elegible = producto propio con historial suficiente: quedan afuera los exclusivos confirmados, los posibles exclusivos y los pendientes de clasificar. Objetivo de referencia ~80 %. No confundir con la participación física (≥ 70 %).`}
            />
            <Tarjeta label="Demanda fuera del elegible" valor={cob.pctExcluidas == null ? '—' : `${n1.format(cob.pctExcluidas)} %`} sub={`${n0.format(cob.excluidas)} un. pedidas`} hint="Proporción de las unidades pedidas de Colchones que no entran en el universo elegible (exclusivos confirmados, posibles exclusivos y pendientes de clasificar)." />
            <Tarjeta label="SKU con demanda" valor={n0.format(productos.filter((p) => p.demanda90 > 0).length)} sub={`${n0.format(productos.filter((p) => p.demanda90 > 0 && p.kanban).length)} son Kanban hoy`} hint="Productos de Colchones con al menos un pedido confirmado en la ventana de 90 días." />
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-medium text-slate-200" title={`Historial de 12 meses móviles de pedidos confirmados por cliente comercial raíz (las sedes y razones sociales de un mismo cliente se consolidan). Posible exclusivo: un solo cliente, o uno que concentra el ${CONCENTRACION_EXCLUSIVO} % o más, con al menos ${MIN_UNIDADES_HISTORIAL} unidades en el año. La clasificación manual (archivo kanban-exclusivos.json) prevalece sobre la inferencia. Es solo una recomendación: no toca el MTO ni la ficha.`}>
                Exclusivos confirmados o probables · excluir de las altas
              </h4>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar producto" className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" />
                <select value={clase} onChange={(e) => setClase(e.target.value as typeof clase)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">
                  <option value="todos">Todos</option>
                  <option value="exclusivo-confirmado">Confirmados</option>
                  <option value="posible-exclusivo">Posibles</option>
                </select>
                <button type="button" onClick={exportar} className="rounded border border-slate-700 px-3 py-1 text-slate-200 hover:border-slate-500">
                  Exportar CSV
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-700 text-slate-400">
                    <th className={th}>Producto</th>
                    <th className={th}>Política</th>
                    <th className={th}>Cliente / grupo</th>
                    <th className={thR} title="Unidades pedidas en 90 días.">Demanda 90 d</th>
                    <th className={thR} title="Demanda de 90 días ÷ 90.">Un/día</th>
                    <th className={thR} title="Clientes comerciales distintos que pidieron en 12 meses.">Clientes 12 m</th>
                    <th className={thR} title="Parte de las unidades de 12 meses que pidió el cliente principal.">Concentración</th>
                    <th className={th}>Evidencia</th>
                    <th className={th}>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((p) => (
                    <tr key={p.id} className="border-b border-slate-800/60 text-slate-300">
                      <td className={td}>{p.nombre}</td>
                      <td className={td}>{p.kanban ? 'Kanban' : 'No Kanban'}</td>
                      <td className={td}>{p.clientePrincipal ?? '—'}</td>
                      <td className={tdR}>{n0.format(p.demanda90)}</td>
                      <td className={tdR}>{n2.format(p.flujoDiario)}</td>
                      <td className={tdR}>{n0.format(p.nClientes12m)}</td>
                      <td className={tdR}>{p.concentracion == null ? '—' : `${n0.format(p.concentracion)} %`}</td>
                      <td className={td} title={p.motivo}>
                        {ETIQUETA_CLASE[p.clase]} · {p.origen === 'manual' ? 'manual' : 'inferido'}
                      </td>
                      <td className={`${td} font-semibold ${p.clase === 'exclusivo-confirmado' && p.kanban ? 'text-amber-400' : ''}`}>{accionExclusivo(p)}</td>
                    </tr>
                  ))}
                  {filas.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-slate-500">
                        Ningún producto con ese filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Los meses con movimiento y la última entrega todavía no están. Los productos con menos de {MIN_UNIDADES_HISTORIAL} unidades en 12 meses quedan pendientes de clasificar y también salen del universo elegible. Piloto: los umbrales están a validar con Martín y Planificación.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
