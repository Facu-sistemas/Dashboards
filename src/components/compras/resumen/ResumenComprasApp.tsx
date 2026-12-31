import { Fragment, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import type { ComprasResumen, MesResumen } from '@/lib/compras-resumen-calc';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import { estadoDe } from '@/lib/tablero-central/semaforo';

const N = (x: number) => Math.round(x).toLocaleString('es-AR');
const M = (x: number) => `$${(x / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;
const pesos = (x: number) => (Math.round(x) ? `${x < 0 ? '−' : ''}$${N(Math.abs(x))}` : '—');
const conSigno = (x: number) => (Math.round(x) ? `${x > 0 ? '+' : '−'}$${N(Math.abs(x))}` : '—');
const pct = (x: number | null) => (x == null || !Number.isFinite(x) ? '—' : `${x.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const razon = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** Mismo objetivo y mismos colores que la tarjeta del Tablero central. */
const IND = INDICADORES.find((i) => i.id === 'presupuesto-compras')!;
const COLOR = { verde: 'text-status-green', amarillo: 'text-status-yellow', rojo: 'text-status-red', 'sin-dato': 'text-slate-500' } as const;
const colorPct = (x: number | null) => COLOR[estadoDe(IND, x, IND.objetivo)];

const TIP = {
  presupuesto: 'Hasta diciembre 2026: compra presupuestada para llegar en el mes = compra nueva + lo que ya estaba pedido (OC), del libro de presupuesto de materia prima aprobado en noviembre (compra aprobada + entrante).\nDesde enero 2027: lo que se PAGA en el mes por el presupuesto = «Presupuesto ($)» del Plan, en más + en menos, sin IVA (compra nueva + OC ya emitidas, cada una con la condición de pago del proveedor: más = Frontera Living, menos = empresa Presupuesto). Guardado la noche antes de que empiece el mes.',
  real: 'Lo que entró: remitos validados de proveedores en Odoo (stock.move) menos las devoluciones, de Materia Prima y Reventa. Unidades × precio del presupuesto (o el costo de hoy en Odoo si el insumo no estaba presupuestado), para que un cambio de precio no parezca más o menos compra.\nHasta diciembre 2026: en el mes del remito.\nDesde enero 2027: en el mes en que se paga, con la misma condición que el presupuesto: cada remito se parte en más y menos (% en menos del proveedor); de cada parte, el % al emitir la OC cae «lead time» meses antes de la llegada y el resto a los días de pago del proveedor (más: Frontera Living; menos: empresa Presupuesto). Lo pagado por adelantado de algo que todavía no llegó no se ve hasta que llega.',
  desvio: 'Comprado − presupuesto. Positivo: se compró de más.',
  pct: `Cumplimiento = comprado ÷ presupuesto × 100. Verde hasta ${IND.objetivo}%, amarillo hasta ${IND.objetivo * (1 + IND.tolerancia)}%, rojo si lo supera (la misma regla que el Tablero central).`,
  inmovilizado: 'Capital inmovilizado HOY (no el del mes elegido): stock sin consumo o sin movimiento hace 3 meses, más lo que supera el máximo de la política. Es la columna «Inmovilizado» de Compras > Inventario inmovilizado.',
  pctInm: 'Inmovilizado ÷ stock de la categoría, en $, hoy.',
  proyeccion: 'Comprado hasta hoy + OC de Odoo con llegada prevista de hoy a fin de mes, sobre el presupuesto. Las OC vencidas no se cuentan.',
  nuevo: 'Compra nueva del mes, según el libro (hasta dic 2026, lo que llega) o el Plan (desde ene 2027, lo que se paga, sin IVA).',
  pedido: 'OC ya emitidas: hasta dic 2026, lo que llega ese mes (en octubre 2026 el libro lo guarda sumado dentro de compra nueva); desde ene 2027, lo que se paga ese mes de esas OC, sin IVA, con la condición de la ficha de su proveedor.',
};

const ORIGEN: Record<MesResumen['origen'], string> = {
  libro: 'Libro aprobado en noviembre 2026 · solo materia prima',
  foto: 'Plan fijado antes de empezar el mes',
  plan: 'Plan de hoy · todavía puede cambiar',
  ninguno: 'Sin presupuesto fijado',
};

const card = 'rounded-lg border border-slate-800 bg-slate-900 p-4';
const td = 'whitespace-nowrap px-2 py-1.5 text-right';

function Th({ tip, children, izq }: { tip?: string; children: ReactNode; izq?: boolean }) {
  return (
    <th scope="col" className={`whitespace-nowrap px-2 py-2 text-xs font-medium text-slate-400 ${izq ? 'text-left' : 'text-right'}`}>
      {tip ? <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{children}</Tip> : children}
    </th>
  );
}

function Tarjeta({ titulo, tip, valor, pie, color = 'text-slate-100' }: { titulo: string; tip: string; valor: string; pie: ReactNode; color?: string }) {
  return (
    <div className={card}>
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600 text-xs text-slate-400">{titulo}</Tip>
      <p className={`mt-2 text-2xl font-semibold tabular-nums ${color}`}>{valor}</p>
      <p className="mt-1 text-xs text-slate-500">{pie}</p>
    </div>
  );
}

function Contenido() {
  const [mes, setMes] = useState(() => new URLSearchParams(window.location.search).get('mes') ?? '');
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [forzando, setForzando] = useState(false);
  const qc = useQueryClient();
  const url = `/api/compras-resumen${mes ? `?mes=${encodeURIComponent(mes)}` : ''}`;
  const q = useApiQuery<ComprasResumen>(['compras-resumen', mes], url);
  const d = q.data;

  const elegir = (m: string) => {
    setMes(m);
    setAbiertas(new Set());
    const u = new URL(window.location.href);
    u.searchParams.set('mes', m);
    window.history.replaceState(window.history.state, '', u);
  };
  const forzar = async () => {
    setForzando(true);
    try {
      const r = await fetch(`${url}${mes ? '&' : '?'}refresh=1`, { headers: { Accept: 'application/json' } });
      if (r.ok) await qc.invalidateQueries({ queryKey: ['compras-resumen'] });
    } finally {
      setForzando(false);
    }
  };
  const marcar = (c: string) => setAbiertas((s) => { const n = new Set(s); if (!n.delete(c)) n.add(c); return n; });

  if (!d) return q.error ? <p className="text-sm text-status-red">No se pudo leer: {String((q.error as Error).message)}</p> : <p className="text-sm text-slate-400">Leyendo el plan y los remitos de Odoo… puede tardar un minuto la primera vez.</p>;

  const t = d.detalle;
  const hay = t.origen !== 'ninguno';
  const futuro = t.estado === 'futuro';
  const proyeccion = d.porLlegar == null ? null : t.real + d.porLlegar;
  const anio = d.meses[d.meses.length - 1]!.mes.slice(0, 4);
  const delAnio = d.meses.filter((m) => m.mes.startsWith(anio));
  const suma = (k: 'nuevo' | 'pedido' | 'presupuesto' | 'real') => delAnio.reduce((s, m) => s + m[k], 0);

  return (
    <div className={`space-y-6 ${q.isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={q.isFetching}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-400">
          Mes
          <select value={d.mes} onChange={(e) => elegir(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100">
            {d.meses.map((m) => <option key={m.mes} value={m.mes}>{nombreMes(m.mes)}{m.estado === 'en curso' ? ' · en curso' : ''}</option>)}
          </select>
        </label>
        <span className="text-xs text-slate-500">Presupuesto: {ORIGEN[t.origen]}{t.tomadaEn ? ` (${new Date(t.tomadaEn).toLocaleDateString('es-AR')})` : ''}</span>
        <span className="ml-auto flex items-center gap-3">
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
          <button type="button" onClick={() => void forzar()} disabled={forzando} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50">{forzando ? 'Leyendo Odoo…' : 'Forzar sincronización'}</button>
        </span>
      </div>

      {!d.fotosDisponible && (
        <p className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm text-status-yellow">Falta crear la tabla donde se fija el presupuesto de cada mes (docs/presupuesto-compras-fotos.sql). Sin ella, los meses desde enero 2027 quedan sin presupuesto cuando empiezan.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta titulo="Cumplimiento del presupuesto" tip={TIP.pct} valor={futuro ? '—' : pct(t.pct)} color={futuro ? 'text-slate-500' : colorPct(t.pct)} pie={futuro ? 'El mes todavía no empezó' : !hay ? 'Sin presupuesto fijado para este mes' : proyeccion != null ? <Tip text={TIP.proyeccion} className="cursor-help border-b border-dotted border-slate-600">Si llega todo lo previsto: {pct(razon(proyeccion, t.presupuesto))}</Tip> : `Objetivo ${pct(IND.objetivo)}`} />
        <Tarjeta titulo="Presupuesto del mes" tip={TIP.presupuesto} valor={hay ? M(t.presupuesto) : '—'} pie={hay ? (t.pedido > 0 ? `${M(t.nuevo)} compra nueva + ${M(t.pedido)} ya pedido` : 'Compra nueva + ya pedido') : ORIGEN.ninguno} />
        <Tarjeta titulo={t.estado === 'en curso' ? 'Comprado hasta hoy' : 'Comprado'} tip={TIP.real} valor={futuro ? '—' : M(t.real)} pie={d.porLlegar != null ? `Falta llegar este mes: ${M(d.porLlegar)}` : hay && !futuro ? `${conSigno(t.real - t.presupuesto)} contra el presupuesto` : ' '} />
        <Tarjeta titulo="Inmovilizado hoy" tip={TIP.inmovilizado} valor={M(d.inmovilizado)} pie={<>{pct(razon(d.inmovilizado, d.stock))} del stock · <a href="/compras/inventario-inmovilizado" className="underline underline-offset-2 hover:text-slate-300">ver inventario</a></>} />
      </div>

      <section className={card}>
        <h3 className="text-base font-semibold text-slate-100">Presupuesto contra compra real por categoría · {nombreMes(d.mes)}</h3>
        <p className="mb-3 mt-1 text-xs text-slate-500">
          Clic en una categoría para ver sus insumos.
          {t.fueraDeAlcance > 0 && ` No se cuentan ${M(t.fueraDeAlcance)} de reventa recibida: el presupuesto de este mes era solo de materia prima.`}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <Th izq>Categoría</Th><Th tip={TIP.presupuesto}>Presupuesto</Th><Th tip={TIP.real}>Comprado</Th><Th tip={TIP.desvio}>Desvío</Th><Th tip={TIP.pct}>Cumplimiento</Th><Th tip={TIP.inmovilizado}>Inmovilizado hoy</Th><Th tip={TIP.pctInm}>% inmovilizado</Th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {d.categorias.map((c) => {
                const abierta = abiertas.has(c.nombre);
                return (
                  <Fragment key={c.nombre}>
                    <tr className="border-b border-slate-800/60 hover:bg-slate-800/40">
                      <td className="px-2 py-1.5 text-slate-200">
                        {c.insumos.length ? (
                          <button type="button" aria-expanded={abierta} onClick={() => marcar(c.nombre)} className="text-left hover:text-slate-50">
                            <span aria-hidden="true" className={`mr-1.5 inline-block text-slate-500 transition-transform ${abierta ? 'rotate-90' : ''}`}>▸</span>
                            {c.nombre} <span className="text-xs text-slate-500">({c.insumos.length})</span>
                          </button>
                        ) : <span className="pl-4 text-slate-400">{c.nombre}</span>}
                      </td>
                      <td className={td}>{pesos(c.presupuesto)}</td>
                      <td className={td}>{futuro ? '—' : pesos(c.real)}</td>
                      <td className={td}>{futuro || !hay ? '—' : conSigno(c.real - c.presupuesto)}</td>
                      <td className={`${td} ${colorPct(razon(c.real, c.presupuesto))}`}>{futuro ? '—' : c.presupuesto > 0 ? pct(razon(c.real, c.presupuesto)) : hay && c.real > 0 ? <span className="text-status-red">Sin presupuesto</span> : '—'}</td>
                      <td className={td}>{pesos(c.inmovilizado)}</td>
                      <td className={`${td} text-slate-400`}>{pct(razon(c.inmovilizado, c.stock))}</td>
                    </tr>
                    {abierta && c.insumos.map((i, k) => (
                      <tr key={`${i.nombre}:${k}`} className="border-b border-slate-800/40 text-xs text-slate-400">
                        <td className="py-1 pl-8 pr-2">{i.nombre}</td>
                        <td className={td}>{pesos(i.presupuesto)}</td>
                        <td className={td}>{futuro ? '—' : pesos(i.real)}</td>
                        <td className={td}>{futuro || !hay ? '—' : conSigno(i.real - i.presupuesto)}</td>
                        <td className={td}>{futuro ? '—' : i.presupuesto > 0 ? pct(razon(i.real, i.presupuesto)) : hay && i.real > 0 ? 'Sin presupuesto' : '—'}</td>
                        <td /><td />
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
              <tr className="font-medium text-slate-100">
                <td className="px-2 py-2">Total</td>
                <td className={td}>{pesos(t.presupuesto)}</td>
                <td className={td}>{futuro ? '—' : pesos(t.real)}</td>
                <td className={td}>{futuro || !hay ? '—' : conSigno(t.real - t.presupuesto)}</td>
                <td className={`${td} ${futuro ? '' : colorPct(t.pct)}`}>{futuro ? '—' : pct(t.pct)}</td>
                <td className={td}>{pesos(d.inmovilizado)}</td>
                <td className={td}>{pct(razon(d.inmovilizado, d.stock))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-base font-semibold text-slate-100">Mes a mes</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800"><Th izq>Mes</Th><Th tip={TIP.nuevo}>Compra nueva</Th><Th tip={TIP.pedido}>Ya pedido</Th><Th tip={TIP.presupuesto}>Presupuesto</Th><Th tip={TIP.real}>Comprado</Th><Th tip={TIP.pct}>Cumplimiento</Th><Th izq>De dónde sale</Th></tr></thead>
            <tbody className="tabular-nums">
              {d.meses.map((m) => (
                <tr key={m.mes} className={`border-b border-slate-800/60 ${m.mes === d.mes ? 'bg-slate-800/50' : 'hover:bg-slate-800/40'}`}>
                  <td className="px-2 py-1.5"><button type="button" aria-current={m.mes === d.mes ? 'true' : undefined} onClick={() => elegir(m.mes)} className="text-slate-200 underline decoration-dotted underline-offset-4 hover:text-slate-50">{nombreMes(m.mes)}</button>{m.estado === 'en curso' && <span className="ml-2 text-xs text-slate-500">en curso</span>}</td>
                  <td className={td}>{pesos(m.nuevo)}</td>
                  <td className={td}>{pesos(m.pedido)}</td>
                  <td className={td}>{pesos(m.presupuesto)}</td>
                  <td className={td}>{m.estado === 'futuro' ? '—' : pesos(m.real)}</td>
                  <td className={`${td} ${m.estado === 'futuro' ? '' : colorPct(m.pct)}`}>{m.estado === 'futuro' ? '—' : pct(m.pct)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-xs text-slate-500">{ORIGEN[m.origen]}</td>
                </tr>
              ))}
              <tr className="font-medium text-slate-100">
                <td className="px-2 py-2">Total {anio}</td>
                <td className={td}>{pesos(suma('nuevo'))}</td><td className={td}>{pesos(suma('pedido'))}</td><td className={td}>{pesos(suma('presupuesto'))}</td><td className={td}>{pesos(suma('real'))}</td><td /><td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function ResumenComprasApp() {
  return <QueryProvider><Contenido /></QueryProvider>;
}
