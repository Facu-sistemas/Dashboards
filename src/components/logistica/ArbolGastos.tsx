import { useState, type ReactNode } from 'react';

export interface ApunteLogistica {
  id: number;
  fecha: string;
  empresa: string;
  categoria: string;
  cuenta: string;
  contacto: string;
  descripcion: string;
  /** Gasto en positivo. */
  importe: number;
}

interface Nodo {
  clave: string;
  etiqueta: string;
  importe: number;
  hijos: Nodo[];
}

const pesos = (v: number) => `$${v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const NIVELES: ((a: ApunteLogistica) => string)[] = [(a) => a.empresa, (a) => a.categoria, (a) => a.cuenta, (a) => a.contacto];

function armar(apuntes: ApunteLogistica[], nivel: number, padre: string): Nodo[] {
  const de = NIVELES[nivel];
  if (!de) {
    return [...apuntes]
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)
      .map((a) => ({ clave: `${padre}|${a.id}`, etiqueta: `${fecha(a.fecha)} · ${a.descripcion}`, importe: a.importe, hijos: [] }));
  }
  const grupos = new Map<string, ApunteLogistica[]>();
  for (const a of apuntes) {
    const k = de(a);
    const lista = grupos.get(k);
    if (lista) lista.push(a);
    else grupos.set(k, [a]);
  }
  return [...grupos]
    .sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([etiqueta, lista]) => {
      const clave = `${padre}|${etiqueta}`;
      return { clave, etiqueta, importe: lista.reduce((s, a) => s + a.importe, 0), hijos: armar(lista, nivel + 1, clave) };
    });
}

/** Gastos del área desplegables: Empresa → Logística → Cuenta financiera → Contacto → Apunte contable (como la matriz del Power BI). */
export default function ArbolGastos({ apuntes }: { apuntes: ApunteLogistica[] }) {
  const arbol = armar(apuntes, 0, '');
  // Las empresas arrancan abiertas; el resto se abre con click.
  const [cambiados, setCambiados] = useState<Set<string>>(new Set());
  const abierto = (clave: string, nivel: number) => (nivel === 0) !== cambiados.has(clave);
  const alternar = (clave: string) =>
    setCambiados((prev) => {
      const s = new Set(prev);
      if (!s.delete(clave)) s.add(clave);
      return s;
    });

  const filas = (nodos: Nodo[], nivel: number): ReactNode[] =>
    nodos.flatMap((n) => {
      const conHijos = n.hijos.length > 0;
      const ab = conHijos && abierto(n.clave, nivel);
      const tono = nivel < 3 ? 'font-semibold text-slate-100' : 'text-slate-300';
      return [
        <tr key={n.clave} className={`border-t border-slate-800 ${conHijos ? 'cursor-pointer hover:bg-slate-800/50' : ''}`} onClick={conHijos ? () => alternar(n.clave) : undefined}>
          <td className={`py-1.5 pr-2 ${tono}`} style={{ paddingLeft: 8 + nivel * 18 }}>
            {conHijos ? (
              <button type="button" aria-expanded={ab} className="mr-2 inline-block w-4 text-slate-400">
                {ab ? '−' : '+'}
              </button>
            ) : (
              <span className="mr-2 inline-block w-4" />
            )}
            {n.etiqueta}
          </td>
          <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${tono}`}>{pesos(n.importe)}</td>
        </tr>,
        ...(ab ? filas(n.hijos, nivel + 1) : []),
      ];
    });

  return (
    <div className="max-h-[520px] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <th className="px-2 py-2 text-left font-semibold" title="Orden del despliegue: Empresa → cuenta del plan analítico Logística → cuenta financiera → contacto → apunte contable. Click en una fila para abrirla.">
              Empresa / Logística / Cuenta / Contacto / Apunte
            </th>
            <th className="px-2 py-2 text-right font-semibold" title="Suma de los apuntes analíticos del plan Logística (Odoo, account.analytic.line) del período. En Odoo los gastos son negativos; acá se muestran en positivo.">
              Importe
            </th>
          </tr>
        </thead>
        <tbody>{filas(arbol, 0)}</tbody>
        <tfoot>
          <tr className="border-t border-slate-700 font-semibold text-slate-100">
            <td className="px-2 py-2">Total</td>
            <td className="px-2 py-2 text-right tabular-nums">{pesos(apuntes.reduce((s, a) => s + a.importe, 0))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
