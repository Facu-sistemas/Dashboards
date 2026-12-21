import { useMemo, useState, type ReactNode } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import Tip from '@/components/shared/Tip';
import { CLASE_INPUT, Kpi, Panel, Pildora, descargarCsv, fmtEntero } from '@/components/finanzas-test/ui';
import type { EstadoSillon, FilaSillon, SillonesResultado } from '@/lib/odoo/tiempos-nuevos-sillones';

const PASO = 300;
const SUPLEMENTO = 1.167;
const ETAPAS = ['PIP1', 'PIP2', 'PIC2', 'PIC1', 'TAP', 'ALL'];

const n3 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

type Fila = FilaSillon & { planillaHs: number; estado: EstadoSillon };

const TIP = {
  producto: 'Producto intermedio de Odoo (categoría PI) que usa la lista de materiales del sillón; debajo se aclara si se llama distinto, si hay varios o si lo comparten sillones con otro tiempo. Si en Odoo no existe, se muestra solo el sillón con el aviso: no es un producto real. El nombre del sillón sale de la columna A de Resumen_por_producto.',
  etapa: 'Columna de TOTAL_por_producto. TAP = «TAP TOTAL» (línea + costura). ALL no está sumado en el total de la planilla.',
  hoja: 'Fila de TOTAL_por_producto de donde salen los minutos. «Supuesta» = la planilla misma marca que esa equivalencia de nombres hay que revisarla.',
  odoo: 'Odoo: «Tiempo estimado (hs)» de la lista de materiales del producto intermedio (mrp.bom.estimated_time).',
  planilla: 'Planilla: minutos por unidad de TOTAL_por_producto, pasados a horas (÷ 60). La planilla los da sin el suplemento del 16,7 %; con la casilla se multiplican por 1,167.',
  estado: 'Coincide: diferencia de hasta 0,005 hs (18 s). Difiere: se marca en ámbar. Sin match: en Odoo no existe ese producto intermedio con lista de materiales.',
} as const;

