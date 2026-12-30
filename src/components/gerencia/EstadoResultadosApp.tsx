import { Fragment, useState } from 'react';
import type { DocumentoExport } from '@/components/finanzas/exportar-objetivo';
import { useQueryClient, type DehydratedState } from '@tanstack/react-query';
import { MESES_LARGO, documentoResumen, estadoCierre, nombreMes, plataSigno, tituloDe, valorCelda } from './er-formato';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { BotonSync, Explica, Objetivo, Ordenable, Plegable, Th, n0, n1, td, tdL, th, thL, useForzarSync } from '@/components/finanzas/objetivos-ui';
import { NOMBRE_UN, UNS, UNS4, mesesCerrados, type LineaEr, type Un } from '@/lib/estado-resultados-calc';
import { estadoRentabilidad, objetivoRentabilidad, pisoAmarillo, type ObjetivosRentabilidad } from '@/lib/rentabilidad-objetivos';
import type { DetalleCosto, DetalleVenta, EstadoResultados } from '@/lib/odoo/estado-resultados';

type Modo = 'mes' | 'acumulado';
type Detalle = NonNullable<LineaEr['detalle']>;

const hoyIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const hoy = () => hoyIso().slice(0, 7);
/** Meses del año que ya empezaron (12 si es un año pasado). */
function mesesConDatos(anio: number): number {
  const [y, m] = hoy().split('-').map(Number) as [number, number];
  return anio < y ? 12 : anio > y ? 0 : m;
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
  const titulo = tituloDe(d);
  const ganancia = d.lineas.find((l) => l.clave === 'ganancia')!;
  const rent = d.lineas.find((l) => l.clave === 'pct_rent')!;
  return {
    archivo: `estado-resultados-${d.anio}-${d.clave}`,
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
        // Los % llevan un decimal: con el formato de la columna (sin decimales) 16,7 se leía 17.
        filas: d.lineas.map((l) => [l.nombre, ...[...UNS.map((u) => l.valores[u]), l.valores.total].map((v) => (l.tipo === 'pct' && v !== null ? `${n1.format(v)}%` : v))]),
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

function Tabla({ d, objetivos }: { d: EstadoResultados; objetivos: ObjetivosRentabilidad | null | undefined }) {
  const [abierto, setAbierto] = useState<Detalle | null>(null);
  const total = d.lineas.find((l) => l.clave === 'ganancia')!.valores.total ?? 0;
  const rent = d.lineas.find((l) => l.clave === 'pct_rent')!.valores.total ?? 0;
  const obj = objetivoRentabilidad(objetivos, d.clave, d.meses.length - 1);
  const contrib = d.lineas.find((l) => l.clave === 'pct_contrib')!.valores.total ?? 0;
  const ventas = d.lineas.find((l) => l.clave === 'ventas')!.valores.total ?? 0;
  const pctTxt = (r: Record<string, number>) => UNS4.map((u) => `${NOMBRE_UN[u]} ${n1.format((r[u] ?? 0) * 100)}%`).join(' · ');
  const titulo = tituloDe(d);
  return (
    <Objetivo numero="Estado de resultados" titulo={titulo} subtitulo="Por unidad de negocio · ambas empresas · dato real de Odoo" exportar={() => exportar(d)}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['Ventas netas', plataSigno(ventas), 'Sin IVA ni flete.'],
            ['% Contribución', `${n1.format(contrib)}%`, 'Contribución ÷ ventas netas de las 4 unidades.'],
            ['Ganancia', plataSigno(total), 'Contribución + flete − costo fijo − mano de obra indirecta − logística.'],
            ['% Rentabilidad', `${n1.format(rent)}%`, `Ganancia ÷ (ventas netas + flete).\n${explicaObjetivo(d.clave, d.anio, obj.deOdoo)}`],
          ] as const
        ).map(([k, v, ayuda]) => (
          <div key={k} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
            <p className="text-xs uppercase tracking-wider text-slate-400">
              <Explica text={ayuda}>{k}</Explica>
            </p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${k === 'Ganancia' && total < 0 ? 'text-status-red' : 'text-slate-100'}`}>{v}</p>
            {k === '% Rentabilidad' && d.meses.length > 0 && objetivos !== undefined && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                <i className="h-2 w-2 rounded-full" style={{ background: colorRent(rent, obj.valor) }} />
                Objetivo {n1.format(obj.valor)}%
              </p>
            )}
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

const COLOR_RENT = { verde: 'rgb(var(--status-green))', amarillo: 'rgb(var(--status-yellow))', rojo: 'rgb(var(--status-red))' };
const SIN_COLOR = 'rgb(var(--slate-500) / 0.35)';
/** Color de un % de rentabilidad contra su objetivo: verde si llega, amarillo hasta la mitad del objetivo, rojo por debajo. */
const colorRent = (p: number | null | undefined, objetivo: number) => {
  const e = estadoRentabilidad(p, objetivo);
  return e ? COLOR_RENT[e] : SIN_COLOR;
};
/** De dónde sale el objetivo de un período, para los hovers. */
const explicaObjetivo = (periodo: string, anio: number, deOdoo: boolean) =>
  deOdoo
    ? `Objetivo: sale de Odoo, Tableros > «Reunión de equipo de gestión», hoja ${anio}, bloque RENTABILIDAD, fila ${periodo.startsWith('M') ? 'Mensual' : periodo.startsWith('Q') ? 'Trimestral' : 'Acumulada (la del último mes cerrado)'}.\nVerde si llega, amarillo hasta la mitad del objetivo, rojo por debajo.`
    : `Objetivo: 10% fijo, porque ese período no está cargado en la hoja ${anio} de Odoo (Tableros > «Reunión de equipo de gestión», bloque RENTABILIDAD).\nVerde si llega, amarillo hasta la mitad del objetivo, rojo por debajo.`;
const TRIMESTRES: [string, number[]][] = [
  ['Q1', [0, 1, 2]],
  ['Q2', [3, 4, 5]],
  ['Q3', [6, 7, 8]],
  ['Q4', [9, 10, 11]],
];

interface Serie {
  anio: number;
  /** Objetivos de rentabilidad de Odoo; null = el año no está cargado. Lo guardado por una versión anterior no lo trae. */
  objetivos?: ObjetivosRentabilidad | null;
  meses: { mes: string; enCurso: boolean; cerrado?: boolean; ventas: number; pctContrib: number | null; ganancia: number; pctRent: number | null }[];
  acumulado: { hasta: number; ventas: number; pctContrib: number | null; ganancia: number; pctRent: number | null };
}

/** Cabecera igual a la del Tablero central: período, % de rentabilidad mes a mes y anillo del acumulado del año. */
function Cabecera({ anio, onAnio, periodo, onPeriodo, serie, cargando }: { anio: number; onAnio: (a: number) => void; periodo: string; onPeriodo: (p: string) => void; serie: Serie | undefined; cargando: boolean }) {
  const nMeses = mesesConDatos(anio);
  const nCerrados = mesesCerrados(anio, hoyIso());
  const anioHoy = Number(hoy().slice(0, 4));
  const anios = Array.from({ length: anioHoy - 2025 + 1 }, (_, i) => 2025 + i);
  const trimestre = TRIMESTRES.findIndex(([k]) => k === periodo);
  const esMes = periodo.startsWith('M');
  const mesSel = Math.max(0, esMes ? Number(periodo.slice(1)) : trimestre >= 0 ? Math.min(trimestre * 3 + 2, nCerrados - 1) : nCerrados - 1);
  const nombrePeriodo = esMes ? `${MESES_LARGO[mesSel]} ${anio}` : trimestre >= 0 ? `Q${trimestre + 1} ${anio}` : `Acumulado ${anio}`;
  const enCurso = (i: number) => anio === anioHoy && i === nMeses - 1;
  const boton = (activo: boolean) => `px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`;
  const acu = serie?.acumulado;
  const pctAnillo = acu?.pctRent ?? null;
  const objAcu = objetivoRentabilidad(serie?.objetivos, 'ACU', acu?.hasta);
  // El anillo llega a lleno con el doble del objetivo: cumplirlo justo se ve a la mitad.
  const grados = objAcu.valor > 0 ? Math.max(0, Math.min((pctAnillo ?? 0) / (objAcu.valor * 2), 1)) * 360 : 0;
  const txt = (p: number | null | undefined) => (p === null || p === undefined ? '—' : `${n1.format(p)}%`);

  return (
    <header className="grid items-center gap-x-4 gap-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-4 xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Estado de resultados · {nombrePeriodo}</div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
          <span>Período</span>
          <select aria-label="Año" value={anio} onChange={(e) => onAnio(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select aria-label="Mes" value={mesSel} onChange={(e) => onPeriodo(`M${e.target.value}`)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
            {MESES_LARGO.map((m, i) => (
              <option key={m} value={i} disabled={i >= nMeses}>
                {m}
                {enCurso(i) ? ' (en curso)' : ''}
              </option>
            ))}
          </select>
        </div>
        <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
          <button type="button" aria-pressed={esMes} className={boton(esMes)} onClick={() => onPeriodo(`M${mesSel}`)}>
            Mes
          </button>
          {TRIMESTRES.map(([k, idxs], n) => (
            <button key={k} type="button" aria-pressed={periodo === k} disabled={idxs[0]! >= nCerrados} className={boton(periodo === k)} onClick={() => onPeriodo(k)}>
              Q{n + 1}
            </button>
          ))}
          <button type="button" aria-pressed={periodo === 'ACU'} disabled={nCerrados === 0} className={boton(periodo === 'ACU')} onClick={() => onPeriodo('ACU')}>
            Acumulado
          </button>
        </span>
      </div>

      <div className="flex min-w-0 flex-col items-center gap-1">
        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">% de rentabilidad · {anio}</span>
        <div className="flex w-full items-end justify-center gap-0.5 pt-1">
          {MESES_LARGO.map((m, i) => {
            const s = serie?.meses[i];
            // El mes en curso no muestra %: con gastos sin cargar da una rentabilidad que no es real.
            const p = enCurso(i) ? null : (s?.pctRent ?? null);
            const obj = objetivoRentabilidad(serie?.objetivos, `M${i}`);
            const col = colorRent(p, obj.valor);
            const texto = `${m} ${anio}: ${enCurso(i) ? 'mes en curso, faltan gastos por cargar en Odoo' : p === null ? 'sin dato' : `rentabilidad ${txt(p)} · ganancia ${plataSigno(s!.ganancia)}`}${enCurso(i) || p === null ? '' : s?.cerrado ? '. Mes cerrado: número fijo.' : '. Mes abierto: puede cambiar.'}\nObjetivo del mes: ${txt(obj.valor)} · amarillo desde ${txt(pisoAmarillo(obj.valor))}\n${explicaObjetivo(`M${i}`, anio, obj.deOdoo)}`;
            return (
              <button
                key={m}
                type="button"
                disabled={i >= nMeses}
                onClick={() => onPeriodo(`M${i}`)}
                title={texto}
                aria-label={texto}
                className={`flex min-w-0 max-w-[2.5rem] flex-1 flex-col items-center gap-1 rounded-md pb-1 pt-0.5 ${periodo === `M${i}` ? 'bg-slate-800' : 'enabled:hover:bg-slate-800/60'}`}
              >
                <span className="text-[10px] font-bold tabular-nums text-slate-400">{p === null ? '—' : `${p.toFixed(0)}%`}</span>
                <i
                  className="block w-3/5 max-w-[1rem] rounded-sm"
                  style={{
                    // La escala llega hasta 40%: por encima la barra queda al tope y manda el número.
                    height: p === null ? 8 : 8 + (Math.max(0, Math.min(p, 40)) / 40) * 48,
                    background: col,
                  }}
                />
                <span className="text-[10px] font-bold text-slate-500">{MESES_LARGO[i]!.slice(0, 3)}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[10px] text-slate-500">{cargando && !serie ? 'Cargando la historia…' : `Color contra el objetivo de cada mes${serie?.objetivos ? ' (Odoo)' : ' (10% fijo)'}: verde si llega · amarillo hasta la mitad · rojo por debajo · el mes en curso no se muestra ni suma al acumulado`}</span>
      </div>

      <div className="flex items-center justify-start gap-3 xl:justify-end">
        <div className="flex cursor-help flex-col items-center gap-1" title={`Rentabilidad acumulada: ganancia ÷ (ventas netas + flete) de los meses cerrados. El anillo se llena con el doble del objetivo.\n${explicaObjetivo('ACU', anio, objAcu.deOdoo)}`}>
          <span className="relative inline-flex h-[84px] w-[84px] shrink-0 rounded-full" style={{ background: `conic-gradient(${colorRent(pctAnillo, objAcu.valor)} 0deg ${grados}deg, rgb(var(--slate-500) / 0.3) ${grados}deg 360deg)` }}>
            <span className="absolute inset-[9px] flex flex-col items-center justify-center rounded-full bg-slate-950 text-base font-extrabold tabular-nums text-slate-100">{txt(pctAnillo)}</span>
          </span>
          <span className="whitespace-nowrap text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
            Rentab. {!acu ? '' : acu.hasta < 0 ? 'sin meses cerrados' : acu.hasta > 0 ? `Ene–${MESES_LARGO[acu.hasta]!.slice(0, 3)}` : 'Ene'}
          </span>
        </div>
        <div className="flex flex-col gap-1 whitespace-nowrap text-[11px] font-bold">
          {(
            [
              ['% contribución', txt(acu?.pctContrib), SIN_COLOR],
              ['% rentabilidad', txt(acu?.pctRent), colorRent(acu?.pctRent, objAcu.valor)],
              ['objetivo', acu && acu.hasta >= 0 ? txt(objAcu.valor) : '—', SIN_COLOR],
              ['ganancia', acu ? `$${n1.format(acu.ganancia / 1e6)} M` : '—', SIN_COLOR],
              ['ventas netas', acu ? `$${n1.format(acu.ventas / 1e6)} M` : '—', SIN_COLOR],
            ] as const
          ).map(([label, valor, col]) => (
            <span key={label} className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full" style={{ background: col }} />
              <b className="min-w-[3.5rem] text-right text-xs tabular-nums text-slate-100">{valor}</b>
              <span className="text-slate-500">{label}</span>
            </span>
          ))}
        </div>
      </div>
    </header>
  );
}

/** Descarga de una hoja con el cuadro resumido, para cruzarlo contra otro tablero. */
function BotonResumen({ d }: { d: EstadoResultados }) {
  const [haciendo, setHaciendo] = useState(false);
  const [error, setError] = useState(false);
  const descargar = async () => {
    setHaciendo(true);
    setError(false);
    try {
      const { exportarObjetivo } = await import('@/components/finanzas/exportar-objetivo');
      await exportarObjetivo('pdf', documentoResumen(d));
    } catch {
      setError(true);
    } finally {
      setHaciendo(false);
    }
  };
  return (
    <button
      type="button"
      disabled={haciendo}
      onClick={descargar}
      title={'Una hoja con los renglones del cuadro por unidad de negocio, para cruzarla contra otro tablero.\nSon los mismos números que se ven en pantalla. Dice si el mes está cerrado o abierto, a qué hora se leyó Odoo y qué % de desperdicio se usó.'}
      className="flex h-9 items-center whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 hover:border-brand-500 hover:text-brand-400 disabled:opacity-50"
    >
      {haciendo ? 'Generando…' : error ? 'No se pudo, reintentar' : 'PDF resumen'}
    </button>
  );
}

/** Estado del cierre del período y, para el dev, el botón de cerrar o reabrir el mes. */
function Cierre({ d, enCurso, puedeCerrar }: { d: EstadoResultados; enCurso: boolean; puedeCerrar: boolean }) {
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!d.cierres || enCurso || d.meses.length === 0) return null;
  const uno = d.meses.length === 1 ? d.meses[0]! : null;
  const cierre = uno ? d.cierres[uno] : null;
  const ayuda =
    'Mes cerrado: sale de la foto guardada al cerrarlo (ventas, materia prima, desperdicio, mano de obra, costos y logística). No cambia aunque cambie Odoo.\n' +
    'Mes abierto: se calcula en vivo. Materia prima = cantidad facturada × costo actual del producto en Odoo (campo Costo, standard_price); por eso cambia cuando se actualizan los costos. Desperdicio = materia prima × % de desperdicio del mes.';
  const enviar = async (method: 'POST' | 'DELETE') => {
    const pregunta = method === 'POST' ? `¿Cerrar ${nombreMes(uno!)}? Se guardan los números de Odoo de este momento y dejan de cambiar.` : `¿Reabrir ${nombreMes(uno!)}? Vuelve a calcularse con los costos de hoy. El cierre anterior queda en el historial.`;
    if (!window.confirm(pregunta)) return;
    setOcupado(true);
    setError(null);
    try {
      const r = await fetch('/api/estado-resultados-cierre', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mes: uno }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) throw new Error(j?.error ?? 'No se pudo guardar');
      await Promise.all([qc.invalidateQueries({ queryKey: ['estado-resultados'] }), qc.invalidateQueries({ queryKey: ['estado-resultados-serie'] })]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-slate-400">
      <span title={ayuda} className="cursor-help underline decoration-dotted underline-offset-4">{estadoCierre(d)}</span>
      {uno && puedeCerrar && (
        <button type="button" disabled={ocupado} onClick={() => enviar(cierre ? 'DELETE' : 'POST')} className="rounded border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-200 enabled:hover:bg-slate-800 disabled:opacity-50">
          {ocupado ? 'Guardando…' : cierre ? 'Reabrir mes' : 'Cerrar mes'}
        </button>
      )}
      {error && <span role="alert" className="text-red-300">{error}</span>}
    </div>
  );
}

function Inner({ puedeCerrar }: { puedeCerrar: boolean }) {
  const [y, m] = hoy().split('-').map(Number) as [number, number];
  // Abre en el último mes vencido (en enero, diciembre del año anterior).
  const [anio, setAnio] = useState(m === 1 ? y - 1 : y);
  const [periodo, setPeriodo] = useState(`M${m === 1 ? 11 : m - 2}`);
  const key = ['estado-resultados', anio, periodo];
  const url = `/api/estado-resultados?anio=${anio}&periodo=${periodo}`;
  const q = useApiQuery<EstadoResultados>(key, url);
  const sq = useApiQuery<Serie>(['estado-resultados-serie', anio], `/api/estado-resultados?anio=${anio}&serie=1`);
  const { sincronizando, errorSync, forzarSync } = useForzarSync<EstadoResultados>(key, `${url}&refresh=1`);
  const d = q.data;
  const cambiarAnio = (a: number) => {
    setAnio(a);
    // En otro año, si el mes elegido no existe todavía, se va al último con datos.
    const n = mesesConDatos(a);
    const sinCerrados = mesesCerrados(a, hoyIso()) === 0;
    if ((periodo.startsWith('M') && Number(periodo.slice(1)) >= n) || (!periodo.startsWith('M') && sinCerrados)) setPeriodo(`M${Math.max(n - 1, 0)}`);
  };
  const enCurso = anio === y && periodo === `M${m - 1}`;
  return (
    <div className="flex flex-col gap-6">
      <Cabecera anio={anio} onAnio={cambiarAnio} periodo={periodo} onPeriodo={setPeriodo} serie={sq.data} cargando={sq.isLoading} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        {enCurso ? (
          <p className="max-w-3xl text-sm text-slate-400">
            Mes en curso: muestra solo lo que ya está cargado en Odoo (sueldos, cargas y varios gastos se contabilizan a fin de mes). Para proyectar el cierre está el simulador.
          </p>
        ) : d ? (
          <Cierre key={`${anio}-${periodo}`} d={d} enCurso={enCurso} puedeCerrar={puedeCerrar} />
        ) : (
          <span />
        )}
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {d && <BotonResumen d={d} />}
            <BotonSync sincronizando={sincronizando} onClick={() => forzarSync().then(() => sq.refetch())} title="Vuelve a leer de Odoo facturas, costos, líneas analíticas y objetivos de rentabilidad sin esperar la caché. Los meses cerrados no cambian." />
          </div>
          <LastUpdated dataUpdatedAt={q.dataUpdatedAt} actualizando={q.isFetching} />
        </div>
      </div>
      {errorSync && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{errorSync}</p>}
      {q.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(q.error as Error).message}
          {d && ' Lo que se ve abajo es lo último guardado.'}
        </p>
      )}
      {q.isLoading && !d && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-400">{periodo.startsWith('M') ? 'Leyendo facturas, costos y líneas analíticas de Odoo…' : 'Leyendo de Odoo mes por mes (puede tardar un minuto la primera vez)…'}</p>
          <div className="h-96 w-full animate-pulse-slow rounded-xl bg-slate-800/60" />
        </div>
      )}
      {d && (
        <>
          <Tabla d={d} objetivos={sq.data?.objetivos} />
          <Excluidas d={d} />
        </>
      )}
    </div>
  );
}

export default function EstadoResultadosApp({ dehydratedState, puedeCerrar = false }: { dehydratedState?: DehydratedState; puedeCerrar?: boolean }) {
  return (
    <QueryProvider dehydratedState={dehydratedState}>
      <Inner puedeCerrar={puedeCerrar} />
    </QueryProvider>
  );
}
