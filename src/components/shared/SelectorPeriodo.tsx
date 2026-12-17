import { anioActual, aniosDisponibles, periodoActual, TRIMESTRES } from '@/components/gerencia/PeriodPicker';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export interface ValorSelector {
  anio: number;
  /** 'M<i>' un mes, 'T<n>' un trimestre o 'ACU', igual que PeriodPicker. */
  periodo: string;
  /** 'YYYY-MM-DD' o vacío. Si hay alguna de las dos, mandan sobre el año y el período. */
  del: string;
  al: string;
}

const campo = 'h-9 rounded border border-slate-700 bg-slate-950 px-2 text-sm text-slate-200 focus:border-brand-500 focus:outline-none';
const boton = (activo: boolean, deshabilitado = false) =>
  `h-9 rounded border px-3 text-sm font-semibold transition-colors ${
    deshabilitado
      ? 'cursor-not-allowed border-slate-800 text-slate-700'
      : activo
        ? 'border-brand-500 bg-brand-500 text-white'
        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-brand-500/50'
  }`;

function Rotulo({ texto, ayuda, children }: { texto: string; ayuda: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1" title={ayuda}>
      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{texto}</span>
      {children}
    </label>
  );
}

/** Selector de período: Año, Mes, Desde, Hasta, trimestres, Acumulado y Limpiar (vuelve al mes en curso). */
export default function SelectorPeriodo({ onChange, ...v }: ValorSelector & { onChange: (v: ValorSelector) => void }) {
  const porFechas = !!(v.del || v.al);
  const nMeses = v.anio === anioActual() ? new Date().getMonth() + 1 : v.anio > anioActual() ? 0 : 12;
  const elegir = (periodo: string) => onChange({ ...v, periodo, del: '', al: '' });
  const activo = (p: string) => !porFechas && v.periodo === p;

  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-800 bg-slate-900 p-3">
      <Rotulo texto="Año" ayuda="Año de los meses y trimestres, y del evolutivo.">
        <select className={campo} value={v.anio} onChange={(e) => onChange({ ...v, anio: Number(e.target.value), del: '', al: '' })}>
          {aniosDisponibles().map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </Rotulo>
      <Rotulo texto="Mes" ayuda="Un mes entero. Arranca en el mes en curso.">
        <select className={`${campo} w-32`} value={!porFechas && v.periodo.startsWith('M') ? v.periodo : ''} onChange={(e) => e.target.value && elegir(e.target.value)}>
          <option value="">—</option>
          {MESES.map((m, i) => (
            <option key={m} value={`M${i}`} disabled={i >= nMeses}>
              {m}
            </option>
          ))}
        </select>
      </Rotulo>
      <Rotulo texto="Desde" ayuda="Filtra por día. Si queda vacío y hay un Hasta, arranca el 1 de enero de ese año.">
        <input type="date" className={campo} value={v.del} min="2025-01-01" onChange={(e) => onChange({ ...v, del: e.target.value })} />
      </Rotulo>
      <Rotulo texto="Hasta" ayuda="Filtra por día, incluido. Si queda vacío y hay un Desde, llega hasta hoy.">
        <input type="date" className={campo} value={v.al} min="2025-01-01" onChange={(e) => onChange({ ...v, al: e.target.value })} />
      </Rotulo>
      {TRIMESTRES.map(([t, idxs]) => {
        const sinDatos = !idxs.some((i) => i < nMeses);
        return (
          <button key={t} type="button" disabled={sinDatos} className={boton(activo(t), sinDatos)} title={`Trimestre ${t.slice(1)} de ${v.anio}`} onClick={() => elegir(t)}>
            {t}
          </button>
        );
      })}
      <button type="button" className={boton(activo('ACU'))} title={`De enero de ${v.anio} a hoy`} onClick={() => elegir('ACU')}>
        Acumulado
      </button>
      <button
        type="button"
        className={`${boton(false)} border-dashed`}
        title="Vuelve al año y mes en curso"
        onClick={() => onChange({ anio: anioActual(), periodo: periodoActual(), del: '', al: '' })}
      >
        Limpiar
      </button>
    </div>
  );
}
