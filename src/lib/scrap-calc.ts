import type { ConsumoMaderaDia, Madera, PoliesterMes } from './scrap-sheets';

/** Cuentas del tablero de Scrap, sin red: reciben lo que leyó scrap-sheets y el rango que se eligió en pantalla. */

export interface Rango {
  del: string;
  al: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** 'M<i>' un mes (i de 0 a 11), 'T<n>' un trimestre, 'ACU' de enero a hoy; o las fechas Desde/Hasta si están cargadas. */
export function rangoDe(v: { anio: number; periodo: string; del: string; al: string }, hoy: string): Rango {
  if (v.del || v.al) {
    const al = v.al || hoy;
    const del = v.del || `${al.slice(0, 4)}-01-01`;
    return del <= al ? { del, al } : { del: al, al: del };
  }
  const y = v.anio;
  if (v.periodo === 'ACU') return { del: `${y}-01-01`, al: y === Number(hoy.slice(0, 4)) ? hoy : `${y}-12-31` };
  if (v.periodo.startsWith('T')) {
    const t = Number(v.periodo.slice(1));
    const m1 = (t - 1) * 3 + 1;
    return { del: `${y}-${pad(m1)}-01`, al: `${y}-${pad(m1 + 2)}-${ultimoDia(y, m1 + 2)}` };
  }
  const m = Number(v.periodo.slice(1)) + 1;
  return { del: `${y}-${pad(m)}-01`, al: `${y}-${pad(m)}-${ultimoDia(y, m)}` };
}

export function mesesDelRango(r: Rango): string[] {
  const out: string[] = [];
  let y = Number(r.del.slice(0, 4));
  let m = Number(r.del.slice(5, 7));
  const fin = r.al.slice(0, 7);
  while (`${y}-${pad(m)}` <= fin) {
    out.push(`${y}-${pad(m)}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export interface MaderaTotales {
  listonesKg: number;
  placasKg: number;
  /** Desperdicio total de madera en kg (listones + placas). */
  kg: number;
  /** Desperdicio de listones en pie²: kg ÷ peso de 1 pie² de la hoja. */
  pie2: number;
  consumoPie2: number;
  consumoPlacasKg: number;
  /** % de desperdicio de listones = pie² de desperdicio ÷ pie² consumidos (Odoo). null si Odoo no tiene consumo en el rango. */
  pctListones: number | null;
  /** % de desperdicio de placas = kg de desperdicio ÷ kg consumidos (Odoo, m² × kg por m²). */
  pctPlacas: number | null;
}

/** Madera del rango, día por día: el desperdicio de la hoja y el consumo de Odoo de los mismos días. */
export function maderaTotales(m: Madera, consumo: ConsumoMaderaDia[], r: Rango): MaderaTotales {
  const enRango = (f: string) => f >= r.del && f <= r.al;
  const dias = m.dias.filter((d) => enRango(d.fecha));
  const listonesKg = dias.reduce((s, d) => s + d.listonesKg, 0);
  const placasKg = dias.reduce((s, d) => s + d.placasKg, 0);
  const cons = consumo.filter((c) => enRango(c.fecha));
  const consumoPie2 = cons.reduce((s, c) => s + c.pie2, 0);
  const consumoPlacasKg = cons.reduce((s, c) => s + c.placasKg, 0);
  const pie2 = m.kgPorPie2 > 0 ? listonesKg / m.kgPorPie2 : 0;
  return {
    listonesKg,
    placasKg,
    kg: listonesKg + placasKg,
    pie2,
    consumoPie2,
    consumoPlacasKg,
    pctListones: consumoPie2 > 0 ? (pie2 / consumoPie2) * 100 : null,
    pctPlacas: consumoPlacasKg > 0 ? (placasKg / consumoPlacasKg) * 100 : null,
  };
}

/** % de desperdicio del poliéster como lo calcula la hoja: desperdicio ÷ (consumo + desperdicio). null si el consumo no está cargado. */
export function pctPoliester(desperdicio: number, consumo: number): number | null {
  return consumo > 0 ? (desperdicio / (consumo + desperdicio)) * 100 : null;
}

export interface PoliesterTotales {
  desperdicioKg: number[];
  consumoKg: number[];
  desperdicioTotalKg: number;
  /** Desperdicio y consumo de los meses que cuentan para el %: el desperdicio de un mes sin consumo queda afuera. */
  desperdicioConConsumoKg: number;
  consumoTotalKg: number;
  /** % por tipo y total, solo con los meses que tienen consumo cargado. */
  pctPorTipo: (number | null)[];
  pct: number | null;
  /** Meses del rango que entran (la hoja es mensual: un mes entra aunque el rango lo cubra a medias). */
  meses: string[];
  /** Meses con desperdicio pero sin consumo: no entran en el %. */
  mesesSinConsumo: string[];
}

export function poliesterTotales(p: PoliesterMes[], r: Rango): PoliesterTotales {
  const meses = new Set(mesesDelRango(r));
  const filas = p.filter((x) => meses.has(x.mes));
  const n = 4;
  const desp = Array.from({ length: n }, (_, i) => filas.reduce((s, f) => s + (f.desperdicioKg[i] ?? 0), 0));
  const conConsumo = filas.map((f) => ({ ...f, desperdicioKg: f.desperdicioKg.map((d, i) => ((f.consumoKg[i] ?? 0) > 0 ? d : 0)) }));
  const despPct = Array.from({ length: n }, (_, i) => conConsumo.reduce((s, f) => s + (f.desperdicioKg[i] ?? 0), 0));
  const cons = Array.from({ length: n }, (_, i) => filas.reduce((s, f) => s + (f.consumoKg[i] ?? 0), 0));
  const sumDespPct = despPct.reduce((s, x) => s + x, 0);
  const sumCons = cons.reduce((s, x) => s + x, 0);
  return {
    desperdicioKg: desp,
    consumoKg: cons,
    desperdicioTotalKg: desp.reduce((s, x) => s + x, 0),
    desperdicioConConsumoKg: sumDespPct,
    consumoTotalKg: sumCons,
    pctPorTipo: despPct.map((d, i) => pctPoliester(d, cons[i]!)),
    pct: pctPoliester(sumDespPct, sumCons),
    meses: filas.map((f) => f.mes),
    mesesSinConsumo: filas.filter((f) => f.consumoKg.every((c) => !(c > 0)) && f.desperdicioKg.some((d) => d > 0)).map((f) => f.mes),
  };
}

export interface PuntoMensual {
  mes: string;
  maderaKg: number;
  poliesterKg: number;
  totalKg: number;
  poliesterPct: number | null;
  poliesterPctPorTipo: (number | null)[];
  maderaPctListones: number | null;
  maderaPctPlacas: number | null;
}

/** Los 12 meses del año para el evolutivo (cada mes entero). */
export function evolutivoAnual(madera: Madera, consumoMadera: ConsumoMaderaDia[], poliester: PoliesterMes[], anio: number): PuntoMensual[] {
  return Array.from({ length: 12 }, (_, i) => {
    const mes = `${anio}-${pad(i + 1)}`;
    const r = { del: `${mes}-01`, al: `${mes}-${pad(ultimoDia(anio, i + 1))}` };
    const m = maderaTotales(madera, consumoMadera, r);
    const p = poliesterTotales(poliester, r);
    return {
      mes,
      maderaKg: m.kg,
      poliesterKg: p.desperdicioTotalKg,
      totalKg: m.kg + p.desperdicioTotalKg,
      poliesterPct: p.pct,
      poliesterPctPorTipo: p.pctPorTipo,
      maderaPctListones: m.pctListones,
      maderaPctPlacas: m.pctPlacas,
    };
  });
}
