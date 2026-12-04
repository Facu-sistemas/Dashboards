/**
 * Franjas del día en que la web consulta seguido (entrada y salida de la planta) y cadencia del latido de los kioscos de
 * Fichaje. Cada consulta de fondo es una invocación en Vercel (el plan tiene un límite de CPU activa), así que se consulta
 * a ritmo intenso solo cuando hay movimiento: ±15 min de las 6:00 y de las 14:18, hora argentina; de 18:00 a 5:00, una vez por hora. Sin imports de servidor:
 * lo usan los componentes (kiosco, aviso de solicitudes, panel de kioscos).
 */

/** Franjas intensas, en minutos desde la medianoche argentina (ambos extremos incluidos): 5:45–6:15 y 14:03–14:33. */
export const FRANJAS_INTENSAS_MIN: readonly [number, number][] = [
  [5 * 60 + 45, 6 * 60 + 15],
  [14 * 60 + 3, 14 * 60 + 33],
];

const formatoHora = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Buenos_Aires',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Segundos desde la medianoche argentina. */
function segundosDelDia(ahora: Date): number {
  const [h, m, s] = formatoHora.format(ahora).split(':').map(Number) as [number, number, number];
  return h * 3600 + m * 60 + s;
}

export function enFranjaIntensa(ahora: Date): boolean {
  const min = Math.floor(segundosDelDia(ahora) / 60);
  return FRANJAS_INTENSAS_MIN.some(([desde, hasta]) => min >= desde && min <= hasta);
}

/** De 18:00 a 5:00 casi nadie está en la planta: se consulta una vez por hora (acordado con RRHH). */
const NOCHE_DESDE_MIN = 18 * 60;
const NOCHE_HASTA_MIN = 5 * 60;

export function enHorarioNocturno(ahora: Date): boolean {
  const min = Math.floor(segundosDelDia(ahora) / 60);
  return min >= NOCHE_DESDE_MIN || min < NOCHE_HASTA_MIN;
}

/** Cambios de régimen hacia uno más frecuente: fin de la noche (5:00) e inicio de cada franja intensa. */
const REFUERZOS_MIN = [NOCHE_HASTA_MIN, ...FRANJAS_INTENSAS_MIN.map(([desde]) => desde)].sort((a, b) => a - b);

/** Milisegundos hasta el próximo cambio a un ritmo más frecuente (hoy o mañana). */
export function msHastaProximoRefuerzo(ahora: Date): number {
  const seg = segundosDelDia(ahora);
  const refuerzos = REFUERZOS_MIN.map((m) => m * 60);
  const proximo = refuerzos.find((i) => i > seg) ?? refuerzos[0]! + 24 * 3600;
  return (proximo - seg) * 1000;
}

export const LATIDO_INTENSO_MS = 60_000;
export const LATIDO_NORMAL_MS = 180_000;
export const LATIDO_NOCHE_MS = 3_600_000;

/**
 * Cada cuánto manda su señal de vida el kiosco (y consulta una pestaña en segundo plano): cada minuto en las franjas de
 * entrada y salida, cada 3 min el resto del día y cada hora de 18:00 a 5:00. Nunca pasa del próximo cambio a un ritmo más
 * frecuente: la última señal de la noche cae antes de las 5:00 y la del día antes de cada franja.
 */
export function cadenciaLatidoMs(ahora: Date): number {
  if (enFranjaIntensa(ahora)) return LATIDO_INTENSO_MS;
  const base = enHorarioNocturno(ahora) ? LATIDO_NOCHE_MS : LATIDO_NORMAL_MS;
  return Math.min(base, Math.max(LATIDO_INTENSO_MS, msHastaProximoRefuerzo(ahora)));
}

/** Cuánto sin señal da a un celular por caído: 2,5 veces la cadencia que tenía cuando mandó su último latido. */
export function umbralSinSenalMs(ultimoLatido: Date): number {
  return cadenciaLatidoMs(ultimoLatido) * 2.5;
}
