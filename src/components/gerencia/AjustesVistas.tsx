import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts';
import Tip from '@/components/shared/Tip';
import { useChartTheme } from '@/components/shared/useChartTheme';
import type { AjusteVista, AjustesInventarioResult } from '@/lib/odoo/ajustes-inventario';

export type VistaId = 'almacen' | 'logistica';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const VISTAS: Record<VistaId, { titulo: string; resp: string; alcance: string }> = {
  almacen: {
    titulo: 'Materia prima e intermedios',
    resp: 'Resp.: Jefe de Almacén',
    alcance: 'Materia prima y productos intermedios, sin Scrap.',
  },
  logistica: {
    titulo: 'Producto terminado',
    resp: 'Resp.: Jefe de Logística',
    alcance: 'Colchones, sillones y reventa.',
  },
};
export const VISTA_TITULOS = VISTAS;

const nf = (v: number, d: number) => Math.abs(v).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const sg = (v: number, signoMas: boolean) => (v < 0 ? '-' : v > 0 && signoMas ? '+' : '');
const money = (v: number, signoMas = true) => `${sg(Math.round(v / 1e4), signoMas)}$ ${nf(v / 1e6, 2)} M`;
/** El monto completo, al centavo, para cuando se toca una tarjeta. */
const moneyExacto = (v: number, signoMas = true) => `${sg(Math.round(v * 100), signoMas)}$ ${nf(v, 2)}`;
const qty = (v: number, signoMas = true) => `${sg(Math.round(v), signoMas)}${nf(Math.round(v), 0)}`;
const pctTxt = (v: number) => `${v < 0 ? '-' : '+'}${nf(v, 2)}%`;
const pesos = (v: number) => `$ ${nf(v, 0)}`;
const signClass = (v: number) => (v < 0 ? 'text-red-400' : v > 0 ? 'text-emerald-400' : 'text-slate-400');
const rubro = (c: string) => c.replace(/^Materia Prima \/ /, 'MP ').replace(/ \/ /g, ' ');
const uomTxt = (u: string) => (u === 'Units' ? 'Unidades' : u || 'sin UdM');
const uomCorto = (u: string) => (u === 'Units' ? 'u' : u);

type Estado = 'ok' | 'warn' | 'bad';
const ESTADO_CLASS: Record<Estado, string> = { ok: 'text-emerald-400', warn: 'text-amber-400', bad: 'text-red-400' };
const ESTADO_BORDER: Record<Estado, string> = { ok: 'border-emerald-500/60', warn: 'border-amber-500/60', bad: 'border-red-500/60' };

/** Cumplimiento = objetivo ÷ diferencia real, tope 100%: verde 100%, amarillo 90 a 99%, rojo menos de 90%. */
function cumplimiento(val: number, tgt: number | null): { pc: number; estado: Estado } | null {
  if (tgt === null) return null;
  const pc = Math.abs(val) <= tgt ? 100 : Math.floor((tgt / Math.abs(val)) * 100);
  return { pc, estado: pc >= 100 ? 'ok' : pc >= 90 ? 'warn' : 'bad' };
}

function Th({ tip, className = '', children }: { tip: string; className?: string; children: ReactNode }) {
  return (
    <th className={`p-2 font-medium ${className}`}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
        {children}
      </Tip>
    </th>
  );
}

function Card({ title, tip, className = '', exacto, onClick, children }: { title: string; tip: string; className?: string; exacto: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={exacto}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onClick();
      }}
      className={`cursor-pointer rounded-lg border bg-slate-900 p-4 hover:bg-slate-800/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${className || 'border-slate-800'}`}
    >
      <p className="text-xs uppercase tracking-wide text-slate-500">
        <Tip text={tip} className="cursor-help border-b border-dotted border-slate-500">
          {title}
        </Tip>
      </p>
      {children}
      <p className="mt-2 text-[10px] text-slate-500">{exacto ? 'Tocá para volver a millones' : 'Tocá para ver el monto exacto'}</p>
    </div>
  );
}

