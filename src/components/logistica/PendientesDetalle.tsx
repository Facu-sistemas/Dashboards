import { Fragment, useEffect, useState } from 'react';
import type { LineaPendiente } from '@/lib/odoo/despachos';

type Familia = LineaPendiente['familia'];
type Filtro = 'todos' | 'disponibles' | 'faltan' | 'por-aprobar';
type Agrupar = 'no' | 'cliente' | 'producto';
type Orden = 'cliente' | 'localidad' | 'pedido' | 'producto' | 'pendiente' | 'disponible' | 'falta' | 'ue' | 'fechaConfirmacion' | 'op' | 'estado';

/** Evento que manda la tarjeta de arriba (Colchones / Sillones) al tocarla. */
export const EVENTO_FAMILIA = 'pendientes:familia';

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');
const NOMBRE: Record<Familia, string> = { colchones: 'Colchones', sillones: 'Sillones' };
const COLOR_ESTADO: Record<LineaPendiente['estado'], string> = { Disponible: 'text-status-green', Parcial: 'text-status-yellow', 'Falta fabricar': 'text-status-red' };

function textoOp(l: LineaPendiente): string {
  if (!l.op) return '—';
  if (l.op.estado === 'sin-op') return 'Sin OP';
  if (l.op.estado === 'sin-planificar') return 'Sin fecha';
  return `${fecha(l.op.fecha)}${l.op.estado === 'vencida' ? ' · vencida' : ''}`;
}
const vinculoOp = (l: LineaPendiente) => (!l.op?.vinculo ? '' : l.op.vinculo === 'pedido' ? 'OP del pedido' : 'OP de la variante (referencia, no asignada al pedido)');

/** Cuánto aporta la línea al filtro elegido, en unidades físicas. */
const unidades = (l: LineaPendiente, f: Filtro) => (f === 'disponibles' ? l.disponible : f === 'faltan' ? l.falta : f === 'por-aprobar' ? (l.porAprobar ? l.pendiente : 0) : l.pendiente);

