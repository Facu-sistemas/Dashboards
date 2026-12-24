/**
 * Capacidad del Kanban (spec LOG, 22/12/2026).
 * Física total 2.000 colchones = cupo Kanban 1.800 + reserva No Kanban / exclusivos 200.
 * La reserva NO se usa como stock objetivo adicional. Nada se escala: si la suma de máximos no entra
 * en el cupo, se muestra la brecha y qué productos ocupan más lugar (sin esconderla con un factor uniforme).
 * Las bases cuentan dentro de las 1.800 plazas Kanban (spec Martín 24/12): no se validan aparte.
 */
export const CAPACIDAD_FISICA = 2000;
export const RESERVA_NO_KANBAN = 200;
export const CUPO_KANBAN = CAPACIDAD_FISICA - RESERVA_NO_KANBAN;

export interface EscenarioCapacidad {
  fisica: number;
  reserva: number;
  cupo: number;
}

/** Escenario con otra capacidad física (p. ej. Nave 3). Solo informativo: no cambia el límite operativo. */
export function escenario(fisica: number, reserva = RESERVA_NO_KANBAN): EscenarioCapacidad {
  const f = Number.isFinite(fisica) && fisica > 0 ? fisica : CAPACIDAD_FISICA;
  const r = Math.min(reserva, f);
  return { fisica: f, reserva: r, cupo: f - r };
}

export interface FilaCapacidad {
  id: number;
  nombre: string;
  nivelMaximo: number;
  /** Parte del total de máximos (0–100). */
  pct: number;
  /** Lugares acumulados al ir de mayor a menor. */
  acumulado: number;
}

export interface CapacidadKanban {
  cupo: number;
  sumaMaximos: number;
  /** sumaMaximos − cupo (>0 = no entra). */
  brecha: number;
  /** sumaMaximos ÷ cupo × 100. */
  usoPct: number;
  entra: boolean;
  filas: FilaCapacidad[];
}

export function capacidadKanban(productos: { id: number; nombre: string; nivelMaximo: number }[], cupo: number): CapacidadKanban {
  const ord = [...productos].filter((p) => p.nivelMaximo > 0).sort((a, b) => b.nivelMaximo - a.nivelMaximo);
  const suma = ord.reduce((a, p) => a + p.nivelMaximo, 0);
  let acum = 0;
  const filas = ord.map((p) => {
    acum += p.nivelMaximo;
    return { id: p.id, nombre: p.nombre, nivelMaximo: p.nivelMaximo, pct: suma > 0 ? (p.nivelMaximo / suma) * 100 : 0, acumulado: acum };
  });
  return { cupo, sumaMaximos: suma, brecha: suma - cupo, usoPct: cupo > 0 ? (suma / cupo) * 100 : 0, entra: suma <= cupo, filas };
}
