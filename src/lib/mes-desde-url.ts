import { useEffect } from 'react';

/**
 * El Tablero central abre cada detalle con `?mes=YYYY-MM` (y `&periodo=trimestre|acumulado` si estaba elegido ese tipo de período).
 * Esto lee esos parámetros una sola vez, al abrir la pestaña. Se aplica después de montar para no desfasar el HTML del servidor.
 */
export function leerPeriodoDeUrl(): { anio: number; mesIdx: number; mes: string; tipo: 'mes' | 'trimestre' | 'acumulado' } | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(location.search);
  const mes = q.get('mes');
  if (!mes || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return null;
  const p = q.get('periodo');
  return { anio: Number(mes.slice(0, 4)), mesIdx: Number(mes.slice(5, 7)) - 1, mes, tipo: p === 'trimestre' || p === 'acumulado' ? p : 'mes' };
}

/** Para pestañas con un selector de mes 'YYYY-MM'. */
export function useMesDeUrl(setMes: (mes: string) => void) {
  useEffect(() => {
    const p = leerPeriodoDeUrl();
    if (p) setMes(p.mes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Para pestañas de Gerencia con año + período ('M<i>', 'T<n>' o 'ACU'). */
export function usePeriodoGerenciaDeUrl(setAnio: ((anio: number) => void) | null, setPeriodo: (periodo: string) => void) {
  useEffect(() => {
    const p = leerPeriodoDeUrl();
    if (!p) return;
    setAnio?.(p.anio);
    setPeriodo(p.tipo === 'trimestre' ? `T${Math.floor(p.mesIdx / 3) + 1}` : p.tipo === 'acumulado' ? 'ACU' : `M${p.mesIdx}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
