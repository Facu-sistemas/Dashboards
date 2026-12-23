import { Fragment, useState } from 'react';
import type { DocumentoExport } from '@/components/finanzas/exportar-objetivo';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { BotonSync, Explica, MESES, Objetivo, Ordenable, Plegable, Th, n0, n1, td, tdL, th, thL, useForzarSync } from '@/components/finanzas/objetivos-ui';
import { NOMBRE_UN, UNS, UNS4, type LineaEr, type Un } from '@/lib/estado-resultados-calc';
import type { DetalleCosto, DetalleVenta, EstadoResultados } from '@/lib/odoo/estado-resultados';

type Modo = 'mes' | 'acumulado';
type Detalle = NonNullable<LineaEr['detalle']>;

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 7);
const nombreMes = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;

/** Últimos 24 meses, el más nuevo primero. */
function mesesElegibles(): string[] {
  const [y, m] = hoy().split('-').map(Number) as [number, number];
  return Array.from({ length: 24 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

const plataSigno = (v: number) => (Math.round(v) === 0 ? '—' : `${v < 0 ? '−' : ''}$${n0.format(Math.abs(v))}`);
function valorCelda(l: LineaEr, v: number | null): string {
  if (v === null) return '';
  if (l.tipo === 'pct') return `${n1.format(v)}%`;
  if (l.tipo === 'unidades') return Math.round(v) === 0 ? '—' : n0.format(v);
  if (l.tipo === 'ticket') return Math.round(v) === 0 ? '—' : `$${n0.format(v)}`;
  return plataSigno(v);
}
const colorValor = (l: LineaEr, v: number | null) => (v !== null && l.resultado && v < 0 ? 'text-status-red' : '');

const DESTINOS: Record<Exclude<Detalle, 'ventas'>, DetalleCosto['destino'][]> = {
  mod: ['mod'],
  costo_fijo: ['costo_fijo', 'intereses'],
  moi: ['moi'],
  logistica: ['logistica'],
};

function TablaVentas({ filas }: { filas: DetalleVenta[] }) {
  return (
    <Ordenable filas={filas} valores={{ un: (f) => UNS.indexOf(f.un), cat: (f) => f.categoria, lin: (f) => f.lineas, uni: (f) => f.unidades, ven: (f) => f.ventas, fle: (f) => f.flete, mp: (f) => f.mp }}>
      {(ord) => (
        <table className="w-full text-sm">
          <thead className="text-slate-400">
            <tr>
              <Th k="un" className={thL}>Unidad</Th>
              <Th k="cat" className={thL}>Categoría de Odoo</Th>
              <Th k="lin">Líneas</Th>
              <Th k="uni">Unidades</Th>
              <Th k="ven">Ventas netas</Th>
              <Th k="fle">Flete</Th>
              <Th k="mp">Materia prima</Th>
            </tr>
          </thead>
          <tbody>
            {ord.map((f) => (
              <tr key={f.categoria} className="border-t border-slate-800">
                <td className={tdL}>{NOMBRE_UN[f.un]}</td>
                <td className={tdL}>{f.categoria}</td>
                <td className={td}>{n0.format(f.lineas)}</td>
                <td className={td}>{f.unidades ? n0.format(f.unidades) : '—'}</td>
                <td className={td}>{plataSigno(f.ventas)}</td>
                <td className={td}>{plataSigno(f.flete)}</td>
                <td className={td}>{plataSigno(f.mp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Ordenable>
  );
}

function TablaCostos({ filas }: { filas: DetalleCosto[] }) {
  const total = filas.reduce((s, f) => s + f.importe, 0);
  return (
    <Ordenable filas={filas} valores={{ cta: (f) => f.cuenta, sec: (f) => f.sector, emp: (f) => f.empresa, imp: (f) => f.importe, ...Object.fromEntries(UNS4.map((u) => [u, (f: DetalleCosto) => f.porUn[u]])) }}>
      {(ord) => (
        <table className="w-full text-sm">
          <thead className="text-slate-400">
            <tr>
              <Th k="cta" className={thL}>Cuenta</Th>
              <Th k="sec" className={thL}>Sector (analítico)</Th>
              <Th k="emp" className={thL}>Empresa</Th>
              <Th k="imp">Importe</Th>
              <th className={thL}>Cómo se reparte</th>
              {UNS4.map((u) => (
                <Th key={u} k={u}>{NOMBRE_UN[u]}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ord.map((f, i) => (
              <tr key={`${f.cuenta}|${f.sector}|${f.empresa}|${i}`} className="border-t border-slate-800">
                <td className={tdL}>{f.cuenta}</td>
                <td className={tdL}>{f.sector || '—'}</td>
                <td className={tdL}>{f.empresa}</td>
                <td className={td}>{plataSigno(f.importe)}</td>
                <td className="px-3 py-2 text-left text-xs text-slate-400">{f.motivo}</td>
                {UNS4.map((u) => (
                  <td key={u} className={td}>{plataSigno(f.porUn[u])}</td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-slate-700 font-semibold">
              <td className={tdL} colSpan={3}>Total ({filas.length} renglones)</td>
              <td className={td}>{plataSigno(total)}</td>
              <td />
              {UNS4.map((u) => (
                <td key={u} className={td}>{plataSigno(filas.reduce((s, f) => s + f.porUn[u], 0))}</td>
              ))}
            </tr>
          </tbody>
        </table>
      )}
    </Ordenable>
  );
}

function exportar(d: EstadoResultados): DocumentoExport {
  const titulo = d.modo === 'mes' ? nombreMes(d.periodo) : `Acumulado ${nombreMes(d.meses[0]!)} a ${nombreMes(d.periodo)}`;
  const ganancia = d.lineas.find((l) => l.clave === 'ganancia')!;
  const rent = d.lineas.find((l) => l.clave === 'pct_rent')!;
  return {
    archivo: `estado-resultados-${d.periodo}${d.modo === 'acumulado' ? '-acumulado' : ''}`,
    titulo: `Estado de resultados · ${titulo}`,
    subtitulo: 'Dato real de Odoo (ambas empresas). Sin previstos.',
    resumen: [
      ['Ganancia', plataSigno(ganancia.valores.total ?? 0)],
      ['% Rentabilidad', `${n1.format(rent.valores.total ?? 0)}%`],
    ],
    tablas: [
      {
        nombre: 'Estado de resultados',
        columnas: [{ titulo: 'Concepto' }, ...UNS.map((u) => ({ titulo: NOMBRE_UN[u], formato: 'num' as const })), { titulo: 'Total', formato: 'num' as const }],
        filas: d.lineas.map((l) => [l.nombre, ...UNS.map((u) => l.valores[u]), l.valores.total]),
      },
      {
        nombre: 'Ventas por categoría',
        columnas: [{ titulo: 'Unidad' }, { titulo: 'Categoría' }, { titulo: 'Líneas', formato: 'num' }, { titulo: 'Unidades', formato: 'num' }, { titulo: 'Ventas netas', formato: 'pesos' }, { titulo: 'Flete', formato: 'pesos' }, { titulo: 'Materia prima', formato: 'pesos' }],
        filas: d.ventas.map((v) => [NOMBRE_UN[v.un], v.categoria, v.lineas, v.unidades, v.ventas, v.flete, v.mp]),
      },
      {
        nombre: 'Gastos por cuenta',
        columnas: [{ titulo: 'Destino' }, { titulo: 'Cuenta' }, { titulo: 'Sector' }, { titulo: 'Empresa' }, { titulo: 'Importe', formato: 'pesos' }, { titulo: 'Regla' }, ...UNS4.map((u) => ({ titulo: NOMBRE_UN[u], formato: 'pesos' as const }))],
        filas: d.costos.map((c) => [c.destino, c.cuenta, c.sector, c.empresa, c.importe, c.motivo, ...UNS4.map((u) => c.porUn[u])]),
      },
    ],
  };
}

function Tabla({ d }: { d: EstadoResultados }) {
  const [abierto, setAbierto] = useState<Detalle | null>(null);
  const total = d.lineas.find((l) => l.clave === 'ganancia')!.valores.total ?? 0;
  const rent = d.lineas.find((l) => l.clave === 'pct_rent')!.valores.total ?? 0;
  const contrib = d.lineas.find((l) => l.clave === 'pct_contrib')!.valores.total ?? 0;
  const ventas = d.lineas.find((l) => l.clave === 'ventas')!.valores.total ?? 0;
  const pctTxt = (r: Record<string, number>) => UNS4.map((u) => `${NOMBRE_UN[u]} ${n1.format((r[u] ?? 0) * 100)}%`).join(' · ');
  const titulo = d.modo === 'mes' ? nombreMes(d.periodo) : `Acumulado ${nombreMes(d.meses[0]!)} a ${nombreMes(d.periodo)}`;
  return (
    <Objetivo numero="Estado de resultados" titulo={titulo} subtitulo="Por unidad de negocio · ambas empresas · dato real de Odoo" exportar={() => exportar(d)}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['Ventas netas', plataSigno(ventas), 'Sin IVA ni flete.'],
            ['% Contribución', `${n1.format(contrib)}%`, 'Contribución ÷ ventas netas de las 4 unidades.'],
            ['Ganancia', plataSigno(total), 'Contribución + flete − costo fijo − mano de obra indirecta − logística.'],
            ['% Rentabilidad', `${n1.format(rent)}%`, 'Ganancia ÷ (ventas netas + flete).'],
          ] as const
        ).map(([k, v, ayuda]) => (
          <div key={k} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
            <p className="text-xs uppercase tracking-wider text-slate-400">
              <Explica text={ayuda}>{k}</Explica>
            </p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${k === 'Ganancia' && total < 0 ? 'text-status-red' : 'text-slate-100'}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-[15px]">
          <thead className="bg-slate-900 text-slate-300">
            <tr>
              <th className={thL}>Concepto</th>
              {UNS.map((u) => (
                <th key={u} className={th}>{NOMBRE_UN[u]}</th>
              ))}
              <th className={th}>Total</th>
            </tr>
          </thead>
          <tbody>
            {d.lineas.map((l) => {
              const det = l.detalle;
              const abierta = det && abierto === det;
              const filasCosto = det && det !== 'ventas' ? d.costos.filter((c) => DESTINOS[det].includes(c.destino)) : [];
              return (
                <Fragment key={l.clave}>
                  <tr
                    className={`border-t border-slate-800 ${l.resultado ? 'bg-brand-500/10 font-semibold text-slate-100' : ''} ${l.tipo === 'pct' ? 'text-slate-400' : ''} ${det ? 'cursor-pointer hover:bg-slate-800/50' : ''}`}
                    onClick={det ? () => setAbierto(abierta ? null : det) : undefined}
                    aria-expanded={det ? Boolean(abierta) : undefined}
                  >
                    <td className={tdL}>
                      {det && <span className="mr-1 inline-block w-3 text-slate-500">{abierta ? '▾' : '▸'}</span>}
                      <Explica text={l.explica}>{l.nombre}</Explica>
                    </td>
                    {UNS.map((u: Un) => (
                      <td key={u} className={`${td} ${colorValor(l, l.valores[u])}`}>{valorCelda(l, l.valores[u])}</td>
                    ))}
                    <td className={`${td} font-semibold ${colorValor(l, l.valores.total)}`}>{valorCelda(l, l.valores.total)}</td>
                  </tr>
                  {abierta && (
                    <tr>
                      <td colSpan={UNS.length + 2} className="bg-slate-950/60 p-3">
                        <div className="overflow-x-auto">{det === 'ventas' ? <TablaVentas filas={d.ventas} /> : <TablaCostos filas={filasCosto} />}</div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-1 text-sm text-slate-400">
        <p>
          <Explica text="Ventas netas de cada unidad sobre las 4 (sin Otros). Se usa para el costo fijo sin sector de línea, la mano de obra indirecta y los intereses a clientes.">Reparto por facturación</Explica>: {pctTxt(d.pctFacturacion)}
        </p>
        <p>
          <Explica text="m³ vendidos (volumen del producto × cantidad). La logística se reparte con estos m³ sin Block.">Reparto por m³</Explica>: {pctTxt(d.pctM3)}
        </p>
      </div>
      {d.avisos.length > 0 && (
        <ul className="list-disc rounded border border-yellow-900 bg-yellow-950/40 p-3 pl-8 text-sm text-yellow-200">
          {d.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
    </Objetivo>
  );
}

function Excluidas({ d }: { d: EstadoResultados }) {
  const [abierto, setAbierto] = useState(false);
  const filas = d.costos.filter((c) => c.destino === 'excluida');
  return (
    <Plegable titulo={`Lo que no entra en el resultado (${filas.length} renglones · ${plataSigno(filas.reduce((s, f) => s + f.importe, 0))})`} abierto={abierto} onToggle={() => setAbierto(!abierto)}>
      <p className="mb-3 text-sm text-slate-400">
        Líneas analíticas que no son gasto del período: cuentas patrimoniales (materias primas en stock, mejoras de inmuebles), ingresos, compras de materia prima e
        importación (la materia prima ya está en el costo de cada producto vendido).
      </p>
      <div className="overflow-x-auto">
        <TablaCostos filas={filas} />
      </div>
    </Plegable>
  );
}

function Inner() {
  const meses = mesesElegibles();
  const [periodo, setPeriodo] = useState(meses[0]!);
  const [modo, setModo] = useState<Modo>('mes');
  const key = ['estado-resultados', periodo, modo];
  const q = useApiQuery<EstadoResultados>(key, `/api/estado-resultados?periodo=${periodo}&modo=${modo}`);
  const { sincronizando, errorSync, forzarSync } = useForzarSync<EstadoResultados>(key, `/api/estado-resultados?periodo=${periodo}&modo=${modo}&refresh=1`);
  const d = q.data;
  const boton = (activo: boolean) =>
    `h-9 rounded px-3 text-sm transition-colors ${activo ? 'bg-brand-500/20 font-medium text-brand-400' : 'text-slate-400 hover:text-slate-200'}`;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Mes
            <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className="h-9 rounded border border-slate-700 bg-slate-900 px-2 text-sm text-slate-200">
              {meses.map((m) => (
                <option key={m} value={m}>
                  {nombreMes(m)}
                  {m === meses[0] ? ' (en curso)' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-1 rounded border border-slate-700 p-0.5" role="group" aria-label="Mes o acumulado">
            <button type="button" className={boton(modo === 'mes')} aria-pressed={modo === 'mes'} onClick={() => setModo('mes')}>
              Mes
            </button>
            <button type="button" className={boton(modo === 'acumulado')} aria-pressed={modo === 'acumulado'} onClick={() => setModo('acumulado')} title="De enero al mes elegido: suma los pesos y recalcula los % (no promedia %).">
              Acumulado del año
            </button>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <BotonSync sincronizando={sincronizando} onClick={forzarSync} title="Vuelve a leer de Odoo facturas, costos y líneas analíticas sin esperar la caché." />
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        </div>
      </div>
      {periodo === meses[0] && (
        <p className="rounded border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">
          Mes en curso: muestra solo lo que ya está cargado en Odoo (sueldos, cargas y varios gastos se contabilizan a fin de mes). Para proyectar el cierre está el simulador.
        </p>
      )}
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && !d && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudieron cargar los datos: {(q.error as Error).message}</p>}
      {q.isLoading && !d && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-400">{modo === 'acumulado' ? 'Leyendo de Odoo mes por mes (puede tardar un minuto la primera vez)…' : 'Leyendo facturas, costos y líneas analíticas de Odoo…'}</p>
          <div className="h-96 w-full animate-pulse-slow rounded-xl bg-slate-800/60" />
        </div>
      )}
      {d && (
        <>
          <Tabla d={d} />
          <Excluidas d={d} />
        </>
      )}
    </div>
  );
}

export default function EstadoResultadosApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
