import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import type { DiscontinuadoFila, InventarioInmovilizado, ReventaFila } from '@/lib/odoo/inventario-inmovilizado';
import type { FilaBase, Grupo } from '@/lib/inventario-inmovilizado-calc';

type Fila = FilaBase & { cost: number; vp: number };

const M = (x: number) => (x / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const P = (x: number) => `${isFinite(x) ? Math.round(x * 100) : 0}%`;
const N = (x: number) => Math.round(x).toLocaleString('es-AR');
const sum = <T,>(a: T[], f: (r: T) => number) => a.reduce((s, r) => s + (f(r) || 0), 0);
const U = (x: number, u?: string) => `${(Math.round(x * 10) / 10).toLocaleString('es-AR')}${u ? ` ${u}` : ''}`;
const UN: Record<string, string> = { Unidades: 'u', Unidad: 'u', Metros: 'm', Kilogramos: 'kg', Kg: 'kg' };

const GR: [Grupo, string, string][] = [
  ['ss', 'Bajo seguridad', 'Sí · fuera'], ['rop', 'Bajo punto de pedido', 'Sí · dentro'], ['ok', 'En rango', 'Sí · dentro'],
  ['ex', 'Exceso', 'Sí · fuera'], ['ag', 'Agotándose (no se repone)', 'No'], ['sc', 'Sin consumo, con stock', 'No'], ['no', 'Sin consumo ni stock', 'No'],
  ['nv', 'Nuevo en Odoo, sin política', 'No'],
];
const GL = Object.fromEntries(GR.map((g) => [g[0], g[1]])) as Record<Grupo, string>;
const GC: Record<Grupo, string> = {
  ss: 'bg-red-500', rop: 'bg-amber-400', ok: 'bg-emerald-500', ex: 'bg-sky-500', ag: 'bg-violet-400', sc: 'bg-orange-500', no: 'bg-slate-600', nv: 'bg-fuchsia-500',
};
const MOT: Record<string, string> = {
  sinmov: 'Sin movimiento 3+ meses', disc: 'Línea discontinuada', noabs: 'Exceso que no se absorbe en un año', abs: 'Se absorbe consumiendo',
};
const POL: Grupo[] = ['ss', 'rop', 'ok', 'ex'];

interface GVDef {
  obj: string; est: string; z: string; ah: string; note: string;
  zu: (r: Fila) => number; estV: (r: Fila) => number; objV: (r: Fila) => string; act: (r: Fila) => string;
}
const GV: Partial<Record<Grupo, GVDef>> = {
  ss: {
    obj: 'Seguridad', est: 'Stock hoy', z: 'Falta', ah: 'Acción', zu: (r) => Math.max(0, r.ss - r.u), estV: (r) => r.u, objV: (r) => U(r.ss, r.un),
    act: (r) => (r.u + r.oe >= r.ss ? `Cubierto con OC en camino: ${U(r.oe, r.un)}` : r.em > 0 ? `Hay que pedir · emitir en dic ${U(r.em, r.un)}` : 'Hay que pedir'),
    note: 'Objetivo = stock de seguridad. Falta = seguridad − stock disponible. "Cubierto con OC en camino": lo que ya está pedido alcanza para volver a la seguridad cuando llegue; hay que seguir que la OC llegue a tiempo. "Hay que pedir": aunque llegue todo lo pedido no alcanza.',
  },
  rop: {
    obj: 'Punto de pedido', est: 'Stock + OC en camino', z: 'Falta', ah: 'Acción', zu: (r) => Math.max(0, r.pp - r.pos), estV: (r) => r.pos, objV: (r) => U(r.pp, r.un),
    act: (r) => (r.em > 0 ? `Emitir OC en dic: ${U(r.em, r.un)}` : 'Emitir OC'),
    note: 'Objetivo = punto de pedido (consumo durante el lead time + seguridad). Falta = punto de pedido − (stock + OC en camino). La OC sugerida cubre además el consumo del mes y puede estar redondeada al múltiplo de compra.',
  },
  ok: {
    obj: 'Rango objetivo', est: 'Stock + OC en camino', z: 'Margen hasta el punto de pedido', ah: 'Acción', zu: (r) => Math.max(0, r.pos - r.pp), estV: (r) => r.pos,
    objV: (r) => `${U(r.pp)} a ${U(r.pp + r.c1, r.un)}`, act: () => 'Nada que hacer',
    note: 'Objetivo = entre el punto de pedido y el punto de pedido + 1 mes de consumo. Margen = cuánto se puede consumir antes de tener que emitir la próxima OC.',
  },
  ex: {
    obj: 'Máximo (punto de pedido + 1 mes)', est: 'Stock + OC en camino', z: 'Sobra', ah: 'Sin comprar, se consume en', zu: (r) => (r.cost ? r.im / r.cost : 0), estV: (r) => r.pos,
    objV: (r) => U(r.pp + r.c1, r.un), act: (r) => (r.cm > 0 ? `${U((r.cost ? r.im / r.cost : 0) / r.cm)} meses para consumirse` : 'Sin consumo proyectado'),
    note: 'Objetivo = punto de pedido + 1 mes de consumo: lo máximo que debería haber entre stock y OC en camino. Sobra = lo que lo supera (si la sobra está todavía en camino, se cuenta solo lo que ya está en stock). Meses para consumirse = sobra ÷ consumo mensual proyectado.',
  },
  ag: {
    obj: 'Objetivo', est: 'Stock hoy', z: 'Queda', ah: 'Se agota en', zu: (r) => r.u, estV: (r) => r.u, objV: () => 'Agotar, no se repone',
    act: (r) => (r.cm > 0 ? `${U(r.u / r.cm)} meses hasta agotarse` : '—'),
    note: 'Insumos que se consumen hasta agotarse y no se vuelven a comprar (por ejemplo, las piezas del 8102, que se reemplaza por el 8125).',
  },
  sc: {
    obj: 'Objetivo', est: 'Stock hoy', z: 'Sobra', ah: 'Motivo', zu: (r) => r.u, estV: (r) => r.u, objV: () => '0',
    act: (r) => MOT[r.m] || (r.vp > 0 ? 'Sin consumo proyectado' : 'Consignado o sin costo'),
    note: 'Sin consumo en el horizonte: todo el stock sobra y es capital inmovilizado. Requiere una decisión (vender, devolver, reutilizar o dar de baja).',
  },
  no: {
    obj: 'Objetivo', est: 'Stock hoy', z: 'Sobra', ah: 'Acción', zu: () => 0, estV: (r) => r.u, objV: () => '0', act: () => '—', note: 'Sin consumo y sin stock: no requieren nada.',
  },
};

interface Detalle { title: string; rows: Fila[]; gk?: Grupo }

const th = 'px-3 py-2 text-right font-medium';
const thL = 'px-3 py-2 text-left font-medium';
const td = 'px-3 py-2 text-right tabular-nums';
const tdL = 'px-3 py-2 text-left';
const card = 'rounded-lg border border-slate-800 bg-slate-900 p-4';
const link = 'cursor-pointer underline decoration-dotted underline-offset-4 hover:text-slate-50';

function Sw({ g }: { g: Grupo }) {
  return <span aria-hidden="true" className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle ${GC[g]}`} />;
}

function Card({ titulo, hint, children, plegable }: { titulo: string; hint?: ReactNode; children: ReactNode; plegable?: boolean }) {
  if (plegable) {
    // Plegable, arranca cerrado.
    return (
      <details className={`${card} group`}>
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
          <h3 className="text-base font-semibold text-slate-100"><span className="mr-2 inline-block text-slate-500 transition-transform group-open:rotate-90">▸</span>{titulo}</h3>
          {hint && <span className="text-xs text-slate-400">{hint}</span>}
        </summary>
        <div className="mt-3 overflow-x-auto" role="region" aria-label={titulo} tabIndex={0}>{children}</div>
      </details>
    );
  }
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-100">{titulo}</h3>
        {hint && <span className="text-xs text-slate-400">{hint}</span>}
      </div>
      <div className="overflow-x-auto" role="region" aria-label={titulo} tabIndex={0}>{children}</div>
    </section>
  );
}

function Th({ children, tip, left }: { children: ReactNode; tip: string; left?: boolean }) {
  return (
    <th scope="col" className={left ? thL : th}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{children}</Tip>
    </th>
  );
}

function Tabla({ ids, children, pie }: { ids?: string; children: ReactNode; pie?: ReactNode }) {
  return (
    <table className="w-full min-w-[40rem] text-sm" data-ids={ids}>
      {children}
      {pie && <tfoot className="border-t border-slate-700 font-semibold text-slate-200">{pie}</tfoot>}
    </table>
  );
}

function Reventa({ filas }: { filas: ReventaFila[] }) {
  const [todos, setTodos] = useState(false);
  const total = sum(filas, (r) => r.valor);
  const porCat = useMemo(() => {
    const m = new Map<string, { n: number; v: number }>();
    for (const r of filas) { const e = m.get(r.categoria) ?? { n: 0, v: 0 }; e.n++; e.v += r.valor; m.set(r.categoria, e); }
    return [...m.entries()].map(([c, e]) => ({ c, ...e })).sort((a, b) => b.v - a.v);
  }, [filas]);
  const vis = todos ? filas : filas.slice(0, 25);
  return (
    <Card plegable titulo="Reventa · stock y valor en Odoo" hint="Sin política de inventario todavía: solo stock, costo y OC en camino">
      <p className="mb-3 text-sm text-slate-300">
        <Tip text="Stock disponible para uso (free_qty, el mismo de la columna «Cantidad disponible para uso» del Excel IN_Base) × costo estándar de cada producto de la categoría Reventa de Odoo, activos y archivados con stock. Es la misma lista de Test › Descargas de Compras > Reventa." className="cursor-help border-b border-dotted border-slate-600">Valor del stock de Reventa</Tip>: <b>${M(total)}M</b> en {filas.length} productos con stock.
      </p>
      <Tabla pie={<tr><td className={tdL}>Total</td><td className={td}>{filas.length}</td><td className={td}>{M(total)}</td></tr>}>
        <thead className="text-xs uppercase tracking-wide text-slate-400"><tr><Th left tip="Subcategoría de Reventa del producto en Odoo.">Categoría</Th><Th tip="Productos de la categoría con stock disponible mayor a cero.">Productos</Th><Th tip="Stock disponible × costo, en millones de pesos.">Stock $M</Th></tr></thead>
        <tbody>{porCat.map((c) => <tr key={c.c} className="border-t border-slate-800"><td className={tdL}>{c.c}</td><td className={td}>{c.n}</td><td className={td}>{M(c.v)}</td></tr>)}</tbody>
      </Tabla>
      <div className="mt-4">
        <Tabla>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr><Th left tip="Nombre del producto en Odoo.">Producto</Th><Th left tip="Subcategoría de Reventa.">Categoría</Th><Th tip="Stock disponible para uso de Odoo (free_qty).">Stock</Th><Th tip="Costo estándar del producto en Odoo.">Costo $</Th><Th tip="Stock × costo.">Valor $</Th><Th tip="Unidades pedidas en OC confirmadas que todavía no llegaron.">OC en camino</Th></tr></thead>
          <tbody>{vis.map((r) => <tr key={r.nombre} className="border-t border-slate-800"><td className={`${tdL} font-medium text-slate-200`}>{r.nombre}</td><td className={tdL}>{r.categoria}</td><td className={td}>{U(r.stock)}</td><td className={td}>{N(r.costo)}</td><td className={td}>{N(r.valor)}</td><td className={td}>{r.oc ? U(r.oc) : '–'}</td></tr>)}</tbody>
        </Tabla>
        {filas.length > 25 && <button type="button" className="mt-2 text-xs text-slate-300 underline" onClick={() => setTodos(!todos)}>{todos ? 'Ver solo los 25 de más valor' : `Ver los ${filas.length} productos`}</button>}
      </div>
    </Card>
  );
}

const ORIGEN_DISC: Record<DiscontinuadoFila['origen'], string> = { manual: 'Marcado a mano', escenarios: 'Del archivo de escenarios', archivado: 'Archivado en Odoo' };

function Discontinuados({ data, onCambio }: { data: InventarioInmovilizado; onCambio: () => Promise<void> }) {
  const [busca, setBusca] = useState('');
  const [guardando, setGuardando] = useState<string | null>(null);
  const [error, setError] = useState('');
  const editar = !!data.puedeEditar;
  const guardar = async (sku: string, discontinuado: boolean | null) => {
    setGuardando(sku);
    setError('');
    try {
      const r = await fetch('/api/inventario-discontinuados', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku, discontinuado }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo guardar');
      await onCambio();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(null);
    }
  };
  const q = busca.trim().toUpperCase();
  const sugeridos = q.length >= 2 ? (data.candidatos ?? []).filter((s) => s.toUpperCase().includes(q)).slice(0, 8) : [];
  const total = sum(data.discontinuados, (d) => d.valor);
  return (
    <Card plegable titulo={`Discontinuados · ${data.discontinuados.length} insumos`} hint={<>Su stock cuenta entero como inmovilizado: ${M(total)}M</>}>
      <p className="mb-3 text-xs text-slate-400">
        <Tip text="Sin marca manual, un insumo es discontinuado si venía marcado en el archivo de escenarios o si el producto está archivado en Odoo. La marca manual (Marcar / Quitar) manda sobre ese criterio y la ven todos." className="cursor-help border-b border-dotted border-slate-600">Cómo se decide</Tip>
        {editar ? ': marcá o quitá desde acá (la marca queda con tu usuario).' : '. Lo edita Compras.'}
      </p>
      {data.tablaDisponible === false && <p className="mb-3 rounded border border-yellow-800 bg-yellow-950/40 p-2 text-xs text-yellow-200">Falta crear la tabla de marcas en Supabase (docs/inventario-discontinuados.sql): hoy no se puede guardar.</p>}
      {error && <p className="mb-3 text-xs text-red-400">{error}</p>}
      {editar && (
        <div className="mb-4">
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar un insumo para marcarlo como discontinuado…" className="w-full max-w-md rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
          {sugeridos.length > 0 && (
            <ul className="mt-1 max-w-md divide-y divide-slate-800 rounded border border-slate-800">
              {sugeridos.map((s) => (
                <li key={s} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-slate-200">
                  <span>{s}</span>
                  <button type="button" disabled={guardando === s} onClick={() => guardar(s, true).then(() => setBusca(''))} className="rounded border border-slate-600 px-2 py-0.5 text-xs hover:bg-slate-800 disabled:opacity-50">Marcar</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Tabla>
        <thead className="text-xs uppercase tracking-wide text-slate-400"><tr><Th left tip="Nombre del producto en Odoo.">Insumo</Th><Th left tip="Categoría de materia prima.">Categoría</Th><Th tip="Stock disponible × costo, todo inmovilizado.">Valor $</Th><Th left tip="Por qué figura como discontinuado.">Origen de la marca</Th>{editar && <Th left tip="Quitar la marca o fijar que sí es discontinuado.">Acción</Th>}</tr></thead>
        <tbody>
          {data.discontinuados.map((d) => (
            <tr key={d.sku} className="border-t border-slate-800">
              <td className={`${tdL} font-medium text-slate-200`}>{d.sku}</td><td className={tdL}>{d.categoria}</td><td className={td}>{N(d.valor)}</td><td className={tdL}>{ORIGEN_DISC[d.origen]}</td>
              {editar && (
                <td className={tdL}>
                  <button type="button" disabled={guardando === d.sku} onClick={() => guardar(d.sku, d.origen === 'manual' ? null : false)} className="rounded border border-slate-600 px-2 py-0.5 text-xs hover:bg-slate-800 disabled:opacity-50">
                    {d.origen === 'manual' ? 'Volver al criterio por defecto' : 'Quitar'}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </Tabla>
    </Card>
  );
}

function Contenido() {
  const qc = useQueryClient();
  const q = useApiQuery<InventarioInmovilizado>(['inventario-inmovilizado'], '/api/inventario-inmovilizado');
  const [det, setDet] = useState<Detalle | null>(null);
  const [forzando, setForzando] = useState(false);
  const detRef = useRef<HTMLElement>(null);

  const forzar = async () => {
    setForzando(true);
    try {
      const r = await fetch('/api/inventario-inmovilizado?refresh=1');
      const j = await r.json();
      qc.setQueryData(['inventario-inmovilizado'], j?.data ?? j);
      await qc.invalidateQueries({ queryKey: ['inventario-inmovilizado'] });
    } finally {
      setForzando(false);
    }
  };

  const R: Fila[] = useMemo(() => (q.data?.rows ?? []).map((r) => ({ ...r, cost: r.co || 0, vp: Math.max(0, r.v), un: UN[r.un] ?? r.un })), [q.data]);
  const abrir = (title: string, rows: Fila[], gk?: Grupo) => {
    setDet({ title, rows, gk });
    requestAnimationFrame(() => detRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const a = useMemo(() => {
    const tot = sum(R, (r) => r.vp), inm = sum(R, (r) => r.im), idl = sum(R, (r) => r.id);
    const pol = R.filter((r) => POL.includes(r.g)), dentro = pol.filter((r) => r.g === 'rop' || r.g === 'ok');
    const rot = sum(R, (r) => r.cr) / (sum(R, (r) => r.sp) || 1);
    const absV = sum(R.filter((r) => r.m === 'abs'), (r) => r.im), dec = inm - absV;
    const ssr = pol.filter((r) => r.u < r.ss), falt = sum(ssr, (r) => Math.max(0, r.ss - r.u) * r.cost), work = tot - inm;
    const goal = 0.15, x = (inm - goal * tot) / (1 - goal), xd = Math.max(0, x - absV);
    const imRows = R.filter((r) => r.im > 0);
    const ccAll = imRows.filter((r) => r.oc + r.c3 > 0);
    const top = imRows.slice().sort((p, q2) => q2.im - p.im).slice(0, 20);
    const sinI = R.filter((r) => r.im <= 0), exs = imRows.filter((r) => r.vp - r.im > 0.5);
    const cats = [...new Set(R.map((r) => r.c))]
      .map((c) => {
        const rs = R.filter((r) => r.c === c);
        const fa = sum(rs, (r) => (r.g === 'ss' ? Math.max(0, r.ss - r.u) * r.cost : 0));
        return { c, rs, v: sum(rs, (r) => r.vp), id: sum(rs, (r) => r.id), im: sum(rs, (r) => r.im), fa, sm: sum(rs, (r) => r.smv), cr: sum(rs, (r) => r.cr), sp: sum(rs, (r) => r.sp) };
      })
      .sort((p, q2) => q2.v - p.v);
    return { nSku: R.length, tot, inm, idl, pol, dentro, rot, absV, dec, ssr, falt, work, goal, x, xd, imRows, ccAll, top, sinI, exs, cats };
  }, [R]);

  if (q.isError) return <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo cargar: {(q.error as Error).message}</p>;
  if (q.isLoading || !q.data) return <div className="h-48 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />;

  const { tot, inm, idl, pol, dentro, rot, absV, dec, ssr, falt, work, x, xd, imRows, ccAll, top, sinI, exs, cats } = a;
  const vivo = q.data.vivo;
  const comp = GR.map(([k, l, d]) => { const rs = R.filter((r) => r.g === k); return { k, l, d, n: rs.length, v: sum(rs, (r) => r.vp) }; });
  const mrow = (ks: string[], l: string, ind: boolean) => {
    const rs = imRows.filter((r) => ks.includes(r.m)), cc = rs.filter((r) => r.oc + r.c3 > 0);
    return { ks, l, ind, n: rs.length, im: sum(rs, (r) => r.im), cc: cc.length, ccV: sum(cc, (r) => r.oc + r.c3) };
  };
  const filasInm = [
    mrow(['sinmov', 'disc', 'noabs'], 'Requiere una decisión (no baja solo)', false),
    mrow(['sinmov'], MOT.sinmov!, true), mrow(['disc'], MOT.disc!, true), mrow(['noabs'], MOT.noabs!, true),
    mrow(['abs'], 'Se absorbe consumiendo (exceso que baja en menos de un año si no se compra)', false),
  ];
  const cie: { k: string; l: string; rs: Fila[]; v: number }[] = [
    { k: 'inm', l: 'Capital inmovilizado (los insumos del cuadro de arriba)', rs: imRows, v: inm },
    { k: 'sana', l: 'Parte necesaria de esos mismos insumos: lo que está por debajo del punto de pedido + 1 mes', rs: exs, v: sum(exs, (r) => r.vp - r.im) },
    { k: 'trab', l: 'Insumos sin inmovilizado: stock dentro de la política, bajo seguridad o bajo punto de pedido, agotándose', rs: sinI.filter((r) => r.vp > 0), v: sum(sinI, (r) => r.vp) },
    { k: 'cero', l: 'Insumos sin stock o con stock valuado en $0', rs: sinI.filter((r) => !(r.vp > 0)), v: 0 },
  ];
  const sinc = R.filter((r) => !['A', 'B', 'C'].includes(r.k));
  const abcRow = (k: string) => {
    const rs = pol.filter((r) => r.k === k), n = POL.map((s) => rs.filter((r) => r.g === s).length);
    const pp = sum(rs, (r) => r.pp * r.cost), dv = pp ? (sum(rs, (r) => r.v) - pp) / pp : 0;
    return { k, rs, n, dv, im: sum(rs, (r) => r.im) };
  };
  const abc = ['A', 'B', 'C'].map(abcRow);
  const ppT = sum(pol, (r) => r.pp * r.cost), dvT = ppT ? (sum(pol, (r) => r.v) - ppT) / ppT : 0;
  const faT = sum(cats, (c) => c.fa), maxCat = cats[0]?.v || 1;
  const cat = det?.title.startsWith('@cat:') ? cats.find((c) => c.c === det.title.slice(5)) : undefined;
  const w = (v: number) => `${(v / (tot || 1)) * 100}%`;
  const act = (e: React.KeyboardEvent, fn: () => void) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  const trCls = 'cursor-pointer border-t border-slate-800 hover:bg-slate-800/40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-slate-400';

  const reventaFilas = q.data?.reventa ?? [];
  const totReventa = sum(reventaFilas, (r) => r.valor);
  const kp: [string, string, string, string][] = [
    ['Valor del inventario', `$${M(tot + totReventa)}M`, `MP $${M(tot)}M (${a.nSku}) + reventa $${M(totReventa)}M (${reventaFilas.length}) · hoy`, `Stock disponible para uso de Odoo (free_qty) × costo, de Materia Prima ($${M(tot)}M, ${a.nSku} insumos) y Reventa ($${M(totReventa)}M, ${reventaFilas.length} productos con stock), activos y archivados con stock. Es el mismo valor del stock de Compras › Plan de ventas y compras MP. El capital inmovilizado, el ideal y los % de abajo son solo de Materia Prima (la reventa no tiene política todavía).`],
    ['Ideal según política', `$${M(idl)}M`, 'Seguridad + medio mes de consumo', 'Suma de (seguridad + medio mes de consumo proyectado) × costo de cada insumo.'],
    ['Capital inmovilizado', `$${M(inm)}M`, `${P(inm / tot)} del inventario`, 'Sin movimiento 3+ meses, discontinuado, y el exceso sobre el punto de pedido + 1 mes de consumo.'],
    ['Dentro de la política', P(dentro.length / (pol.length || 1)), `${dentro.length} de ${pol.length} con política`, 'Insumos con política cuyo stock + OC en camino está entre el punto de pedido y el punto de pedido + 1 mes (o bajo el punto de pedido pero sobre la seguridad).'],
    ['Rotación real', `${rot.toLocaleString('es-AR', { maximumFractionDigits: 1 })} veces/año`, 'Consumo 12 meses ÷ stock promedio jul–nov', 'Consumo de 12 meses ($) ÷ stock promedio de jul–nov ($). Consumo y stock promedio salen de la política cargada (escenarios v8); no se recalculan día a día con Odoo.'],
  ];

  const detalle = det && (() => {
    if (cat) {
      return (
        <>
          <h3 className="text-base font-semibold text-slate-100">{cat.c} · estamos en ${M(cat.v)}M · sobra ${M(cat.im)}M · falta ${M(cat.fa)}M · objetivo de referencia ${M(cat.id)}M</h3>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[40rem] text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-400"><tr><Th left tip="Grupo de la política dentro de la categoría.">Grupo</Th><Th tip="Insumos de la categoría en ese grupo.">Insumos</Th><Th tip="Stock disponible × costo, en millones.">Stock $M</Th><Th tip="Capital inmovilizado de esos insumos, en millones.">Sobra $M</Th><Th tip="Para los que están bajo seguridad: (seguridad − stock) × costo, en millones.">Falta $M</Th><Th left tip="Acción sugerida para el grupo.">Qué hay que hacer</Th></tr></thead>
            <tbody>{GR.map(([g, l]) => {
              const rs = cat.rs.filter((r) => r.g === g); if (!rs.length) return null;
              const so = sum(rs, (r) => r.im), fa = sum(rs, (r) => (r.g === 'ss' ? Math.max(0, r.ss - r.u) * r.cost : 0));
              const QH: Record<Grupo, string> = { ss: 'Reponer hasta la seguridad (ver si la OC en camino alcanza)', rop: 'Emitir la OC', ok: 'Nada', ex: 'No comprar hasta que se consuma', ag: 'Consumir hasta agotar', sc: 'Decidir: vender, devolver, reutilizar o dar de baja', no: 'Nada', nv: 'Cargar su política (seguridad, punto de pedido, consumo) o confirmar si es un insumo ya listado con otro nombre' };
              const go = () => abrir(`${cat.c} · ${l}`, rs, g);
              return <tr key={g} tabIndex={0} className={trCls} onClick={go} onKeyDown={(e) => act(e, go)}><td className={tdL}><Sw g={g} />{l}</td><td className={td}>{rs.length}</td><td className={td}>{M(sum(rs, (r) => r.vp))}</td><td className={td}>{so > 0.5 ? M(so) : '–'}</td><td className={td}>{fa > 0.5 ? M(fa) : '–'}</td><td className={tdL}>{QH[g]}</td></tr>;
            })}</tbody></table></div>
          <p className="mt-2 text-xs text-slate-400">Clic en un grupo para ver cada insumo con su objetivo, dónde estamos y cuánto falta o sobra, en sus propias unidades.</p>
        </>
      );
    }
    const g = det.gk ? GV[det.gk] : undefined;
    if (g) {
      const zs = (r: Fila) => g.zu(r) * r.cost;
      const rows = det.rows.slice().sort((p, q2) => zs(q2) - zs(p) || q2.vp - p.vp);
      const cub = det.gk === 'ss' ? ` · ${rows.filter((r) => r.u + r.oe >= r.ss).length} cubiertos con OC en camino · ${rows.filter((r) => r.u + r.oe < r.ss).length} hay que pedir` : '';
      const sb = (t: string) => <span className="block text-[11px] font-normal normal-case tracking-normal text-slate-500">{t}</span>;
      return (
        <>
          <h3 className="text-base font-semibold text-slate-100">{det.title} · {rows.length} insumos · {g.z.toLowerCase()} ${M(sum(rows, zs))}M{cub}</h3>
          <div className="mt-3 max-h-[28rem] overflow-auto" role="region" aria-label="Detalle de insumos" tabIndex={0}><table className="w-full min-w-[56rem] text-sm">
            <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr>
              <Th left tip="Nombre del producto de materia prima en Odoo (cruzado por nombre o por la equivalencia confirmada por Compras).">Insumo</Th><Th left tip="Categoría de materia prima del insumo en el archivo de escenarios.">Categoría</Th><Th tip="Clase ABC del insumo según su consumo en $ (A = el que más pesa). 'Sin consumo' = no tiene consumo proyectado.">Clase</Th><Th tip={`Nivel al que debería estar el insumo en este grupo: ${g.obj.toLowerCase()} (de la política del escenario: seguridad, punto de pedido y consumo proyectado).`}>Objetivo{sb(g.obj)}</Th><Th tip={`Dónde está hoy el insumo: ${g.est.toLowerCase()}. El stock sale de Odoo (qty_available); las OC en camino, de las líneas de compra confirmadas que faltan recibir.`}>Estamos en{sb(g.est)}</Th>
              <Th tip={`${g.z} en las unidades del propio insumo. ${g.note}`}>{g.z}{sb('cantidad')}</Th><Th tip={`${g.z} × costo del insumo, para poder sumar entre insumos.`}>{g.z}{sb('$')}</Th><Th left tip={`Qué hay que hacer con este insumo según su grupo (${g.ah.toLowerCase()}).`}>{g.ah}</Th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.s} className="border-t border-slate-800"><td className="px-3 py-2 text-left font-medium text-slate-200">{r.s}</td><td className={tdL}>{r.c}</td><td className={td}>{r.k}</td>
                <td className={td}>{g.objV(r)}</td><td className={td}>{U(g.estV(r), r.un)}</td><td className={td}>{g.zu(r) ? U(g.zu(r), r.un) : '–'}</td><td className={td}>{zs(r) ? N(zs(r)) : '–'}</td><td className={tdL}>{g.act(r)}</td></tr>
            ))}</tbody></table></div>
          <p className="mt-2 text-xs text-slate-400">{g.note} Las unidades son las de cada insumo (m, kg, u…); el total del grupo va en $ porque las unidades no se pueden sumar entre insumos.</p>
        </>
      );
    }
    const rows = det.rows.slice().sort((p, q2) => q2.im - p.im || q2.vp - p.vp);
    return (
      <>
        <h3 className="text-base font-semibold text-slate-100">{det.title} · {rows.length} insumos · stock ${M(sum(rows, (r) => r.vp))}M · inmovilizado ${M(sum(rows, (r) => r.im))}M</h3>
        <div className="mt-3 max-h-[28rem] overflow-auto" role="region" aria-label="Detalle de insumos" tabIndex={0}><table className="w-full min-w-[56rem] text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr>
            <Th left tip="Nombre del producto de materia prima en Odoo (cruzado por nombre o por la equivalencia confirmada por Compras).">Insumo</Th><Th left tip="Categoría de materia prima del insumo en el archivo de escenarios.">Categoría</Th><Th tip="Clase ABC del insumo según su consumo en $ (A = el que más pesa). 'Sin consumo' = no tiene consumo proyectado.">Clase</Th><Th left tip="Grupo de la política en el que cae hoy: bajo seguridad, bajo punto de pedido, en rango, exceso, agotándose o sin consumo.">Estado</Th><Th tip="Stock disponible de Odoo (qty_available) × costo estándar del producto.">Stock $</Th><Th tip="Lo que sobra y está parado: todo el stock si no se mueve hace 3+ meses o está discontinuado; en el exceso, lo que supera el punto de pedido + 1 mes de consumo (sólo lo que ya está en stock).">Inmovilizado $</Th>
            <Th left tip="Por qué sobra: sin movimiento 3+ meses y discontinuado vienen marcados en los datos fijos de escenarios MP; 'se absorbe consumiendo' si el exceso se consume en menos de 12 meses al consumo proyectado.">Motivo</Th><Th tip="Stock hoy ÷ consumo mensual proyectado del escenario.">Cobertura (meses)</Th><Th tip="Unidades pedidas en OC confirmadas de Odoo que todavía no llegaron × costo.">OC en camino $</Th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.s} className="border-t border-slate-800"><td className="px-3 py-2 text-left font-medium text-slate-200">{r.s}</td><td className={tdL}>{r.c}</td><td className={td}>{r.k}</td>
              <td className={tdL}><Sw g={r.g} />{GL[r.g]}</td><td className={td}>{N(r.vp)}</td><td className={td}>{r.im ? N(r.im) : '–'}</td><td className={tdL}>{MOT[r.m] || ''}</td>
              <td className={td}>{r.cob == null ? '–' : r.cob.toLocaleString('es-AR')}</td><td className={td}>{r.oc ? N(r.oc) : '–'}</td></tr>
          ))}</tbody></table></div>
      </>
    );
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          La lista de insumos es la de Odoo (la misma de Test › Descargas de Compras: Materia Prima activa y archivada con stock), con stock, costo y OC en camino en vivo. Política, consumo proyectado y clase ABC: no salen de Odoo: están cargados fijos en la web (escenarios MP) para {vivo.cruzados} insumos. {vivo.nuevos > 0 && <>{vivo.nuevos} insumos de Odoo no tienen política cargada: entran como «Nuevo en Odoo, sin política». </>}
          {!vivo.conOdoo && <b className="ml-1 text-status-yellow">Odoo no respondió: se muestra la foto.</b>}
        </p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={forzar} disabled={forzando} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">
            {forzando ? 'Sincronizando…' : 'Forzar sincronización'}
          </button>
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        </div>
      </div>

      <section className="space-y-3 rounded-lg border border-slate-800 border-l-4 border-l-sky-500 bg-slate-900 p-4">
        <p className="max-w-[95ch] text-base leading-relaxed text-slate-200">
          Según la política de inventario, el stock de materia prima debería rondar <b>${M(idl)}M</b>. Hoy tenemos <b>${M(tot)}M</b>: sobran <b>${M(inm)}M</b> de capital inmovilizado y, al mismo tiempo, faltan <b>${M(falt)}M</b> en {ssr.length} insumos que están por debajo de su stock de seguridad.
        </p>
        <div className="pt-6"><div className="relative flex h-6 rounded bg-slate-800">
          <i className="block h-full bg-emerald-500" style={{ width: w(work) }} title={`Stock necesario $${M(work)}M`} />
          <i className="block h-full bg-amber-400" style={{ width: w(absV) }} title={`Sobra y baja sola $${M(absV)}M`} />
          <i className="block h-full bg-red-500" style={{ width: w(dec) }} title={`Sobra y requiere una decisión $${M(dec)}M`} />
          <span className="absolute -bottom-1.5 -top-1.5 border-l-2 border-dashed border-slate-200" style={{ left: w(idl) }}><span className="absolute -top-5 left-1 whitespace-nowrap text-xs text-slate-200">Objetivo ${M(idl)}M</span></span>
        </div></div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
          {([['bg-emerald-500', 'Stock necesario', work, 'lo que la producción usa'], ['bg-amber-400', 'Sobra y baja sola', absV, 'exceso que se consume en menos de un año si no se compra más'],
            ['bg-red-500', 'Sobra y requiere una decisión', dec, 'sin movimiento, discontinuado o exceso de más de un año: vender, devolver, reutilizar o dar de baja'],
            ['bg-orange-500', 'Falta', falt, `${ssr.length} insumos debajo de la seguridad: riesgo de quiebre`]] as [string, string, number, string][]).map(([c, l, v, n]) => (
            <div key={l} className="grid gap-0.5 rounded-md border border-slate-800 p-2.5 text-xs text-slate-400">
              <span><span aria-hidden="true" className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm ${c}`} />{l}</span><b className="text-xl font-medium tabular-nums text-slate-100">${M(v)}M</b><span>{n}</span>
            </div>))}
        </div>
        <div className="rounded-md bg-sky-950/40 p-3 text-sm text-slate-200">
          <b>Meta propuesta (a validar con el plan de acción):</b> bajar el capital inmovilizado del <b>{P(inm / tot)}</b> del inventario al <b>15%</b> a fines de 2027. Con los números de hoy, eso implica sacar unos <b>${M(x)}M</b> de inmovilizado: los ${M(absV)}M que bajan solos consumiendo y además unos <b>${M(xd)}M</b> de los ${M(dec)}M que requieren una decisión ({P(dec ? xd / dec : 0)}). Por eso la meta depende del plan de acción sobre ese segundo grupo.
        </div>
      </section>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
        {kp.map(([l, v, n, tip]) => (
          <Tip key={l} text={tip} className="block h-full cursor-help"><div className="grid h-full grid-rows-[auto_auto_1fr] gap-1 rounded-lg border border-slate-800 bg-slate-900 p-3"><span className="text-xs text-slate-400">{l}</span><span className="text-2xl font-medium tabular-nums text-slate-100">{v}</span><span className="text-xs text-slate-400">{n}</span></div></Tip>
        ))}
      </section>

      <Card titulo={`N1 · Los ${R.length} SKUs del archivo`} hint="Clic en un grupo o en un color de la barra para ver los insumos">
        <div className="mb-3 flex h-5 min-w-[40rem] overflow-hidden rounded">
          {comp.filter((c) => c.n).map((c) => (
            <i key={c.k} tabIndex={0} role="button" className={`block h-full cursor-pointer ${GC[c.k]}`} style={{ flex: c.n }} title={`${c.l}: ${c.n} SKUs`} onClick={() => abrir(c.l, R.filter((r) => r.g === c.k), c.k)} onKeyDown={(e) => act(e, () => abrir(c.l, R.filter((r) => r.g === c.k), c.k))} />
          ))}
        </div>
        <Tabla pie={<tr><td className={tdL}>Total</td><td className={td}>{R.length}</td><td className={td}>100%</td><td className={td}>{M(tot)}</td><td className={tdL}>{dentro.length} dentro de {pol.length} con política = {P(dentro.length / (pol.length || 1))}</td></tr>}>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr>
            <Th left tip="Grupo de la política en el que cae cada insumo hoy. Clic en la fila para ver los insumos.">Grupo</Th><Th tip="Cantidad de insumos del archivo en ese grupo.">SKUs</Th><Th tip="Parte de los insumos del archivo.">%</Th><Th tip="Stock disponible para uso de Odoo (free_qty) × costo, en millones de pesos.">Stock $M</Th><Th left tip="Si la política de inventario aplica a ese grupo (seguridad, punto de pedido, máximo).">Política</Th></tr></thead>
          <tbody>{comp.map((c) => { const go = () => abrir(c.l, R.filter((r) => r.g === c.k), c.k); return (
            <tr key={c.k} tabIndex={0} className={trCls} onClick={go} onKeyDown={(e) => act(e, go)}><td className={tdL}><Sw g={c.k} />{c.l}</td><td className={td}>{c.n}</td><td className={td}>{P(c.n / (R.length || 1))}</td><td className={td}>{M(c.v)}</td><td className={tdL}>{c.d}</td></tr>); })}</tbody>
        </Tabla>
      </Card>

      <Card titulo="N1 · Capital inmovilizado: de qué está hecho" hint="Clic en una fila para ver los insumos">
        <Tabla pie={<tr><td className={tdL}>Total</td><td className={td}>{imRows.length}</td><td className={td}>{M(inm)}</td><td className={td}>100%</td><td className={td}>{ccAll.length} · ${M(sum(ccAll, (r) => r.oc + r.c3))} M</td></tr>}>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr>
            <Th left tip="Por qué sobra: sin movimiento 3+ meses y discontinuado vienen marcados en los datos fijos de escenarios MP; 'se absorbe consumiendo' si el exceso se consume en menos de 12 meses al consumo proyectado.">Motivo</Th><Th tip="Insumos con capital inmovilizado en ese motivo.">SKUs</Th><Th tip="Parte del stock que sobra, en millones de pesos.">Inmovilizado $M</Th><Th tip="Parte del total inmovilizado.">%</Th><Th tip="Insumos inmovilizados que igual tienen compras: OC en camino en Odoo más el escenario de compras dic–feb.">Con compras en curso</Th></tr></thead>
          <tbody>{filasInm.map((f) => { const go = () => abrir(`Inmovilizado · ${f.ks.length > 1 ? 'Requiere una decisión' : MOT[f.ks[0] ?? '']}`, imRows.filter((r) => f.ks.includes(r.m))); return (
            <tr key={f.ks.join()} tabIndex={0} className={`${trCls} ${f.ind ? '' : 'bg-slate-950/40'}`} onClick={go} onKeyDown={(e) => act(e, go)}>
              <td className={tdL}>{f.ind ? <span className="pl-4">{f.l}</span> : <b>{f.l}</b>}</td><td className={td}>{f.n}</td><td className={td}>{M(f.im)}</td><td className={td}>{P(f.im / (inm || 1))}</td><td className={td}>{f.cc} · ${M(f.ccV)} M</td></tr>); })}</tbody>
        </Tabla>
        <p className="mt-3 text-sm">
          <button type="button" className="text-sky-400 underline" onClick={() => abrir('Top 20 del capital inmovilizado', top)}>Los 20 insumos con más inmovilizado explican el {P(sum(top, (r) => r.im) / (inm || 1))} del total</button>
          <span className="mx-2 text-slate-600">·</span>
          <button type="button" className="text-status-yellow underline" onClick={() => abrir('Inmovilizados con compras en curso', ccAll)}>{ccAll.length} insumos inmovilizados tienen compras en curso: ${M(sum(ccAll, (r) => r.oc + r.c3))}M entrando (OC en camino) o en el escenario de dic–feb</button>
        </p>
        <h4 className="mb-2 mt-5 text-sm font-semibold text-slate-100">Cómo cierra el inventario <span className="ml-2 text-xs font-normal text-slate-400">Clic en una fila para ver los insumos</span></h4>
        <Tabla pie={<tr><td className={tdL}>Valor del inventario</td><td className={td}>{R.length}</td><td className={td}>{M(sum(cie, (c) => c.v))}</td><td className={td}>100%</td></tr>}>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr><Th left tip="Las cuatro partes que suman el valor total del inventario.">Parte</Th><Th tip="Cantidad de insumos en esa parte.">SKUs</Th><Th tip="Stock valuado a costo, en millones de pesos.">$M</Th><Th tip="Parte del valor total del inventario.">%</Th></tr></thead>
          <tbody>{cie.map((c) => { const go = () => abrir(c.l, c.rs); return (
            <tr key={c.k} tabIndex={0} className={trCls} onClick={go} onKeyDown={(e) => act(e, go)}><td className="px-3 py-2 text-left">{c.l}</td><td className={td}>{c.k === 'sana' ? `${c.rs.length} de los ${imRows.length}` : c.rs.length}</td><td className={td}>{M(c.v)}</td><td className={td}>{P(c.v / (tot || 1))}</td></tr>); })}</tbody>
        </Tabla>
      </Card>

      <Card titulo="N1 · N2.2 · Ajuste a la política por clase ABC" hint={<>{POL.map((s) => <span key={s} className="mr-3"><Sw g={s} />{GL[s]}</span>)}</>}>
        <Tabla pie={<tr><td className={tdL}>Total</td><td className={tdL} />{POL.map((s) => <td key={s} className={td}>{pol.filter((r) => r.g === s).length}</td>)}<td className={td}>{dvT > 0 ? '+' : ''}{P(dvT)}</td><td className={td}>{M(inm)}</td></tr>}>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr>
            <Th left tip="Clase ABC por peso del consumo en $. Sólo entran los insumos que tienen política de reposición.">Clase</Th><Th left tip="Proporción de insumos de la clase en cada estado (los colores de la leyenda).">Distribución</Th>{POL.map((s) => <Th key={s} tip={ ({ss:'Insumos de la clase con stock disponible por debajo del stock de seguridad.',rop:'Stock + OC en camino por debajo del punto de pedido (consumo durante el lead time + seguridad): hay que emitir OC.',ok:'Stock + OC en camino entre el punto de pedido y el punto de pedido + 1 mes de consumo.',ex:'Stock + OC en camino por encima del punto de pedido + 1 mes de consumo.'} as Record<string,string>)[s]! }>{GL[s]}</Th>)}
            <Th tip="Stock hoy contra el punto de pedido, valuado a costo: cuánto por encima (+) o por debajo (−) está la clase de su política.">Desvío</Th><Th tip="Capital inmovilizado de la clase, en millones de pesos.">Sobra $M</Th></tr></thead>
          <tbody>{abc.map((f) => (
            <tr key={f.k} className="border-t border-slate-800"><td className="px-3 py-2 text-left font-medium"><button type="button" className={link} onClick={() => abrir(`Clase ${f.k} · capital inmovilizado`, f.rs.filter((r) => r.im > 0))}>{f.k}</button></td>
              <td className="px-3 py-2"><div className="flex h-3 w-40 overflow-hidden rounded">{POL.map((s, i) => f.n[i] ? <i key={s} className={`block h-full ${GC[s]}`} style={{ flex: f.n[i] }} title={`${GL[s]}: ${f.n[i]}`} /> : null)}</div></td>
              {f.n.map((n, i) => <td key={i} className={td}><button type="button" className={link} onClick={() => abrir(`Clase ${f.k} · ${GL[POL[i]!]}`, f.rs.filter((r) => r.g === POL[i]!), POL[i]!)}>{n}</button></td>)}
              <td className={`${td} ${f.dv < 0 ? 'text-status-red' : 'text-sky-400'}`}>{f.dv > 0 ? '+' : ''}{P(f.dv)}</td><td className={td}>{M(f.im)}</td></tr>))}
            <tr className="border-t border-slate-800"><td className={tdL}><button type="button" className={link} onClick={() => abrir('Sin consumo / no se repone', sinc.filter((r) => r.im > 0))}>Sin consumo / no se repone</button></td><td className="px-3 py-2 text-left text-slate-400" colSpan={6}>{sinc.length} SKUs fuera de la política</td><td className={td}>{M(sum(sinc, (r) => r.im))}</td></tr>
          </tbody>
        </Tabla>
      </Card>

      <Card plegable titulo="N2.1 · N2.3 · N2.4 · Inventario por categoría ($M)" hint="Ordenado por valor · clic en una categoría para ver sus grupos, o en Sobra / Falta para ver los insumos">
        <Tabla pie={<tr><td className={tdL}>Total</td><td className={td}>{M(tot)}</td><td className={td}>{M(inm)}</td><td className={td}>{M(faT)}</td><td className={td}>{M(idl)}</td><td className={td}>{P(inm / (tot || 1))}</td><td className={td}>{P(sum(R, (r) => r.smv) / (tot || 1))}</td><td className={td}>{rot.toLocaleString('es-AR', { maximumFractionDigits: 1 })}</td></tr>}>
          <thead className="text-xs uppercase tracking-wide text-slate-400"><tr>
            <Th left tip="Categoría de materia prima del insumo en el archivo de escenarios.">Categoría</Th><Th tip="Stock disponible × costo.">Estamos en</Th><Th tip="Capital inmovilizado de la categoría.">Sobra</Th><Th tip="Lo que falta para llegar al stock de seguridad de los insumos que están por debajo.">Falta</Th>
            <Th tip="Seguridad + medio mes de consumo, a costo de hoy.">Objetivo</Th><Th tip="Inmovilizado ÷ stock de la categoría.">% sobra</Th><Th tip="Stock de insumos sin movimiento 3+ meses ÷ stock de la categoría.">% sin mov.</Th><Th tip="Consumo de 12 meses ÷ stock promedio (dato del libro).">Rotación</Th></tr></thead>
          <tbody>{cats.map((c) => (
            <tr key={c.c} tabIndex={0} className={trCls} onClick={() => abrir(`@cat:${c.c}`, c.rs)} onKeyDown={(e) => act(e, () => abrir(`@cat:${c.c}`, c.rs))}>
              <td className={tdL}>{c.c}</td>
              <td className={td}><span className="mr-2 inline-block h-1.5 w-16 overflow-hidden rounded bg-slate-800 align-middle"><i className="block h-full bg-sky-500" style={{ width: `${(c.v / maxCat) * 100}%` }} /></span>{M(c.v)}</td>
              <td className={`${td} ${c.im >= 5e4 ? 'text-sky-400' : ''}`} onClick={(e) => { if (c.im >= 5e4) { e.stopPropagation(); abrir(`${c.c} · Sobra (capital inmovilizado)`, R.filter((r) => r.c === c.c && r.im > 0)); } }}>{c.im >= 5e4 ? <span className={link}>{M(c.im)}</span> : '–'}</td>
              <td className={`${td} ${c.fa >= 5e4 ? 'text-status-red' : ''}`} onClick={(e) => { if (c.fa >= 5e4) { e.stopPropagation(); abrir(`${c.c} · Bajo seguridad`, R.filter((r) => r.c === c.c && r.g === 'ss'), 'ss'); } }}>{c.fa >= 5e4 ? <span className={link}>{M(c.fa)}</span> : '–'}</td>
              <td className={`${td} text-slate-400`}>{M(c.id)}</td><td className={td}>{P(c.v ? c.im / c.v : 0)}</td><td className={td}>{P(c.v ? c.sm / c.v : 0)}</td>
              <td className={td}>{c.sp ? (c.cr / c.sp).toLocaleString('es-AR', { maximumFractionDigits: 1 }) : '–'}</td></tr>))}</tbody>
        </Tabla>
      </Card>

      {det && detalle && (
        <section ref={detRef} className={`${card} scroll-mt-4`} aria-label="Detalle">
          <div className="mb-2 flex justify-end"><button type="button" className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800" onClick={() => setDet(null)}>Cerrar</button></div>
          {detalle}
        </section>
      )}

      <Discontinuados data={q.data} onCambio={forzar} />
      <Reventa filas={q.data.reventa} />
    </div>
  );
}

export default function InventarioInmovilizadoApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
