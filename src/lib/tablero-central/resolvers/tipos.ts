/** Resultado de un indicador para un mes. `valor: null` = no hay dato ese mes. */
export interface ResultadoIndicador {
  valor: number | null;
  /** Mes del que sale el dato cuando no es el pedido (ej. presupuestos del mes en curso): la tarjeta lo muestra y abre el detalle en ese mes. */
  mesDato?: string;
  /** Texto corto con el cruce usado (se muestra en el hover): qué números se dividieron, de qué fuente. */
  detalle?: string;
  /** Objetivo del mes cuando sale de Odoo o de la web (pisa el fijo del catálogo). */
  objetivo?: number;
  /** El valor ya es el acumulado de enero a ese mes (marca las fotos guardadas con este criterio). */
  serieAcumulada?: boolean;
  /**
   * Trimestre y acumulado hasta este mes calculados sobre el total (gasto total ÷ presupuesto total), solo con meses cerrados.
   * Con esto la tarjeta no promedia los meses. null = el período todavía no tiene ningún mes cerrado con presupuesto.
   */
  periodos?: { trimestre: number | null; acumulado: number | null };
  /** Segunda cifra opcional para mostrar debajo del valor en la tarjeta (solo se ve en el período Mes). */
  secundario?: { etiqueta: string; texto: string; ayuda?: string; semaforos?: { rojo: number; amarillo: number; verde: number } };
}

export interface ContextoResolver {
  /** Mes pedido, 'YYYY-MM'. */
  mes: string;
}

/** Cada resolver reutiliza las consultas ya hechas en la web (solo lectura) y devuelve el valor del mes. */
export type Resolver = (ctx: ContextoResolver) => Promise<ResultadoIndicador>;
