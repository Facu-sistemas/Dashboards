import { useState, type ReactNode } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import { clasificarProducto, coberturaDe, MIN_DIAS_OBSERVADOS, participacion, reventaHasta90, sumarClasificaciones, totalValorizado, TRAMOS_ESPERA, type CalidadCobertura, type ClasificacionProducto, type ProductoCorte, type TramoEspera, type UV } from '@/lib/composicion-stock';

type Familia = 'colchones' | 'sillones' | 'reventa';
interface ProductoApi extends Omit<ProductoCorte, 'maximo'> {
  maximoVigente: number | null;
  costoOrigen: 'capas de valoración' | 'sin costo confiable';
}
interface Resp {
  corte: string;
  hoy: boolean;
  generado: string;
  productos: ProductoApi[];
  unidadesTotales: number;
  sinReconstruccion: number;
}

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pesos = (v: number) => `$${v.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
const pesosM = (v: number) => `$${n1.format(v / 1_000_000)} M`;
const pct = (v: number | null) => (v === null ? '—' : `${n1.format(v)} %`);
const fechaLarga = (iso: string) => iso.split('-').reverse().join('/');
const FAMILIAS: [Familia, string][] = [
  ['colchones', 'Colchones'],
  ['sillones', 'Sillones'],
  ['reventa', 'Reventa'],
];
const COLOR_ESPERA: Record<TramoEspera, string> = { verde: 'rgb(var(--status-green))', amarillo: 'rgb(var(--status-yellow))', rojo: 'rgb(var(--status-red))' };
const AMARILLO = 'rgb(var(--status-yellow))';
const AZUL = 'rgb(var(--brand-400, 96 165 250))';

const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';
const chip = (activo: boolean) => `rounded border px-2 py-1 ${activo ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`;
const tarjeta = 'rounded-lg border border-slate-800 bg-slate-900 p-5';

/** Marco de la tarjeta elegida: contorno y no borde, porque los temas pisan el color del borde. */
const marco = (activa: boolean) => (activa ? { outline: '2px solid rgb(var(--brand-500))', outlineOffset: '-1px' } : undefined);

/** Grupo o tramo elegido en las tarjetas: filtra el detalle de abajo. */
type Seleccion = 'todo' | 'kanban' | 'con' | 'reventa' | 'sin' | 'saludable' | 'alerta' | 'excedente' | 'revisar' | 'sin-costo' | TramoEspera;
const NOMBRE_SEL: Record<Seleccion, string> = {
  todo: 'Todo el stock',
  kanban: 'Kanban',
  con: 'No Kanban con pedido',
  reventa: 'Reventa con cobertura hasta 90 días',
  sin: 'No Kanban sin pedido',
  saludable: 'Reventa · 0–60 días',
  alerta: 'Reventa · 61–90 días',
  excedente: 'Reventa · más de 90 días',
  revisar: 'Reventa · historia insuficiente',
  'sin-costo': 'Sin costo confiable',
  verde: 'Con pedido · espera 0–4 días',
  amarillo: 'Con pedido · espera 5–10 días',
  rojo: 'Con pedido · espera más de 10 días',
};
function porcion(c: ClasificacionProducto, sel: Seleccion): UV {
  switch (sel) {
    case 'kanban': return c.kanban;
    case 'con': return c.conPedido;
    case 'reventa': return reventaHasta90(c);
    case 'sin': return c.sinPedido;
    case 'saludable': return c.reventaSaludable;
    case 'alerta': return c.reventaAlerta;
    case 'excedente': return c.reventaExcedente;
    case 'revisar': return c.reventaRevisar;
    case 'sin-costo': return { u: c.sinValorar, v: 0 };
    case 'verde': case 'amarillo': case 'rojo': return c.espera[sel];
    default: return totalValorizado(c);
  }
}
const CALIDAD: Record<CalidadCobertura, { texto: string; ayuda: string }> = {
  suficiente: { texto: 'Historia completa', ayuda: 'La variante estuvo disponible los 90 días de la ventana.' },
  parcial: { texto: 'Historia parcial', ayuda: `Entre ${MIN_DIAS_OBSERVADOS} y 89 días desde el primer ingreso: el ritmo se calcula sobre esos días.` },
  preliminar: { texto: 'Preliminar · revisar', ayuda: `Menos de ${MIN_DIAS_OBSERVADOS} días desde el primer ingreso. Los primeros despachos pueden liberar preventas, así que el ritmo no es confiable y no se usa para repartir por cobertura.` },
  'sin-salidas': { texto: 'Sin salidas 90 d', ayuda: 'Con historia suficiente y sin despachos a cliente: la cobertura es infinita.' },
  'sin-historia': { texto: 'Sin ingreso registrado', ayuda: 'No hay un ingreso al depósito apto en Odoo: no se puede estimar el ritmo.' },
};
const diasTxt = (v: number | null) => (v === null ? '—' : v === Infinity ? 'Sin rotación' : `${n0.format(v)} d`);

function Tarjeta({ titulo, hint, children, sub, color, derecha, activa, onClick }: { titulo: string; hint: string; children: ReactNode; sub?: ReactNode; color?: string; derecha?: ReactNode; activa: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={activa} onClick={onClick} style={marco(activa)} className="flex flex-col justify-start rounded-lg border border-slate-800 bg-slate-900 p-4 text-left hover:border-slate-500" title={`${hint}\n\nTocá la tarjeta para ver sus productos en el detalle de abajo.`}>
      <span className="block text-xs font-semibold uppercase tracking-wide text-slate-400">{titulo}</span>
      <span className="mt-2 flex w-full items-end justify-between gap-3">
        <span className="text-3xl font-semibold text-slate-100" style={color ? { color } : undefined}>{children}</span>
        {derecha && <span className="pb-1 text-sm font-semibold" style={color ? { color } : undefined}>{derecha}</span>}
      </span>
      {sub && <span className="mt-1 block text-xs text-slate-400">{sub}</span>}
    </button>
  );
}

type OrdenFila = 'nombre' | 'stock' | 'pendiente' | 'con' | 'sin' | 'desp' | 'obs' | 'ritmo' | 'cob' | 'cobSin' | 'sal' | 'ale' | 'exc' | 'costo' | 'valor' | 'espera';

function hoyIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}
function finMesAnterior(hoy: string): string {
  const d = new Date(`${hoy.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

function Inner() {
  const hoy = hoyIso();
  const [corte, setCorte] = useState(hoy);
  const [fam, setFam] = useState<Familia | 'todas'>('todas');
  const [pol, setPol] = useState<'todos' | 'kanban' | 'no-kanban'>('todos');
  const [producto, setProducto] = useState(0);
  const [usarMaximo, setUsarMaximo] = useState(false);
  const [orden, setOrden] = useState<{ k: OrdenFila; desc: boolean }>({ k: 'cob', desc: true });
  const [sel, setSel] = useState<Seleccion>('todo');
  const [busca, setBusca] = useState('');
  const q = useApiQuery<Resp>(['logistica-composicion-stock', corte], `/api/logistica-composicion-stock?corte=${corte}&v=2`);
  const d = q.data;

  const todas = (d?.productos ?? []).map((p) => ({ p, c: clasificarProducto({ ...p, maximo: usarMaximo ? p.maximoVigente : null }), cob: coberturaDe(p) }));
  const pasa = (p: ProductoApi) => (fam === 'todas' || p.familia === fam) && (pol === 'todos' || (pol === 'kanban') === p.kanban) && (producto === 0 || p.id === producto);
  const filas = todas.filter((x) => pasa(x.p));
  const t: ClasificacionProducto = sumarClasificaciones(filas.map((x) => x.c));
  const total = totalValorizado(t);
  const hayFiltro = fam !== 'todas' || pol !== 'todos' || producto !== 0;
  const opcionesProducto = todas.filter((x) => (fam === 'todas' || x.p.familia === fam) && (pol === 'todos' || (pol === 'kanban') === x.p.kanban)).map((x) => x.p).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const sinMaximoU = t.kSinMaximo.u;

  const clave = (x: (typeof filas)[number]): number | string => {
    const espera = x.p.inicios?.length ? Math.max(...x.p.inicios.map((i) => i.dias)) : -1;
    switch (orden.k) {
      case 'nombre': return x.p.nombre;
      case 'stock': return x.p.stock;
      case 'pendiente': return x.p.pendiente;
      case 'con': return x.c.conPedido.u;
      case 'sin': return x.p.kanban ? -1 : x.p.stock - Math.min(x.p.stock, Math.max(0, x.p.pendiente));
      case 'desp': return x.p.despachado90;
      case 'obs': return x.p.diasObservados ?? -1;
      case 'ritmo': return x.cob.porDia ?? -1;
      case 'cob': return x.cob.diasFisica ?? -1;
      case 'cobSin': return x.p.kanban ? -1 : (x.cob.diasSinPedido ?? -1);
      case 'sal': return x.c.reventaSaludable.u;
      case 'ale': return x.c.reventaAlerta.u;
      case 'exc': return x.c.reventaExcedente.u;
      case 'costo': return x.p.valor !== null && x.p.stock > 0 ? x.p.valor / x.p.stock : -1;
      case 'espera': return espera;
      default: return porcion(x.c, sel).v;
    }
  };
  const texto = busca.trim().toLowerCase();
  const ordenadas = filas
    .filter((x) => sel === 'todo' || porcion(x.c, sel).u > 0)
    .filter((x) => !texto || `${x.p.nombre} ${x.p.categoria}`.toLowerCase().includes(texto))
    .sort((a, b) => {
      const x = clave(a);
      const y = clave(b);
      // Se compara y no se resta: sin salidas la cobertura es infinita.
      const c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : x < Number(y) ? -1 : x > Number(y) ? 1 : 0;
      return (orden.desc ? -c : c) || porcion(b.c, sel).v - porcion(a.c, sel).v;
    });
  const totalSel = ordenadas.reduce<UV>((a, x) => ({ u: a.u + porcion(x.c, sel).u, v: a.v + porcion(x.c, sel).v }), { u: 0, v: 0 });
  /** Elige un grupo (o lo suelta si ya estaba) y ordena por cobertura, sin rotación primero. */
  const elegir = (x: Seleccion) => {
    const nuevo = sel === x ? 'todo' : x;
    setSel(nuevo);
    setOrden({ k: nuevo === 'todo' || nuevo === 'kanban' ? 'cob' : 'cobSin', desc: true });
    if (nuevo !== 'todo') document.getElementById('detalle-composicion')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const ordenar = (k: OrdenFila, descPrimero = true) => setOrden((o) => (o.k === k ? { k, desc: !o.desc } : { k, desc: descPrimero }));
  const ord = (k: OrdenFila, descPrimero = true) => ({ onClick: () => ordenar(k, descPrimero), style: { cursor: 'pointer' } as const });
  const flecha = (k: OrdenFila) => (orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : '');

  // Desglose del stock sin pedido por categoría de Odoo.
  const porCategoria = new Map<string, { u: number; v: number; sin90: number }>();
  for (const x of filas) {
    if (x.c.sinPedido.u <= 0) continue;
    const a = porCategoria.get(x.p.categoria) ?? { u: 0, v: 0, sin90: 0 };
    a.u += x.c.sinPedido.u;
    a.v += x.c.sinPedido.v;
    a.sin90 += x.c.sinPedidoSinDespacho.v;
    porCategoria.set(x.p.categoria, a);
  }

  function exportar() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const num = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
    const cobNum = (v: number | null) => (v === null ? '' : v === Infinity ? 'Sin rotación' : num(v));
    const cab = ['Producto', 'Categoría', 'Familia', 'Política', 'Stock físico (un.)', 'Pendiente de entrega (un.)', 'Kanban (un.)', 'No Kanban con pedido (un.)', 'Reventa 0-60 días (un.)', 'Reventa 61-90 días (un.)', 'Reventa más de 90 días (un.)', 'Reventa a revisar (un.)', 'No Kanban sin pedido (un.)', 'Despachos 90 d (un.)', 'Días observados', 'Promedio diario', 'Cobertura física (días)', 'Cobertura del stock sin pedido (días)', 'Calidad del dato', 'Costo unitario', 'Estado del costo', 'Valor Kanban', 'Valor No Kanban con pedido', 'Valor Reventa hasta 90 días', 'Valor No Kanban sin pedido', 'Valor total', `Porción: ${NOMBRE_SEL[sel]} (un.)`, 'Valor de la porción', 'Espera máxima con pedido (días)'];
    const lineas = ordenadas.map(({ p, c, cob }) => [p.nombre, p.categoria, p.familia, p.kanban ? 'Kanban' : 'No Kanban', num(p.stock), p.kanban ? '' : num(p.pendiente), num(c.kanban.u), num(c.conPedido.u), num(c.reventaSaludable.u), num(c.reventaAlerta.u), num(c.reventaExcedente.u), num(c.reventaRevisar.u), num(c.sinPedido.u), num(p.despachado90), p.diasObservados ?? '', cob.porDia === null ? '' : String(Math.round(cob.porDia * 10000) / 10000).replace('.', ','), cobNum(cob.diasFisica), p.kanban ? '' : cobNum(cob.diasSinPedido), CALIDAD[cob.calidad].texto, p.valor !== null && p.stock > 0 ? num(p.valor / p.stock) : '', p.costoOrigen, num(c.kanban.v), num(c.conPedido.v), num(reventaHasta90(c).v), num(c.sinPedido.v), num(totalValorizado(c).v), num(porcion(c, sel).u), num(porcion(c, sel).v), p.inicios?.length ? Math.max(...p.inicios.map((i) => i.dias)) : '']);
    const csv = [cab, ...lineas].map((l) => l.map(esc).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `LOG04-composicion-stock-${sel}-${corte}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const rev90 = reventaHasta90(t);
  const barra = [
    { id: 'k', nombre: 'Kanban', v: t.kanban.v, color: 'rgb(var(--status-green))' },
    { id: 'con', nombre: 'No Kanban con pedido', v: t.conPedido.v, color: '#60a5fa' },
    { id: 'rev', nombre: 'Reventa con cobertura hasta 90 días', v: rev90.v, color: AMARILLO },
    { id: 'sin', nombre: 'No Kanban sin pedido', v: t.sinPedido.v, color: 'rgb(var(--status-red))' },
  ];
  const sumaUnidades = t.kanban.u + t.conPedido.u + rev90.u + t.sinPedido.u;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold uppercase tracking-wide text-slate-400">Corte</span>
        <input type="date" value={corte} max={hoy} onChange={(e) => e.target.value && setCorte(e.target.value > hoy ? hoy : e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200" title="Foto del stock al final de ese día. Hoy = situación actual; un mes cerrado = su último día. Los días no se suman como flujo mensual." />
        <button type="button" className={chip(corte === hoy)} onClick={() => setCorte(hoy)}>Hoy</button>
        <button type="button" className={chip(corte === finMesAnterior(hoy))} onClick={() => setCorte(finMesAnterior(hoy))} title="Último día del mes anterior">Cierre del mes anterior</button>
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Categoría</span>
        <button type="button" className={chip(fam === 'todas')} onClick={() => { setFam('todas'); setProducto(0); }}>Todas</button>
        {FAMILIAS.map(([k, n]) => <button key={k} type="button" className={chip(fam === k)} onClick={() => { setFam(k); setProducto(0); }}>{n}</button>)}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Política</span>
        {([['todos', 'Todas'], ['kanban', 'Kanban'], ['no-kanban', 'No Kanban']] as const).map(([k, n]) => <button key={k} type="button" className={chip(pol === k)} onClick={() => { setPol(k); setProducto(0); }}>{n}</button>)}
        <span className="ml-3 font-semibold uppercase tracking-wide text-slate-400">Producto</span>
        <select value={producto} onChange={(e) => setProducto(Number(e.target.value))} className="max-w-[16rem] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">
          <option value={0}>Todos</option>
          {opcionesProducto.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <button type="button" className="ml-2 rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800" onClick={() => { setCorte(hoy); setFam('todas'); setPol('todos'); setProducto(0); setUsarMaximo(false); setSel('todo'); setBusca(''); setOrden({ k: 'cob', desc: true }); }}>Restablecer</button>
        <span className="ml-auto flex items-center gap-3"><LastUpdated dataUpdatedAt={q.dataUpdatedAt} /><LogisticaSyncButton /></span>
      </div>

      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />}

      {d && (
        <>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5" title="DE DÓNDE SALE: suma de las capas de valoración (stock.valuation.layer) de producto terminado (Colchones incluye bases, Sillones y Reventa) creadas hasta el fin del día de corte. Es costo de inventario histórico del corte, no el costo actual ni precio de venta ni facturación. Sin materias primas, PI / Block Espuma, scrap ni servicios.">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Stock total · valor a costo{hayFiltro ? ' · con filtros' : ''}</p>
                <p className="mt-2 text-4xl font-semibold text-slate-100">{pesosM(total.v)}</p>
                <p className="mt-1 text-xs text-slate-400">{n0.format(total.u)} unidades valorizadas · corte {fechaLarga(d.corte)}{d.hoy ? ' (hoy, calculado ' + new Date(d.generado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) + ')' : ''}</p>
              </div>
              <div className="text-right text-xs text-slate-400">
                <p className="text-sm font-semibold text-slate-200">100 % del valor calculable</p>
                <p className="mt-1 text-yellow-400">{d.hoy ? 'Situación actual' : 'Reconstrucción estimada al corte'} · piloto</p>
                {t.sinValorar > 0 && <button type="button" onClick={() => elegir('sin-costo')} className="mt-1 text-yellow-400 underline decoration-dotted" title="Productos con stock y sin costo positivo en las capas de valoración: no se convierten en $0 ni se reparten en ningún grupo. Tocá para verlos.">{n0.format(t.sinValorar)} unidades sin costo confiable (fuera de los valores)</button>}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Tarjeta activa={sel === 'kanban'} onClick={() => elegir('kanban')} titulo="Kanban" color="rgb(var(--status-green))" derecha={pct(participacion(t.kanban.v, total.v))} sub={`${n0.format(t.kanban.u)} unidades · stock previsto + excedente`} hint="Todo el stock físico de productos Kanban, tenga o no pedido, valorizado a costo. Kanban = colchón (incluye bases) sin la ruta MTO en Odoo; hoy no existe Kanban en Sillones ni Reventa. No se repite en No Kanban con pedido.">
              {pesosM(t.kanban.v)}
            </Tarjeta>
            <Tarjeta activa={sel === 'con'} onClick={() => elegir('con')} titulo="No Kanban con pedido" color={AZUL} derecha={pct(participacion(t.conPedido.v, total.v))} sub={`${n0.format(t.conPedido.u)} unidades · mercadería comprometida`} hint="Unidades físicas No Kanban asignadas a demanda confirmada pendiente de entrega, hasta el menor entre stock y demanda de cada variante (stock 30 y demanda 50 = 30 con pedido y 0 sin pedido; stock 50 y demanda 30 = 30 con pedido y 20 sin pedido). Es un techo potencialmente despachable: los bloqueos comerciales o de calidad no se pueden verificar todavía.">
              {pesosM(t.conPedido.v)}
            </Tarjeta>
            <Tarjeta activa={sel === 'reventa'} onClick={() => elegir('reventa')} titulo="Reventa con cobertura hasta 90 días" color={AMARILLO} derecha={pct(participacion(rev90.v, total.v))} sub={`${n0.format(rev90.u)} unidades · stock planificado`} hint="Stock de reventa sin pedido que se consume en 90 días o menos al ritmo de despacho de cada variante (despachos a cliente de los últimos 90 días ÷ días en que la variante estuvo en depósito). Lo que pasa de 90 días y lo que no tiene historia suficiente queda en No Kanban sin pedido. No ocupa cupo Kanban.">
              {pesosM(rev90.v)}
            </Tarjeta>
            <Tarjeta activa={sel === 'sin'} onClick={() => elegir('sin')} titulo="No Kanban sin pedido" color="rgb(var(--status-red))" derecha={pct(participacion(t.sinPedido.v, total.v))} sub={`${n0.format(t.sinPedido.u)} unidades · stock no comprometido`} hint="Resto del stock No Kanban que ningún pedido pendiente cubre: sillones y colchones No Kanban sin pedido, más la reventa que pasa de 90 días de cobertura o que todavía no tiene historia suficiente. No se atribuye todo a exceso de fabricación.">
              {pesosM(t.sinPedido.v)}
            </Tarjeta>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">Composición del stock · 100 %</h4>
            <div className="mt-3 flex h-10 w-full overflow-hidden rounded">
              {barra.map((b) => (b.v > 0 ? <div key={b.id} className="flex items-center justify-center text-xs font-semibold text-slate-950" style={{ width: `${(b.v / (total.v || 1)) * 100}%`, background: b.color }} title={`${b.nombre}: ${pesos(b.v)} (${pct(participacion(b.v, total.v))})`}>{(b.v / (total.v || 1)) > 0.07 ? pesosM(b.v) : ''}</div> : null))}
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Kanban {pct(participacion(t.kanban.v, total.v))} + No Kanban con pedido {pct(participacion(t.conPedido.v, total.v))} + Reventa hasta 90 días {pct(participacion(rev90.v, total.v))} + No Kanban sin pedido {pct(participacion(t.sinPedido.v, total.v))} = 100 %
            </p>
            <p className="mt-1 text-xs text-slate-500" title="Control de conciliación: las unidades de los cuatro grupos tienen que sumar el stock valorizado del mismo corte y filtro, sin duplicados.">
              Control: {n0.format(t.kanban.u)} + {n0.format(t.conPedido.u)} + {n0.format(rev90.u)} + {n0.format(t.sinPedido.u)} = {n0.format(sumaUnidades)} unidades; {Math.abs(sumaUnidades - total.u) < 0.01 ? 'cierra con el total valorizado' : 'NO cierra con el total valorizado'}. {t.sinValorar > 0 ? `${n0.format(t.sinValorar)} unidades sin costo confiable quedan afuera.` : 'No hay unidades sin valorizar.'}
              {d.sinReconstruccion > 0 && ` ${d.sinReconstruccion} productos con pedido no pudieron reconstruir su espera.`}
            </p>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">Reventa sin pedido · cobertura por tramo</h4>
            <p className="mb-3 text-xs text-slate-400">Cada variante se reparte en unidades enteras: primero se aparta lo que tiene pedido y el resto se mide contra su ritmo de despacho. Los dos primeros tramos forman la tarjeta de Reventa; los otros dos ya están dentro de No Kanban sin pedido y no se suman de nuevo.</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {([
                ['saludable', '0–60 días', 'Saludable · objetivo', 'rgb(var(--status-green))', t.reventaSaludable, 'Unidades sin pedido que se consumen en 60 días al ritmo actual.'],
                ['alerta', '61–90 días', 'Alerta · dentro del límite', AMARILLO, t.reventaAlerta, 'Unidades sin pedido que se consumen entre el día 61 y el 90.'],
                ['excedente', 'Más de 90 días', 'Excedente · está en No Kanban sin pedido', 'rgb(var(--status-red))', t.reventaExcedente, 'Unidades que pasan de 90 días de cobertura, y todo el stock libre de las variantes sin salidas en 90 días.'],
                ['revisar', 'Historia insuficiente', 'A revisar · está en No Kanban sin pedido', 'rgb(var(--slate-400))', t.reventaRevisar, `Variantes con menos de ${MIN_DIAS_OBSERVADOS} días desde el primer ingreso o sin ingreso registrado. No se reparten por cobertura porque los primeros despachos pueden ser preventas acumuladas; la cobertura preliminar está en el detalle.`],
              ] as const).map(([id, titulo, nota, color, valor, ayuda]) => (
                <button key={id} type="button" aria-pressed={sel === id} onClick={() => elegir(id)} title={`${ayuda} Tocá para ver los productos.`} style={marco(sel === id)} className="flex flex-col justify-start rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-left hover:border-slate-500">
                  <span className="block text-xs font-semibold" style={{ color }}>{titulo}</span>
                  <span className="mt-1 block text-2xl font-semibold text-slate-100">{pesosM(valor.v)}</span>
                  <span className="block text-xs text-slate-400">{n0.format(valor.u)} unidades · {nota}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">No Kanban con pedido · valor disponible pendiente de despacho</h4>
            <p className="mb-3 text-xs text-slate-400">Apertura por espera desde que la unidad tiene demanda confirmada y está disponible a la vez (la misma fecha de inicio de LOG 05, medida hasta el corte en vez de hasta el despacho). Verde 0–4 días, amarillo 5–10, rojo más de 10.</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              {TRAMOS_ESPERA.map((tr) => (
                <button key={tr.id} type="button" aria-pressed={sel === tr.id} onClick={() => elegir(tr.id)} style={marco(sel === tr.id)} className="flex flex-col justify-start rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-left hover:border-slate-500" title={`Unidades No Kanban con pedido cuyo inicio fue hace ${tr.etiqueta.toLowerCase()} al corte, valorizadas a costo. Tocá para ver los productos.`}>
                  <span className="block text-xs font-semibold" style={{ color: COLOR_ESPERA[tr.id] }}>{tr.etiqueta}</span>
                  <span className="mt-1 block text-2xl font-semibold text-slate-100">{pesosM(t.espera[tr.id].v)}</span>
                  <span className="block text-xs text-slate-400">{n0.format(t.espera[tr.id].u)} unidades · {pct(participacion(t.espera[tr.id].v, t.conPedido.v))}</span>
                </button>
              ))}
              <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4" title="Unidades con pedido cuya fecha de inicio no se pudo reconstruir. No pasan a verde: se concilian aparte.">
                <p className="text-xs font-semibold text-slate-400">Sin fecha de inicio</p>
                <p className="mt-1 text-2xl font-semibold text-slate-100">{pesosM(t.esperaSinInicio.v)}</p>
                <p className="text-xs text-slate-400">{n0.format(t.esperaSinInicio.u)} unidades · excepciones</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">La suma de los tramos concilia con el valor de la tarjeta de arriba. Bloqueos comerciales y de calidad: pendientes de verificar (el valor es un techo).</p>
          </div>

          <div className={tarjeta}>
            <h4 className="text-sm font-semibold text-slate-100">No Kanban sin pedido · detalle de capital sin demanda</h4>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
              <p className="text-3xl font-semibold" style={{ color: 'rgb(var(--status-red))' }}>{pesosM(t.sinPedido.v)}</p>
              <div className="text-right text-sm text-slate-300" title={`Subconjunto del stock sin pedido: productos sin despacho efectivo a cliente en los ${90} días terminados al corte. No es la antigüedad de la unidad ni prueba que no haya venta. No se suma al total.`}>
                <p className="font-semibold">Sin despachos 90 d: {pesosM(t.sinPedidoSinDespacho.v)}</p>
                <p className="text-xs text-slate-400">Subconjunto del stock sin pedido; no se suma</p>
              </div>
            </div>
            <p className="mb-3 mt-1 text-xs text-slate-400">Incluye unidades sin pedido aunque el producto haya vendido recientemente. Para lo fabricado, el objetivo de gestión es tender a cero; responsabilidad compartida entre Comercial y Producción, no de Logística por sí sola.</p>
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr><th className={th}>Categoría de Odoo</th><th className={thR}>Unidades</th><th className={thR}>Valor a costo</th><th className={thR} title="Valor de los productos de esa categoría sin despacho a cliente en 90 días.">Sin despacho 90 d</th></tr>
                </thead>
                <tbody>
                  {[...porCategoria].sort((a, b) => b[1].v - a[1].v).map(([cat, a]) => (
                    <tr key={cat} className="border-t border-slate-800 text-slate-200"><td className={td}>{cat}</td><td className={tdR}>{n0.format(a.u)}</td><td className={tdR}>{pesosM(a.v)}</td><td className={tdR}>{pesosM(a.sin90)}</td></tr>
                  ))}
                  {porCategoria.size === 0 && <tr><td className={`${td} text-slate-400`} colSpan={4}>No hay stock sin pedido para los filtros elegidos.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className={tarjeta}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-100">Kanban · composición del valor de stock</h4>
              <label className="flex items-center gap-2 text-xs text-slate-300" title="No hay máximos aprobados cargados todavía. Con esta opción se usa el nivel máximo vigente del tablero Kanban de hoy, que no está aprobado y puede estar sobredimensionado (la suma de máximos supera por mucho las 1.800 plazas).">
                <input type="checkbox" checked={usarMaximo} onChange={(e) => setUsarMaximo(e.target.checked)} />
                Usar el máximo vigente del Kanban (no aprobado)
              </label>
            </div>
            <p className="mt-2 text-3xl font-semibold" style={{ color: 'rgb(var(--status-green))' }}>{pesosM(t.kanban.v)}</p>
            <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div title="min(stock, máximo) valorizado."><p className="text-xs text-slate-400">Dentro del nivel</p><p className="text-xl font-semibold text-slate-100">{usarMaximo ? pesosM(t.kDentro.v) : '$ a calcular'}</p></div>
              <div title="max(0, stock − máximo) valorizado."><p className="text-xs text-slate-400">Excedente sobre el máximo</p><p className="text-xl font-semibold text-slate-100">{usarMaximo ? pesosM(t.kExceso.v) : '$ a calcular'}</p></div>
              <div title="Kanban sin máximo disponible: no se reparte entre dentro y excedente, queda como excepción."><p className="text-xs text-slate-400">Sin máximo</p><p className="text-xl font-semibold text-slate-100">{pesosM(t.kSinMaximo.v)} <span className="text-xs font-normal text-slate-400">({n0.format(sinMaximoU)} un.)</span></p></div>
            </div>
            <p className="mt-2 text-xs text-slate-500">{usarMaximo ? 'Máximos vigentes de hoy, no aprobados; dentro + excedente + sin máximo = valor Kanban.' : 'Sin máximos aprobados no se inventa el reparto: queda como excepción visible. La rotación es un dato auxiliar de Kanban y está abajo.'}</p>
          </div>

          <div className={`${tarjeta} scroll-mt-4`} id="detalle-composicion">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-slate-100">Detalle por producto · {NOMBRE_SEL[sel]} · {fechaLarga(d.corte)}</h4>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {sel !== 'todo' && <button type="button" onClick={() => elegir('todo')} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800">Ver todo el stock</button>}
                <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar producto o categoría" placeholder="Buscar producto o categoría…" className="w-56 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200 placeholder:text-slate-500" />
                <button type="button" onClick={exportar} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800" title="Descarga todos los productos con el grupo, los filtros y la búsqueda elegidos.">Exportar (CSV)</button>
              </div>
            </div>
            <p className="mb-3 text-xs text-slate-400">{n0.format(ordenadas.length)} productos · {n0.format(totalSel.u)} unidades · {pesosM(totalSel.v)} en la porción elegida. Tocá una tarjeta para cambiar el grupo o un encabezado para ordenar.</p>
            <div className="max-h-[34rem] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className={th} {...ord('nombre', false)}>Producto{flecha('nombre')}</th>
                    <th className={th}>Categoría</th>
                    <th className={th} title="Kanban = colchón sin la ruta MTO en Odoo hoy.">Política</th>
                    <th className={thR} {...ord('stock')} title="Unidades físicas al corte (capas de valoración).">Stock{flecha('stock')}</th>
                    <th className={thR} {...ord('pendiente')} title="Demanda confirmada pendiente de entrega al corte (solo No Kanban).">Pend.{flecha('pendiente')}</th>
                    <th className={thR} {...ord('con')} title="Unidades de stock cubiertas por un pedido: el menor entre stock y pendiente.">Con pedido{flecha('con')}</th>
                    <th className={thR} {...ord('sin')} title="Stock menos unidades con pedido.">Sin pedido{flecha('sin')}</th>
                    <th className={thR} {...ord('desp')} title="Unidades despachadas a cliente en los 90 días terminados al corte (movimientos hechos, sin devoluciones de compra). No son ventas confirmadas.">Desp. 90 d{flecha('desp')}</th>
                    <th className={thR} {...ord('obs')} title="Días de la ventana de 90 desde el primer ingreso de la variante al depósito. No descuenta días sin stock.">Días obs.{flecha('obs')}</th>
                    <th className={thR} {...ord('ritmo')} title="Despachos ÷ días observados.">Un/día{flecha('ritmo')}</th>
                    <th className={thR} {...ord('cob')} title="Stock físico ÷ promedio diario.">Cob. física{flecha('cob')}</th>
                    <th className={thR} {...ord('cobSin')} title="Stock sin pedido ÷ promedio diario. Es la que se compara con 60 y 90 días en Reventa.">Cob. sin pedido{flecha('cobSin')}</th>
                    <th className={thR} {...ord('sal')} title="Reventa: unidades sin pedido dentro de 60 días de cobertura.">0–60{flecha('sal')}</th>
                    <th className={thR} {...ord('ale')} title="Reventa: unidades sin pedido entre 61 y 90 días.">61–90{flecha('ale')}</th>
                    <th className={thR} {...ord('exc')} title="Reventa: unidades sin pedido que pasan de 90 días.">&gt;90{flecha('exc')}</th>
                    <th className={thR} {...ord('espera')} title="Días de espera de la unidad con pedido más antigua (desde que tuvo demanda y disponibilidad hasta el corte).">Espera máx.{flecha('espera')}</th>
                    <th className={thR} {...ord('costo')} title="Costo unitario al corte: valor de las capas ÷ stock.">Costo un.{flecha('costo')}</th>
                    <th className={thR} {...ord('valor')} title="Valor a costo de la porción elegida en las tarjetas (con todo el stock: valor total).">Valor{flecha('valor')}</th>
                    <th className={th} title="Qué tan confiable es el ritmo de salida.">Calidad del dato</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.map(({ p, c, cob }) => {
                    const espera = p.inicios?.length ? Math.max(...p.inicios.map((i) => i.dias)) : null;
                    const esRev = p.familia === 'reventa' && p.valor !== null && c.reventaRevisar.u === 0;
                    const con = p.kanban ? null : Math.min(p.stock, Math.max(0, p.pendiente));
                    const prelim = cob.calidad === 'preliminar' ? ' text-slate-500' : '';
                    return (
                      <tr key={p.id} className="border-t border-slate-800 text-slate-200">
                        <td className={`${td} min-w-[14rem]`}>{p.nombre}{p.costoOrigen === 'sin costo confiable' && <span className="ml-1 text-xs text-yellow-400" title="Sin costo confiable: no entra en los valores.">· sin costo</span>}</td>
                        <td className={`${td} text-slate-400`}>{p.categoria}</td>
                        <td className={td}>{p.kanban ? 'Kanban' : 'No Kanban'}</td>
                        <td className={tdR}>{n0.format(p.stock)}</td>
                        <td className={tdR}>{p.kanban ? '—' : n0.format(p.pendiente)}</td>
                        <td className={tdR}>{con === null ? '—' : n0.format(con)}</td>
                        <td className={tdR}>{con === null ? '—' : n0.format(p.stock - con)}</td>
                        <td className={tdR}>{n0.format(p.despachado90)}</td>
                        <td className={tdR}>{p.diasObservados ?? '—'}</td>
                        <td className={`${tdR}${prelim}`}>{cob.porDia === null ? '—' : n2.format(cob.porDia)}</td>
                        <td className={`${tdR} whitespace-nowrap${prelim}`}>{diasTxt(cob.diasFisica)}</td>
                        <td className={`${tdR} whitespace-nowrap${prelim}`} style={!prelim && !p.kanban && cob.diasSinPedido !== null && cob.diasSinPedido > 90 ? { color: COLOR_ESPERA.rojo } : undefined}>{p.kanban ? '—' : diasTxt(cob.diasSinPedido)}</td>
                        <td className={tdR}>{esRev ? n0.format(c.reventaSaludable.u) : '—'}</td>
                        <td className={tdR}>{esRev ? n0.format(c.reventaAlerta.u) : '—'}</td>
                        <td className={tdR}>{esRev ? n0.format(c.reventaExcedente.u) : '—'}</td>
                        <td className={tdR} style={espera === null ? undefined : { color: espera <= 4 ? COLOR_ESPERA.verde : espera <= 10 ? COLOR_ESPERA.amarillo : COLOR_ESPERA.rojo }}>{espera === null ? '—' : `${espera} d`}</td>
                        <td className={tdR}>{p.valor !== null && p.stock > 0 ? pesos(p.valor / p.stock) : '—'}</td>
                        <td className={`${tdR} whitespace-nowrap font-semibold`}>{p.valor === null ? '—' : pesosM(porcion(c, sel).v)}</td>
                        <td className={`${td} whitespace-nowrap text-xs text-slate-400`} title={CALIDAD[cob.calidad].ayuda}>{CALIDAD[cob.calidad].texto}</td>
                      </tr>
                    );
                  })}
                  {ordenadas.length === 0 && <tr><td className={`${td} text-slate-400`} colSpan={19}>No hay stock para los filtros elegidos.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-500">Piloto: las cifras históricas son una reconstrucción con las capas de valoración y los movimientos de Odoo (sin inventario a fecha para contrastar). Falta conciliar contra Inventario a fecha, la clasificación histórica de política y los bloqueos antes de dejar de ser piloto.</p>
          </div>
        </>
      )}
    </div>
  );
}

export default function ComposicionStockApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
