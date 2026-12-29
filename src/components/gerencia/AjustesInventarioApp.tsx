import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Bar, BarChart, Cell, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QueryProvider from '@/components/QueryProvider';
import { CATEGORIAS_PRODUCTO_FINAL_AJUSTES } from '@/lib/odoo/ajustes-inventario-defaults';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';
import { idxsForPeriodo, periodoActual } from './PeriodPicker';
import CabeceraPeriodo from './CabeceraPeriodo';
import AjustesInventarioSyncButton from './AjustesInventarioSyncButton';
import AjusteMovimientosModal from './AjusteMovimientosModal';
import AjustesVistas, { VISTA_TITULOS, type VistaId } from './AjustesVistas';
import KpiCard from '@/components/shared/KpiCard';
import Tip from '@/components/shared/Tip';
import { useChartTheme } from '@/components/shared/useChartTheme';
import { formatCompactCurrency, formatNumber } from './format';
import type { AjusteMes, AjustesInventarioResult } from '@/lib/odoo/ajustes-inventario';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

function signClass(v: number): string {
  return v < 0 ? 'text-red-400' : v > 0 ? 'text-emerald-400' : 'text-slate-400';
}

function sumarMeses(meses: AjusteMes[]): Omit<AjusteMes, 'mes'> {
  const z = { capas: 0, ingresoCantidad: 0, ingresoValor: 0, egresoCantidad: 0, egresoValor: 0, netoCantidad: 0, netoValor: 0, difCantidad: 0, movimientosConDiferencia: 0, movimientos: 0 };
  for (const m of meses) {
    z.capas += m.capas;
    z.ingresoCantidad += m.ingresoCantidad;
    z.ingresoValor += m.ingresoValor;
    z.egresoCantidad += m.egresoCantidad;
    z.egresoValor += m.egresoValor;
    z.netoCantidad += m.netoCantidad;
    z.netoValor += m.netoValor;
    z.difCantidad += m.difCantidad;
    z.movimientosConDiferencia += m.movimientosConDiferencia;
    z.movimientos += m.movimientos;
  }
  return z;
}

function MesChart({ title, tip, data, format, desde, hasta }: { title: string; tip: string; data: { mes: string; v: number }[]; format: 'currency' | 'number'; desde: number; hasta: number }) {
  const t = useChartTheme();
  const fmt = (v: number) => (format === 'currency' ? formatCompactCurrency(v) : formatNumber(v));
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-medium text-slate-300"><Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">{title}</Tip></h3>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} vertical={false} />
          <XAxis dataKey="mes" stroke={t.axis} fontSize={11} />
          <YAxis stroke={t.axis} fontSize={11} tickFormatter={(v) => fmt(Number(v))} width={64} />
          <ReferenceLine y={0} stroke={t.axis} />
          <Tooltip
            contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
            labelStyle={{ color: t.tooltipText }}
            itemStyle={{ color: t.tooltipText }}
            formatter={(value: number) => (format === 'currency' ? money.format(value) : qtyFmt.format(value))}
          />
          <Bar dataKey="v" name="Neto" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.v < 0 ? t.danger : t.secondary} fillOpacity={i >= desde && i <= hasta ? 1 : 0.3} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const pctNum = (v: number, base: number) => (base > 0 ? (v / base) * 100 : null);
const pctFmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const OBJETIVO_COLOR = '#f59e0b';

/** Cumple si el desvío (en valor absoluto, sobrante o faltante) no pasa el objetivo. Sin objetivo o sin base → sin semáforo. */
function cumple(p: number | null, objetivo: number | null | undefined): boolean | null {
  return p === null || objetivo === null || objetivo === undefined ? null : Math.abs(p) <= objetivo;
}
function semaforoClass(ok: boolean | null, fallback: string): string {
  return ok === null ? fallback : ok ? 'text-emerald-400' : 'text-red-400';
}

function DesvioChart({ data, desde, hasta }: { data: { mes: string; desvio: number | null; objetivo: number | null }[]; desde: number; hasta: number }) {
  const t = useChartTheme();
  const rows = data.map((d) => ({ ...d, abs: d.desvio === null ? null : Math.abs(d.desvio) }));
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-medium text-slate-300">
        <Tip text={"Toma: $ neto de los ajustes de inventario (Odoo stock.valuation.layer, is_inventory) de cada mes ÷ $ de materia prima consumida en producción ese mes. Sigue el filtro de categoría y producto (el $ de materia prima de la base no cambia con el filtro).\nObjetivo: hoja del año («2026», «2027»…), bloque «OBJETIVOS INVENTARIO», del dashboard Equipo de gestión de Odoo (un valor por mes).\nCalcula: la barra es el desvío en valor absoluto (sobrante o faltante); verde si no pasa el objetivo, rojo si lo pasa. Las opacas son el período elegido."} className="cursor-help border-b border-dotted border-slate-500">
          Desvío % s/ materia prima vs objetivo
        </Tip>
      </h3>
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={rows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.grid} vertical={false} />
          <XAxis dataKey="mes" stroke={t.axis} fontSize={11} />
          <YAxis stroke={t.axis} fontSize={11} tickFormatter={(v) => `${pctFmt.format(Number(v))}%`} width={48} />
          <Tooltip
            contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
            labelStyle={{ color: t.tooltipText }}
            itemStyle={{ color: t.tooltipText }}
            formatter={(value: number, name: string, item) => [
              name === 'abs' ? `${pctFmt.format(item.payload.desvio)}% (absoluto ${pctFmt.format(value)}%)` : `${pctFmt.format(value)}%`,
              name === 'abs' ? 'Desvío' : 'Objetivo',
            ]}
          />
          <Bar dataKey="abs" name="abs" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {rows.map((d, i) => (
              <Cell key={i} fill={cumple(d.desvio, d.objetivo) === false ? t.danger : t.secondary} fillOpacity={i >= desde && i <= hasta ? 1 : 0.3} />
            ))}
          </Bar>
          <Line dataKey="objetivo" name="objetivo" type="stepAfter" stroke={OBJETIVO_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
      <p className="text-[10px] text-slate-500">Línea punteada: objetivo del mes.</p>
    </div>
  );
}

