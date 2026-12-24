import { useState } from 'react';
import type { PropuestaKanbanData } from '@/lib/odoo/logistica-kanban-propuesta';
import { exportarPropuestaKanban } from './kanban-export';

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

type Fila = PropuestaKanbanData['filas'][number];

function Tabla({ filas, completa }: { filas: Fila[]; completa: boolean }) {
  return (
    <div className="max-h-[32rem] overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-slate-900 text-slate-400">
          <tr className="border-b border-slate-700">
            <th className={th}>Producto</th>
            <th className={th}>Subcategoría</th>
            <th className={th}>Política actual</th>
            {!completa && <th className={th}>Recomendada</th>}
            <th className={thR} title="Unidades pedidas en 90 días.">Demanda 90 d</th>
            <th className={thR} title="Demanda de 90 días ÷ 90.">Un/día</th>
            <th className={thR} title="Clientes comerciales distintos en 12 meses.">Clientes 12 m</th>
            <th className={thR} title="L: días de reposición. Es un supuesto de piloto hasta que Planificación lo valide.">L (d)</th>
            <th className={thR}>Seguridad</th>
            <th className={thR}>P. de pedido</th>
            <th className={thR}>Máximo</th>
            <th className={thR}>Stock</th>
            <th className={thR} title="Stock + OP factible − pendiente de entrega.">Posición</th>
            <th className={th}>{completa ? 'Acción' : 'Recomendación'}</th>
            {!completa && <th className={th}>Motivo</th>}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => {
            const baja = f.accion === 'Evaluar baja' || f.accion === 'Revisar baja (exclusivo)';
            return (
              <tr key={f.id} className="border-b border-slate-800/60 text-slate-300">
                <td className={td}>{f.nombre}</td>
                <td className={td}>{f.categoria}</td>
                <td className={td}>{f.kanban ? 'Kanban' : 'No Kanban'}</td>
                {!completa && <td className={td}>{f.propuesto ? 'Kanban' : 'No Kanban'}</td>}
                <td className={tdR}>{n0.format(f.demanda90)}</td>
                <td className={tdR}>{n2.format(f.mediaDiaria)}</td>
                <td className={tdR}>{n0.format(f.nClientes12m)}</td>
                <td className={tdR} title={f.leadOrigen}>{n0.format(f.leadDias)}</td>
                <td className={tdR}>{f.niveles.conNivel ? n0.format(f.niveles.seguridad) : '—'}</td>
                <td className={tdR}>{f.niveles.conNivel ? n0.format(f.niveles.puntoPedido) : '—'}</td>
                <td className={tdR} title={baja ? 'Nivel vigente con el método propuesto. Una baja no tiene máximo recomendado.' : undefined}>{f.niveles.conNivel ? n0.format(f.niveles.maximo) : '—'}</td>
                <td className={tdR}>{n0.format(f.stock)}</td>
                <td className={tdR}>{n0.format(f.posicion)}</td>
                <td className={`${td} whitespace-nowrap font-semibold ${f.accion === 'Evaluar alta' ? 'text-emerald-400' : baja ? 'text-amber-400' : ''}`} title={f.motivo}>
                  {f.accion ?? ''}
                </td>
                {!completa && <td className={td}>{f.motivo}</td>}
              </tr>
            );
          })}
          {filas.length === 0 && (
            <tr>
              <td colSpan={15} className="py-6 text-center text-slate-500">
                Sin filas.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Propuesta dinámica de SKU Kanban: resumen, altas y bajas, listado completo del Kanban propuesto y exportación a Excel. Solo propone. */
export default function KanbanPropuestaSection({ d, cargando, error }: { d: PropuestaKanbanData | undefined; cargando: boolean; error: string | null }) {
  const [verTodos, setVerTodos] = useState(false);
  const [exportando, setExportando] = useState(false);
  if (cargando) return <p className="text-sm text-slate-400">Calculando la propuesta de SKU Kanban…</p>;
  if (error) return <p className="text-sm text-red-300">No se pudo calcular la propuesta ({error}).</p>;
  if (!d) return null;
  const r = d.resumen;
  const cambios = d.filas.filter((f) => f.accion && f.accion !== 'Mantener' && f.accion !== null).sort((a, b) => (a.accion === 'Evaluar alta' ? 0 : 1) - (b.accion === 'Evaluar alta' ? 0 : 1) || b.demanda90 - a.demanda90);
  const propuestos = d.filas.filter((f) => f.propuesto);
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200">Sugerencias dinámicas · altas y bajas</h3>
          <p className="mt-1 text-xs text-slate-500">
            Escenario de {n0.format(r.nPropuestos)} SKU propios · {r.coberturaElegiblePct == null ? '—' : n1.format(r.coberturaElegiblePct)} % de la demanda elegible · {r.coberturaTotalPct == null ? '—' : n1.format(r.coberturaTotalPct)} % de toda la demanda de Colchones. La cantidad cambia con la
            demanda, no es fija. Solo propone: no modifica MTO, rutas ni fichas.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button type="button" onClick={() => setVerTodos((v) => !v)} className="rounded border border-slate-700 px-3 py-1.5 text-sky-300 hover:border-slate-500">
            {verTodos ? 'Ocultar' : `Ver ${n0.format(r.nPropuestos)} SKU propuestos ›`}
          </button>
          <button
            type="button"
            disabled={exportando}
            onClick={async () => {
              setExportando(true);
              try {
                await exportarPropuestaKanban(d);
              } finally {
                setExportando(false);
              }
            }}
            className="rounded border border-slate-700 px-3 py-1.5 text-slate-200 hover:border-slate-500 disabled:opacity-50"
          >
            {exportando ? 'Generando…' : 'Exportar a Excel'}
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tarjeta
          label="Suma de máximos propuestos"
          valor={`${n0.format(r.sumaMaximos)} / ${n0.format(r.cupo)}`}
          sub={`${r.usoCupoPct == null ? '—' : n1.format(r.usoCupoPct)} % del cupo · ${n0.format(r.plazasLibres)} plazas libres`}
          color={r.plazasLibres >= 0 ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))'}
          hint="Suma de los máximos propuestos de los SKU de la selección contra el cupo Kanban (bases incluidas). No es obligatorio ocupar todas las plazas ni es una orden de llenar el cupo. Es el escenario candidato: se muestra aparte de los máximos vigentes."
        />
        <Tarjeta label="Altas a evaluar" valor={n0.format(r.altas)} sub={`${n0.format(r.mantienen)} se mantienen`} hint="Productos que hoy no son Kanban y entrarían en la selección por demanda, dentro del cupo. Es una recomendación: el alta la hace Planificación y el MTO se actualiza a mano." />
        <Tarjeta label="Bajas a evaluar" valor={n0.format(r.bajas)} sub="Incluye exclusivos a revisar" hint="Productos que hoy son Kanban y no entran en la selección (sin demanda, historial insuficiente, fuera del objetivo de cobertura o exclusivos de cliente). No se sugiere un máximo para una baja: se muestra su nivel vigente." />
        <Tarjeta
          label="Cobertura elegible"
          valor={r.coberturaElegiblePct == null ? 'Sin datos' : `${n1.format(r.coberturaElegiblePct)} %`}
          sub={r.alcanzaObjetivo ? `Objetivo ${n0.format(r.objetivoCoberturaPct)} % alcanzado` : `No llega al objetivo de ${n0.format(r.objetivoCoberturaPct)} %`}
          color={r.alcanzaObjetivo ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))'}
          hint={`Demanda de 90 días de los SKU de la selección ÷ demanda de todos los productos elegibles (propios con historial suficiente). ${r.sinCupo > 0 ? `${n0.format(r.sinCupo)} candidato(s) no caben en el cupo y se listan como "Alta sin cupo".` : 'Todos los candidatos que hacen falta caben en el cupo.'}`}
        />
      </div>

      <Tabla filas={cambios} completa={false} />
      <p className="mt-2 text-xs text-slate-500">
        Se listan TODOS los cambios contra el Kanban actual. Niveles propuestos (percentil {n0.format(d.parametros.percentil)}) y L supuesto de piloto; esperan la aprobación de Planificación. Los parámetros están en kanban-parametros.json.
      </p>

      {verTodos && (
        <div className="mt-4">
          <h4 className="mb-2 text-sm font-medium text-slate-200">Kanban propuesto · {n0.format(propuestos.length)} SKU · suma de máximos {n0.format(r.sumaMaximos)} de {n0.format(r.cupo)}</h4>
          <Tabla filas={propuestos} completa />
        </div>
      )}
    </section>
  );
}
