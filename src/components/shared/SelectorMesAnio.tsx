const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const ANIO_DESDE = 2025;
const selectClasses = 'rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100';

/** «Período [año] [mes]», igual que el del Tablero central. `mes` va de 1 a 12; sin `mes` solo muestra el año. */
export default function SelectorMesAnio({
  anio,
  mes,
  onChange,
  etiqueta = 'Período',
}: {
  anio: number;
  mes?: number;
  onChange: (anio: number, mes: number) => void;
  etiqueta?: string;
}) {
  const hoy = new Date(Date.now() - 3 * 3600_000);
  const anioActual = hoy.getUTCFullYear();
  const mesActual = hoy.getUTCMonth() + 1;
  const anios = Array.from({ length: anioActual - ANIO_DESDE + 1 }, (_, i) => ANIO_DESDE + i);
  const mesElegido = mes ?? 1;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
      <span>{etiqueta}</span>
      <select aria-label="Año" value={anio} onChange={(e) => onChange(Number(e.target.value), mesElegido)} className={selectClasses}>
        {anios.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      {mes !== undefined && (
        <select aria-label="Mes" value={mes} onChange={(e) => onChange(anio, Number(e.target.value))} className={selectClasses}>
          {MESES.map((nom, i) => (
            <option key={nom} value={i + 1} disabled={anio * 12 + i + 1 > anioActual * 12 + mesActual}>
              {nom}
              {anio === anioActual && i + 1 === mesActual ? ' (en curso)' : ''}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
