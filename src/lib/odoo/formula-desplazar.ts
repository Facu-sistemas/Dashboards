/**
 * Corrige las referencias de una fórmula cuando en una hoja se insertan o se borran filas o columnas, igual que hace Odoo en
 * pantalla. Sin esto, al insertar una fila la celda se corre pero su fórmula sigue apuntando a la fila vieja (31/12/2026: el
 * objetivo en $ de sillones multiplicaba por la fila de reventa en vez de la del ticket).
 */
export type CambioHoja = {
  dimension: 'ROW' | 'COL';
  /** Índice (desde 0) de la primera fila/columna que se corre al insertar, o de la que se borra. */
  indice: number;
  /** Cuántas se insertan; -1 = se borra la de `indice`. */
  cantidad: number;
};

// Texto entre comillas (no se toca) | [hoja!]A1[:B2]. No confunde funciones como LOG10( con una celda.
const REF = /"[^"]*"|((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![\w(!.])/g;

const aIndice = (letras: string) => [...letras.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
function aLetras(indice: number): string {
  let s = '';
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** `esHojaCambiada` recibe el nombre de hoja escrito en la referencia, o null si la referencia es a la propia hoja. */
export function desplazarFormula(contenido: string, cambio: CambioHoja, esHojaCambiada: (hoja: string | null) => boolean): string {
  if (!contenido.trim().startsWith('=')) return contenido;
  const { dimension, indice, cantidad } = cambio;
  const borra = cantidad < 0;
  return contenido.replace(REF, (todo: string, hoja: string | undefined, d1: string, c1: string | undefined, d2: string, f1: string, d3: string, c2: string | undefined, d4: string, f2: string, pos: number) => {
    if (c1 === undefined || (pos > 0 && /[\w.$]/.test(contenido[pos - 1]!))) return todo;
    if (!esHojaCambiada(hoja ? hoja.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : null)) return todo;
    const pre = hoja ?? '';
    const eje = (col: string, fila: string) => (dimension === 'ROW' ? Number(fila) - 1 : aIndice(col));
    const escribir = (da: string, col: string, db: string, fila: string, n: number) => (dimension === 'ROW' ? `${da}${col}${db}${n + 1}` : `${da}${aLetras(n)}${db}${fila}`);
    const a = eje(c1, f1);
    if (c2 === undefined) {
      if (borra && a === indice) return '#REF!';
      return pre + escribir(d1, c1, d2, f1, a > indice || (!borra && a === indice) ? a + cantidad : a);
    }
    // Rango: si se borra una punta, el rango se achica en vez de romperse.
    const b = eje(c2, f2);
    if (borra && a === indice && b === indice) return '#REF!';
    const desde = a > indice || (!borra && a === indice) ? a + cantidad : a;
    const hasta = b >= indice ? b + cantidad : b;
    return `${pre}${escribir(d1, c1, d2, f1, desde)}:${escribir(d3, c2, d4, f2, hasta)}`;
  });
}
