import type { Indicador } from './catalogo';

export type Estado = 'verde' | 'amarillo' | 'rojo' | 'sin-dato';

/** Misma regla que el V3: verde si llega al objetivo, amarillo si queda dentro de la tolerancia, rojo si no. */
export function estadoDe(ind: Pick<Indicador, 'direccion' | 'tolerancia'> & { objetivoPendiente?: boolean }, valor: number | null | undefined, objetivo: number): Estado {
  if (valor == null || !Number.isFinite(valor)) return 'sin-dato';
  // Objetivo todavía no acordado (ej. LOG-04): no se evalúa, el semáforo queda neutro.
  if (ind.objetivoPendiente) return 'sin-dato';
  if (ind.direccion === '+') {
    if (valor >= objetivo) return 'verde';
    return valor >= objetivo * (1 - ind.tolerancia) ? 'amarillo' : 'rojo';
  }
  if (valor <= objetivo) return 'verde';
  return valor <= objetivo * (1 + ind.tolerancia) ? 'amarillo' : 'rojo';
}

export const ETIQUETA: Record<Estado, string> = { verde: 'Cumple', amarillo: 'Alerta', rojo: 'No cumple', 'sin-dato': 'Sin dato' };

export function formatearValor(ind: Pick<Indicador, 'unidad' | 'decimales'>, v: number): string {
  const n = v.toLocaleString('es-AR', { minimumFractionDigits: ind.decimales, maximumFractionDigits: ind.decimales });
  if (ind.unidad === '%') return `${n}%`;
  if (ind.unidad === '$M') return `$ ${n} M`;
  if (ind.unidad === '$') return `$ ${n}`;
  return `${n} ${ind.unidad}`;
}

export function desvio(v: number, o: number): string {
  if (!o) return '';
  // Redondeado antes de armar el texto, para que no salga «-0%».
  const p = Math.round(((v - o) / o) * 1000) / 10 || 0;
  return `${p > 0 ? '+' : ''}${p.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
}
