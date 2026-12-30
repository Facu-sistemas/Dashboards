import { useState } from 'react';
import { ENTRADA_MAXIMA, ENTRADA_MINIMA, TURNO_PLANTA, turnoDelDia, turnoDesdeEntrada, type HorarioCargado } from '@/lib/rrhh-horario';
import { formatFechaIso } from './format';

interface Props {
  nombre: string;
  horarios: HorarioCargado[];
  hoy: string;
  /** Falta la tabla en Supabase. */
  deshabilitado: boolean;
  /** `entrada` null borra el horario de esa fecha. Devuelve false si no se pudo guardar. */
  onGuardar: (desde: string, entrada: string | null) => Promise<boolean>;
}

const input = 'rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';

/** Horario de una persona: el botón muestra el vigente y abre el formulario con los cambios cargados. */
export default function HorarioEmpleado({ nombre, horarios, hoy, deshabilitado, onGuardar }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [entrada, setEntrada] = useState('');
  const [desde, setDesde] = useState('');
  const [enviando, setEnviando] = useState(false);
  const vigente = turnoDelDia(horarios, hoy);
  const distinto = vigente.entrada !== TURNO_PLANTA.entrada;

  async function enviar(d: string, e: string | null) {
    setEnviando(true);
    const ok = await onGuardar(d, e);
    setEnviando(false);
    if (ok && e !== null) setAbierto(false);
  }

  return (
    <>
      <button
        type="button"
        disabled={deshabilitado}
        aria-expanded={abierto}
        aria-label={`Horario de ${nombre}`}
        onClick={() => {
          setEntrada(vigente.entrada);
          setDesde(hoy);
          setAbierto(!abierto);
        }}
        title="Horario de trabajo. Con él se cuentan las llegadas tarde, las salidas antes de hora y las horas extra en Ausentismo, Horas, Horas extras y Planilla. Clic para cambiarlo."
        className={`min-w-[8.5rem] rounded border bg-slate-950 px-2 py-1.5 text-left text-sm tabular-nums hover:border-brand-500 disabled:opacity-60 ${distinto ? 'border-sky-700 bg-sky-500/10 text-sky-300' : 'border-slate-700 text-slate-200'}`}
      >
        {vigente.entrada} a {vigente.salida}
      </button>
      {abierto && (
        <form
          className="flex w-full basis-full flex-wrap items-end gap-3 rounded border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-400"
          onSubmit={(ev) => {
            ev.preventDefault();
            void enviar(desde, entrada);
          }}
        >
          <label className="flex flex-col gap-1">
            Entra a las
            <input type="time" required min={ENTRADA_MINIMA} max={ENTRADA_MAXIMA} value={entrada} onChange={(ev) => setEntrada(ev.target.value)} className={input} />
          </label>
          <span className="pb-1.5 text-sm">{entrada ? `sale a las ${turnoDesdeEntrada(entrada).salida}` : ''}</span>
          <label className="flex flex-col gap-1">
            Desde el día
            <input type="date" required value={desde} onChange={(ev) => setDesde(ev.target.value)} className={input} />
          </label>
          <button type="submit" disabled={enviando} className="rounded bg-brand-500 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {enviando ? 'Guardando…' : 'Guardar'}
          </button>
          <div className="basis-full">
            Los días anteriores a esa fecha no cambian. Sin horario cargado vale el de planta ({TURNO_PLANTA.entrada} a {TURNO_PLANTA.salida}).
            {horarios.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {horarios.map((h) => (
                  <li key={h.desde} className="flex items-center gap-3 text-slate-300">
                    Desde el {formatFechaIso(h.desde)}: {turnoDesdeEntrada(h.entrada).entrada} a {turnoDesdeEntrada(h.entrada).salida}
                    <button type="button" disabled={enviando} onClick={() => void enviar(h.desde, null)} className="text-rose-400 underline disabled:opacity-60">
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>
      )}
    </>
  );
}