function ProductosMes({ data, mes, onAbrirMovimientos }: { data: AjustesInventarioResult; mes: string; onAbrirMovimientos: (p: { productId: number; producto: string; uom: string }) => void }) {
  const rows = data.productosPorMes[mes] ?? [];
  const omitidos = data.productosOmitidos[mes] ?? 0;
  return (
    <div className="overflow-x-auto bg-slate-950/40 p-3">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500">
            <Th tip={"Odoo: producto de la capa de valoración (product.product). Click para ver los movimientos que suman estos números."} className="py-1 pr-3 font-medium">Producto</Th>
            <Th tip={"Odoo: categoría del producto (product.category)."} className="py-1 pr-3 font-medium">Categoría</Th>
            <Th tip={"Odoo: unidad de medida del producto (uom_id)."} className="py-1 pr-3 font-medium">UdM</Th>
            <Th tip={"Toma: capas de valoración de ajuste del producto en el mes.\nCalcula: ingresos + egresos, en la UdM del producto."} className="py-1 pr-3 text-right font-medium">Cant. neta</Th>
            <Th tip={"Calcula: $ (+) + $ (−). Es lo que el ajuste suma o resta al inventario valorizado."} className="py-1 pr-3 text-right font-medium">$ neto</Th>
            <Th tip={"Toma: Odoo stock.move.line (Inventario > Reportes > Historial de movimientos).\nCalcula: unidades en que la suma de las capas de un movimiento no coincide con la cantidad del historial."} className="py-1 pr-3 text-right font-medium">Dif. vs historial</Th>
            <Th tip={"Calcula: movimientos de ajuste cuya cantidad en Valoración no coincide con el Historial ÷ total de movimientos del mes.\nSe compara contra todas las capas del movimiento, no solo las del mes."} className="py-1 text-right font-medium">Mov. con dif.</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.productId} className="border-t border-slate-800">
              <td className="py-1 pr-3">
                <button
                  type="button"
                  onClick={() => onAbrirMovimientos({ productId: p.productId, producto: p.producto, uom: p.uom })}
                  title="Ver los movimientos que suman estos números"
                  className="text-left text-slate-200 underline decoration-dotted decoration-slate-600 underline-offset-2 hover:text-brand-400 hover:decoration-brand-400"
                >
                  {p.producto}
                </button>
              </td>
              <td className="py-1 pr-3 text-slate-400">{p.categoria}</td>
              <td className="py-1 pr-3 text-slate-400">{p.uom}</td>
              <td className={`py-1 pr-3 text-right tabular-nums ${signClass(p.netoCantidad)}`}>{qtyFmt.format(p.netoCantidad)}</td>
              <td className={`py-1 pr-3 text-right tabular-nums ${signClass(p.netoValor)}`}>{money.format(p.netoValor)}</td>
              <td className="py-1 pr-3 text-right tabular-nums text-slate-300">{qtyFmt.format(p.difCantidad)}</td>
              <td className={`py-1 text-right tabular-nums ${p.movimientosConDiferencia ? 'text-amber-400' : 'text-slate-500'}`}>{p.movimientosConDiferencia}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {omitidos > 0 && <p className="mt-2 text-[10px] text-slate-500">Se muestran los {rows.length} productos de mayor $ neto; {omitidos} más quedan fuera.</p>}
    </div>
  );
}

function Th({ tip, className = '', children }: { tip: string; className?: string; children: ReactNode }) {
  return (
    <th className={className}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
        {children}
      </Tip>
    </th>
  );
}

function CategoriasMulti({ opciones, sel, onChange }: { opciones: string[]; sel: string[]; onChange: (next: string[]) => void }) {
  const label = sel.length === 0 ? 'Todas las categorías' : sel.length === 1 ? sel[0]! : `${sel.length} categorías`;
  const toggle = (c: string) => onChange(sel.includes(c) ? sel.filter((x) => x !== c) : [...sel, c]);
  const ref = useRef<HTMLDetailsElement>(null);
  // <details> no se cierra solo: lo cerramos al hacer clic afuera o con Esc.
  useEffect(() => {
    const cerrar = () => ref.current?.removeAttribute('open');
    const onDown = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) cerrar();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <details ref={ref} className="relative shrink-0">
      <summary
        aria-label="Categorías de producto"
        title={sel.length > 0 ? sel.join(', ') : 'Podés marcar varias categorías'}
        className="w-52 cursor-pointer list-none truncate rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200"
      >
        {label} ▾
      </summary>
      <div className="absolute z-20 mt-1 max-h-72 w-72 overflow-y-auto rounded border border-slate-700 bg-slate-950 p-1 shadow-lg">
        <button type="button" onClick={() => onChange([])} className="w-full rounded px-2 py-1 text-left text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100">
          Todas las categorías (quitar selección)
        </button>
        {opciones.map((c) => (
          <label key={c} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-slate-200 hover:bg-slate-800">
            <input type="checkbox" checked={sel.includes(c)} onChange={() => toggle(c)} />
            {c}
          </label>
        ))}
      </div>
    </details>
  );
}

