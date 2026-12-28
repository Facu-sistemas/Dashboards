/**
 * Niveles propuestos del Kanban (spec Martín 24/12). Núcleo puro, sin Odoo.
 *  - Demanda = unidades pedidas confirmadas por día, ventana móvil que incluye los días sin pedidos (ceros).
 *  - L = días de reposición real (de la orden autorizada al ingreso apto a existencia). No es pedido a entrega ni tiempo LOG 05.
 *  - Punto de pedido (PP) = percentil 95 de la demanda acumulada en ventanas de L días.
 *  - Seguridad = max(0, PP − demanda media × L), acotada a PP.
 *  - Máximo = max(PP, percentil 95 de la demanda acumulada en ventanas de L + 1 días de revisión).
 * Es una técnica propuesta, no un parámetro aprobado. Sin demanda no hay nivel: se muestra la excepción y no se da instrucción de fabricar.
 */

export type EstadoNivel = 'Rojo' | 'Amarillo' | 'Verde' | 'Lila';

export interface Niveles {
  /** false = sin demanda en la ventana: no hay nivel que proponer. */
  conNivel: boolean;
  demandaMedia: number;
  seguridad: number;
  puntoPedido: number;
  maximo: number;
}

/** Serie diaria de unidades pedidas de los `ventana` días que terminan en `hoy` (incluido), con ceros en los días sin pedidos. */
export function serieDiaria(porDia: Map<string, number>, hoy: string, ventana: number, restarDia: (iso: string, n: number) => string): number[] {
  const out: number[] = [];
  for (let i = ventana - 1; i >= 0; i--) out.push(porDia.get(restarDia(hoy, i)) ?? 0);
  return out;
}

/** Suma de cada ventana móvil de `largo` días. */
export function ventanasAcumuladas(serie: number[], largo: number): number[] {
  const l = Math.max(1, Math.round(largo));
  if (serie.length < l) return [serie.reduce((a, b) => a + b, 0)];
  const out: number[] = [];
  let suma = 0;
  for (let i = 0; i < serie.length; i++) {
    suma += serie[i]!;
    if (i >= l) suma -= serie[i - l]!;
    if (i >= l - 1) out.push(suma);
  }
  return out;
}

/** Menor valor con al menos p % de los datos a su izquierda o igual (nearest-rank). */
export function percentil(valores: number[], p: number): number {
  if (!valores.length) return 0;
  const ord = [...valores].sort((a, b) => a - b);
  const idx = Math.min(ord.length - 1, Math.max(0, Math.ceil((p / 100) * ord.length) - 1));
  return ord[idx]!;
}

export function calcularNiveles(serie: number[], lead: number, p = 95): Niveles {
  const total = serie.reduce((a, b) => a + b, 0);
  if (!(total > 0) || !serie.length) return { conNivel: false, demandaMedia: 0, seguridad: 0, puntoPedido: 0, maximo: 0 };
  const D = total / serie.length;
  const L = Math.max(1, Math.round(lead));
  const pp = Math.ceil(percentil(ventanasAcumuladas(serie, L), p));
  const seguridad = Math.min(pp, Math.max(0, Math.ceil(pp - D * L)));
  const maximo = Math.max(pp, Math.ceil(percentil(ventanasAcumuladas(serie, L + 1), p)));
  return { conNivel: true, demandaMedia: D, seguridad, puntoPedido: pp, maximo };
}

/** Cortes excluyentes por posición: rojo ≤ seguridad, amarillo ≤ PP, verde ≤ máximo, lila por encima. Negativo también es rojo. */
export function estadoPorPosicion(posicion: number, seguridad: number, puntoPedido: number, maximo: number): EstadoNivel {
  return posicion <= seguridad ? 'Rojo' : posicion <= puntoPedido ? 'Amarillo' : posicion <= maximo ? 'Verde' : 'Lila';
}

export interface ReglaLead {
  patron: string;
  dias: number;
}

/** Días de reposición supuestos por modelo (el primer patrón que coincide) o el valor por defecto. Siempre es un supuesto declarado. */
export function leadDeReposicion(nombre: string, reglas: ReglaLead[], defecto: number): { dias: number; origen: string } {
  const r = reglas.find((x) => new RegExp(x.patron, 'i').test(nombre));
  return r ? { dias: r.dias, origen: `supuesto de piloto por modelo (${r.patron})` } : { dias: defecto, origen: 'supuesto de piloto por defecto' };
}

/** OP planificadas con fecha dentro del horizonte de reposición [hoy, hoy + L]: es lo único que suma a la posición. */
export function clasificarOp(fecha: string | null, hoy: string, horizonte: string): 'factible' | 'vencida' | 'sin-planificar' | 'posterior' {
  if (!fecha) return 'sin-planificar';
  if (fecha < hoy) return 'vencida';
  return fecha <= horizonte ? 'factible' : 'posterior';
}
