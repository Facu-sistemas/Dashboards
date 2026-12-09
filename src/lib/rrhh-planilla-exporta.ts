/**
 * Piezas puras de la EXPORTA de RRHH > Planilla (sin imports de servidor: las usan la pantalla y el Excel):
 *  - M4: bloque de control con el total y la cantidad de legajos por código, para cruzar con la planilla y con el listado de INFOCOR.
 *  - M5: sacar las filas en 0 (la EXPORTA manda los 0 de los códigos de horas; la pantalla permite no mandarlos).
 *  - M7: listado "Feriado = 0 por legajo" (feriados que caen dentro de una licencia: INFOCOR los paga parejo y hay que ponerlos en 0 allá).
 */

export interface FilaExporta {
  legajo: number;
  codigo: number;
  valor: number;
}

/** Códigos fijos de la EXPORTA que no vienen de una columna de licencia. */
const CODIGOS_BASE: Record<number, string> = {
  1: 'Horas normales',
  11: 'Presentismo',
  15: 'Horas extras 50%',
  40: 'Viático / refrigerio (días)',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function descripcionCodigo(codigo: number, columnas: { label: string; codigo: number | null }[]): string {
  return CODIGOS_BASE[codigo] ?? columnas.find((c) => c.codigo === codigo)?.label ?? `Código ${codigo}`;
}

/** M5: la EXPORTA sin las filas en 0 (el criterio de antes). */
export function sinCeros(exporta: FilaExporta[]): FilaExporta[] {
  return exporta.filter((e) => e.valor > 0);
}

export interface FilaControl {
  codigo: number;
  descripcion: string;
  /** Suma de los valores de la EXPORTA para el código. */
  total: number;
  /** Legajos con valor mayor que 0 en ese código. */
  legajos: number;
  /** Filas que se mandan a INFOCOR para el código (incluye los 0 de los códigos de horas). */
  filas: number;
}

export interface Control {
  porCodigo: FilaControl[];
  /** Legajos distintos que tiene la EXPORTA. */
  legajos: number;
  filas: number;
}

/** M4: total, legajos con valor y filas por código, ordenado por código. */
export function armarControl(exporta: FilaExporta[], columnas: { label: string; codigo: number | null }[]): Control {
  const porCodigo = new Map<number, { total: number; legajos: Set<number>; filas: number }>();
  for (const e of exporta) {
    const c = porCodigo.get(e.codigo) ?? { total: 0, legajos: new Set<number>(), filas: 0 };
    c.total += e.valor;
    c.filas += 1;
    if (e.valor > 0) c.legajos.add(e.legajo);
    porCodigo.set(e.codigo, c);
  }
  return {
    porCodigo: [...porCodigo.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([codigo, c]) => ({ codigo, descripcion: descripcionCodigo(codigo, columnas), total: round2(c.total), legajos: c.legajos.size, filas: c.filas })),
    legajos: new Set(exporta.map((e) => e.legajo)).size,
    filas: exporta.length,
  };
}

export interface FeriadoEnLicencia {
  legajo: number;
  nombre: string;
  convenio: string;
  /** Un renglón por feriado: fecha (YYYY-MM-DD) y tipo de licencia que lo contiene. */
  feriados: { fecha: string; licencia: string }[];
}

/** M7: legajos que van a la EXPORTA y tienen un feriado dentro de una licencia, ordenados por legajo. */
export function feriadosEnLicencia(
  rows: { legajo: number; nombre: string; convenio: string; enExporta: boolean; feriadosEnLicencia: { fecha: string; tipo: string }[] }[]
): FeriadoEnLicencia[] {
  return rows
    .filter((r) => r.enExporta && r.feriadosEnLicencia.length > 0)
    .map((r) => ({ legajo: r.legajo, nombre: r.nombre, convenio: r.convenio, feriados: r.feriadosEnLicencia.map((f) => ({ fecha: f.fecha, licencia: f.tipo })) }))
    .sort((a, b) => a.legajo - b.legajo);
}
