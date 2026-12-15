// Política de inventario de materia prima (escenarios MP): clasifica cada insumo y calcula el capital inmovilizado.
// Función pura: la usa el servidor para recalcular con el stock y las OC de Odoo de hoy (y se prueba contra la foto).
//
// Lo que sale del libro/escenarios (no se puede deducir de Odoo): seguridad (ss), punto de pedido (pp), consumo mensual proyectado
// (c1, cm), clase ABC (k), compras a emitir (em), escenario dic–feb (c3), consumo y stock promedio de 12 meses (cr, sp) y las marcas
// "sin movimiento" / "discontinuado" (m). Lo que sale de Odoo en vivo: stock, costo y OC en camino.

/** 'nv' = producto de Materia Prima que está en Odoo pero no en la foto de escenarios: tiene stock y costo, todavía no tiene política. */
export type Grupo = 'ss' | 'rop' | 'ok' | 'ex' | 'ag' | 'sc' | 'no' | 'nv';
export type Motivo = 'sinmov' | 'disc' | 'noabs' | 'abs' | '';

/** Fila de la foto de escenarios (nombres cortos de columna, igual que el archivo original). */
export interface FilaBase {
  s: string; c: string; k: string; g: Grupo; u: number; v: number; ss: number; pp: number; mx: number; pos: number; oc: number; c3: number;
  id: number; im: number; m: Motivo; smv: number; cr: number; sp: number; cob: number | null; o: string; un: string; co: number; c1: number;
  oe: number; em: number; cm: number;
}

export interface Vivo {
  /** Stock físico hoy (qty_available) y costo unitario de Odoo (0 = sin costo, se usa el de la foto). */
  stock: number;
  costo: number;
  /** Unidades pedidas que todavía no llegaron (OC confirmadas). */
  oc: number;
}

const GRUPOS_POLITICA: Grupo[] = ['ss', 'rop', 'ok', 'ex'];
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Devuelve la fila recalculada con el stock, el costo y las OC en camino de hoy. Sin `vivo`, devuelve la foto tal cual. */
/** Fila de un insumo que Odoo tiene y la foto no: sin política ni consumo conocidos. */
export function filaNueva(nombre: string, categoria: string): FilaBase {
  return { s: nombre, c: categoria, k: '', g: 'nv', u: 0, v: 0, ss: 0, pp: 0, mx: 0, pos: 0, oc: 0, c3: 0, id: 0, im: 0, m: '', smv: 0, cr: 0, sp: 0, cob: null, o: '', un: '', co: 0, c1: 0, oe: 0, em: 0, cm: 0 };
}

export function recalcular(b: FilaBase, vivo?: Vivo): FilaBase {
  if (!vivo) return { ...b };
  if (b.g === 'nv') {
    const vp = Math.max(0, vivo.stock) * vivo.costo;
    const oe = Math.max(0, vivo.oc);
    return { ...b, u: r2(Math.max(0, vivo.stock)), v: r2(vp), oe: r2(oe), pos: r2(Math.max(0, vivo.stock) + oe), oc: r2(oe * vivo.costo), co: r2(vivo.costo), im: 0, m: '', smv: 0 };
  }
  const costo = vivo.costo > 0 ? vivo.costo : b.co || 0;
  const u = Math.max(0, vivo.stock);
  const oe = Math.max(0, vivo.oc);
  const vp = u * costo;
  const pos = u + oe;
  const k = b.co > 0 && costo > 0 ? costo / b.co : 1; // los $ de la política se reescalan con el costo de hoy
  const enPolitica = GRUPOS_POLITICA.includes(b.g);
  let g: Grupo = b.g;
  if (enPolitica) g = u < b.ss ? 'ss' : pos < b.pp ? 'rop' : pos <= b.pp + b.c1 ? 'ok' : 'ex';
  else if (b.g === 'sc' || b.g === 'no') g = u > 0 ? 'sc' : 'no';
  // Inmovilizado: lo marcado sin movimiento o discontinuado es todo el stock; con política, lo que pasa del máximo (punto de pedido + 1 mes).
  const fijo = b.m === 'sinmov' || b.m === 'disc';
  let im = 0;
  let m: Motivo = '';
  if (fijo || g === 'sc') {
    im = vp;
    m = fijo ? b.m : '';
  } else if (g === 'ex') {
    im = Math.max(0, Math.min(pos - (b.pp + b.c1), u)) * costo;
    m = b.cm > 0 && im / costo / b.cm < 12 ? 'abs' : 'noabs';
  }
  return {
    ...b, g, u: r2(u), v: r2(vp), oe: r2(oe), pos: r2(pos), oc: r2(oe * costo), co: r2(costo), im: r2(im), m,
    smv: m === 'sinmov' ? r2(vp) : 0, id: r2(b.id * k), cob: b.cm > 0 ? Math.round((u / b.cm) * 10) / 10 : null,
  };
}
