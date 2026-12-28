import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { idxsForPeriodo } from '@/components/gerencia/PeriodPicker';
import { cumpleMeta, dentroDeMeta, estadisticas, ETIQUETA_MOTIVO, META_GENERAL_DIAS, META_KANBAN_DIAS, META_NO_KANBAN_DIAS, metaDias, percentilDeHistograma, TRAMOS_DIAS, UMBRAL_EXTREMA_DIAS, type MotivoNoCalculable } from '@/lib/demora-logistica';
import { agruparPor, claveGranularidad, filtrar, FILTROS_VACIOS, resumirRegistros, type FamiliaLog05, type FiltrosLog05, type Granularidad, type ProductoVista, type RegistroVista } from '@/lib/demora-logistica-vista';

interface MesResp {
  mes: string;
  futuro: boolean;
  registros: RegistroVista[];
  otrosDepositos: number;
}
interface Resp {
  year: number;
  desde: number;
  hasta: number;
  meses: MesResp[];
  catalogo: { productos: ProductoVista[]; zonas: { id: number; nombre: string }[] };
  saldoInicialNegativo: number;
}
interface Linea {
  movimiento: number;
  producto: number;
  remito: string;
  pedido: string;
  linea: string;
  cliente: string;
  zona: string;
  despacho: string;
  cantidad: number;
  demanda: string | null;
  ingreso: string | null;
  inicio: string | null;
  fuente: 'demanda' | 'disponibilidad' | null;
  dias: number | null;
  motivo?: MotivoNoCalculable;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const FAMILIAS: [FamiliaLog05, string][] = [
  ['colchones', 'Colchones (incluye bases)'],
  ['sillones', 'Sillones'],
  ['reventa', 'Reventa'],
];
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const dias2 = (v: number | null) => (v === null ? 'Sin datos calculables' : `${n2.format(v)} días`);
const pct1 = (v: number | null) => (v === null ? '—' : `${n1.format(v)} %`);
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const pctTramo = (v: number) => (v > 0 && v < 0.1 ? `${n2.format(v)} %` : `${n1.format(v)} %`);
const exacto = (v: number | null, u: string) => (v === null ? 'Sin datos calculables' : `${v.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ${u}`);
const colorMeta = (promedio: number | null, meta: number) => {
  const e = cumpleMeta(promedio, meta);
  return e === 'cumple' ? 'rgb(var(--status-green))' : e === 'no-cumple' ? 'rgb(var(--status-red))' : 'rgb(var(--slate-600))';
};

const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';
const chip = (activo: boolean) => `rounded border px-2 py-1 ${activo ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`;
const tarjeta = 'rounded-lg border border-slate-800 bg-slate-900 p-5';

function Kpi({ label, children, sub, hint, color, entero }: { label: string; children: ReactNode; sub?: ReactNode; hint: string; color?: string; entero: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="cursor-pointer select-none rounded-lg border border-slate-800 bg-slate-900 p-4" title={`${hint}\n\nClick para ver el número entero sin redondear.`} onClick={() => setAbierto((v) => !v)}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-2 font-semibold text-slate-100 ${abierto ? 'text-xl' : 'text-3xl'}`} style={color ? { color } : undefined}>
        {abierto ? entero : children}
      </p>
      {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

type OrdenProd = 'nombre' | 'despachadas' | 'calculables' | 'cobertura' | 'promedio' | 'desvio' | 'minimo' | 'maximo' | 'dentro';

interface Props {
  year: number;
  periodo: string;
  nMeses: number;
}

export default function DemoraDespachoSection({ year, periodo, nMeses }: Props) {
  const t = useChartTheme();
  const idxs = idxsForPeriodo(periodo, nMeses);
  const desde = idxs.length ? Math.min(...idxs) : 0;
  const hasta = idxs.length ? Math.max(...idxs) : 0;
  const q = useApiQuery<Resp>(['logistica-demora-despacho', year, desde, hasta], `/api/logistica-demora-despacho?year=${year}&desde=${desde}&hasta=${hasta}`);
  const [f, setF] = useState<FiltrosLog05>(FILTROS_VACIOS);
  const [gran, setGran] = useState<Granularidad>('mes');
  const [orden, setOrden] = useState<{ k: OrdenProd; desc: boolean }>({ k: 'promedio', desc: true });
  const [abiertas, setAbiertas] = useState<string[]>([]);
  const [exportando, setExportando] = useState(false);

  const meses = q.data?.meses ?? [];
  const productos = new Map((q.data?.catalogo.productos ?? []).map((p) => [p.id, p]));
  const zonas = q.data?.catalogo.zonas ?? [];
  const nombreZona = (id: number) => (id === 0 ? 'Sin región' : zonas.find((z) => z.id === id)?.nombre ?? `Región ${id}`);
  const delPeriodo = meses.filter((_, i) => i >= desde && i <= hasta);
  const regsPeriodo = delPeriodo.flatMap((m) => m.registros);
  const regsFiltrados = filtrar(regsPeriodo, productos, f);
  const { grupo, hist } = resumirRegistros(regsFiltrados);
  const e = estadisticas(grupo);
  const meta = metaDias(f.politica);
  const periodoTxt = delPeriodo.length === 1 ? etiquetaMes(delPeriodo[0]!.mes) : delPeriodo.length > 1 ? `${etiquetaMes(delPeriodo[0]!.mes)} a ${etiquetaMes(delPeriodo[delPeriodo.length - 1]!.mes)}` : '';
  const hayFiltro = f.politica !== 'todos' || f.familia !== 'todas' || f.zona !== -1 || f.producto !== 0;

  // Tarjetas Kanban / No Kanban: respetan categoría, zona y producto, pero no la política (se muestran las dos aunque se filtre una).
  const sinPolitica = { ...f, politica: 'todos' as const };
  const base = filtrar(regsPeriodo, productos, sinPolitica);
  const porPolitica = (k: boolean) => resumirRegistros(base.filter((r) => productos.get(r.p)?.kanban === k));
  const kan = porPolitica(true);
  const nok = porPolitica(false);
  const ek = estadisticas(kan.grupo);
  const en = estadisticas(nok.grupo);
  const fueraK = f.politica === 'no-kanban';
  const fueraN = f.politica === 'kanban';

  // Evolutivo.
  const regsEvo = gran === 'mes' ? filtrar(meses.flatMap((m) => m.registros), productos, f) : filtrar(regsPeriodo, productos, f);
  const serie = [...agruparPor(regsEvo, (r) => claveGranularidad(r.f, gran))]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, rs]) => {
      const r = resumirRegistros(rs);
      const s = estadisticas(r.grupo);
      return { clave: k, nombre: gran === 'mes' ? etiquetaMes(k) : gran === 'semana' ? `sem ${fechaCorta(k)}` : fechaCorta(k), valor: s.promedio === null ? null : Math.round(s.promedio * 100) / 100, ...s };
    });

  // Filas por familia y política (con subcategorías).
  const filasCategoria = FAMILIAS.flatMap(([fam, nombre]) =>
    ([true, false] as const).flatMap((kan2) => {
      const regs = filtrar(regsPeriodo, productos, { ...f, politica: 'todos', familia: fam }).filter((r) => productos.get(r.p)?.kanban === kan2);
      if (!regs.length) return [];
      const subs = [...agruparPor(regs, (r) => productos.get(r.p)!.categoria)].sort((a, b) => a[0].localeCompare(b[0], 'es'));
      return [{ id: `${fam}-${kan2}`, nombre, kanban: kan2, regs, subs }];
    })
  );
  const filaDist = (nombre: string, regs: RegistroVista[], metaFila: number) => {
    const r = resumirRegistros(regs);
    const s = estadisticas(r.grupo);
    return { nombre, s, hist: r.hist, metaFila };
  };
  const base2 = filtrar(regsPeriodo, productos, { ...f, politica: 'todos', familia: 'todas' });
  const filasDist = [
    filaDist('General', base2, META_GENERAL_DIAS),
    filaDist('Kanban', base2.filter((r) => productos.get(r.p)?.kanban), META_KANBAN_DIAS),
    filaDist('No Kanban', base2.filter((r) => !productos.get(r.p)?.kanban), META_NO_KANBAN_DIAS),
    ...filasCategoria.map((c) => filaDist(`${c.nombre} · ${c.kanban ? 'Kanban' : 'No Kanban'}`, c.regs, c.kanban ? META_KANBAN_DIAS : META_NO_KANBAN_DIAS)),
  ];

  // Por zona (respeta política, categoría y producto; no la zona).
  const baseZona = filtrar(regsPeriodo, productos, { ...f, zona: -1 });
  const filasZona = [...agruparPor(baseZona, (r) => String(r.z))]
    .map(([z, rs]) => {
      const total = estadisticas(resumirRegistros(rs).grupo);
      return { id: Number(z), total, k: estadisticas(resumirRegistros(rs.filter((r) => productos.get(r.p)?.kanban)).grupo), n: estadisticas(resumirRegistros(rs.filter((r) => !productos.get(r.p)?.kanban)).grupo) };
    })
    .sort((a, b) => b.total.despachadas - a.total.despachadas);

  // Por producto.
  const filasProd = [...agruparPor(regsFiltrados, (r) => String(r.p))].map(([id, rs]) => {
    const r = resumirRegistros(rs);
    return { p: productos.get(Number(id))!, s: estadisticas(r.grupo), dentro: dentroDeMeta(r.hist, productos.get(Number(id))!.kanban ? META_KANBAN_DIAS : META_NO_KANBAN_DIAS) };
  });
  const claveProd = (x: (typeof filasProd)[number]): number | string => {
    switch (orden.k) {
      case 'nombre': return x.p.nombre;
      case 'despachadas': return x.s.despachadas;
      case 'calculables': return x.s.calculables;
      case 'cobertura': return x.s.cobertura ?? -1;
      case 'promedio': return x.s.promedio ?? -1;
      case 'desvio': return x.s.desvio ?? -1;
      case 'minimo': return x.s.minimo ?? -1;
      case 'maximo': return x.s.maximo ?? -1;
      default: return x.dentro ?? -1;
    }
  };
  const productosOrden = [...filasProd].sort((a, b) => {
    const x = claveProd(a);
    const y = claveProd(b);
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : Number(x) - Number(y);
    return orden.desc ? -c : c;
  });
  const ordenar = (k: OrdenProd, descPrimero = true) => setOrden((o) => (o.k === k ? { k, desc: !o.desc } : { k, desc: descPrimero }));
  const ord = (k: OrdenProd, descPrimero = true) => ({ onClick: () => ordenar(k, descPrimero), style: { cursor: 'pointer' } as const });
  const flecha = (k: OrdenProd) => (orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : '');

  const opcionesProducto = [...productos.values()].filter((p) => (f.politica === 'todos' || (f.politica === 'kanban') === p.kanban) && (f.familia === 'todas' || f.familia === p.familia) && regsPeriodo.some((r) => r.p === p.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const motivos = Object.entries(grupo.noCalculables) as [MotivoNoCalculable, number][];
  const otrosDep = delPeriodo.reduce((a, m) => a + m.otrosDepositos, 0);

  async function exportar() {
    setExportando(true);
    try {
      const r = await fetch(`/api/logistica-demora-despacho?year=${year}&desde=${desde}&hasta=${hasta}&auditoria=1`);
      const j = (await r.json()) as { data?: { productos: ProductoVista[]; lineas: Linea[] }; productos?: ProductoVista[]; lineas?: Linea[] };
      const d = j.data ?? { productos: j.productos ?? [], lineas: j.lineas ?? [] };
      const prods = new Map(d.productos.map((p) => [p.id, p]));
      const zonaSel = f.zona === -1 ? null : nombreZona(f.zona);
      const filas = d.lineas.filter((l) => {
        const p = prods.get(l.producto);
        return !!p && (f.politica === 'todos' || (f.politica === 'kanban') === p.kanban) && (f.familia === 'todas' || f.familia === p.familia) && (f.producto === 0 || f.producto === p.id) && (zonaSel === null || l.zona === zonaSel);
      });
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const cab = ['Movimiento (stock.move)', 'Producto', 'Categoría', 'Política', 'Remito', 'Pedido', 'Línea del pedido', 'Cliente', 'Región', 'Fecha de demanda (confirmación)', 'Fecha de ingreso apto', 'Fuente del inicio', 'Inicio', 'Fecha de despacho', 'Cantidad', 'Días', 'Motivo no calculable'];
      const csv = [cab.map(esc).join(';'), ...filas.map((l) => { const p = prods.get(l.producto)!; return [l.movimiento, p.nombre, p.categoria, p.kanban ? 'Kanban' : 'No Kanban', l.remito, l.pedido, l.linea, l.cliente, l.zona, l.demanda ?? '', l.ingreso ?? '', l.fuente ?? '', l.inicio ?? '', l.despacho, String(l.cantidad).replace('.', ','), l.dias ?? '', l.motivo ? ETIQUETA_MOTIVO[l.motivo] : ''].map(esc).join(';'); })].join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `LOG05-demora-logistica-${year}-${desde + 1}-${hasta + 1}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold text-slate-100">
          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300">LOG 05</span>Demora logística de despacho · {periodoTxt}
        </h3>
        <span className="rounded border border-yellow-700 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-yellow-400" title="Mientras las fuentes no estén conciliadas con Odoo y Martín no valide las metas, el indicador se muestra como piloto.">Piloto</span>
      </div>
      <p className="text-xs text-slate-400">
        Días corridos desde que la unidad tiene stock apto y demanda confirmada pendiente/liberada hasta su despacho efectivo. No mide la fabricación ni la espera de un pedido que todavía no se puede abastecer, ni el viaje al cliente. Unidades físicas de productos terminados de Colchones (incluye bases), Sillones y Reventa; el promedio se pondera por unidades, nunca por promedios de grupos. Metas provisorias: general {n1.format(META_GENERAL_DIAS)} días, Kanban {META_KANBAN_DIAS}, No Kanban {META_NO_KANBAN_DIAS}.
      </p>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        <LogisticaSyncButton />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs" title="Los filtros se aplican después de reconstruir stock y demanda por variante: filtrar una zona, política, categoría o producto no reasigna unidades. El período usa la fecha efectiva de despacho; el inicio puede ser de meses anteriores.">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Política</span>
        {([['todos', 'Todos'], ['kanban', 'Kanban'], ['no-kanban', 'No Kanban']] as const).map(([k, n]) => (
          <button key={k} type="button" onClick={() => setF({ ...f, politica: k, producto: 0 })} className={chip(f.politica === k)}>{n}</button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Categoría</span>
        <button type="button" onClick={() => setF({ ...f, familia: 'todas', producto: 0 })} className={chip(f.familia === 'todas')}>Todas</button>
        {FAMILIAS.map(([k, n]) => (
          <button key={k} type="button" onClick={() => setF({ ...f, familia: k, producto: 0 })} className={chip(f.familia === k)}>{n.replace(' (incluye bases)', '')}</button>
        ))}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Zona</span>
        <select value={f.zona} onChange={(ev) => setF({ ...f, zona: Number(ev.target.value) })} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" title="Región del remito (campo Región del picking en Odoo), no la zona del camión.">
          <option value={-1}>Todas</option>
          {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
        </select>
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Producto</span>
        <select value={f.producto} onChange={(ev) => setF({ ...f, producto: Number(ev.target.value) })} className="max-w-[16rem] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">
          <option value={0}>Todos</option>
          {opcionesProducto.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <button type="button" onClick={() => setF(FILTROS_VACIOS)} className="ml-2 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800">Restablecer</button>
      </div>

      {q.isError && !q.data && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !q.data && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {q.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Demora promedio ponderada" color={colorMeta(e.promedio, meta)} entero={exacto(e.promedio, 'días')} sub={`Objetivo ${n2.format(meta)} días${hayFiltro ? ' · con filtros' : ''}`}
              hint={'DE DÓNDE SALE: Σ(días × unidades) ÷ Σ unidades calculables. Por cada unidad despachada a cliente (stock.move hecho hacia Partners/Customers, sin devoluciones), días = fecha del despacho − inicio, con inicio = la mayor entre la fecha de confirmación del pedido (sale.order.date_order de la línea de venta del movimiento) y la fecha en que esa unidad estuvo disponible en el depósito (cola FIFO por variante de lo que entra y sale de WH). Misma fecha = 0. La meta es la de la política elegida: general 3,50, Kanban 3,00, No Kanban 4,00 (provisorias). Verde si cumple, rojo si la supera.'}>
              {dias2(e.promedio)}
            </Kpi>
            <Kpi label="Desviación estándar" entero={exacto(e.desvio, 'días')} sub="Población ponderada por unidades" hint="DE DÓNDE SALE: desvío estándar poblacional ponderado por unidades de las mismas demoras individuales del promedio (no de promedios de producto).">
              {dias2(e.desvio)}
            </Kpi>
            <Kpi label="Demora mínima y máxima" entero={e.minimo === null ? 'Sin datos calculables' : `mínima ${e.minimo} días · máxima ${e.maximo} días`} sub="Extremos verificables del período" hint="DE DÓNDE SALE: la menor y la mayor demora entre las unidades calculables del período con los filtros elegidos. Los extremos no se excluyen: si hay un caso raro se audita en la exportación.">
              {e.minimo === null ? '—' : `${n0.format(e.minimo)} a ${n0.format(e.maximo ?? 0)} días`}
            </Kpi>
            <Kpi label="Dentro del objetivo" color={colorMeta(e.promedio, meta)} entero={exacto(dentroDeMeta(hist, meta), '%')} sub={`% de unidades calculables ≤ ${n2.format(meta)} d`} hint={`DE DÓNDE SALE: Σ unidades con demora ≤ ${n2.format(meta)} días ÷ Σ unidades calculables, con la meta de la política elegida. No es la meta de 90% en plazo del bloque comercial de arriba.`}>
              {pct1(dentroDeMeta(hist, meta))}
            </Kpi>
            <Kpi label="Unidades despachadas" entero={`${e.despachadas.toLocaleString('es-AR')} unidades`} sub={`${n0.format(filasProd.length)} productos`} hint="DE DÓNDE SALE: unidades físicas de productos terminados elegibles (Colchones incluye bases, Sillones y Reventa) en remitos de salida a cliente con fecha de despacho en el período. Sin materias primas, PI / Block Espuma, scrap ni servicios. No son unidades equivalentes de sillones.">
              {n0.format(e.despachadas)}
            </Kpi>
            <Kpi label="Unidades calculables" entero={`${e.calculables.toLocaleString('es-AR')} unidades`} sub={motivos.length ? `${n0.format(e.noCalculables)} sin inicio: ${motivos.map(([m, c]) => `${n0.format(c)} ${m.replace(/-/g, ' ')}`).join(', ')}` : 'Todas con inicio identificable'} hint={`DE DÓNDE SALE: unidades con inicio identificable. Las que no: ${Object.values(ETIQUETA_MOTIVO).join(' · ')} No se completan con cero ni con supuestos ocultos.`}>
              {n0.format(e.calculables)}
            </Kpi>
            <Kpi label="Cobertura de cálculo" color={e.cobertura !== null && e.cobertura >= 95 ? 'rgb(var(--status-green))' : undefined} entero={exacto(e.cobertura, '%')} sub="Calculables ÷ despachadas elegibles" hint="DE DÓNDE SALE: unidades calculables ÷ unidades despachadas elegibles. No es precisión ni cumplimiento: mide cuánto del despacho se pudo reconstruir.">
              {pct1(e.cobertura)}
            </Kpi>
            <Kpi label="Validación" color="rgb(var(--status-yellow))" entero={`Piloto. Saldo inicial que la reconstrucción no cerró: ${n0.format(q.data.saldoInicialNegativo)} unidades. Despachos de otros depósitos fuera del indicador: ${n0.format(otrosDep)}.`} sub={`Conciliación con Odoo pendiente`}
              hint={'Piloto: el cálculo reconstruye stock y demanda con los movimientos de Odoo (no hay un inventario a fecha para contrastar). Saldo inicial = stock de hoy + salidas − entradas de la historia leída (desde el 1/1 del año anterior); si da negativo la reconstrucción no cierra para ese producto y se informa. Falta conciliar contra Inventario a fecha, la clasificación histórica y los bloqueos comerciales antes de dejar de ser piloto.'}>
              PILOTO
            </Kpi>
            <Kpi label="Kanban" color={fueraK ? undefined : colorMeta(ek.promedio, META_KANBAN_DIAS)} entero={fueraK ? 'Fuera de selección' : exacto(ek.promedio, 'días')} sub={fueraK ? 'Fuera de selección' : `${n0.format(ek.calculables)} calc. · σ ${ek.desvio === null ? '—' : n2.format(ek.desvio)} · meta ${META_KANBAN_DIAS} d`} hint="DE DÓNDE SALE: misma demora, solo colchones sin la ruta MTO en Odoo (hoy Kanban solo existe en la categoría Colchones, incluidas las bases). Respeta categoría, zona y producto elegidos; no la política.">
              {fueraK ? '—' : dias2(ek.promedio)}
            </Kpi>
            <Kpi label="No Kanban" color={fueraN ? undefined : colorMeta(en.promedio, META_NO_KANBAN_DIAS)} entero={fueraN ? 'Fuera de selección' : exacto(en.promedio, 'días')} sub={fueraN ? 'Fuera de selección' : `${n0.format(en.calculables)} calc. · σ ${en.desvio === null ? '—' : n2.format(en.desvio)} · meta ${META_NO_KANBAN_DIAS} d`} hint="DE DÓNDE SALE: misma demora, para colchones con MTO, Sillones y Reventa. Reventa inicia con demanda y stock apto, aunque no tenga orden de producción.">
              {fueraN ? '—' : dias2(en.promedio)}
            </Kpi>
            <Kpi label={`Demoras extremas (>${UMBRAL_EXTREMA_DIAS} d)`} entero={`${e.extremas.toLocaleString('es-AR')} unidades · ${e.calculables ? ((e.extremas / e.calculables) * 100).toLocaleString('es-AR', { maximumFractionDigits: 4 }) : 0} %`} sub={`${e.calculables ? n2.format((e.extremas / e.calculables) * 100) : '0,00'} % de las calculables · revisar causa, no excluir`} hint={`DE DÓNDE SALE: unidades calculables con más de ${UMBRAL_EXTREMA_DIAS} días (umbral de diagnóstico, no objetivo). Siguen dentro del promedio. No se asume que sean consignaciones ni remitos sin cierre: se auditan en la exportación (cliente, pedido, remito, inicio).`}>
              {n0.format(e.extremas)} {e.extremas === 1 ? 'unidad' : 'unidades'}
            </Kpi>
            <Kpi label="Dispersión P10–P90" entero={percentilDeHistograma(hist, 0.1) === null ? 'Sin datos calculables' : `P10 ${percentilDeHistograma(hist, 0.1)} d · P50 ${percentilDeHistograma(hist, 0.5)} d · P90 ${percentilDeHistograma(hist, 0.9)} d`} sub={`Mediana (P50): ${percentilDeHistograma(hist, 0.5) ?? '—'} d`} hint="DE DÓNDE SALE: percentiles ponderados por unidades de las demoras individuales (la menor demora cuyo acumulado de unidades alcanza el 10, 50 o 90 % del total). No se calculan sobre promedios por producto.">
              {percentilDeHistograma(hist, 0.1) === null ? '—' : `${n0.format(percentilDeHistograma(hist, 0.1) ?? 0)} a ${n0.format(percentilDeHistograma(hist, 0.9) ?? 0)} días`}
            </Kpi>
          </div>

          <div className={tarjeta}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-100">Evolución de la demora logística · {gran === 'mes' ? year : periodoTxt}</h4>
              <div className="flex items-center gap-1 text-xs">
                {([['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']] as const).map(([k, n]) => (
                  <button key={k} type="button" onClick={() => setGran(k)} className={chip(gran === k)}>{n}</button>
                ))}
              </div>
            </div>
            <p className="mb-3 text-xs text-slate-400">Media ponderada de las unidades despachadas en cada {gran === 'dia' ? 'día' : gran === 'semana' ? 'semana (lunes a domingo)' : 'mes'}, por fecha de despacho, con los filtros de arriba. Nunca promedia promedios. Verde si cumple la meta ({n2.format(meta)} d), rojo si la supera. Día y semana muestran el período elegido arriba. Pasá el mouse por una barra para ver desvío y unidades.</p>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={t.grid} />
                  <XAxis dataKey="nombre" stroke={t.axis} fontSize={11} interval="preserveStartEnd" />
                  <YAxis stroke={t.axis} fontSize={12} width={40} />
                  <Tooltip
                    contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                    labelStyle={{ color: t.tooltipText }}
                    formatter={(v, _n, item) => {
                      const p = item.payload as (typeof serie)[number];
                      return [`${dias2(Number(v))} · desvío ${p.desvio === null ? '—' : n2.format(p.desvio)} · ${n0.format(p.calculables)} unidades`, 'Demora promedio'];
                    }}
                  />
                  <ReferenceLine y={meta} stroke={t.warn} strokeDasharray="4 4" label={{ value: `Objetivo ${n2.format(meta)} d`, fill: t.warn, fontSize: 11, position: 'insideTopRight' }} />
                  <Bar dataKey="valor" isAnimationActive={false}>
                    {serie.map((p) => <Cell key={p.clave} fill={colorMeta(p.promedio, meta)} />)}
                    {gran === 'mes' && <LabelList dataKey="valor" position="top" fontSize={11} fill={t.axisSecondary} formatter={(v: unknown) => (v == null ? '' : n2.format(Number(v)))} />}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">Por categoría y política · {periodoTxt}</h4>
            <p className="mb-3 text-xs text-slate-400">Unidades físicas calculables, media, desvío y % dentro de la meta de cada política. Tocá una fila para ver sus subcategorías. No hay combinaciones vacías inventadas.</p>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th}>Categoría</th>
                    <th className={th}>Política</th>
                    <th className={thR} title="Unidades despachadas elegibles.">Despachadas</th>
                    <th className={thR} title="Unidades con inicio identificable.">Calculables</th>
                    <th className={thR} title="Media ponderada por unidades, en días.">Media (d)</th>
                    <th className={thR} title="Desvío estándar poblacional ponderado.">Desvío (d)</th>
                    <th className={thR} title="% de unidades calculables con demora ≤ la meta de la política (Kanban 3 d, No Kanban 4 d).">En objetivo</th>
                  </tr>
                </thead>
                <tbody>
                  {filasCategoria.map((c) => {
                    const mt = c.kanban ? META_KANBAN_DIAS : META_NO_KANBAN_DIAS;
                    const fila = (nombre: string, regs: RegistroVista[], sub: boolean, key: string, onClick?: () => void) => {
                      const r = resumirRegistros(regs);
                      const s = estadisticas(r.grupo);
                      return (
                        <tr key={key} className={`border-t border-slate-800 text-slate-200 ${onClick ? 'cursor-pointer hover:bg-slate-800/50' : ''}`} onClick={onClick}>
                          <td className={`${td} ${sub ? 'pl-6 text-slate-400' : 'font-medium'}`}>{sub ? '' : onClick ? `${abiertas.includes(c.id) ? '▾' : '▸'} ` : ''}{nombre}</td>
                          <td className={td}>{c.kanban ? 'Kanban' : 'No Kanban'}</td>
                          <td className={tdR}>{n0.format(s.despachadas)}</td>
                          <td className={tdR}>{n0.format(s.calculables)}</td>
                          <td className={`${tdR} font-semibold`} style={{ color: colorMeta(s.promedio, mt) }}>{s.promedio === null ? '—' : n2.format(s.promedio)}</td>
                          <td className={tdR}>{s.desvio === null ? '—' : n2.format(s.desvio)}</td>
                          <td className={tdR}>{pct1(dentroDeMeta(r.hist, mt))}</td>
                        </tr>
                      );
                    };
                    return [
                      fila(c.nombre, c.regs, false, c.id, () => setAbiertas((a) => (a.includes(c.id) ? a.filter((x) => x !== c.id) : [...a, c.id]))),
                      ...(abiertas.includes(c.id) ? c.subs.map(([sub, rs]) => fila(sub, rs, true, `${c.id}-${sub}`)) : []),
                    ];
                  })}
                  {filasCategoria.length === 0 && <tr><td className={`${td} text-slate-400`} colSpan={7}>Sin unidades despachadas para los filtros elegidos.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">Cómo se forma el promedio · demora logística · {periodoTxt}</h4>
            <p className="mb-3 text-xs text-slate-400">% de las unidades calculables de cada grupo en cada rango de días (rangos exclusivos, cada fila suma 100 %). P50 y P90 en días; máximo = la demora más lenta. Pasá el mouse por una celda para ver las unidades. Una unidad de 0 días entra en 0–3.</p>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th}>Grupo</th>
                    {TRAMOS_DIAS.map((tr) => <th key={tr.id} className={thR}>{tr.etiqueta}</th>)}
                    <th className={thR}>P50</th>
                    <th className={thR}>P90</th>
                    <th className={thR}>Máx.</th>
                  </tr>
                </thead>
                <tbody>
                  {filasDist.map((x) => (
                    <tr key={x.nombre} className="border-t border-slate-800 text-slate-200">
                      <td className={`${td} font-medium`}>{x.nombre}</td>
                      {x.s.distribucion.map((v, i) => (
                        <td key={i} className={tdR} title={`${n0.format(x.s.calculables * (v / 100))} de ${n0.format(x.s.calculables)} unidades calculables`}>{x.s.calculables ? pctTramo(v) : '—'}</td>
                      ))}
                      <td className={tdR}>{percentilDeHistograma(x.hist, 0.5) ?? '—'}</td>
                      <td className={tdR}>{percentilDeHistograma(x.hist, 0.9) ?? '—'}</td>
                      <td className={tdR}>{x.s.maximo ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">Demora por zona · {periodoTxt}</h4>
            <p className="mb-3 text-xs text-slate-400">Región verdadera del remito (no la zona del camión). Media ponderada de Kanban, No Kanban y total. Respeta política, categoría y producto. No implica causalidad por zona.</p>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th}>Zona</th>
                    <th className={thR}>Kanban (d)</th>
                    <th className={thR}>No Kanban (d)</th>
                    <th className={thR}>Total (d)</th>
                    <th className={thR}>Despachadas</th>
                    <th className={thR}>Calculables</th>
                  </tr>
                </thead>
                <tbody>
                  {filasZona.map((z) => (
                    <tr key={z.id} className="border-t border-slate-800 text-slate-200">
                      <td className={`${td} font-medium`}>{nombreZona(z.id)}</td>
                      <td className={tdR}>{z.k.promedio === null ? '—' : n2.format(z.k.promedio)}</td>
                      <td className={tdR}>{z.n.promedio === null ? '—' : n2.format(z.n.promedio)}</td>
                      <td className={`${tdR} font-semibold`} style={{ color: colorMeta(z.total.promedio, meta) }}>{z.total.promedio === null ? '—' : n2.format(z.total.promedio)}</td>
                      <td className={tdR}>{n0.format(z.total.despachadas)}</td>
                      <td className={tdR}>{n0.format(z.total.calculables)}</td>
                    </tr>
                  ))}
                  {filasZona.length === 0 && <tr><td className={`${td} text-slate-400`} colSpan={6}>Sin unidades despachadas para los filtros elegidos.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tarjeta}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-100">Por producto · {periodoTxt}</h4>
              <button type="button" onClick={exportar} disabled={exportando} className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50" title="Descarga todas las porciones de remito del período con los filtros elegidos: movimiento, producto, remito, pedido y línea, cliente, región, fecha de demanda, fecha de ingreso apto, fuente del inicio, despacho, cantidad, días y motivo de exclusión. No se limita a 300 renglones.">
                {exportando ? 'Preparando…' : 'Exportar todas las unidades (CSV)'}
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-400">Tocá un encabezado para ordenar. Todas las variantes elegibles con despachos en el período; la tabla es completa, no hay top N.</p>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th} {...ord('nombre', false)}>Producto{flecha('nombre')}</th>
                    <th className={th}>Categoría</th>
                    <th className={th} title="Kanban = colchón sin la ruta MTO en Odoo. Sillones y Reventa son No Kanban.">Política</th>
                    <th className={thR} {...ord('despachadas')}>Despachadas{flecha('despachadas')}</th>
                    <th className={thR} {...ord('calculables')}>Calculables{flecha('calculables')}</th>
                    <th className={thR} {...ord('cobertura')} title="Calculables ÷ despachadas.">Cobertura{flecha('cobertura')}</th>
                    <th className={thR} {...ord('promedio')}>Promedio{flecha('promedio')}</th>
                    <th className={thR} {...ord('desvio')}>Desv.{flecha('desvio')}</th>
                    <th className={thR} {...ord('minimo')}>Mín.{flecha('minimo')}</th>
                    <th className={thR} {...ord('maximo')}>Máx.{flecha('maximo')}</th>
                    <th className={thR} {...ord('dentro')} title="% de unidades calculables dentro de la meta de su política.">En meta{flecha('dentro')}</th>
                  </tr>
                </thead>
                <tbody>
                  {productosOrden.map((x) => (
                    <tr key={x.p.id} className="border-t border-slate-800 text-slate-200">
                      <td className={td}>{x.p.nombre}</td>
                      <td className={`${td} text-slate-400`}>{x.p.categoria}</td>
                      <td className={td}>{x.p.kanban ? 'Kanban' : 'No Kanban'}</td>
                      <td className={tdR}>{n0.format(x.s.despachadas)}</td>
                      <td className={tdR}>{n0.format(x.s.calculables)}</td>
                      <td className={tdR}>{pct1(x.s.cobertura)}</td>
                      <td className={`${tdR} font-semibold`} style={{ color: colorMeta(x.s.promedio, x.p.kanban ? META_KANBAN_DIAS : META_NO_KANBAN_DIAS) }}>{x.s.promedio === null ? '—' : n2.format(x.s.promedio)}</td>
                      <td className={tdR}>{x.s.desvio === null ? '—' : n2.format(x.s.desvio)}</td>
                      <td className={tdR}>{x.s.minimo === null ? '—' : n0.format(x.s.minimo)}</td>
                      <td className={tdR}>{x.s.maximo === null ? '—' : n0.format(x.s.maximo)}</td>
                      <td className={tdR}>{pct1(x.dentro)}</td>
                    </tr>
                  ))}
                  {productosOrden.length === 0 && <tr><td className={`${td} text-slate-400`} colSpan={11}>Ninguna unidad despachada del período cumple los filtros elegidos.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-500">Trazabilidad por porción de remito (pedido, remito, cantidad, inicio, fuente del inicio, despacho y días) en la exportación. Despachos desde otros depósitos (Full, Meli, etc.) fuera del indicador en el período: {n0.format(otrosDep)} unidades.</p>
          </div>
        </>
      )}
    </div>
  );
}
