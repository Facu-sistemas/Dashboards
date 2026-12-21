import type { CSSProperties } from 'react';
import type { Indicador } from '@/lib/tablero-central/catalogo';
import type { Estado } from '@/lib/tablero-central/semaforo';

// Los colores del semáforo son los mismos en los dos temas (cada tema define sus tonos en global.css).
export const COL: Record<Estado, string> = {
  verde: 'rgb(var(--status-green))',
  amarillo: 'rgb(var(--status-yellow))',
  rojo: 'rgb(var(--status-red))',
  'sin-dato': 'rgb(var(--slate-500))',
};
export const SOFT: Record<Estado, string> = {
  verde: 'rgb(var(--status-green) / 0.16)',
  amarillo: 'rgb(var(--status-yellow) / 0.18)',
  rojo: 'rgb(var(--status-red) / 0.16)',
  'sin-dato': 'rgb(var(--slate-500) / 0.14)',
};
export const CHIP: Record<Indicador['tipo'], { letra: string; nombre: string; style: CSSProperties }> = {
  q: { letra: 'Q', nombre: 'Calidad', style: { background: '#b131fa', color: '#fff' } },
  c: { letra: 'C', nombre: 'Costo', style: { background: '#ff1cc0', color: '#fff' } },
  d: { letra: 'D', nombre: 'Entrega', style: { background: '#fff', color: '#1b0828', border: '1px solid rgb(0 0 0 / .25)' } },
};
