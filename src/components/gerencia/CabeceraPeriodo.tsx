import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { aniosDisponibles, TRIMESTRES } from './PeriodPicker';
import { ETIQUETA_ESTADO, estadoDe, type EstadoSemaforo } from './semaforo';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CORTO = MESES.map((m) => m.slice(0, 3));

const COLOR: Record<EstadoSemaforo, string> = {
  cumple: 'rgb(var(--status-green))',
  alerta: 'rgb(var(--status-yellow))',
  'no-cumple': 'rgb(var(--status-red))',
  'sin-dato': 'rgb(var(--slate-500) / 0.35)',
};

// Se redondea igual que las barras de cumplimiento de abajo (toFixed(0)), para que cabecera y cuerpo muestren el mismo número.
const textoPct = (p: number | null) => (p === null ? '—' : `${p.toFixed(0)}%`);

export interface MesCumplimiento {
  /** real / objetivo prorrateado × 100; null = sin dato o mes que no empezó. */
  pct: number | null;
  enCurso: boolean;
}

/** Regla de color propia de una pestaña; sin esto se usa la estándar (verde ≥100, amarillo 85–99, rojo <85). */
export interface ReglaSemaforo {
  estado: (pct: number | null) => EstadoSemaforo;
  leyenda: string;
}

/**
 * Muestra el valor real de cada mes con una línea fija en el límite, en vez del % de cumplimiento (pedido de RRHH para Rotación, 29/12/2026).
 * Para indicadores en % donde menos es mejor: verde hasta el límite, rojo si lo pasa. Ene..Dic; null = sin dato.
 */
export interface ValoresConLimite {
  limite: number;
  meses: { valor: number | null; detalle: string }[];
  /** Semáforo propio (p. ej. con amarillo); sin esto es verde hasta el límite y rojo si lo pasa. */
  estado?: (valor: number) => EstadoSemaforo;
  leyenda?: string;
  decimales?: number;
  /** Anillo y trimestres ya calculados por la pestaña (ponderados); sin esto es el promedio de los meses. */
  resumen?: { acumulado: number | null; trimestres: (number | null)[]; etiqueta: string; ayuda: string };
}

/** Se compara redondeado a un decimal, como se lee: un "1,5%" no puede quedar en rojo contra un límite de 1,5%. */
export const dentroDelLimite = (valor: number, limite: number) => Math.round(valor * 10) / 10 <= limite;