interface Tot {
  p: number;
  n: number;
  qp: number;
  qn: number;
}
const cero = (): Tot => ({ p: 0, n: 0, qp: 0, qn: 0 });

interface Props {
  data: AjustesInventarioResult;
  /** Botón de sincronización y última actualización, a la derecha de la barra de sub rubro. */
  acciones?: ReactNode;
  vista: VistaId;
  /** Meses (0-11) del período elegido que ya transcurrieron. */
  ms: number[];
  periodo: string;
  year: number;
}

export default function AjustesVistas({ data, acciones, vista, ms, periodo, year }: Props) {
  const t = useChartTheme();
  const v: AjusteVista = data.vistas[vista];
  const esAlm = vista === 'almacen';
  const [catSel, setCatSel] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Record<number, boolean>>({});
  // Las tarjetas de arriba muestran millones; al tocar cualquiera pasan las tres al monto completo.
  const [exacto, setExacto] = useState(false);
  const monto = exacto ? moneyExacto : money;
  const alternar = { exacto, onClick: () => setExacto((x) => !x) };
  const cat = catSel !== null && v.filas.some((f) => f.categoria === catSel) ? catSel : null;

  const calc = useMemo(() => {
    const sumar = (filas: typeof v.filas): Tot => filas.reduce((a, f) => ({ p: a.p + f.p, n: a.n + f.n, qp: a.qp + f.qp, qn: a.qn + f.qn }), cero());
    const enMs = (arr: number[]) => v.filas.filter((f) => arr.includes(f.mes));

    const measure = (arr: number[]) => {
      const tot = sumar(enMs(arr));
      const net = tot.p + tot.n;
      if (esAlm) {
        const base = arr.reduce((a, i) => a + (data.base.materiaPrima[i] ?? 0), 0);
        const objs = arr.map((i) => data.base.objetivoMateriaPrima[i]).filter((o): o is number => o !== null && o !== undefined);
        const tgt = objs.length ? objs.reduce((a, o) => a + o, 0) / objs.length : null;
        const val = base > 0 ? (net / base) * 100 : 0;
        return { net, val, tgt, cum: base > 0 ? cumplimiento(val, tgt) : null };
      }
      const objs = arr.map((i) => data.base.objetivoProductoTerminado[i]).filter((o): o is number => o !== null && o !== undefined);
      const tgt = objs.length ? objs.reduce((a, o) => a + o, 0) : null;
      return { net, val: net, tgt, cum: cumplimiento(net, tgt) };
    };

    const area = measure(ms);
    const selFilas = enMs(ms).filter((f) => cat === null || f.categoria === cat);
    const sel = sumar(selFilas);
    const total = sumar(enMs(ms));
    const totAbs = total.p - total.n;

    const porRubro = [...new Set(enMs(ms).map((f) => f.categoria))]
      .map((c) => {
        const x = sumar(enMs(ms).filter((f) => f.categoria === c));
        return { c, ...x, net: x.p + x.n, abs: x.p - x.n };
      })
      .filter((x) => x.abs > 0)
      .sort((a, b) => b.abs - a.abs);

    const porMes = MESES.map((m, i) => {
      const x = sumar(v.filas.filter((f) => f.mes === i && (cat === null || f.categoria === cat)));
      return { m, i, ...x, net: x.p + x.n, abs: x.p - x.n, med: measure([i]) };
    });

    const udm = new Map<string, { p: number; n: number }>();
    for (const f of selFilas) {
      const u = udm.get(f.uom) ?? { p: 0, n: 0 };
      u.p += f.qp;
      u.n += f.qn;
      udm.set(f.uom, u);
    }
    return { area, sel, total, totAbs, porRubro, porMes, udm: [...udm].map(([u, x]) => ({ u, ...x })).sort((a, b) => b.p - b.n - (a.p - a.n)), measure };
  }, [v, ms, cat, esAlm, data.base]);

  const net = calc.sel.p + calc.sel.n;
  const abs = calc.sel.p - calc.sel.n;
  const { area } = calc;
  const nombreCat = cat === null ? 'Todos los sub rubros' : rubro(cat);
  const objTxt = esAlm
    ? area.tgt === null
      ? 'Sin objetivo cargado para el período'
      : `Objetivo: ${nf(area.tgt, 1)}% (Materia Prima, hoja «Objetivos Inventario» del tablero de gestión de Odoo)`
    : area.tgt === null
      ? 'Sin objetivo cargado para el período'
      : ms.length <= 1
        ? `Objetivo: ${pesos(area.tgt)} de diferencia neta (Producto Terminado, hoja «Objetivos Inventario» del tablero de gestión de Odoo)`
        : `Objetivo: ${pesos(area.tgt)} (suma de los objetivos mensuales de ${ms.length} meses, Producto Terminado)`;

  // Evolutivo: sin sub rubro, la diferencia contra el objetivo de cada mes; con sub rubro, el $ neto del mes.
  const barras = calc.porMes.map((x) => {
    if (cat === null) {
      const cum = x.med.cum;
      return { mes: x.m, v: esAlm ? x.med.val : x.med.net, abs: Math.abs(esAlm ? x.med.val : x.med.net), objetivo: x.med.tgt, cum, en: ms.includes(x.i) };
    }
    return { mes: x.m, v: x.net, abs: x.net, objetivo: null, cum: null, en: ms.includes(x.i) };
  });
  const colorBarra = (b: (typeof barras)[number]) => (cat !== null ? (b.v < 0 ? t.danger : t.secondary) : b.cum?.estado === 'bad' ? t.danger : b.cum?.estado === 'warn' ? '#f59e0b' : t.secondary);

  const PAL = ['#5b8def', '#f2a93b', '#38c6b4', '#d96fd0', '#e8d44d', '#9b7cf4', '#7fd36b'];
  const top = calc.porRubro.slice(0, 7);
  const resto = calc.porRubro.slice(7);
  const partes = [...top.map((x, k) => ({ c: x.c as string | null, nombre: rubro(x.c), abs: x.abs, color: PAL[k]! })), ...(resto.length ? [{ c: null, nombre: `Otros (${resto.length})`, abs: resto.reduce((a, x) => a + x.abs, 0), color: '#7d869f' }] : [])];
  const colorDe = (c: string) => partes.find((p) => p.c === c)?.color ?? '#7d869f';
  const elegir = (c: string | null) => c !== null && setCatSel(cat === c ? null : c);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <label className="text-xs uppercase tracking-wide text-slate-500" htmlFor="aj-rubro">Sub rubro</label>
        <select id="aj-rubro" value={cat ?? ''} onChange={(e) => setCatSel(e.target.value || null)} className="min-w-[16rem] rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200">
          <option value="">Todos los sub rubros</option>
          {[...new Set(v.filas.map((f) => f.categoria))].sort((a, b) => rubro(a).localeCompare(rubro(b), 'es')).map((c) => (
            <option key={c} value={c}>{rubro(c)}</option>
          ))}
        </select>
        <span className="text-xs text-slate-500">{VISTAS[vista].alcance}</span>
        {acciones && <div className="ml-auto flex flex-wrap items-center gap-3">{acciones}</div>}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card
          {...alternar}
          title={`Objetivo ${periodo} · ${esAlm ? '% s/ materia prima' : 'diferencia neta'}`}
          className={area.cum ? ESTADO_BORDER[area.cum.estado] : 'border-slate-800'}
          tip={esAlm
            ? `Calcula: $ neto de todos los ajustes del alcance (${money(area.net)}) ÷ $ de materia prima consumida en producción del período.\nObjetivo: fila «Materia Prima» de la hoja «Objetivos Inventario» del tablero de gestión de Odoo (promedio de los meses).\nCumplimiento = objetivo ÷ diferencia real, tope 100%: verde 100%, amarillo 90 a 99%, rojo menos de 90%.\nEl objetivo es del total del alcance, no de un sub rubro.`
            : `Calcula: $ neto de todos los ajustes de producto terminado del período (${money(area.net)}).\nObjetivo: fila «Producto Terminado» de la hoja «Objetivos Inventario» del tablero de gestión de Odoo ($ de diferencia neta por mes); en un período se suman los meses.\nCumplimiento = objetivo ÷ diferencia real, tope 100%: verde 100%, amarillo 90 a 99%, rojo menos de 90%.\nEl objetivo es del total del alcance, no de un sub rubro.`}
        >
          <p className={`mt-2 text-3xl font-extrabold ${area.cum ? ESTADO_CLASS[area.cum.estado] : 'text-slate-300'}`}>{esAlm ? pctTxt(area.val) : monto(area.val)}</p>
          {esAlm && exacto && <p className={`text-sm font-bold tabular-nums ${signClass(area.net)}`}>{moneyExacto(area.net)} de diferencia neta</p>}
          <p className="mt-2 text-sm text-slate-300">
            Cumplimiento: <b className={`text-lg ${area.cum ? ESTADO_CLASS[area.cum.estado] : ''}`}>{area.cum ? `${area.cum.pc}%` : '—'}</b>
          </p>
          <p className="mt-1 text-xs text-slate-500">{objTxt}</p>
          {cat !== null && <p className="mt-1 text-xs text-amber-400">El objetivo es del total del alcance, no de un sub rubro.</p>}
        </Card>

        <Card {...alternar} title={`Diferencia neta · ${nombreCat}`} tip={`Toma: Odoo stock.valuation.layer de ajustes de inventario (is_inventory = true) de ${periodo}.\nCalcula: suma del valor ($) de los sobrantes y faltantes de cada producto, compensados dentro del mes.`}>
          <p className={`mt-2 text-3xl font-extrabold ${signClass(net)}`}>{monto(net)}</p>
          <p className={`text-sm ${signClass(net)}`}>{qty(calc.sel.qp + calc.sel.qn)} unidades</p>
        </Card>

        <Card {...alternar} title={`Diferencia absoluta · ${nombreCat}`} tip={`Calcula: sobrante + |faltante|. Cada producto se compensa dentro del mes (si entró y salió stock del mismo producto, cuenta solo la diferencia).\nNo se cancelan sobrantes de un producto con faltantes de otro.`}>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-slate-100">{monto(abs, false)}</span>
            <span className="text-sm text-slate-300">{qty(calc.sel.qp - calc.sel.qn, false)} u</span>
          </div>
          <div className="mt-2 grid grid-cols-[90px_1fr_1fr] gap-2 border-t border-slate-800 py-1 text-sm">
            <span className="text-slate-500">Sobrante (+)</span>
            <span className="text-right font-bold text-emerald-400">{monto(calc.sel.p)}</span>
            <span className="text-right text-emerald-400">{qty(calc.sel.qp)} u</span>
          </div>
          <div className="grid grid-cols-[90px_1fr_1fr] gap-2 border-t border-slate-800 py-1 text-sm">
            <span className="text-slate-500">Faltante (−)</span>
            <span className="text-right font-bold text-red-400">{monto(calc.sel.n)}</span>
            <span className="text-right text-red-400">{qty(calc.sel.qn)} u</span>
          </div>
          {cat !== null && <p className="mt-1 text-xs text-slate-500">{nf(calc.totAbs ? (abs / calc.totAbs) * 100 : 0, 1)}% del total del alcance</p>}
        </Card>
      </div>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-sm font-medium text-slate-200">
          <Tip
            className="cursor-help border-b border-dotted border-slate-500"
            text={cat === null ? `Cada barra es la diferencia ${esAlm ? '% s/ materia prima' : 'neta en $'} del mes; la línea punteada es el objetivo. Color por cumplimiento: verde 100%, amarillo 90 a 99%, rojo menos de 90%. Las barras opacas son el período elegido.` : 'Diferencia neta en $ del sub rubro por mes: rojo es faltante neto, verde es sobrante neto. Las barras opacas son el período elegido.'}
          >
            {cat === null ? (esAlm ? 'Evolutivo · diferencia % s/ materia prima vs objetivo' : 'Evolutivo · diferencia neta en $ vs objetivo') : `Evolutivo · diferencia neta en $ · ${nombreCat}`}
          </Tip>
        </h3>
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={barras} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} vertical={false} />
            <XAxis dataKey="mes" stroke={t.axis} fontSize={11} />
            <YAxis stroke={t.axis} fontSize={11} width={64} tickFormatter={(x) => (cat === null && esAlm ? `${nf(Number(x), 1)}%` : `${Number(x) < 0 ? '-' : ''}${nf(Number(x) / 1e6, 1)} M`)} />
            <ReferenceLine y={0} stroke={t.axis} />
            <Tooltip
              contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
              labelStyle={{ color: t.tooltipText }}
              itemStyle={{ color: t.tooltipText }}
              formatter={(value: number, name: string, item) => {
                if (name === 'objetivo') return [cat === null && esAlm ? `${nf(value, 2)}%` : pesos(value), 'Objetivo'];
                const cum = (item.payload as (typeof barras)[number]).cum;
                const base = cat === null && esAlm ? pctTxt(value) : money(value);
                return [cum ? `${base} · cumplimiento ${cum.pc}%` : base, 'Diferencia'];
              }}
            />
            <Bar dataKey={cat === null ? 'abs' : 'v'} name="v" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {barras.map((b, i) => (
                <Cell key={i} fill={colorBarra(b)} fillOpacity={b.en ? 1 : 0.3} />
              ))}
            </Bar>
            {cat === null && <Line dataKey="objetivo" name="objetivo" type="stepAfter" stroke="#8ba6ff" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer>
        <p className="text-[10px] text-slate-500">{cat === null ? 'La barra es el valor absoluto de la diferencia (sobrante o faltante). Línea punteada: objetivo del mes.' : 'Rojo es faltante neto, verde es sobrante neto.'}</p>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-900">
        <div className="p-4 pb-2">
          <h3 className="text-sm font-medium text-slate-200">Detalle mensual {year} · {nombreCat}</h3>
          <p className="text-xs text-slate-500">Tocá un mes para ver el comportamiento por producto.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-right text-xs text-slate-500">
                <Th tip="Mes de la capa de valoración (create_date)." className="text-left">Mes</Th>
                <Th tip="Suma de las cantidades de los productos con sobrante en el mes (cada producto compensado dentro del mes).">Unid. (+)</Th>
                <Th tip="Suma del valor ($) de los productos con sobrante en el mes.">$ (+)</Th>
                <Th tip="Suma de las cantidades de los productos con faltante en el mes.">Unid. (−)</Th>
                <Th tip="Suma del valor ($) de los productos con faltante en el mes.">$ (−)</Th>
                <Th tip="Calcula: Unid. (+) + Unid. (−). Mezcla distintas UdM: mirá el detalle por UdM.">Unid. neta</Th>
                <Th tip="Calcula: $ (+) + $ (−).">$ neta</Th>
                <Th tip="Calcula: Unid. (+) + |Unid. (−)|.">Unid. abs.</Th>
                <Th tip="Calcula: $ (+) + |$ (−)|. Es cuánto se movió el inventario sin que se cancele un producto con otro.">$ abs.</Th>
                {esAlm && <Th tip="Calcula: $ neta del mes ÷ $ de materia prima consumida en producción ese mes. Solo con todos los sub rubros.">% s/ MP</Th>}
                <Th tip={esAlm ? 'Objetivo de desvío del mes: fila «Materia Prima» de la hoja «Objetivos Inventario» del tablero de gestión. Solo con todos los sub rubros.' : 'Objetivo de diferencia neta del mes: fila «Producto Terminado» de la hoja «Objetivos Inventario» del tablero de gestión. Solo con todos los sub rubros.'}>Objetivo</Th>
                <Th tip="Calcula: objetivo ÷ diferencia real, tope 100%. Verde 100%, amarillo 90 a 99%, rojo menos de 90%. Solo con todos los sub rubros.">Cumplim.</Th>
              </tr>
            </thead>
            <tbody>
              {calc.porMes.map((r) => {
                const abierto = !!abiertos[r.i];
                const items = !abierto ? [] : v.productos.filter((p) => p.mes === r.i && (cat === null || p.categoria === cat)).slice(0, 10);
                const vacio = r.p === 0 && r.n === 0;
                const cum = cat === null ? r.med.cum : null;
                return (
                  <Fragment key={r.i}>
                    <tr
                      className={`cursor-pointer border-b border-slate-800 text-right tabular-nums hover:bg-slate-800/40 ${vacio ? 'text-slate-600' : ms.includes(r.i) ? '' : 'opacity-50'}`}
                      onClick={() => !vacio && setAbiertos({ ...abiertos, [r.i]: !abierto })}
                    >
                      <td className="p-2 text-left font-medium text-slate-200">{abierto ? '▾' : '▸'} {r.m}</td>
                      <td className="p-2 text-emerald-400">{qty(r.qp)}</td>
                      <td className="p-2 text-emerald-400">{money(r.p)}</td>
                      <td className="p-2 text-red-400">{qty(r.qn)}</td>
                      <td className="p-2 text-red-400">{money(r.n)}</td>
                      <td className={`p-2 ${signClass(r.qp + r.qn)}`}>{qty(r.qp + r.qn)}</td>
                      <td className={`p-2 ${signClass(r.net)}`}>{money(r.net)}</td>
                      <td className="p-2 text-slate-300">{qty(r.qp - r.qn, false)}</td>
                      <td className="p-2 text-slate-300">{money(r.abs, false)}</td>
                      {esAlm && <td className={`p-2 ${cum ? ESTADO_CLASS[cum.estado] : 'text-slate-500'}`}>{cat === null && !vacio ? pctTxt(r.med.val) : '—'}</td>}
                      <td className="p-2 text-slate-400">{cat !== null || vacio ? '—' : esAlm ? (r.med.tgt === null ? '—' : `${nf(r.med.tgt, 1)}%`) : r.med.tgt === null ? '—' : pesos(r.med.tgt)}</td>
                      <td className={`p-2 font-bold ${cum && !vacio ? ESTADO_CLASS[cum.estado] : 'text-slate-500'}`}>{cum && !vacio ? `${cum.pc}%` : '—'}</td>
                    </tr>
                    {abierto && (
                      <tr>
                        <td colSpan={esAlm ? 12 : 11} className="bg-slate-950/40 p-0">
                          {items.map((p, k) => (
                            <div key={k} className="grid grid-cols-[minmax(0,1fr)_140px_120px] gap-2 border-b border-slate-800 py-1.5 pl-16 pr-3 text-xs">
                              <span className="truncate text-slate-200" title={p.producto}>{p.producto}</span>
                              <span className={`text-right tabular-nums ${signClass(p.valor)}`}>{qty(p.cantidad)} {uomCorto(p.uom)}</span>
                              <span className={`text-right tabular-nums ${signClass(p.valor)}`}>{money(p.valor)}</span>
                            </div>
                          ))}
                          <p className="px-3 py-1 pl-16 text-[10px] text-slate-500">Los 10 productos con mayor diferencia en $ del mes.</p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-sm font-medium text-slate-200">{periodo} · cantidades por unidad de medida · {nombreCat}</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-right text-xs text-slate-500">
                <Th tip="Unidad de medida del producto en Odoo (uom_id)." className="text-left">UdM</Th>
                <Th tip="Cantidad de los productos con sobrante en el período.">Sobrante (+)</Th>
                <Th tip="Cantidad de los productos con faltante en el período.">Faltante (−)</Th>
                <Th tip="Calcula: sobrante + faltante.">Neta</Th>
                <Th tip="Calcula: sobrante + |faltante|.">Absoluta</Th>
              </tr>
            </thead>
            <tbody>
              {calc.udm.map((u) => (
                <tr key={u.u} className="border-b border-slate-800 text-right tabular-nums">
                  <td className="p-2 text-left text-slate-200">{uomTxt(u.u)}</td>
                  <td className="p-2 text-emerald-400">{qty(u.p)}</td>
                  <td className="p-2 text-red-400">{qty(u.n)}</td>
                  <td className={`p-2 ${signClass(u.p + u.n)}`}>{qty(u.p + u.n)}</td>
                  <td className="p-2 text-slate-300">{qty(u.p - u.n, false)}</td>
                </tr>
              ))}
              {calc.udm.length === 0 && (
                <tr><td colSpan={5} className="p-3 text-center text-xs text-slate-500">Sin ajustes en el período.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-sm font-medium text-slate-200">{periodo} · diferencia absoluta por sub rubro</h3>
        <p className="text-xs text-slate-500">Tocá una porción o una fila para filtrar todo el tablero. Tocala de nuevo para ver todos.</p>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
          <div className="flex flex-col items-center gap-3">
            <PieChart width={240} height={240}>
              <Pie data={partes} dataKey="abs" nameKey="nombre" cx="50%" cy="50%" outerRadius={110} isAnimationActive={false} stroke="none" onClick={(d) => elegir((d as { c: string | null }).c)}>
                {partes.map((p, i) => (
                  <Cell key={i} fill={p.color} fillOpacity={cat === null || p.c === cat ? 1 : 0.2} style={{ cursor: p.c ? 'pointer' : 'default' }} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{ background: t.tooltipBg, border: `1px solid ${t.tooltipBorder}`, borderRadius: 8 }}
                itemStyle={{ color: t.tooltipText }}
                formatter={(value: number, name: string) => [`${money(value, false)} · ${nf(calc.totAbs ? (value / calc.totAbs) * 100 : 0, 1)}%`, name]}
              />
            </PieChart>
            <ul className="flex w-full flex-col gap-1 text-xs">
              {partes.map((p, i) => (
                <li key={i}>
                  <button type="button" disabled={!p.c} onClick={() => elegir(p.c)} className={`flex w-full items-center gap-2 text-left text-slate-300 ${p.c === cat ? 'font-bold' : ''}`}>
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
                    <span className="flex-1 truncate">{p.nombre}</span>
                    <span className="tabular-nums text-slate-400">{nf(calc.totAbs ? (p.abs / calc.totAbs) * 100 : 0, 1)}%</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-right text-xs text-slate-500">
                  <Th tip="Categoría del producto en Odoo (product.category)." className="text-left">Sub rubro</Th>
                  <Th tip="Suma del valor ($) de los productos con sobrante.">$ Sobrante (+)</Th>
                  <Th tip="Suma del valor ($) de los productos con faltante.">$ Faltante (−)</Th>
                  <Th tip="Calcula: sobrante + faltante.">$ Neta</Th>
                  <Th tip="Calcula: sobrante + |faltante|.">$ Absoluta</Th>
                  <Th tip="Calcula: $ absoluta del sub rubro ÷ $ absoluta total del alcance.">% del total</Th>
                </tr>
              </thead>
              <tbody>
                {calc.porRubro.map((x) => (
                  <tr key={x.c} onClick={() => elegir(x.c)} className={`cursor-pointer border-b border-slate-800 text-right tabular-nums hover:bg-slate-800/40 ${x.c === cat ? 'bg-slate-800/60' : ''}`}>
                    <td className="p-2 text-left text-slate-200">
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorDe(x.c) }} />
                      {rubro(x.c)}
                    </td>
                    <td className="p-2 text-emerald-400">{money(x.p)}</td>
                    <td className="p-2 text-red-400">{money(x.n)}</td>
                    <td className={`p-2 ${signClass(x.net)}`}>{money(x.net)}</td>
                    <td className="p-2 text-slate-300">{money(x.abs, false)}</td>
                    <td className="p-2 text-slate-300">{nf(calc.totAbs ? (x.abs / calc.totAbs) * 100 : 0, 1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p className="text-[10px] text-slate-500">
        {VISTAS[vista].alcance} (+) sobrantes, (−) faltantes. Cada producto se compensa dentro del mes. La torta usa la diferencia absoluta.
        Cumplimiento = objetivo ÷ diferencia real, tope 100%: verde 100%, amarillo 90 a 99%, rojo menos de 90%.
      </p>
    </div>
  );
}
