/**
 * Evalúa las fórmulas simples de las hojas de objetivos de Odoo. El snapshot guarda la fórmula y no su resultado, así que
 * una celda como «=C29*'Gerencia General'!C26» hay que resolverla acá. Entiende números, + − × ÷, paréntesis, referencias
 * (también a otra hoja y con $) y SUM(...). Con cualquier otra cosa, una división por cero o una referencia circular
 * devuelve null.
 */

/** Contenido crudo de una celda. */
export type LectorCelda = (hoja: string, celda: string) => string | undefined;

const TOKEN = /\s*(?:((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?!\w)|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(SUM)(?=\s*\()|([-+*/(),;:]))/iy;

type Token = { t: 'ref'; hoja: string | null; celda: string } | { t: 'num'; v: number } | { t: 'sum' } | { t: 'op'; v: string };

function tokenizar(s: string): Token[] | null {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  const fin = s.trimEnd().length;
  while (TOKEN.lastIndex < fin) {
    const m = TOKEN.exec(s);
    if (!m) return null;
    if (m[2]) out.push({ t: 'ref', hoja: m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : null, celda: m[2].replace(/\$/g, '').toUpperCase() });
    else if (m[3]) out.push({ t: 'num', v: Number(m[3]) });
    else if (m[4]) out.push({ t: 'sum' });
    else out.push({ t: 'op', v: m[5]! });
  }
  return out;
}

const columna = (letras: string) => [...letras].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function letras(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
function celdasDelRango(a: string, b: string): string[] {
  const [, ca, fa] = /^([A-Z]+)(\d+)$/.exec(a)!;
  const [, cb, fb] = /^([A-Z]+)(\d+)$/.exec(b)!;
  const cols = [columna(ca!), columna(cb!)].sort((x, y) => x - y);
  const filas = [Number(fa), Number(fb)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let c = cols[0]!; c <= cols[1]!; c++) for (let f = filas[0]!; f <= filas[1]!; f++) out.push(`${letras(c)}${f}`);
  return out;
}

class NoEvaluable extends Error {}

/**
 * Valor numérico de una celda que puede ser un número o una fórmula. `aNumero` interpreta lo que no es fórmula
 * (una celda vacía o con texto vale lo que devuelva para ese contenido).
 */
export function valorDeCelda(hoja: string, celda: string, leer: LectorCelda, aNumero: (raw: string | undefined) => number): number | null {
  const enCurso = new Set<string>();

  const valor = (h: string, c: string): number => {
    const raw = leer(h, c);
    if (!raw?.trim().startsWith('=')) return aNumero(raw);
    const clave = `${h}!${c}`;
    if (enCurso.has(clave)) throw new NoEvaluable('referencia circular');
    enCurso.add(clave);
    const r = evaluar(h, raw.trim().slice(1));
    enCurso.delete(clave);
    return r;
  };

  const evaluar = (h: string, expr: string): number => {
    const tokens = tokenizar(expr);
    if (!tokens) throw new NoEvaluable(expr);
    let i = 0;
    const esOp = (...v: string[]) => {
      const t = tokens[i];
      return t?.t === 'op' && v.includes(t.v);
    };
    const exigir = (v: string) => {
      if (!esOp(v)) throw new NoEvaluable(expr);
      i++;
    };
    const suma = (): number => {
      let a = producto();
      while (esOp('+', '-')) {
        const op = (tokens[i++] as { v: string }).v;
        const b = producto();
        a = op === '+' ? a + b : a - b;
      }
      return a;
    };
    const producto = (): number => {
      let a = factor();
      while (esOp('*', '/')) {
        const op = (tokens[i++] as { v: string }).v;
        const b = factor();
        if (op === '/' && b === 0) throw new NoEvaluable('división por cero');
        a = op === '*' ? a * b : a / b;
      }
      return a;
    };
    const argumentoDeSum = (): number => {
      const desde = tokens[i];
      const sep = tokens[i + 1];
      if (desde?.t === 'ref' && sep?.t === 'op' && sep.v === ':') {
        const hasta = tokens[i + 2];
        if (hasta?.t !== 'ref') throw new NoEvaluable(expr);
        i += 3;
        return celdasDelRango(desde.celda, hasta.celda).reduce((s, c) => s + valor(desde.hoja ?? h, c), 0);
      }
      return suma();
    };
    const factor = (): number => {
      if (esOp('-')) {
        i++;
        return -factor();
      }
      if (esOp('+')) {
        i++;
        return factor();
      }
      if (esOp('(')) {
        i++;
        const v = suma();
        exigir(')');
        return v;
      }
      const t = tokens[i++];
      if (t?.t === 'num') return t.v;
      if (t?.t === 'ref') return valor(t.hoja ?? h, t.celda);
      if (t?.t === 'sum') {
        exigir('(');
        let total = argumentoDeSum();
        while (esOp(',', ';')) {
          i++;
          total += argumentoDeSum();
        }
        exigir(')');
        return total;
      }
      throw new NoEvaluable(expr);
    };
    const r = suma();
    if (i < tokens.length) throw new NoEvaluable(expr);
    return r;
  };

  try {
    const r = valor(hoja, celda);
    return Number.isFinite(r) ? r : null;
  } catch (err) {
    if (err instanceof NoEvaluable) return null;
    throw err;
  }
}
