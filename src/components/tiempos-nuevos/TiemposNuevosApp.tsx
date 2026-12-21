import { useMemo, useState, type ReactNode } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import Tip from '@/components/shared/Tip';
import SillonesVista from './SillonesVista';
import { CLASE_INPUT, Kpi, Panel, Pildora, descargarCsv, fmtEntero } from '@/components/finanzas-test/ui';
import type { EstadoFila, FilaTiempos, TiemposNuevosResultado } from '@/lib/odoo/tiempos-nuevos';

type Filtro = 'todos' | EstadoFila;
const PASO = 300;

const hs = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const ue = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtHs = (n: number | null) => (n === null ? '—' : hs.format(n));
const fmtUe = (n: number | null) => (n === null ? '—' : ue.format(n));
const fmtMin = (n: number | null) => (n === null ? '' : `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(n * 60)} min`);

const ORIGEN = {
  odooHs: 'Odoo: campo «Tiempo estimado (hs)» de la lista de materiales (mrp.bom.estimated_time) del producto. Si hay varias listas con tiempos distintos se muestra la primera y se avisa.',
  odooUe: 'Odoo: campo «*Equivalente Produccion» del producto (product.template.x_studio_equivalente_produccion).',
  planillaHs: 'Planilla de Mejora Continua, pestaña Nuevo_tiempos_capacidades: tiempo del grupo (columnas H, I, J) de la familia que le toca al producto. La planilla lo tiene en días (minutos ÷ 1440): acá se pasa a horas multiplicando por 24.',
  planillaUe: 'Planilla de Mejora Continua, pestaña Nuevo_tiempos_capacidades: «Unidad equivalente para productividad» del grupo (columnas K, L, M) de la familia que le toca al producto.',
  familia: 'Familia de producto de la planilla (columna G) que le asigna este tablero al producto con las reglas del pie de la planilla: modelos por familia (Zafiro, Esmeralda y Elios con manija y aireador; Gema es Soft Euro con manija y aireador; Magnum es EPS Euro; Comfy y Purity son Soft Euro; Harmony, Softy y Serenity son Soft Euro con remallado; Sense y Select llevan remallado), «Euro P» en el nombre = Euro, «No vol» = No vol, y el resto simple.',
  grupo: 'Grupo por ancho del nombre: hasta 120 cm Grupo 1; 130 a 150 cm Grupo 2; 160 cm o más Grupo 3. Excepción: en resorte bicónico, de 130 cm para arriba es Grupo 2 (confirmado por Mejora Continua).',
  estado: 'Coincide: tiempo y unidad equivalente iguales a la planilla (tolerancia 0,005). Difiere: alguno de los dos cambia, se marca en ámbar. Sin match: no se pudo asignar familia o grupo, o la planilla no tiene valor. Fuera de planilla: no es un colchón.',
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

function Celda({ dif, children, sub }: { dif: boolean; children: string; sub?: string }) {
  return (
    <td className={`py-1.5 pr-4 text-right tabular-nums ${dif ? 'text-amber-300' : 'text-slate-300'}`}>
      {children}
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </td>
  );
}

function EstadoPildora({ f }: { f: FilaTiempos }) {
  if (f.estado === 'ok') return <Pildora tono="ok">Coincide</Pildora>;
  if (f.estado === 'difiere') return <Pildora tono="warn">Difiere</Pildora>;
  if (f.estado === 'sin-match') return <Pildora tono="info">Sin match</Pildora>;
  return <Pildora tono="mute">Fuera de planilla</Pildora>;
}

function Inner() {
  const query = useApiQuery<TiemposNuevosResultado>(['tiempos-nuevos'], '/api/tiempos-nuevos');
  const data = query.data;
  const [busqueda, setBusqueda] = useState('');
  const [categoria, setCategoria] = useState('Colchones /');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [familia, setFamilia] = useState('');
  const [limite, setLimite] = useState(PASO);

  const filas = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    return (data?.filas ?? []).filter((f) => {
      if (filtro !== 'todos' && f.estado !== filtro) return false;
      if (categoria === 'Colchones /' ? !f.categoria.startsWith('Colchones /') : categoria && f.categoria !== categoria) return false;
      if (familia && f.familia !== familia) return false;
      return !t || f.codigo.toLowerCase().includes(t) || f.nombre.toLowerCase().includes(t);
    });
  }, [data, busqueda, categoria, filtro, familia]);

  const r = data?.resumen;
  const pctOk = r && r.colchones > 0 ? r.coinciden / r.colchones : null;
  const reiniciar = () => setLimite(PASO);

  return (
    <div className="flex flex-col gap-6">
      {query.error && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{(query.error as Error).message}</p>}

      {r ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Tip text="Colchones de Odoo (categorías Colchones / …) con lista de materiales activa. Los sillones y demás productos con lista se pueden ver cambiando el filtro de categoría, pero la planilla no los cubre." className="block cursor-help">
            <Kpi label="Colchones con lista" value={fmtEntero(r.colchones)} hint={`${fmtEntero(r.fuera)} productos más fuera de la planilla`} />
          </Tip>
          <Tip text="Colchones donde el tiempo y la unidad equivalente de Odoo ya son los de la planilla (tolerancia 0,005)." className="block cursor-help">
            <Kpi label="Coinciden" value={fmtEntero(r.coinciden)} tono="ok" hint={pctOk === null ? undefined : `${(pctOk * 100).toFixed(1).replace('.', ',')}% de los colchones`} />
          </Tip>
          <Tip text="Colchones emparejados con la planilla en los que cambiaría el tiempo o la unidad equivalente: son los que tocaría el cambio masivo." className="block cursor-help">
            <Kpi label="Cambiarían" value={fmtEntero(r.difieren)} tono={r.difieren > 0 ? 'warn' : undefined} hint={`tiempo: ${fmtEntero(r.difierenHs)} · unid. eq.: ${fmtEntero(r.difierenUe)}`} />
          </Tip>
          <Tip text="Colchones que no se pudieron emparejar con ninguna familia/grupo de la planilla, o cuya familia no tiene valor para ese grupo. Hay que revisarlos a mano o completar la planilla." className="block cursor-help">
            <Kpi label="Sin match" value={fmtEntero(r.sinMatch)} tono={r.sinMatch > 0 ? 'info' : undefined} hint="revisar la regla o la planilla" />
          </Tip>
          <Tip text="Familias de producto que la planilla trae en la pestaña Nuevo_tiempos_capacidades (columna G)." className="block cursor-help">
            <Kpi label="Familias en la planilla" value={fmtEntero(data?.familias.length ?? 0)} />
          </Tip>
        </div>
      ) : (
        !query.error && <p className="text-sm text-slate-500">Leyendo Odoo y la planilla…</p>
      )}

      <Panel
        titulo="Productos de Odoo contra la planilla"
        acciones={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                reiniciar();
              }}
              placeholder="Buscar código o nombre…"
              className={`${CLASE_INPUT} w-60`}
            />
            <select className={CLASE_INPUT} value={categoria} onChange={(e) => { setCategoria(e.target.value); reiniciar(); }}>
              <option value="Colchones /">Todos los colchones</option>
              <option value="">Todas las categorías</option>
              {(data?.categorias ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select className={CLASE_INPUT} value={familia} onChange={(e) => { setFamilia(e.target.value); reiniciar(); }}>
              <option value="">Todas las familias</option>
              {(data?.familias ?? []).map((f) => (
                <option key={f.nombre} value={f.nombre}>
                  {f.nombre}
                </option>
              ))}
            </select>
            <select className={CLASE_INPUT} value={filtro} onChange={(e) => { setFiltro(e.target.value as Filtro); reiniciar(); }}>
              <option value="todos">Todos</option>
              <option value="difiere">Difieren</option>
              <option value="sin-match">Sin match</option>
              <option value="ok">Coinciden</option>
              <option value="fuera">Fuera de planilla</option>
            </select>
            <button
              type="button"
              className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              onClick={() =>
                descargarCsv(
                  'tiempos-nuevos.csv',
                  ['Código', 'Producto', 'Categoría', 'Familia planilla', 'Grupo', 'Tiempo Odoo (hs)', 'Tiempo planilla (hs)', 'Unid. eq. Odoo', 'Unid. eq. planilla', 'Estado', 'Regla'],
                  filas.map((f) => [f.codigo, f.nombre, f.categoria, f.familia, f.grupo, f.odooHs, f.planillaHs, f.odooUe, f.planillaUe, f.estado, f.regla]),
                )
              }
            >
              Descargar CSV
            </button>
          </div>
        }
      >
        <p className="mb-2 text-xs text-slate-500">
          {fmtEntero(filas.length)} productos. En ámbar, lo que cambiaría; debajo de cada tiempo, los minutos.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-4 font-medium">Código</th>
                <th className="py-2 pr-4 font-medium">Producto</th>
                <Th tip={ORIGEN.familia}>Familia (planilla)</Th>
                <Th tip={ORIGEN.grupo}>Grupo</Th>
                <Th tip={ORIGEN.odooHs} derecha>Tiempo Odoo (hs)</Th>
                <Th tip={ORIGEN.planillaHs} derecha>Tiempo planilla (hs)</Th>
                <Th tip={ORIGEN.odooUe} derecha>Unid. eq. Odoo</Th>
                <Th tip={ORIGEN.planillaUe} derecha>Unid. eq. planilla</Th>
                <Th tip={ORIGEN.estado}>Estado</Th>
              </tr>
            </thead>
            <tbody>
              {filas.slice(0, limite).map((f) => (
                <tr key={f.id} className="border-b border-slate-800/60 align-top text-slate-300">
                  <td className="py-1.5 pr-4 font-mono text-xs text-slate-400">{f.codigo}</td>
                  <td className="py-1.5 pr-4">
                    {f.nombre}
                    <div className="text-[11px] text-slate-500">{f.categoria}</div>
                  </td>
                  <td className="py-1.5 pr-4">
                    <Tip text={f.regla} className="cursor-help border-b border-dotted border-slate-600">
                      {f.familia ?? '—'}
                    </Tip>
                  </td>
                  <td className="py-1.5 pr-4">{f.grupo ?? '—'}</td>
                  <Celda dif={f.difHs} sub={f.listasDistintas ? 'varias listas con tiempos distintos' : fmtMin(f.odooHs)}>
                    {fmtHs(f.odooHs)}
                  </Celda>
                  <Celda dif={f.difHs} sub={fmtMin(f.planillaHs)}>
                    {fmtHs(f.planillaHs)}
                  </Celda>
                  <Celda dif={f.difUe}>{fmtUe(f.odooUe)}</Celda>
                  <Celda dif={f.difUe}>{fmtUe(f.planillaUe)}</Celda>
                  <td className="py-1.5">
                    <EstadoPildora f={f} />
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

export default function TiemposNuevosApp() {
  const [vista, setVista] = useState<'colchones' | 'sillones'>('colchones');
  return (
    <QueryProvider>
      <div className="mb-4 flex gap-2">
        {(['colchones', 'sillones'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setVista(v)}
            className={`rounded border px-3 py-1.5 text-sm capitalize ${vista === v ? 'border-brand-500 bg-slate-800 text-slate-100' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`}
          >
            {v}
          </button>
        ))}
      </div>
      {vista === 'colchones' ? <Inner /> : <SillonesVista />}
    </QueryProvider>
  );
}