function Th({ tip, children, derecha }: { tip: string; children: ReactNode; derecha?: boolean }) {
  return (
    <th className={`py-2 pr-4 font-medium ${derecha ? 'text-right' : ''}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
        {children}
      </Tip>
    </th>
  );
}

export default function SillonesVista() {
  const query = useApiQuery<SillonesResultado>(['tiempos-nuevos-sillones'], '/api/tiempos-nuevos-sillones');
  const data = query.data;
  const [busqueda, setBusqueda] = useState('');
  const [etapa, setEtapa] = useState('');
  const [filtro, setFiltro] = useState<'todos' | EstadoSillon | 'supuesta'>('todos');
  const [conSuplemento, setConSuplemento] = useState(false);
  const [limite, setLimite] = useState(PASO);

  const todas = useMemo<Fila[]>(
    () =>
      (data?.filas ?? []).map((f) => {
        const planillaHs = (f.planillaMin / 60) * (conSuplemento ? SUPLEMENTO : 1);
        const estado: EstadoSillon = f.odooHs === null ? 'sin-match' : Math.abs(f.odooHs - planillaHs) > data!.tolHs ? 'difiere' : 'ok';
        return { ...f, planillaHs, estado };
      }),
    [data, conSuplemento],
  );
  const filas = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    return todas.filter((f) => {
      if (etapa && f.etapa !== etapa) return false;
      if (filtro === 'supuesta' ? !f.supuesta : filtro !== 'todos' && f.estado !== filtro) return false;
      return !t || f.producto.toLowerCase().includes(t) || f.hoja.toLowerCase().includes(t);
    });
  }, [todas, busqueda, etapa, filtro]);

  const cuenta = (e: EstadoSillon) => todas.filter((f) => f.estado === e).length;
  const reiniciar = () => setLimite(PASO);

  if (query.error) return <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{(query.error as Error).message}</p>;
  if (!data) return <p className="text-sm text-slate-500">Leyendo Odoo y la planilla de sillones…</p>;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tip text="Sillones (nombres de Odoo) que la planilla trae en Resumen_por_producto, y cuántas filas de producto intermedio salen de ellos." className="block cursor-help">
          <Kpi label="Sillones en la planilla" value={fmtEntero(data.sillones)} hint={`${fmtEntero(todas.length)} intermedios con tiempo`} />
        </Tip>
        <Tip text="Intermedios cuyo tiempo en Odoo ya es el de la planilla." className="block cursor-help">
          <Kpi label="Coinciden" value={fmtEntero(cuenta('ok'))} tono="ok" />
        </Tip>
        <Tip text="Intermedios que existen en Odoo con otro tiempo: son los que tocaría el cambio masivo." className="block cursor-help">
          <Kpi label="Cambiarían" value={fmtEntero(cuenta('difiere'))} tono="warn" />
        </Tip>
        <Tip text="La planilla tiene tiempo pero en Odoo no existe ese producto intermedio con lista de materiales: no hay dónde cargarlo." className="block cursor-help">
          <Kpi label="Sin match" value={fmtEntero(cuenta('sin-match'))} tono="info" />
        </Tip>
      </div>

      <Panel
        titulo="Productos intermedios de sillón contra la planilla"
        acciones={
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); reiniciar(); }} placeholder="Buscar sillón…" className={`${CLASE_INPUT} w-60`} />
            <select className={CLASE_INPUT} value={etapa} onChange={(e) => { setEtapa(e.target.value); reiniciar(); }}>
              <option value="">Todas las etapas</option>
              {ETAPAS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
            <select className={CLASE_INPUT} value={filtro} onChange={(e) => { setFiltro(e.target.value as typeof filtro); reiniciar(); }}>
              <option value="todos">Todos</option>
              <option value="difiere">Difieren</option>
              <option value="sin-match">Sin match</option>
              <option value="ok">Coinciden</option>
              <option value="supuesta">Nombre supuesto</option>
            </select>
            <label className="flex items-center gap-1.5 text-sm text-slate-300">
              <input type="checkbox" checked={conSuplemento} onChange={(e) => setConSuplemento(e.target.checked)} />
              Sumar suplemento 16,7 %
            </label>
            <button
              type="button"
              className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              onClick={() =>
                descargarCsv(
                  'tiempos-nuevos-sillones.csv',
                  ['Producto intermedio', 'Etapa', 'Fila planilla', 'Nombre supuesto', 'Nota', 'Tiempo Odoo (hs)', 'Tiempo planilla (hs)', 'Planilla (min)', 'Estado', 'Falta dato de'],
                  filas.map((f) => [f.odooHs === null ? `${f.sillon} (sin ${f.etapa} en Odoo)` : f.producto, f.etapa, f.hoja, f.supuesta ? 'sí' : '', f.nota, f.odooHs, f.planillaHs, f.planillaHs * 60, f.estado, f.faltaDato]),
                )
              }
            >
              Descargar CSV
            </button>
          </div>
        }
      >
        <p className="mb-2 text-xs text-slate-500">{fmtEntero(filas.length)} intermedios. En ámbar, lo que cambiaría; debajo de cada tiempo, los minutos.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
                <Th tip={TIP.producto}>Producto intermedio</Th>
                <Th tip={TIP.etapa}>Etapa</Th>
                <Th tip={TIP.hoja}>Fila de la planilla</Th>
                <Th tip={TIP.odoo} derecha>Tiempo Odoo (hs)</Th>
                <Th tip={TIP.planilla} derecha>Tiempo planilla (hs)</Th>
                <Th tip={TIP.estado}>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {filas.slice(0, limite).map((f) => (
                <tr key={f.clave} className="border-b border-slate-800/60 align-top text-slate-300">
                  <td className="py-1.5 pr-4">
                    {f.odooHs === null ? (
                      <>
                        {f.sillon}
                        <div className="text-[11px] text-sky-300">en Odoo no existe un {f.etapa} con lista para este sillón</div>
                      </>
                    ) : (
                      f.producto
                    )}
                    {f.nota && <div className="max-w-md text-[11px] text-slate-500">{f.nota}</div>}
                  </td>
                  <td className="py-1.5 pr-4">{f.etapa}</td>
                  <td className="py-1.5 pr-4">
                    {f.hoja}
                    {f.supuesta && <div className="text-[11px] text-sky-300">nombre supuesto: revisar</div>}
                    {f.faltaDato && <div className="text-[11px] text-slate-500">falta dato de: {f.faltaDato}</div>}
                  </td>
                  <td className={`py-1.5 pr-4 text-right tabular-nums ${f.estado === 'difiere' ? 'text-amber-300' : ''}`}>
                    {f.odooHs === null ? '—' : n3.format(f.odooHs)}
                    {f.odooHs !== null && <div className="text-[11px] text-slate-500">{f.listasDistintas ? 'varias listas distintas' : `${n1.format(f.odooHs * 60)} min`}</div>}
                  </td>
                  <td className={`py-1.5 pr-4 text-right tabular-nums ${f.estado === 'difiere' ? 'text-amber-300' : ''}`}>
                    {n3.format(f.planillaHs)}
                    <div className="text-[11px] text-slate-500">{n1.format(f.planillaHs * 60)} min</div>
                  </td>
                  <td className="py-1.5">
                    {f.estado === 'ok' ? <Pildora tono="ok">Coincide</Pildora> : f.estado === 'difiere' ? <Pildora tono="warn">Difiere</Pildora> : <Pildora tono="info">Sin match</Pildora>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filas.length > limite && (
          <button type="button" className="mt-3 rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800" onClick={() => setLimite(limite + PASO)}>
            Mostrar {Math.min(PASO, filas.length - limite)} más
          </button>
        )}
      </Panel>
    </div>
  );
}
