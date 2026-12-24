/**
 * Desvío acumulado de materia prima e intermedios de enero al mes `hasta` (0-11): ajustes netos del año ÷ materia prima consumida en
 * el año, contra el promedio de los objetivos mensuales cargados. Es el mismo cálculo de la vista «Materia prima e intermedios»
 * de Planta > Ajustes de inventario en «Acumulado».
 */
export function desvioAcumuladoMp(filas: { mes: number; p: number; n: number }[], consumo: number[], objetivos: (number | null)[], hasta: number) {
  const neto = filas.filter((f) => f.mes <= hasta).reduce((a, f) => a + f.p + f.n, 0);
  const base = consumo.slice(0, hasta + 1).reduce((a, v) => a + v, 0);
  const cargados = objetivos.slice(0, hasta + 1).filter((o): o is number => o != null);
  return {
    neto,
    base,
    pct: base > 0 ? (neto / base) * 100 : null,
    objetivo: cargados.length ? cargados.reduce((a, o) => a + o, 0) / cargados.length : undefined,
  };
}