const textoValor = (v: number | null, d = 1) => (v === null ? '—' : `${v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
const promedio = (vs: (number | null)[]) => {
  const con = vs.filter((v): v is number => v !== null);
  return con.length ? con.reduce((a, v) => a + v, 0) / con.length : null;
};

interface Props {
  titulo: string;
  anio: number;
  onAnioChange: (anio: number) => void;
  /** Años con datos anteriores a los del desplegable estándar (que arranca en 2026). */
  aniosExtra?: number[];
  /** Meses con datos del año elegido. */
  nMeses: number;
  periodo: string;
  onChange: (p: string) => void;
  /** Qué miden las barras y el anillo. */
  indicador: string;
  /** Ene..Dic del año elegido. */
  meses: MesCumplimiento[];
  acumulado: { hasta: number; pct: number | null; detalle: { label: string; pct: number | null }[] };
  semaforo?: ReglaSemaforo;
  valores?: ValoresConLimite;
}

/** Cabecera: selector de período + evolutivo mensual de cumplimiento + anillo del acumulado, en una sola fila. */
export default function CabeceraPeriodo({ titulo, anio, onAnioChange, aniosExtra = [], nMeses, periodo, onChange, indicador, meses, acumulado, semaforo, valores }: Props) {
  const colorDe = semaforo?.estado ?? estadoDe;
  // Con regla propia: si redondear cambiaría de color (89,6% se leería "90%" estando en rojo), se trunca.
  const texto0 = (p: number | null) => textoPct(p !== null && colorDe(Math.round(p)) !== colorDe(p) ? Math.floor(p) : p);
  const { data: aniosOdoo } = useApiQuery<number[]>(['anios-objetivos'], '/api/anios-objetivos');
  const anios = [...new Set([...aniosDisponibles(), ...(aniosOdoo ?? []), ...aniosExtra, anio])].sort((a, b) => a - b);

  const trimestre = TRIMESTRES.findIndex(([k]) => k === periodo);
  const esMes = periodo.startsWith('M');
  // Mes que muestra el desplegable: el elegido, o el último del trimestre / acumulado.
  const mesSel = Math.max(0, esMes ? Number(periodo.slice(1)) : trimestre >= 0 ? Math.min(trimestre * 3 + 2, nMeses - 1) : nMeses - 1);
  const nombrePeriodo = esMes ? `${MESES[mesSel]} ${anio}` : trimestre >= 0 ? `Q${trimestre + 1} ${anio}` : `Acumulado ${anio}`;

  const boton = (activo: boolean) =>
    `px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`;
  const grados = Math.min(acumulado.pct ?? 0, 100) * 3.6;

  const colorValor = (v: number | null) => COLOR[v === null ? 'sin-dato' : valores!.estado ? valores!.estado(v) : dentroDelLimite(v, valores!.limite) ? 'cumple' : 'no-cumple'];
  const texto1 = (v: number | null) => textoValor(v, valores?.decimales);
  const ALTO = 64;
  const tope = valores ? Math.max(valores.limite * 2, ...valores.meses.map((m) => m.valor ?? 0)) : 1;
  const altoDe = (v: number) => (v / tope) * ALTO;
  // Con valores, el resumen de la derecha es el promedio de los meses: así se compara con el mismo límite mensual.
  const promedios = valores && {
    acumulado: valores.resumen ? valores.resumen.acumulado : promedio(valores.meses.slice(0, acumulado.hasta + 1).map((m) => m.valor)),
    trimestres: TRIMESTRES.map(([, idxs], n) => ({
      label: `Q${n + 1}`,
      valor: valores.resumen ? (valores.resumen.trimestres[n] ?? null) : promedio(idxs.filter((i) => i <= acumulado.hasta).map((i) => valores.meses[i]?.valor ?? null)),
    })),
  };

  return (
    <header className="grid items-center gap-x-8 gap-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4 xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">
          {titulo} · {nombrePeriodo}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
          <span>Período</span>
          <select aria-label="Año" value={anio} onChange={(e) => onAnioChange(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select aria-label="Mes" value={mesSel} onChange={(e) => onChange(`M${e.target.value}`)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100">
            {MESES.map((m, i) => (
              <option key={m} value={i} disabled={i >= nMeses}>
                {m}
                {meses[i]?.enCurso ? ' (en curso)' : ''}
              </option>
            ))}
          </select>
        </div>
        <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
          <button type="button" aria-pressed={esMes} className={boton(esMes)} onClick={() => onChange(`M${mesSel}`)}>
            Mes
          </button>
          {TRIMESTRES.map(([k, idxs], n) => (
            <button key={k} type="button" aria-pressed={periodo === k} disabled={idxs[0]! >= nMeses} className={boton(periodo === k)} onClick={() => onChange(k)}>
              Q{n + 1}
            </button>
          ))}
          <button type="button" aria-pressed={periodo === 'ACU'} className={boton(periodo === 'ACU')} onClick={() => onChange('ACU')}>
            Acumulado
          </button>
        </span>
      </div>

      {valores && promedios ? (
        <>
          <div className="flex min-w-0 flex-col items-center gap-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              {indicador} · objetivo: hasta {texto1(valores.limite)} · {anio}
            </span>
            <div className="max-w-full overflow-x-auto">
              <div className="relative flex w-max items-end gap-1 pt-1">
                {valores.meses.map((m, i) => {
                  const enCurso = !!meses[i]?.enCurso;
                  const col = colorValor(m.valor);
                  const texto = `${MESES[i]} ${anio}: ${m.valor === null ? 'sin dato' : `${texto1(m.valor)} (${m.detalle}). ${(valores.estado ? valores.estado(m.valor) === 'cumple' : dentroDelLimite(m.valor, valores.limite)) ? 'Dentro del' : 'Supera el'} objetivo de hasta ${texto1(valores.limite)}`}${enCurso ? '. Mes en curso.' : ''}`;
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={i >= nMeses}
                      onClick={() => onChange(`M${i}`)}
                      title={texto}
                      aria-label={texto}
                      className={`flex shrink-0 flex-col items-center rounded-md pt-0.5 ${valores.decimales === 2 ? 'w-10' : 'w-9'} ${periodo === `M${i}` ? 'bg-slate-800' : 'enabled:hover:bg-slate-800/60'}`}
                    >
                      <span className="mb-1 text-[10px] font-bold leading-none tabular-nums text-slate-300">{texto1(m.valor)}</span>
                      <span className="flex items-end" style={{ height: ALTO }}>
                        <i
                          className="block w-4 rounded-t-sm"
                          style={{
                            height: m.valor === null ? 2 : Math.max(2, altoDe(m.valor)),
                            background: enCurso && m.valor ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                            border: enCurso && m.valor ? `1px solid ${col}` : undefined,
                          }}
                        />
                      </span>
                      <span className="flex h-5 items-center text-[10px] font-bold leading-none text-slate-500">{CORTO[i]}</span>
                    </button>
                  );
                })}
                {/* 20px = alto de la fila de meses (h-5), donde apoyan las barras. */}
                <i aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-slate-300" style={{ bottom: 19 + altoDe(valores.limite) }} />
              </div>
            </div>
            <span className="text-[10px] text-slate-500">
              {valores.leyenda ?? `Verde = hasta ${texto1(valores.limite)} · rojo = más de ${texto1(valores.limite)}`} · línea = objetivo · rayado = mes en curso
            </span>
          </div>

          <div className="flex items-center justify-start gap-4 xl:justify-end" title={valores.resumen?.ayuda ?? `Promedio de los índices mensuales, para compararlo con el objetivo de hasta ${texto1(valores.limite)} por mes. No es el índice acumulado del año.`}>
            <div className="flex flex-col items-center gap-1">
              <span className={`inline-flex h-[96px] w-[96px] shrink-0 items-center justify-center rounded-full border-[11px] font-extrabold tabular-nums text-slate-100 ${valores.decimales === 2 ? 'text-xl' : 'text-2xl'}`} style={{ borderColor: colorValor(promedios.acumulado) }}>
                {texto1(promedios.acumulado)}
              </span>
              <span className="whitespace-nowrap text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                {valores.resumen?.etiqueta ?? `Prom. mensual ${acumulado.hasta > 0 ? `Ene–${CORTO[acumulado.hasta]}` : CORTO[0]}`}
              </span>
            </div>
            <div className="flex flex-col gap-1 text-[13px] font-bold">
              {promedios.trimestres.map((t) => (
                <span key={t.label} className="flex items-center gap-2">
                  <i className="h-2.5 w-2.5 rounded-full" style={{ background: colorValor(t.valor) }} />
                  <b className={`text-right text-base tabular-nums text-slate-100 ${valores.decimales === 2 ? 'w-14' : 'w-11'}`}>{texto1(t.valor)}</b>
                  <span className="text-slate-500">{t.label}</span>
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-col items-center gap-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
              % de cumplimiento · {indicador} · {anio}
            </span>
            <div className="flex max-w-full items-end gap-1 overflow-x-auto pt-1">
              {meses.map((m, i) => {
                const e = colorDe(m.pct);
                const col = COLOR[e];
                const rayado = m.enCurso && m.pct !== null;
                const texto = `${MESES[i]} ${anio}: ${m.pct === null ? 'sin dato' : `${texto0(m.pct)} del objetivo (${ETIQUETA_ESTADO[e]})`}${m.enCurso ? '. Mes en curso: contra el objetivo prorrateado a días hábiles.' : ''}`;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={i >= nMeses}
                    onClick={() => onChange(`M${i}`)}
                    title={texto}
                    aria-label={texto}
                    className={`flex w-9 shrink-0 flex-col items-center gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${periodo === `M${i}` ? 'bg-slate-800' : 'enabled:hover:bg-slate-800/60'}`}
                  >
                    <span className="text-[10px] font-bold tabular-nums text-slate-400">{texto0(m.pct)}</span>
                    <i
                      className="block w-4 rounded-sm"
                      style={{
                        // La escala llega hasta 150%: por encima la barra queda al tope y manda el número.
                        height: m.pct === null ? 8 : 8 + (Math.min(m.pct, 150) / 150) * 48,
                        background: rayado ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                        border: rayado ? `1px solid ${col}` : undefined,
                      }}
                    />
                    <span className="text-[10px] font-bold text-slate-500">{CORTO[i]}</span>
                  </button>
                );
              })}
            </div>
            <span className="text-[10px] text-slate-500">{semaforo?.leyenda ?? 'Verde ≥100% · amarillo 85–99% · rojo <85%'} · rayado = mes en curso</span>
          </div>

          <div className="flex items-center justify-start gap-4 xl:justify-end">
            <div className="flex flex-col items-center gap-1">
              <span
                className="relative inline-flex h-[96px] w-[96px] shrink-0 rounded-full"
                style={{ background: `conic-gradient(${COLOR[colorDe(acumulado.pct)]} 0deg ${grados}deg, rgb(var(--slate-500) / 0.3) ${grados}deg 360deg)` }}
              >
                <span className="absolute inset-[11px] flex flex-col items-center justify-center rounded-full bg-slate-950 text-2xl font-extrabold tabular-nums text-slate-100">
                  {texto0(acumulado.pct)}
                </span>
              </span>
              <span className="whitespace-nowrap text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                Acum. {acumulado.hasta > 0 ? `Ene–${CORTO[acumulado.hasta]}` : CORTO[0]}
              </span>
            </div>
            <div className="flex flex-col gap-1 text-[13px] font-bold">
              {acumulado.detalle.map((d) => (
                <span key={d.label} className="flex items-center gap-2">
                  <i className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR[colorDe(d.pct)] }} />
                  <b className="w-11 text-right text-base tabular-nums text-slate-100">{texto0(d.pct)}</b>
                  <span className="text-slate-500">{d.label}</span>
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </header>
  );
}
