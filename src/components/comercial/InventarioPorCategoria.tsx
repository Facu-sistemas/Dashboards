import { Fragment, useState } from 'react';
import Tip from '@/components/shared/Tip';
import type { FilaInsumo, PlanMes } from '@/lib/plan-compras-mp-tipos';

const N = (x: number) => Math.round(x).toLocaleString('es-AR');
const P = (x: number) => `${isFinite(x) ? Math.round(x * 100) : 0}%`;
const SIN_MOV = 'Sin movimiento 3+ meses';
const sum = <T,>(a: T[], f: (r: T) => number) => a.reduce((s, r) => s + (f(r) || 0), 0);

const TIP = {
  stock: 'Cantidad disponible para uso en Odoo (free_qty), la misma columna de la descarga Base de insumos. Stock en $ = unidades × costo (el manual de la política, o el estándar de Odoo).',
  sobra: 'Capital inmovilizado: todo el stock de lo que no tiene consumo o no se movió en 3 meses, más el stock físico que supera el máximo (punto de pedido + 1 mes) en los que están en exceso. Las OC en camino no cuentan: todavía no están en el depósito.',
  falta: 'Lo que falta para llegar a la seguridad, en $ (solo los que están bajo seguridad).',
  objetivo: 'Objetivo de referencia: stock de seguridad + medio mes del consumo proyectado del próximo mes, × costo. Es el stock promedio que dejaría la política: sirve para dimensionar, pero no se resta contra «Estamos en», porque Inmovilizado y Falta se miden contra los límites de la política (máximo y seguridad). Es la misma cuenta de la tarjeta «Ideal según política».',
  pctInm: '% inmovilizado = Inmovilizado ÷ Estamos en, en $. Qué parte del stock de la categoría está parada.',
  pctSinMov: '% sin movimiento = stock en $ de los insumos que no se movieron en los últimos 3 meses (motivo «Sin movimiento 3+ meses») ÷ Estamos en. Es parte del inmovilizado.',
  compra: 'Compra al llegar del año: lo que tiene que llegar cada mes para no quedar por debajo de la seguridad, redondeado al múltiplo y con el mínimo por compra, sumado en los 12 meses del año. En $ = unidades × costo.',
};

function Th({ tip, children, className = '' }: { tip?: string; children: React.ReactNode; className?: string }) {
  return (
    <th className={`whitespace-nowrap px-2 py-2 text-xs font-medium text-slate-400 ${className}`}>
      {tip ? <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{children}</Tip> : children}
    </th>
  );
}

