import { useState } from 'react';
import type { PropuestaKanbanData } from '@/lib/odoo/logistica-kanban-propuesta';
import { ETIQUETA_CLASE } from '@/lib/kanban-cobertura';
import type { EscenarioKanban } from '@/lib/kanban-propuesta';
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
const pct1 = (v: number | null) => (v == null ? '—' : `${n1.format(v)} %`);
const NOMBRE_ESCENARIO: Record<EscenarioKanban, string> = { propios: 'Solo propios', ampliado: 'Propios y exclusivos' };
const ORDEN_ACCION: Partial<Record<NonNullable<Fila['accion']>, number>> = { 'Evaluar alta': 0, 'Mantener (decisión)': 1, 'Alta sin cupo': 2, 'Revisar antes de alta': 3 };
const ordenAccion = (f: Fila) => (f.accion ? (ORDEN_ACCION[f.accion] ?? 4) : 5);
const recomendada = (f: Fila) => (f.propuesto || f.accion === 'Mantener (decisión)' ? 'Kanban' : 'No Kanban');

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
            <th className={th} title="Propio o exclusivo de cliente. La clasificación manual (kanban-exclusivos.json) manda sobre la inferida por concentración de pedidos.">Tipo</th>
            <th className={th} title="Cliente comercial que más pidió en 12 meses. Solo se muestra en los exclusivos.">Cliente / grupo</th>
            <th className={thR} title="Unidades pedidas en 90 días.">Demanda 90 d</th>
            <th className={thR} title="Demanda de 90 días ÷ 90.">Un/día</th>
            <th className={thR} title="Clientes comerciales distintos en 12 meses.">Clientes 12 m</th>
            <th className={thR} title="Días con al menos un pedido en los 90 días.">Días c/ dem.</th>
            <th className={thR} title="Semanas con al menos un pedido, de las 13 de la ventana: mide la regularidad.">Sem. c/ dem.</th>
            <th className={thR} title="Parte de las unidades de 12 meses que pidió el cliente principal.">Concentr.</th>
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
                <td className={`${td} min-w-[11rem]`}>{f.nombre}</td>
                <td className={td}>{f.categoria}</td>
                <td className={td}>{f.kanban ? 'Kanban' : 'No Kanban'}</td>
                {!completa && <td className={td}>{recomendada(f)}</td>}
                <td className={`${td} whitespace-nowrap`}>{ETIQUETA_CLASE[f.clase]}</td>
                <td className={td}>{f.clase === 'exclusivo-confirmado' || f.clase === 'posible-exclusivo' ? (f.clientePrincipal ?? '—') : '—'}</td>
                <td className={tdR}>{n0.format(f.demanda90)}</td>
                <td className={tdR}>{n2.format(f.mediaDiaria)}</td>
                <td className={tdR}>{n0.format(f.nClientes12m)}</td>
                <td className={tdR}>{n0.format(f.diasConDemanda)}</td>
                <td className={tdR}>{n0.format(f.semanasConDemanda)} / 13</td>
                <td className={tdR}>{f.concentracion == null ? '—' : `${n0.format(f.concentracion)} %`}</td>
                <td className={tdR} title={f.leadOrigen}>{n0.format(f.leadDias)}</td>
                <td className={tdR}>{f.niveles.conNivel ? n0.format(f.niveles.seguridad) : '—'}</td>
                <td className={tdR}>{f.niveles.conNivel ? n0.format(f.niveles.puntoPedido) : '—'}</td>
                <td className={tdR} title={baja ? 'Nivel vigente con el método propuesto. Una baja no tiene máximo recomendado.' : undefined}>{f.niveles.conNivel ? n0.format(f.niveles.maximo) : '—'}</td>
                <td className={tdR}>{n0.format(f.stock)}</td>
                <td className={tdR}>{n0.format(f.posicion)}</td>
                <td className={`${td} whitespace-nowrap font-semibold ${f.accion === 'Evaluar alta' ? 'text-emerald-400' : baja ? 'text-amber-400' : ''}`} title={f.motivo}>
                  {f.accion ?? ''}
                </td>
                {!completa && <td className={`${td} min-w-[20rem]`}>{f.motivo}</td>}
              </tr>
            );
          })}
          {filas.length === 0 && (
            <tr>
              <td colSpan={20} className="py-6 text-center text-slate-500">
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
  const [escenario, setEscenario] = useState<EscenarioKanban>('propios');
  const [exportando, setExportando] = useState(false);
  if (cargando) return <p className="text-sm text-slate-400">Calculando la propuesta de SKU Kanban…</p>;
  if (error) return <p className="text-sm text-red-300">No se pudo calcular la propuesta ({error}).</p>;
  if (!d) return null;
  const res = escenario === 'ampliado' ? d.ampliado : d;
  const r = res.resumen;
  const cambios = res.filas.filter((f) => f.accion && f.accion !== 'Mantener').sort((a, b) => ordenAccion(a) - ordenAccion(b) || b.demanda90 - a.demanda90);
  const propuestos = res.filas.filter((f) => f.propuesto);
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200">Sugerencias dinámicas · altas y bajas</h3>
          <p className="mt-1 text-xs text-slate-500">
            {escenario === 'propios' ? 'Solo productos propios.' : 'Productos propios más exclusivos de cliente, confirmados o posibles, con demanda regular.'} La cantidad de SKU cambia con la demanda, no es fija. Solo propone: no modifica MTO, rutas ni fichas.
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
                await exportarPropuestaKanban(d, escenario);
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

      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {(['propios', 'ampliado'] as const).map((e) => (
          <button key={e} type="button" aria-pressed={escenario === e} onClick={() => setEscenario(e)} className={`rounded border px-3 py-1.5 font-medium ${escenario === e ? 'border-brand-500 bg-brand-500/20 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`} title={e === 'propios' ? 'Candidatos: productos propios con historial suficiente.' : `Suma exclusivos confirmados y posibles. Un exclusivo que hoy no es Kanban necesita pedidos en al menos ${d.parametros.semanasMinExclusivo} de 13 semanas para proponerse como alta (parámetro a validar).`}>
            {NOMBRE_ESCENARIO[e]}
          </button>
        ))}
      </div>

      <div className="mb-4 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-slate-400">
            <tr className="border-b border-slate-700">
              <th className={th}>Escenario</th>
              <th className={thR}>SKU</th>
              <th className={thR} title="Demanda de 90 días de los SKU del escenario ÷ toda la demanda de Colchones (incluye bases y exclusivos). Mismo denominador en las tres filas: es la que se compara.">Cobertura total</th>
              <th className={thR} title="Demanda cubierta ÷ demanda de los productos elegibles de ESE escenario. El denominador cambia, así que no se compara entre filas.">Cobertura elegible (no comparable)</th>
              <th className={thR} title="Suma de los máximos contra el cupo de 1.800 plazas.">Máximos / cupo</th>
              <th className={th}>Estado</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-800/60 text-slate-300">
              <td className={td}>Kanban actual</td>
              <td className={tdR}>{n0.format(d.actual.nSku)}</td>
              <td className={tdR}>{pct1(d.actual.coberturaTotalPct)} <span className="text-slate-500">({n0.format(d.actual.demandaCubierta)} / {n0.format(d.actual.demandaTotal)})</span></td>
              <td className={tdR} title="Está en la tarjeta «Cobertura elegible» de la sección de cobertura.">—</td>
              <td className={tdR}>{n0.format(d.actual.sumaMaximos)} / {n0.format(d.parametros.cupo)}</td>
              <td className={td}>Hoy</td>
            </tr>
            {(['propios', 'ampliado'] as const).map((e) => {
              const x = (e === 'ampliado' ? d.ampliado : d).resumen;
              return (
                <tr key={e} className={`border-b border-slate-800/60 ${escenario === e ? 'bg-slate-800/40 text-slate-100' : 'text-slate-300'}`}>
                  <td className={td}>{NOMBRE_ESCENARIO[e]}</td>
                  <td className={tdR}>{n0.format(x.nPropuestos)}</td>
                  <td className={tdR}>{pct1(x.coberturaTotalPct)} <span className="text-slate-500">({n0.format(x.demandaCubierta)} / {n0.format(x.demandaTotal)})</span></td>
                  <td className={tdR}>{pct1(x.coberturaElegiblePct)} <span className="text-slate-500">(sobre {n0.format(x.demandaElegible)})</span></td>
                  <td className={tdR}>{n0.format(x.sumaMaximos)} / {n0.format(x.cupo)}</td>
                  <td className={td}>
                    {x.alcanzaObjetivo ? `Alcanza el ${n0.format(x.objetivoCoberturaPct)} % elegible` : `No llega al ${n0.format(x.objetivoCoberturaPct)} % elegible${x.brechaPlazas > 0 ? `: faltan ${n0.format(x.brechaPlazas)} plazas` : ''}`}
                    {x.mantenidosAparte > 0 && ` · más ${n0.format(x.mantenidosAparte)} SKU que se mantiene por decisión (${n0.format(x.maximosAparte)} plazas)`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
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
        <Tarjeta label="Bajas a evaluar" valor={n0.format(r.bajas)} sub={escenario === 'propios' ? 'Incluye exclusivos a revisar' : 'Por demanda o cupo, no por ser exclusivo'} hint="Productos que hoy son Kanban y no entran en la selección (sin demanda, historial insuficiente, fuera del objetivo de cobertura o, solo en el escenario de propios, exclusivos de cliente). No se sugiere un máximo para una baja: se muestra su nivel vigente." />
        <Tarjeta
          label="Cobertura elegible"
          valor={r.coberturaElegiblePct == null ? 'Sin datos' : `${n1.format(r.coberturaElegiblePct)} %`}
          sub={r.alcanzaObjetivo ? `Objetivo ${n0.format(r.objetivoCoberturaPct)} % alcanzado` : `No llega al objetivo de ${n0.format(r.objetivoCoberturaPct)} %`}
          color={r.alcanzaObjetivo ? 'rgb(var(--status-green))' : 'rgb(var(--status-red))'}
          hint={`Demanda de 90 días de los SKU de la selección ÷ demanda de todos los productos elegibles de este escenario (${escenario === 'propios' ? 'propios con historial suficiente' : 'propios con historial suficiente y exclusivos regulares'}: ${n0.format(r.demandaElegible)} unidades). ${r.sinCupo > 0 ? `${n0.format(r.sinCupo)} candidato(s) no caben en el cupo y se listan como "Alta sin cupo".` : 'Todos los candidatos que hacen falta caben en el cupo.'}`}
        />
      </div>

      <Tabla filas={cambios} completa={false} />
      <p className="mt-2 text-xs text-slate-500">
        {r.sinCupo > 0 && `${n0.format(r.sinCupo)} productos no caben en el cupo (faltan ${n0.format(r.brechaPlazas)} plazas para el objetivo): las alternativas son validar un L más corto, bajar otro SKU de menor demanda o dejarlos en MTO. `}
        Se listan TODOS los cambios contra el Kanban actual, más los que hay que revisar. Niveles propuestos (percentil {n0.format(d.parametros.percentil)}) y L supuesto de piloto; esperan la aprobación de Planificación. Los parámetros están en kanban-parametros.json.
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