export default function PendientesDetalle({ lineas, corte, totales, ajuste }: { lineas: LineaPendiente[]; corte: string; totales: Record<Familia, { pendiente: number; disponible: number }>; ajuste: Record<Familia, { pendiente: number; disponible: number }> }) {
  const [fam, setFam] = useState<Familia>('colchones');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [agrupar, setAgrupar] = useState<Agrupar>('no');
  const [busca, setBusca] = useState('');
  const [orden, setOrden] = useState<{ k: Orden; desc: boolean }>({ k: 'fechaConfirmacion', desc: false });
  useEffect(() => {
    const alElegir = (e: Event) => {
      setFam((e as CustomEvent<Familia>).detail);
      setFiltro('todos');
    };
    window.addEventListener(EVENTO_FAMILIA, alElegir);
    return () => window.removeEventListener(EVENTO_FAMILIA, alElegir);
  }, []);

  const esUe = fam === 'sillones';
  const unidad = esUe ? 'UE' : 'un.';
  const deFamilia = lineas.filter((l) => l.familia === fam);
  // Las tarjetas miden colchones en unidades y sillones en UE: `ue` vale 1 en colchones.
  const suma = (ls: LineaPendiente[], f: Filtro) => ls.reduce((a, l) => a + unidades(l, f) * l.ue, 0);
  const tot = { todos: suma(deFamilia, 'todos'), disponibles: suma(deFamilia, 'disponibles'), faltan: suma(deFamilia, 'faltan'), aprobar: suma(deFamilia, 'por-aprobar') };
  const cierra = Math.abs(tot.todos + ajuste[fam].pendiente - totales[fam].pendiente) < 0.01 && Math.abs(tot.disponibles + ajuste[fam].disponible - totales[fam].disponible) < 0.01;

  const q = busca.trim().toLowerCase();
  const clave = (l: LineaPendiente): string | number => {
    switch (orden.k) {
      case 'ue': return l.pendiente * l.ue;
      case 'op': return l.op?.fecha ?? (l.op ? '9999' : '');
      case 'pendiente': case 'disponible': case 'falta': return l[orden.k];
      default: return l[orden.k];
    }
  };
  const filas = deFamilia
    .filter((l) => unidades(l, filtro) > 0)
    .filter((l) => !q || [l.cliente, l.localidad, l.pedido, l.producto, l.op?.nombre ?? ''].some((t) => t.toLowerCase().includes(q)))
    .sort((a, b) => {
      const x = clave(a);
      const y = clave(b);
      const c = typeof x === 'number' ? x - Number(y) : x.localeCompare(String(y), 'es');
      return (orden.desc ? -c : c) || a.id - b.id;
    });
  const grupos = new Map<string, LineaPendiente[]>();
  if (agrupar !== 'no') for (const l of filas) grupos.set(l[agrupar], [...(grupos.get(l[agrupar]) ?? []), l]);
  const gruposOrden = [...grupos].sort((a, b) => suma(b[1], filtro) - suma(a[1], filtro) || a[0].localeCompare(b[0], 'es'));

  function exportar() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const num = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
    const cab = ['Cliente', 'Localidad', 'Pedido', 'Producto', 'Pendiente (un.)', 'Disponible asignable (un.)', 'Falta (un.)', ...(esUe ? ['UE por unidad', 'Pendiente (UE)', 'Disponible (UE)', 'Falta (UE)'] : []), 'Confirmación', 'Aprobación', 'Estado', 'OP', 'Fecha OP', 'Estado OP', 'Vínculo de la OP'];
    const cuerpo = filas.map((l) => [l.cliente, l.localidad, l.pedido, l.producto, num(l.pendiente), num(l.disponible), num(l.falta), ...(esUe ? [num(l.ue), num(l.pendiente * l.ue), num(l.disponible * l.ue), num(l.falta * l.ue)] : []), fecha(l.fechaConfirmacion), l.porAprobar ? 'Por aprobar' : 'Confirmado', l.estado, l.op?.nombre ?? '', fecha(l.op?.fecha ?? null), l.op?.estado ?? '', vinculoOp(l)]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [cab, ...cuerpo].map((f) => f.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `pendientes-${fam}-${filtro}-${corte}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const boton = (id: Filtro, texto: string, valor: number, hint: string) => (
    <button key={id} type="button" title={hint} aria-pressed={filtro === id} onClick={() => setFiltro(id)} className={`rounded border px-3 py-1.5 text-sm font-medium ${filtro === id ? 'border-brand-500 bg-brand-500/20 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>
      {texto} · {n0.format(valor)}{esUe ? ' UE' : ''}
    </button>
  );
  const th = (k: Orden, texto: string, hint: string, der = false) => (
    <th className={`px-2 py-2 font-medium ${der ? 'text-right' : 'text-left'}`} title={hint} aria-sort={orden.k === k ? (orden.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className="hover:text-slate-200" onClick={() => setOrden((o) => ({ k, desc: o.k === k ? !o.desc : der }))}>{texto}{orden.k === k ? (orden.desc ? ' ↓' : ' ↑') : ''}</button>
    </th>
  );
  const columnas = esUe ? 11 : 10;
  const fila = (l: LineaPendiente) => (
    <tr key={l.id} className="border-b border-slate-800/60 text-slate-300">
      <td className="px-2 py-2">{l.cliente}</td>
      <td className="px-2 py-2 text-slate-400">{l.localidad || '—'}</td>
      <td className="whitespace-nowrap px-2 py-2">{l.pedido}{l.porAprobar && <span className="ml-1 text-xs text-status-yellow" title="Pedido pendiente de aprobación: todavía no está confirmado.">por aprobar</span>}</td>
      <td className="px-2 py-2">{l.producto}</td>
      <td className="px-2 py-2 text-right tabular-nums">{n2.format(l.pendiente)}</td>
      {esUe && <td className="px-2 py-2 text-right tabular-nums">{n2.format(l.pendiente * l.ue)}</td>}
      <td className="px-2 py-2 text-right tabular-nums">{n2.format(l.disponible)}</td>
      <td className="px-2 py-2 text-right tabular-nums">{n2.format(l.falta)}</td>
      <td className="whitespace-nowrap px-2 py-2">{fecha(l.fechaConfirmacion)}</td>
      <td className={`whitespace-nowrap px-2 py-2 ${l.op?.estado === 'vencida' ? 'text-status-red' : l.op && l.op.estado !== 'planificada' ? 'text-status-yellow' : ''}`} title={l.op?.nombre ? `${l.op.nombre} · ${vinculoOp(l)}` : undefined}>
        {textoOp(l)}{l.op?.vinculo === 'variante' ? ' (ref.)' : ''}
      </td>
      <td className={`whitespace-nowrap px-2 py-2 ${COLOR_ESTADO[l.estado]}`}>{l.estado}</td>
    </tr>
  );

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200" title="Líneas de venta con cantidad por entregar (Odoo, Análisis de ventas): son las mismas filas que suman las tarjetas de arriba.">{NOMBRE[fam]} pendientes · detalle operativo</h3>
          <p className="mt-1 max-w-3xl text-xs text-slate-500">
            El stock físico de cada producto se reparte por orden de confirmación del pedido. Es una asignación virtual: no es la reserva de Odoo ni una promesa de despacho.
          </p>
        </div>
        <button type="button" onClick={exportar} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:border-slate-500" title="Descarga todas las filas con el filtro y la búsqueda elegidos.">Exportar detalle (CSV)</button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {boton('todos', 'Todos', tot.todos, 'Todo lo pendiente de entregar. Incluye los pedidos por aprobar, igual que la tarjeta.')}
        {boton('disponibles', 'Fabricados disponibles', tot.disponibles, 'Unidades cubiertas con stock físico. Un pedido parcial aporta solo su parte disponible.')}
        {boton('faltan', 'Faltan fabricar', tot.faltan, 'Unidades sin stock físico que las cubra. Una OP abierta no cuenta como disponible.')}
        {tot.aprobar > 0 && boton('por-aprobar', 'Por aprobar', tot.aprobar, 'Pedidos pendientes de aprobación. Ya están dentro del total; reciben stock después de todos los confirmados.')}
        <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
          Agrupar
          <select value={agrupar} onChange={(e) => setAgrupar(e.target.value as Agrupar)} className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200">
            <option value="no">Sin agrupar</option>
            <option value="cliente">Por cliente</option>
            <option value="producto">Por producto</option>
          </select>
        </label>
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar en el detalle" placeholder="Cliente, localidad, pedido, producto u OP…" className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 placeholder:text-slate-500 focus:border-brand-500 focus:outline-none sm:w-80" />
      </div>
      <div className="max-h-[36rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
            <tr className="border-b border-slate-800">
              {th('cliente', 'Cliente', 'Cliente del pedido.')}
              {th('localidad', 'Localidad', 'Ciudad cargada en la ficha del cliente en Odoo.')}
              {th('pedido', 'Pedido', 'Pedido de venta de Odoo.')}
              {th('producto', 'Producto', 'Variante exacta.')}
              {th('pendiente', 'Pend.', 'Unidades físicas pedidas menos entregadas.', true)}
              {esUe && th('ue', 'Pend. UE', 'Unidades físicas × equivalente de producción de la ficha. Un accesorio con equivalente 0 no suma UE.', true)}
              {th('disponible', 'Disp.', 'Unidades físicas de stock asignadas virtualmente a esta línea (FIFO por confirmación).', true)}
              {th('falta', 'Falta', 'Pendiente menos disponible, en unidades físicas.', true)}
              {th('fechaConfirmacion', 'Confirmado', 'Fecha del pedido en Odoo (confirmación).')}
              {th('op', 'Fecha OP', 'Fecha planificada de la OP abierta, solo si falta fabricar. Primero la OP que nombra al pedido; si no hay, la próxima OP del mismo producto sin pedido asociado, marcada (ref.). «Sin fecha» = sin planificar (2100).')}
              {th('estado', 'Estado', 'Disponible: todo cubierto con stock. Parcial: una parte. Falta fabricar: nada cubierto.')}
            </tr>
          </thead>
          <tbody>
            {agrupar === 'no'
              ? filas.map(fila)
              : gruposOrden.map(([nombre, ls]) => (
                  <Fragment key={nombre}>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-200">
                      <td colSpan={columnas} className="px-2 py-2 font-medium">
                        {nombre} <span className="font-normal text-slate-400">· {n0.format(suma(ls, 'todos'))} {unidad} pendientes = {n0.format(suma(ls, 'disponibles'))} disponibles + {n0.format(suma(ls, 'faltan'))} faltan · {ls.length} {ls.length === 1 ? 'línea' : 'líneas'}</span>
                      </td>
                    </tr>
                    {ls.map(fila)}
                  </Fragment>
                ))}
            {filas.length === 0 && <tr><td colSpan={columnas} className="py-6 text-center text-slate-500">Ninguna línea coincide con el filtro.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        {n0.format(filas.length)} líneas · {n0.format(suma(filas, filtro))} {unidad} en el filtro. Control: {n0.format(tot.todos)} pendientes = {n0.format(tot.disponibles)} disponibles + {n0.format(tot.faltan)} faltan; {cierra ? 'cierra con la tarjeta' : <span className="text-status-red">NO cierra con la tarjeta ({n0.format(totales[fam].pendiente)} y {n0.format(totales[fam].disponible)})</span>}.
        {ajuste[fam].pendiente !== 0 && ` La tarjeta resta además ${n2.format(-ajuste[fam].pendiente)} ${unidad} de líneas entregadas de más, que no se listan acá.`}
        {tot.aprobar > 0 && ` De los pendientes, ${n0.format(tot.todos - tot.aprobar)} están confirmados y ${n0.format(tot.aprobar)} por aprobar.`} Corte {fecha(corte)}.
      </p>
    </section>
  );
}