const pct = (v: number, base: number) => (base > 0 ? `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format((v / base) * 100)}%` : '—');

function PctCard({ label, text, valor, ok = null, sub, filtro }: { label: string; text: string; valor: number; ok?: boolean | null; sub?: string; filtro?: { text: string; valor: number; label: string } }) {
  return (
    <div className="h-full rounded-lg border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 flex flex-wrap items-end gap-x-8 gap-y-2">
        <div>
          <p className={`text-xl font-semibold ${semaforoClass(ok, signClass(valor))}`}>{text}</p>
          <p className="text-xs text-slate-500">Total{sub ? ` · ${sub}` : ''}</p>
        </div>
        {filtro && (
          <div>
            <p className={`text-xl font-semibold ${signClass(filtro.valor)}`}>{filtro.text}</p>
            <p className="max-w-[16rem] truncate text-xs text-slate-500" title={filtro.label}>Filtro · {filtro.label}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function AjustesInner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [catAbierta, setCatAbierta] = useState<string | null>(null);
  const [movimientos, setMovimientos] = useState<{ productId: number; producto: string; uom: string; mes: string } | null>(null);
  const [per, setPer] = useState(periodoActual);
  const [vista, setVista] = useState<VistaId | 'completo'>('almacen');
  usePeriodoGerenciaDeUrl(setYear, setPer);
  // Filtros de producto: vacíos = se muestra todo. Almacén y Logística arrancan con las categorías de producto final; Detalle completo, sin ninguna marcada.
  const [categorias, setCategorias] = useState<string[]>(CATEGORIAS_PRODUCTO_FINAL_AJUSTES);
  const [productoTxt, setProductoTxt] = useState('');
  const [productId, setProductId] = useState<number | null>(null);
  // Desde el Tablero central se abre la vista completa (donde están los desvíos); para materia prima, sin el filtro de producto final.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const v = q.get('vista');
    if (v === 'completo' || v === 'almacen' || v === 'logistica') setVista(v);
    if (v === 'completo' || q.get('categorias') === 'todas') setCategorias([]);
  }, []);
  const qs = new URLSearchParams({ year: String(year) });
  for (const c of categorias) qs.append('categoria', c);
  if (productId !== null) qs.set('productId', String(productId));
  const query = useApiQuery<AjustesInventarioResult>(['ajustes-inventario', year, categorias, productId], `/api/ajustes-inventario?${qs.toString()}`, { guardado: true });
  const data = query.data;
  const productosOpc = (data?.opciones.productos ?? []).filter((p) => categorias.length === 0 || categorias.includes(p.categoria));
  const hayFiltroProducto = categorias.length > 0 || productoTxt !== '' || productId !== null;
  const limpiarProducto = () => {
    setCategorias([]);
    setProductoTxt('');
    setProductId(null);
  };
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? idxs[0]! : 0;
  const hasta = idxs.length ? idxs[idxs.length - 1]! : 11;
  const periodo = /^T\d$/.test(per) ? `${per} ${year}` : desde === hasta ? `${MESES[desde]} ${year}` : `${MESES[desde]}–${MESES[hasta]} ${year}`;
  const sel = data ? sumarMeses(data.mensual.slice(desde, hasta + 1)) : undefined;
  const enRango = (i: number) => i >= desde && i <= hasta;
  const baseMp = data ? data.base.materiaPrima.slice(desde, hasta + 1).reduce((a, v) => a + v, 0) : 0;
  const baseMpFiltro = data ? data.materiaPrimaFiltrada.slice(desde, hasta + 1).reduce((a, v) => a + v, 0) : 0;
  const baseFact = data ? data.base.facturacion.slice(desde, hasta + 1).reduce((a, v) => a + v, 0) : 0;
  const objetivosSel = data ? data.base.objetivo.slice(desde, hasta + 1).filter((o): o is number => o !== null) : [];
  const objetivoSel = objetivosSel.length ? objetivosSel.reduce((a, v) => a + v, 0) / objetivosSel.length : null;
  const categoriasSel = (data?.categorias ?? [])
    .map((c) => ({ ...c, totalSel: c.netoValor.slice(desde, hasta + 1).reduce((a, v) => a + v, 0) }))
    .sort((a, b) => Math.abs(b.totalSel) - Math.abs(a.totalSel));

  // Total de todo el inventario (sin filtro de categoría/producto) para el período elegido.
  const totalNeto = data ? data.netoValorSinFiltro.slice(desde, hasta + 1).reduce((a, v) => a + v, 0) : 0;
  const filtroLabel = productoTxt || categorias.join(', ');
  const esTrimestre = /^T\d$/.test(per);
  const catTrim = (data?.categorias ?? [])
    .map((c) => {
      const ms = c.meses.slice(desde, hasta + 1);
      const s = (k: 'ingresoCantidad' | 'ingresoValor' | 'egresoCantidad' | 'egresoValor') => ms.reduce((a, m) => a + m[k], 0);
      const r = { categoria: c.categoria, ingresoCantidad: s('ingresoCantidad'), ingresoValor: s('ingresoValor'), egresoCantidad: s('egresoCantidad'), egresoValor: s('egresoValor') };
      const porMes = c.meses.slice(desde, hasta + 1).map((m, k) => ({
        idx: desde + k,
        ...m,
        netoCantidad: m.ingresoCantidad + m.egresoCantidad,
        netoValor: m.ingresoValor + m.egresoValor,
      }));
      return { ...r, porMes, netoCantidad: r.ingresoCantidad + r.egresoCantidad, netoValor: r.ingresoValor + r.egresoValor };
    })
    .filter((c) => c.ingresoValor !== 0 || c.egresoValor !== 0 || c.ingresoCantidad !== 0 || c.egresoCantidad !== 0)
    .sort((a, b) => Math.abs(b.netoValor) - Math.abs(a.netoValor));

  // Cabecera estándar del Tablero central: cumplimiento del objetivo de cada mes (objetivo ÷ diferencia real, tope 100%) según la vista elegida.
  const hoyMes = new Date().toISOString().slice(0, 7);
  const cumpl = (val: number, tgt: number | null) => (tgt === null || tgt === undefined ? null : Math.abs(val) <= tgt ? 100 : (tgt / Math.abs(val)) * 100);
  const medidaMes = (i: number): { val: number; tgt: number | null } => {
    const fila = (v: 'almacen' | 'logistica') => (data?.vistas[v].filas ?? []).filter((f) => f.mes === i).reduce((a, f) => a + f.p + f.n, 0);
    if (vista === 'logistica') return { val: fila('logistica'), tgt: data?.base.objetivoProductoTerminado[i] ?? null };
    const base = data?.base.materiaPrima[i] ?? 0;
    const neto = vista === 'almacen' ? fila('almacen') : (data?.netoValorSinFiltro[i] ?? 0);
    return { val: base > 0 ? (neto / base) * 100 : 0, tgt: (vista === 'almacen' ? data?.base.objetivoMateriaPrima[i] : data?.base.objetivo[i]) ?? null };
  };
  const hastaCab = idxs.length ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const pctPeriodo = (a: number, b: number) => {
    const ms = Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => medidaMes(a + k));
    const tg = ms.filter((m) => m.tgt !== null);
    if (!tg.length) return null;
    // $ de producto terminado: se suman los meses; % de materia prima: se promedia el desvío.
    return vista === 'logistica' ? cumpl(ms.reduce((x, m) => x + m.val, 0), tg.reduce((x, m) => x + (m.tgt ?? 0), 0)) : cumpl(ms.reduce((x, m) => x + m.val, 0) / ms.length, tg.reduce((x, m) => x + (m.tgt ?? 0), 0) / tg.length);
  };
  return (
    <div className="flex flex-col gap-6">
      <CabeceraPeriodo
        titulo="Ajustes de inventario"
        anio={year}
        onAnioChange={(y) => {
          setYear(y);
          setAbierto(null);
        }}
        nMeses={nMeses}
        periodo={per}
        onChange={setPer}
        indicador={vista === 'logistica' ? 'diferencia neta de producto terminado' : vista === 'almacen' ? 'desvío s/ materia prima' : 'desvío total'}
        meses={Array.from({ length: 12 }, (_, i) => ({ pct: i < nMeses && data ? cumpl(medidaMes(i).val, medidaMes(i).tgt) : null, enCurso: `${year}-${String(i + 1).padStart(2, '0')}` === hoyMes }))}
        acumulado={{ hasta: hastaCab, pct: data ? pctPeriodo(0, hastaCab) : null, detalle: [1, 2, 3, 4].map((q) => ({ label: `Q${q}`, pct: data && (q - 1) * 3 <= hastaCab ? pctPeriodo((q - 1) * 3, Math.min(q * 3 - 1, hastaCab)) : null })) }}
      />
      <nav className="flex flex-wrap gap-2" aria-label="Vista de ajustes de inventario">
        {([...(['almacen', 'logistica'] as const).map((id) => ({ id, titulo: VISTA_TITULOS[id].titulo, resp: VISTA_TITULOS[id].resp })), { id: 'completo' as const, titulo: 'Detalle completo', resp: 'Todas las categorías, con filtros' }]).map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => {
              setVista(o.id);
              setCategorias(o.id === 'completo' ? [] : CATEGORIAS_PRODUCTO_FINAL_AJUSTES);
            }}
            aria-pressed={vista === o.id}
            className={`flex flex-col items-start rounded-lg border px-4 py-2 text-left transition-colors ${vista === o.id ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-brand-500/50'}`}
          >
            <span className="text-sm font-semibold">{o.titulo}</span>
            <span className={`text-[11px] ${vista === o.id ? 'text-white/80' : 'text-slate-500'}`}>{o.resp}</span>
          </button>
        ))}
      </nav>

      {vista === 'completo' && (
      <div className="flex flex-wrap items-center gap-6 rounded-lg border border-slate-800 bg-slate-900 p-4">
        {vista === 'completo' && (
        <div className="flex flex-wrap items-center gap-2">
          <CategoriasMulti
            opciones={data?.opciones.categorias ?? []}
            sel={categorias}
            onChange={(next) => {
              setCategorias(next);
              // Si el producto elegido no es de las categorías elegidas, se descarta.
              const actual = data?.opciones.productos.find((p) => p.id === productId);
              if (next.length > 0 && actual && !next.includes(actual.categoria)) {
                setProductId(null);
                setProductoTxt('');
              }
            }}
          />
          <input
            aria-label="Producto"
            list="aj-productos"
            value={productoTxt}
            placeholder="Todos los productos (escribí para buscar)"
            onChange={(e) => {
              const v = e.target.value;
              setProductoTxt(v);
              const match = productosOpc.find((p) => p.nombre === v);
              setProductId(match ? match.id : null);
            }}
            className="w-64 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200 placeholder:text-slate-500"
          />
          <datalist id="aj-productos">
            {productosOpc.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>
                      <button
              disabled={!hayFiltroProducto}
              type="button"
              onClick={limpiarProducto}
              aria-label="Quitar filtros de categoría y producto"
              title="Quitar filtros de categoría y producto"
              className={`rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-400 hover:text-slate-100 ${hayFiltroProducto ? '' : 'invisible'}`}
            >
              ✕
            </button>
        </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <AjustesInventarioSyncButton />
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} actualizando={query.isFetching} />
        </div>
      </div>
      )}

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : vista !== 'completo' ? (
        <AjustesVistas
          data={data}
          acciones={
            <>
              <AjustesInventarioSyncButton />
              <LastUpdated dataUpdatedAt={query.dataUpdatedAt} actualizando={query.isFetching} />
            </>
          }
          vista={vista} ms={idxs} periodo={periodo} year={year} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Tip
              text={`Total: $ neto ajustado de todo el inventario en ${periodo} (${money.format(totalNeto)}, sin filtro) ÷ $ de materia prima consumida en producción en el mismo período (${money.format(baseMp)}).
Filtro (solo si elegís categoría o producto): $ neto ajustado de lo filtrado (${money.format(sel!.netoValor)}) ÷ la materia prima consumida en producción solo de lo filtrado (${money.format(baseMpFiltro)}). Si lo filtrado no es materia prima o no se consumió, no hay base y muestra —. Puede superar el 100% si el ajuste de ese material fue mayor a lo que se consumió de él en el período.
Base: Odoo stock.valuation.layer de movimientos de consumo de órdenes de fabricación (raw_material_production_id), productos de Materia Prima.
Objetivo: hoja del año («2026», «2027»…), bloque «OBJETIVOS INVENTARIO», del dashboard Equipo de gestión de Odoo (promedio de los meses del período). Verde si el desvío, en valor absoluto, no lo pasa.
El objetivo se compara contra el Total. La facturación (tarjeta de al lado) no se puede abrir por producto: ahí el filtro usa la facturación total.`}
              className="block h-full cursor-help"
            >
              <PctCard label={`Desvío s/ materia prima producida · ${periodo}`} text={pct(totalNeto, baseMp)} valor={totalNeto} ok={cumple(pctNum(totalNeto, baseMp), objetivoSel)} sub={objetivoSel === null ? undefined : `Objetivo: ${pctFmt.format(objetivoSel)}%`} filtro={hayFiltroProducto ? { text: pct(sel!.netoValor, baseMpFiltro), valor: sel!.netoValor, label: filtroLabel } : undefined} />
            </Tip>
            <Tip
              text={`Total: $ neto ajustado de todo el inventario en ${periodo} (${money.format(totalNeto)}, sin filtro) ÷ facturación total del mismo período (${money.format(baseFact)}).
Filtro (solo si elegís categoría o producto): $ neto de lo filtrado (${money.format(sel!.netoValor)}) ÷ la misma facturación.
Base: la misma de Gerencia > Facturación (Odoo account.move.line de facturas y NC posteadas, sin IVA; las NC reales restan). No cambia con el filtro.`}
              className="block h-full cursor-help"
            >
              <PctCard label={`Desvío s/ facturación · ${periodo}`} text={pct(totalNeto, baseFact)} valor={totalNeto} filtro={hayFiltroProducto ? { text: pct(sel!.netoValor, baseFact), valor: sel!.netoValor, label: filtroLabel } : undefined} />
            </Tip>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tip text={`Toma: Odoo: stock.valuation.layer (Inventario > Reportes > Valoración) de movimientos con is_inventory = true (ajustes de inventario) de ${periodo}, por create_date.\nCalcula: suma del valor ($) de todas las capas del período (ingresos + egresos).`} className="block cursor-help"><KpiCard label={`$ neto ajustado · ${periodo}`} value={sel!.netoValor} format="currency" /></Tip>
            <Tip text={`Toma: las mismas capas de ajuste de Valoración.\nCalcula: suma de cantidades del período. Mezcla kg, unidades y metros: mirá la UdM en el detalle por producto.`} className="block cursor-help"><KpiCard label="Unidades netas ajustadas" value={sel!.netoCantidad} /></Tip>
            <Tip text={`Toma: capas de ajuste de Valoración que ingresan stock.\nCalcula: suma del valor ($) del período.`} className="block cursor-help"><KpiCard label="$ ingresos (+)" value={sel!.ingresoValor} format="currency" /></Tip>
            <Tip text={`Toma: capas de ajuste de Valoración que sacan stock.\nCalcula: suma del valor ($) del período.`} className="block cursor-help"><KpiCard label="$ egresos (−)" value={sel!.egresoValor} format="currency" /></Tip>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <MesChart title="$ neto por mes" tip={"Toma: Odoo stock.valuation.layer de ajustes de inventario (is_inventory = true), por mes de create_date.\nCalcula: suma del valor ($) de las capas del mes (ingresos + egresos). Las barras opacas son el período elegido."} data={data.evolucion.netoValor.map((v, i) => ({ mes: MESES[i]!, v }))} format="currency" desde={desde} hasta={hasta} />
            <MesChart title="Unidades netas por mes" tip={"Toma: las mismas capas de ajuste de Valoración.\nCalcula: suma de cantidades del mes (ingresos + egresos). Mezcla kg, unidades y metros."} data={data.evolucion.netoCantidad.map((v, i) => ({ mes: MESES[i]!, v }))} format="number" desde={desde} hasta={hasta} />
          </div>

          <DesvioChart data={data.evolucion.netoValor.map((v, i) => ({ mes: MESES[i]!, desvio: pctNum(v, data.base.materiaPrima[i]!), objetivo: data.base.objetivo[i] ?? null }))} desde={desde} hasta={hasta} />

          {esTrimestre ? (
            <>
              <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500">
                      <Th tip={"Odoo: categoría del producto (product.category)."} className="p-3 font-medium">Categoría · {periodo}</Th>
                      <Th tip={"Calcula: suma de cantidades positivas de los ajustes del trimestre, por categoría."} className="p-3 text-right font-medium">Unid. (+)</Th>
                      <Th tip={"Calcula: suma del valor ($) de las capas que ingresan stock en el trimestre."} className="p-3 text-right font-medium">$ (+)</Th>
                      <Th tip={"Calcula: suma de cantidades negativas de los ajustes del trimestre, por categoría."} className="p-3 text-right font-medium">Unid. (−)</Th>
                      <Th tip={"Calcula: suma del valor ($) de las capas que sacan stock en el trimestre."} className="p-3 text-right font-medium">$ (−)</Th>
                      <Th tip={"Calcula: Unid. (+) + Unid. (−). Mezcla kg, unidades y metros."} className="p-3 text-right font-medium">Unid. netas</Th>
                      <Th tip={"Calcula: $ (+) + $ (−)."} className="p-3 text-right font-medium">$ neto</Th>
                      <Th tip={"Calcula: $ neto de la categoría ÷ $ materia prima consumida en el trimestre."} className="p-3 text-right font-medium">% s/ MP</Th>
                      <Th tip={"Calcula: $ neto de la categoría ÷ facturación del trimestre."} className="p-3 text-right font-medium">% s/ fact.</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {catTrim.map((c) => (
                      <Fragment key={c.categoria}>
                      <tr className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40" onClick={() => setCatAbierta(catAbierta === c.categoria ? null : c.categoria)}>
                        <td className="p-3 font-medium text-slate-200">{catAbierta === c.categoria ? '▾' : '▸'} {c.categoria}</td>
                        <td className="p-3 text-right tabular-nums text-emerald-400">{qtyFmt.format(c.ingresoCantidad)}</td>
                        <td className="p-3 text-right tabular-nums text-emerald-400">{money.format(c.ingresoValor)}</td>
                        <td className="p-3 text-right tabular-nums text-red-400">{qtyFmt.format(c.egresoCantidad)}</td>
                        <td className="p-3 text-right tabular-nums text-red-400">{money.format(c.egresoValor)}</td>
                        <td className={`p-3 text-right tabular-nums font-medium ${signClass(c.netoCantidad)}`}>{qtyFmt.format(c.netoCantidad)}</td>
                        <td className={`p-3 text-right tabular-nums font-medium ${signClass(c.netoValor)}`}>{money.format(c.netoValor)}</td>
                        <td className={`p-3 text-right tabular-nums ${signClass(c.netoValor)}`}>{pct(c.netoValor, baseMp)}</td>
                        <td className={`p-3 text-right tabular-nums ${signClass(c.netoValor)}`}>{pct(c.netoValor, baseFact)}</td>
                      </tr>
                      {catAbierta === c.categoria &&
                        c.porMes.map((m) => (
                          <tr key={m.idx} className="bg-slate-950/40 text-xs">
                            <td className="py-2 pl-9 pr-3 text-slate-400">{MESES[m.idx]}</td>
                            <td className="p-2 pr-3 text-right tabular-nums text-emerald-400/80">{qtyFmt.format(m.ingresoCantidad)}</td>
                            <td className="p-2 pr-3 text-right tabular-nums text-emerald-400/80">{money.format(m.ingresoValor)}</td>
                            <td className="p-2 pr-3 text-right tabular-nums text-red-400/80">{qtyFmt.format(m.egresoCantidad)}</td>
                            <td className="p-2 pr-3 text-right tabular-nums text-red-400/80">{money.format(m.egresoValor)}</td>
                            <td className={`p-2 pr-3 text-right tabular-nums ${signClass(m.netoCantidad)}`}>{qtyFmt.format(m.netoCantidad)}</td>
                            <td className={`p-2 pr-3 text-right tabular-nums font-medium ${signClass(m.netoValor)}`}>{money.format(m.netoValor)}</td>
                            <td className={`p-2 pr-3 text-right tabular-nums ${signClass(m.netoValor)}`}>{pct(m.netoValor, data.base.materiaPrima[m.idx]!)}</td>
                            <td className={`p-2 pr-3 text-right tabular-nums ${signClass(m.netoValor)}`}>{pct(m.netoValor, data.base.facturacion[m.idx]!)}</td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                    <tr className="border-t-2 border-slate-700 font-semibold">
                      <td className="p-3 text-slate-200">Total {periodo}</td>
                      <td className="p-3 text-right tabular-nums text-emerald-400">{qtyFmt.format(sel!.ingresoCantidad)}</td>
                      <td className="p-3 text-right tabular-nums text-emerald-400">{money.format(sel!.ingresoValor)}</td>
                      <td className="p-3 text-right tabular-nums text-red-400">{qtyFmt.format(sel!.egresoCantidad)}</td>
                      <td className="p-3 text-right tabular-nums text-red-400">{money.format(sel!.egresoValor)}</td>
                      <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoCantidad)}`}>{qtyFmt.format(sel!.netoCantidad)}</td>
                      <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoValor)}`}>{money.format(sel!.netoValor)}</td>
                      <td className={`p-3 text-right tabular-nums ${semaforoClass(cumple(pctNum(sel!.netoValor, baseMp), objetivoSel), signClass(sel!.netoValor))}`}>{pct(sel!.netoValor, baseMp)}</td>
                      <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoValor)}`}>{pct(sel!.netoValor, baseFact)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="-mt-3 text-[10px] text-slate-500">
                Detalle por categoría del trimestre. Tocá una categoría para ver cómo se movió mes a mes. Elegí un mes para volver al detalle mes a mes y por producto. Las unidades suman distintas UdM (kg, unidades, metros).
              </p>
            </>
          ) : (
          <>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <Th tip={"Mes de la capa de valoración (create_date), igual que el reporte Inventario > Reportes > Valoración."} className="p-3 font-medium">Mes</Th>
                  <Th tip={"Toma: Odoo: stock.valuation.layer (Inventario > Reportes > Valoración) de movimientos con is_inventory = true (ajustes de inventario), por mes de create_date.\nCalcula: suma de las cantidades positivas (ingresos de stock)."} className="p-3 text-right font-medium">Unid. (+)</Th>
                  <Th tip={"Toma: Odoo: stock.valuation.layer (Inventario > Reportes > Valoración) de movimientos con is_inventory = true (ajustes de inventario), por mes de create_date.\nCalcula: suma del valor ($) de las capas que ingresan stock."} className="p-3 text-right font-medium">$ (+)</Th>
                  <Th tip={"Toma: Odoo: stock.valuation.layer (Inventario > Reportes > Valoración) de movimientos con is_inventory = true (ajustes de inventario), por mes de create_date.\nCalcula: suma de las cantidades negativas (egresos de stock)."} className="p-3 text-right font-medium">Unid. (−)</Th>
                  <Th tip={"Toma: Odoo: stock.valuation.layer (Inventario > Reportes > Valoración) de movimientos con is_inventory = true (ajustes de inventario), por mes de create_date.\nCalcula: suma del valor ($) de las capas que sacan stock."} className="p-3 text-right font-medium">$ (−)</Th>
                  <Th tip={"Calcula: Unid. (+) + Unid. (−). Es el saldo del ajuste del mes. Mezcla kg, unidades y metros."} className="p-3 text-right font-medium">Unid. netas</Th>
                  <Th tip={"Calcula: $ (+) + $ (−). Es lo que el ajuste suma o resta al inventario valorizado."} className="p-3 text-right font-medium">$ neto</Th>
                  <Th tip={"Calcula: $ neto del mes ÷ $ de materia prima consumida en producción ese mes.\nBase: Odoo stock.valuation.layer de movimientos de consumo de órdenes de fabricación (raw_material_production_id), productos de Materia Prima, en valor absoluto."} className="p-3 text-right font-medium">% s/ MP</Th>
                  <Th tip={"Objetivo de desvío del mes: hoja del año («2026», «2027»…), bloque «OBJETIVOS INVENTARIO», del dashboard Equipo de gestión de Odoo.\nSe compara contra el valor absoluto del % s/ MP: verde si no lo pasa, rojo si lo pasa."} className="p-3 text-right font-medium">Objetivo</Th>
                  <Th tip={"Calcula: $ neto del mes ÷ facturación total del mes.\nBase: la misma de Gerencia > Facturación (account.move.line de facturas y NC posteadas, sin IVA; las NC reales restan)."} className="p-3 text-right font-medium">% s/ fact.</Th>
                  <Th tip={"Toma: Odoo stock.move.line (Inventario > Reportes > Historial de movimientos).\nCalcula: unidades en que la suma de las capas de un movimiento no coincide con la cantidad del historial."} className="p-3 text-right font-medium">Dif. vs historial</Th>
                  <Th tip={"Calcula: movimientos de ajuste cuya cantidad en Valoración no coincide con el Historial ÷ total de movimientos del mes.\nSe compara contra todas las capas del movimiento, no solo las del mes."} className="p-3 text-right font-medium">Mov. con dif.</Th>
                </tr>
              </thead>
              <tbody>
                {data.mensual.map((m, i) => (
                  <Fragment key={m.mes}>
                    <tr
                      className={`cursor-pointer border-t border-slate-800 hover:bg-slate-800/40 ${m.capas === 0 ? 'text-slate-600' : enRango(i) ? '' : 'opacity-40'}`}
                      onClick={() => m.capas > 0 && setAbierto(abierto === m.mes ? null : m.mes)}
                    >
                      <td className="p-3 font-medium text-slate-200">{abierto === m.mes ? '▾' : '▸'} {MESES[i]}</td>
                      <td className="p-3 text-right tabular-nums text-emerald-400">{qtyFmt.format(m.ingresoCantidad)}</td>
                      <td className="p-3 text-right tabular-nums text-emerald-400">{money.format(m.ingresoValor)}</td>
                      <td className="p-3 text-right tabular-nums text-red-400">{qtyFmt.format(m.egresoCantidad)}</td>
                      <td className="p-3 text-right tabular-nums text-red-400">{money.format(m.egresoValor)}</td>
                      <td className={`p-3 text-right tabular-nums font-medium ${signClass(m.netoCantidad)}`}>{qtyFmt.format(m.netoCantidad)}</td>
                      <td className={`p-3 text-right tabular-nums font-medium ${signClass(m.netoValor)}`}>{money.format(m.netoValor)}</td>
                      <td className={`p-3 text-right tabular-nums ${semaforoClass(cumple(pctNum(m.netoValor, data.base.materiaPrima[i]!), data.base.objetivo[i]), signClass(m.netoValor))}`}>{pct(m.netoValor, data.base.materiaPrima[i]!)}</td>
                      <td className="p-3 text-right tabular-nums text-amber-400">{data.base.objetivo[i] === null ? '—' : `${pctFmt.format(data.base.objetivo[i]!)}%`}</td>
                      <td className={`p-3 text-right tabular-nums ${signClass(m.netoValor)}`}>{pct(m.netoValor, data.base.facturacion[i]!)}</td>
                      <td className="p-3 text-right tabular-nums text-slate-300">{qtyFmt.format(m.difCantidad)}</td>
                      <td className={`p-3 text-right tabular-nums ${m.movimientosConDiferencia ? 'text-amber-400' : 'text-slate-500'}`}>
                        {m.movimientosConDiferencia} / {m.movimientos}
                      </td>
                    </tr>
                    {abierto === m.mes && (
                      <tr>
                        <td colSpan={12} className="p-0">
                          <ProductosMes data={data} mes={m.mes} onAbrirMovimientos={(p) => setMovimientos({ ...p, mes: m.mes })} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                <tr className="border-t-2 border-slate-700 font-semibold">
                  <td className="p-3 text-slate-200">Total {periodo}</td>
                  <td className="p-3 text-right tabular-nums text-emerald-400">{qtyFmt.format(sel!.ingresoCantidad)}</td>
                  <td className="p-3 text-right tabular-nums text-emerald-400">{money.format(sel!.ingresoValor)}</td>
                  <td className="p-3 text-right tabular-nums text-red-400">{qtyFmt.format(sel!.egresoCantidad)}</td>
                  <td className="p-3 text-right tabular-nums text-red-400">{money.format(sel!.egresoValor)}</td>
                  <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoCantidad)}`}>{qtyFmt.format(sel!.netoCantidad)}</td>
                  <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoValor)}`}>{money.format(sel!.netoValor)}</td>
                  <td className={`p-3 text-right tabular-nums ${semaforoClass(cumple(pctNum(sel!.netoValor, baseMp), objetivoSel), signClass(sel!.netoValor))}`}>{pct(sel!.netoValor, baseMp)}</td>
                  <td className="p-3 text-right tabular-nums text-amber-400">{objetivoSel === null ? '—' : `${pctFmt.format(objetivoSel)}%`}</td>
                  <td className={`p-3 text-right tabular-nums ${signClass(sel!.netoValor)}`}>{pct(sel!.netoValor, baseFact)}</td>
                  <td className="p-3 text-right tabular-nums text-slate-300">{qtyFmt.format(sel!.difCantidad)}</td>
                  <td className="p-3 text-right tabular-nums text-slate-300">{sel!.movimientosConDiferencia} / {sel!.movimientos}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="-mt-3 text-[10px] text-slate-500">
            Tocá un mes para ver el detalle por producto. «Mov. con dif.» cuenta los movimientos donde el total de Valoración no coincide con la cantidad del
            Historial de movimientos (se compara contra todas las capas del movimiento, porque Odoo genera capas nuevas al editar un movimiento hecho);
            «Dif. vs historial» son las unidades de esa diferencia. Las unidades suman distintas UdM (kg, unidades, metros):
            mirá la UdM en el detalle por producto.
          </p>
          </>
          )}

          <div>
            <h3 className="mb-3 border-b border-slate-800 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500"><Tip text={"Toma: Odoo stock.valuation.layer de ajustes de inventario, agrupado por la categoría del producto (product.category).\nCalcula: suma del valor ($) por categoría y mes. El total es la suma de los meses del período elegido."} className="cursor-help border-b border-dotted border-slate-500">$ neto por categoría</Tip></h3>
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500">
                    <Th tip={"Odoo: categoría del producto (product.category)."} className="p-2 font-medium">Categoría</Th>
                    {MESES.map((m) => (
                      <th key={m} className="p-2 text-right font-medium">{m}</th>
                    ))}
                    <Th tip={"Calcula: suma de los meses del período elegido."} className="p-2 text-right font-medium">Total {periodo}</Th>
                  </tr>
                </thead>
                <tbody>
                  {categoriasSel.map((c) => (
                    <tr key={c.categoria} className="border-t border-slate-800">
                      <td className="p-2 text-slate-200">{c.categoria}</td>
                      {c.netoValor.map((v, i) => (
                        <td key={i} className={`p-2 text-right tabular-nums ${v === 0 ? 'text-slate-600' : signClass(v)} ${enRango(i) ? '' : 'opacity-40'}`}>{v === 0 ? '·' : formatCompactCurrency(v)}</td>
                      ))}
                      <td className={`p-2 text-right font-medium tabular-nums ${signClass(c.totalSel)}`}>{formatCompactCurrency(c.totalSel)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data.anomalos.length > 0 && (
            <details className="rounded-lg border border-amber-900 bg-amber-950/30 p-4">
              <summary className="cursor-pointer text-sm font-medium text-amber-300">
                Capas con valores imposibles (excluidas de los totales) · {data.anomalos.length}
              </summary>
              <p className="mt-2 text-xs text-slate-400">
                Cantidades o importes absurdos que quedaron en Odoo (error viejo del sistema) y que romperían cualquier suma.
              </p>
              <ul className="mt-2 flex flex-col gap-1 text-xs text-slate-300">
                {data.anomalos.map((a, i) => (
                  <li key={i}>
                    {a.fecha.slice(0, 10)} · {a.producto} · {a.movimiento} · cant. {a.cantidad.toExponential(2)} · $ {a.valor.toExponential(2)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {movimientos && (
        <AjusteMovimientosModal
          productId={movimientos.productId}
          producto={movimientos.producto}
          uom={movimientos.uom}
          year={year}
          mes={movimientos.mes}
          onClose={() => setMovimientos(null)}
        />
      )}
    </div>
  );
}

export default function AjustesInventarioApp() {
  return (
    <QueryProvider>
      <AjustesInner />
    </QueryProvider>
  );
}
