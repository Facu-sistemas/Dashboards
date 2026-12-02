/**
 * Semáforo de cumplimiento de Gerencia General, compartido por las barras de
 * % cumplimiento, las tarjetas y el evolutivo mensual: verde si se llegó al
 * objetivo (≥100%), amarillo si quedó cerca (≥ UMBRAL_ALERTA) y rojo si no.
 */
export const UMBRAL_ALERTA = 85;

export type EstadoSemaforo = 'cumple' | 'alerta' | 'no-cumple' | 'sin-dato';

/** @param pct real / objetivo × 100 (null = no hay objetivo contra qué comparar). */
export function estadoDe(pct: number | null): EstadoSemaforo {
  if (pct === null) return 'sin-dato';
  if (pct >= 100) return 'cumple';
  if (pct >= UMBRAL_ALERTA) return 'alerta';
  return 'no-cumple';
}

export const ETIQUETA_ESTADO: Record<EstadoSemaforo, string> = {
  cumple: 'Cumple',
  alerta: 'Alerta',
  'no-cumple': 'No cumple',
  'sin-dato': 'Pendiente',
};

/** Clases Tailwind del punto/etiqueta de cada estado. */
export const CLASES_ESTADO: Record<EstadoSemaforo, { dot: string; text: string }> = {
  cumple: { dot: 'bg-status-green', text: 'text-status-green' },
  alerta: { dot: 'bg-status-yellow', text: 'text-status-yellow' },
  'no-cumple': { dot: 'bg-status-red', text: 'text-status-red' },
  'sin-dato': { dot: 'bg-slate-600', text: 'text-slate-500' },
};
