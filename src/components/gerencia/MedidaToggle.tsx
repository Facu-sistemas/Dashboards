export type Medida = 'ue' | 'cant' | 'completo';

const OPTIONS: { value: Medida; label: string }[] = [
  { value: 'completo', label: 'Completo' },
  { value: 'ue', label: 'Unidad equivalente' },
  { value: 'cant', label: 'Cantidad' },
];

interface Props {
  medida: Medida;
  onChange: (m: Medida) => void;
}

/**
 * El objetivo de la planilla es uno solo por producto (sillones, colchones) y
 * se usa igual en las tres medidas: no se convierte entre UE y cantidad, se
 * compara el real de la medida elegida contra ese mismo número (decisión de
 * Gerencia). El total equivalente no depende del toggle: usa siempre
 * sillones en UE + colchones en unidades, igual que la planilla.
 */
export default function MedidaToggle({ medida, onChange }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-1.5">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Medida</span>
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              medida === o.value
                ? 'border-brand-500 bg-brand-500 text-white'
                : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-brand-500/50'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <span className="text-[10px] text-slate-500">
        {medida === 'completo'
          ? 'Completo: sillones en UE y colchones en unidades.'
          : medida === 'ue'
            ? 'Sillones y colchones en unidad equivalente.'
            : 'Sillones y colchones en cantidad de unidades.'}{' '}
        El objetivo es el mismo en las tres medidas (el cargado en Odoo). El total equivalente usa siempre sillones en UE + colchones en unidades.
      </span>
    </div>
  );
}

/** Etiqueta de la tarjeta/gráfico según la medida elegida. */
export function etiquetaMedida(producto: string, medida: 'ue' | 'cant'): string {
  return `${producto} · ${medida === 'ue' ? 'UE' : 'unidades'}`;
}

export interface RealUeYCantidad {
  sillonesUE: number[];
  sillonesCant: number[];
  colchonesUE: number[];
  colchonesCant: number[];
}

export interface SerieMedida {
  label: string;
  real: number[];
  objetivo: number[];
  objetivoAnual: number;
}

/**
 * Serie de sillones y colchones según la medida elegida. El objetivo es el
 * mismo en las tres medidas. "Completo" fija sillones en UE y colchones en
 * unidades (como se veía antes de que existiera el toggle).
 */
export function seriesPorMedida(
  medida: Medida,
  real: RealUeYCantidad,
  objetivo: { sillones: number[]; colchones: number[] },
  objetivoAnual: { sillones: number; colchones: number },
): { sillones: SerieMedida; colchones: SerieMedida } {
  const medidaSillones: 'ue' | 'cant' = medida === 'cant' ? 'cant' : 'ue';
  const medidaColchones: 'ue' | 'cant' = medida === 'ue' ? 'ue' : 'cant';
  return {
    sillones: {
      label: etiquetaMedida('Sillones', medidaSillones),
      real: medidaSillones === 'ue' ? real.sillonesUE : real.sillonesCant,
      objetivo: objetivo.sillones,
      objetivoAnual: objetivoAnual.sillones,
    },
    colchones: {
      label: etiquetaMedida('Colchones', medidaColchones),
      real: medidaColchones === 'cant' ? real.colchonesCant : real.colchonesUE,
      objetivo: objetivo.colchones,
      objetivoAnual: objetivoAnual.colchones,
    },
  };
}

/**
 * Principal de la cabecera (barras mensuales y anillo) según la medida elegida.
 * "Completo" usa el mismo total equivalente que las barras de cumplimiento de la
 * solapa, así cabecera y cuerpo dan el mismo número. "Unidad equivalente" y
 * "Cantidad" suman sillones + colchones en esa medida contra la suma de sus
 * objetivos (el objetivo es el mismo en las tres).
 */
export function principalPorMedida(
  medida: Medida,
  completo: { real: number[]; objetivo: number[] },
  series: { sillones: SerieMedida; colchones: SerieMedida },
): { real: number[]; objetivo: number[]; indicador: string } {
  if (medida === 'completo') return { ...completo, indicador: 'total equivalente (completo)' };
  const suma = (a: number[], b: number[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
  return {
    real: suma(series.sillones.real, series.colchones.real),
    objetivo: suma(series.sillones.objetivo, series.colchones.objetivo),
    indicador: medida === 'ue' ? 'sillones + colchones en unidad equivalente' : 'sillones + colchones en cantidad',
  };
}
