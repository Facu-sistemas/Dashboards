/** Números de la cabecera de Gerencia General: cumplimiento de cada mes y acumulado desde enero. */
interface Calendario {
  diasTranscurridos: number[];
  diasTotal: number[];
}

export interface SerieCabecera {
  real: number[];
  /** Objetivo mensual completo (Ene..Dic); acá se prorratea a días hábiles transcurridos. */
  objetivo: number[];
}

/** real / objetivo prorrateado × 100 sobre los meses elegidos; null si no hay objetivo contra qué comparar. */
export function cumplimiento({ diasTranscurridos, diasTotal }: Calendario, { real, objetivo }: SerieCabecera, idxs: number[]): number | null {
  let r = 0;
  let o = 0;
  for (const i of idxs) {
    r += real[i] ?? 0;
    const dm = diasTotal[i] ?? 0;
    if (dm) o += (objetivo[i] ?? 0) * ((diasTranscurridos[i] ?? 0) / dm);
  }
  return o > 0 ? (r / o) * 100 : null;
}

export function resumenCabecera(
  calendario: Calendario,
  nMeses: number,
  /** Meses del período elegido: el acumulado llega hasta el último. */
  idxs: number[],
  principal: SerieCabecera,
  detalle: (SerieCabecera & { label: string })[],
) {
  const hasta = idxs.length > 0 ? idxs[idxs.length - 1]! : Math.max(0, nMeses - 1);
  const desdeEnero = Array.from({ length: hasta + 1 }, (_, i) => i);
  return {
    meses: Array.from({ length: 12 }, (_, i) => {
      const dt = calendario.diasTranscurridos[i] ?? 0;
      return {
        pct: i < nMeses ? cumplimiento(calendario, principal, [i]) : null,
        enCurso: dt > 0 && dt < (calendario.diasTotal[i] ?? 0),
      };
    }),
    acumulado: {
      hasta,
      pct: cumplimiento(calendario, principal, desdeEnero),
      detalle: detalle.map((d) => ({ label: d.label, pct: cumplimiento(calendario, d, desdeEnero) })),
    },
  };
}
