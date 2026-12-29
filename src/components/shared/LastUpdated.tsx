interface Props {
  /** react-query's `dataUpdatedAt` (ms epoch) — 0/undefined means "no successful fetch yet", hides the badge. */
  dataUpdatedAt: number | undefined;
  /** Se está volviendo a pedir por detrás: lo que se ve es lo último guardado. */
  actualizando?: boolean;
}

// El texto se arma a mano a partir de las partes de la fecha, en zona Argentina
// y 24 hs. Se renderiza una vez en el servidor (Node) y otra al hidratar en el
// navegador; `Intl.DateTimeFormat` con hora de 12 hs ("p. m.") usa espacios
// distintos según la versión de ICU de cada lado (espacio fino vs. común) y
// React marcaba un error de hidratación en cada carga. Con partes numéricas
// el texto es idéntico en ambos.
const fmt = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatearFecha(ms: number): string {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

export default function LastUpdated({ dataUpdatedAt, actualizando }: Props) {
  if (!dataUpdatedAt) return null;
  return (
    <p className="text-xs text-slate-500">
      Última actualización: {formatearFecha(dataUpdatedAt)}
      {actualizando && <span className="ml-1 animate-pulse text-amber-400">· actualizando con Odoo…</span>}
    </p>
  );
}