/** Tabla por categoría (sección 5 del tablero de la planilla): estamos en, inmovilizado, falta y compra del año, en $, unidades o ambos; cada categoría se abre en sus insumos. */
export default function InventarioPorCategoria({ filas, meses }: { filas: FilaInsumo[]; meses: PlanMes[] }) {
  const [verCat, setVerCat] = useState<'pesos' | 'unidades' | 'ambos'>('pesos');
  const [catAbiertas, setCatAbiertas] = useState<Set<string>>(new Set());

  const anioFin = meses[meses.length - 1]?.mes.slice(0, 4) ?? '';
  const idxAnio = meses.map((m, i) => (m.mes.slice(0, 4) === anioFin ? i : -1)).filter((i) => i >= 0);
  const enAnio = (v: number[]) => idxAnio.reduce((s, i) => s + (v[i] ?? 0), 0);
  const enUnidades = (f: FilaInsumo, pesosV: number) => (f.costo > 0 ? pesosV / f.costo : 0);
  // Mes del objetivo: el próximo mes completo (si el primero del horizonte es parcial, el siguiente). Igual que la tarjeta «Ideal según política».
  const iSig = meses[0] && meses[0].factor < 0.999 ? 1 : 0;
  const objetivoU = (f: FilaInsumo) => f.seguridadU + (f.consumo[iSig] ?? 0) / 2;
  const sinMovPesos = (f: FilaInsumo) => (f.motivoInmovilizado === SIN_MOV ? f.stockPesos : 0);
  const nombreCat = (f: FilaInsumo) => (f.tipo === 'Reventa' ? `Reventa / ${f.categoria}` : f.categoria);

  const porCategoria = [...new Set(filas.map(nombreCat))].sort((a, b) => a.localeCompare(b, 'es')).map((c) => {
    const g = filas.filter((f) => nombreCat(f) === c);
    const unidades = [...new Set(g.map((f) => f.unidad || 'u'))];
    return {
      c,
      objetivo: sum(g, (f) => objetivoU(f) * f.costo), objetivoU: sum(g, objetivoU), sinMov: sum(g, sinMovPesos),
      stock: sum(g, (f) => f.stockPesos), sobra: sum(g, (f) => f.sobraPesos), falta: sum(g, (f) => f.faltaPesos), compra: sum(g, (f) => enAnio(f.compraPesos)),
      // Las unidades solo se suman si toda la categoría usa la misma (no se suman metros con kilos).
      unidad: unidades.length === 1 ? unidades[0]! : null,
      stockU: sum(g, (f) => f.stock), sobraU: sum(g, (f) => enUnidades(f, f.sobraPesos)), faltaU: sum(g, (f) => enUnidades(f, f.faltaPesos)), compraU: sum(g, (f) => enAnio(f.compra)),
      insumos: [...g].sort((x, y) => enAnio(y.compra) * y.costo - enAnio(x.compra) * x.costo || y.stockPesos - x.stockPesos),
    };
  });
  const marcarCat = (c: string) => setCatAbiertas((s0) => { const n = new Set(s0); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  /** Celda según el switch: $, unidades o los dos. unidad null = mezcla de unidades (no se suman). */
  const celdaCat = (pesosV: number, u: number, unidad: string | null) => {
    const p = pesosV > 0 ? `$${N(pesosV)}` : '—';
    const corta = unidad === null ? null : (({ Unidades: 'u', Unidad: 'u', 'Unidad de Mil': 'mil u', Par: 'pares' }) as Record<string, string>)[unidad] ?? unidad;
    const uTxt = corta === null ? null : u > 0 ? `${N(u)} ${corta}` : '—';
    if (verCat === 'pesos') return p;
    if (verCat === 'unidades') return uTxt ?? <Tip text="Mezcla unidades de medida (ej. metros y kilos), así que no se suman: abrí la categoría para ver cada insumo en su unidad." className="cursor-help text-slate-500">varias</Tip>;
    return <span className="flex flex-col items-end leading-tight"><span>{p}</span><span className="text-[11px] text-slate-500">{uTxt ?? 'varias unidades'}</span></span>;
  };

  /** Porcentaje sobre el stock en $ (igual en los tres modos: no depende de las unidades). */
  const pct = (parte: number, total: number) => (total > 0 ? P(parte / total) : '—');

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span>Ver en</span>
        <span className="inline-flex overflow-hidden rounded border border-slate-700" role="group" aria-label="Ver en pesos, unidades o ambos">
          {([['pesos', 'Pesos'], ['unidades', 'Unidades'], ['ambos', 'Ambos']] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={verCat === k} onClick={() => setVerCat(k)} className={`px-3 py-1 ${verCat === k ? 'bg-slate-200 text-slate-900' : 'text-slate-300 hover:bg-slate-800'}`}>{l}</button>
          ))}
        </span>
        <span className="text-slate-500">· hacé clic en una categoría para ver sus insumos</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Categoría</Th><Th className="text-right" tip={TIP.stock}>Estamos en</Th><Th className="text-right" tip={TIP.sobra}>Inmovilizado</Th><Th className="text-right" tip={TIP.falta}>Falta</Th><Th className="text-right" tip={TIP.objetivo}>Objetivo</Th><Th className="text-right" tip={TIP.pctInm}>% inmovilizado</Th><Th className="text-right" tip={TIP.pctSinMov}>% sin movimiento</Th><Th className="text-right" tip={TIP.compra}>Compra {anioFin}</Th></tr></thead>
          <tbody className="tabular-nums">
            {porCategoria.map((c) => {
              const abierta = catAbiertas.has(c.c);
              return (
                <Fragment key={c.c}>
                  <tr onClick={() => marcarCat(c.c)} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${abierta ? 'bg-slate-900/50' : ''}`} aria-expanded={abierta}>
                    <td className="px-2 py-1.5 text-slate-200"><span className={`mr-1.5 inline-block text-slate-500 transition-transform ${abierta ? 'rotate-90' : ''}`}>▸</span>{c.c} <span className="text-xs text-slate-500">({c.insumos.length})</span></td>
                    <td className="px-2 py-1.5 text-right">{celdaCat(c.stock, c.stockU, c.unidad)}</td>
                    <td className="px-2 py-1.5 text-right">{celdaCat(c.sobra, c.sobraU, c.unidad)}</td>
                    <td className="px-2 py-1.5 text-right">{celdaCat(c.falta, c.faltaU, c.unidad)}</td>
                    <td className="px-2 py-1.5 text-right text-slate-400">{celdaCat(c.objetivo, c.objetivoU, c.unidad)}</td>
                    <td className="px-2 py-1.5 text-right">{pct(c.sobra, c.stock)}</td>
                    <td className="px-2 py-1.5 text-right">{pct(c.sinMov, c.stock)}</td>
                    <td className="px-2 py-1.5 text-right">{celdaCat(c.compra, c.compraU, c.unidad)}</td>
                  </tr>
                  {abierta && c.insumos.map((f) => (
                    <tr key={f.productId} className="border-b border-slate-800/40 bg-slate-900/30 text-xs">
                      <td className="py-1 pl-7 pr-2 text-slate-300" title={`${f.nombre} · ${f.unidad || 'u'} · costo $${N(f.costo)}`}>{f.nombre}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.stockPesos, f.stock, f.unidad || 'u')}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.sobraPesos, enUnidades(f, f.sobraPesos), f.unidad || 'u')}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.faltaPesos, enUnidades(f, f.faltaPesos), f.unidad || 'u')}</td>
                      <td className="px-2 py-1 text-right text-slate-400">{celdaCat(objetivoU(f) * f.costo, objetivoU(f), f.unidad || 'u')}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{pct(f.sobraPesos, f.stockPesos)}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{pct(sinMovPesos(f), f.stockPesos)}</td>
                      <td className="px-2 py-1 text-right text-slate-300">{celdaCat(enAnio(f.compraPesos), enAnio(f.compra), f.unidad || 'u')}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
            <tr className="bg-slate-900/60 font-medium text-slate-100">
              <td className="px-2 py-1.5">Total</td>
              <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.stock), 0, null)}</td>
              <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.sobra), 0, null)}</td>
              <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.falta), 0, null)}</td>
              <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.objetivo), 0, null)}</td>
              <td className="px-2 py-1.5 text-right">{pct(sum(porCategoria, (c) => c.sobra), sum(porCategoria, (c) => c.stock))}</td>
              <td className="px-2 py-1.5 text-right">{pct(sum(porCategoria, (c) => c.sinMov), sum(porCategoria, (c) => c.stock))}</td>
              <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.compra), 0, null)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
