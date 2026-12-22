import { describe, expect, it } from 'vitest';
import { numero, parseCsv, parsearMadera, parsearPoliester } from './scrap-sheets';
import { evolutivoAnual, maderaTotales, poliesterTotales, rangoDe } from './scrap-calc';

// Recortes de las hojas reales (CSV de Google, sin títulos de columnas).
const MADERA = `"","","","","MEDIDAS DE REFERENCIA","","","CÓMO SE CALCULA","","","",""
"","","","","1x2x244","1,7","","","","","",""
"","","","","1x3x244","2,1","","LISTONES","","","",""
"","","","","1x2x152","1","","Peso de 1 pie² (promedio de los pesos de referencia)","1,18 kg","","",""
"16/12/2026","37,6","","","","","","","","","",""
"16/12/2026","","37,6","","","","","PLACAS (CHAPADUR + MDF)","","","",""
"17/12/2026","6,2","","","","","","Chapadur 3 mm (muestra 77 × 55 cm, 1,30 kg)","3,07 kg","","",""
"18/12/2026","36,6","","","","","","MDF 15 mm (muestra 49,3 × 28,6 cm, 1,50 kg)","10,64 kg","","",""
"18/12/2026","5,5","","","","","","MDF 9 mm (muestra 65,1 × 37 cm, 1,70 kg)","7,06 kg","","",""
"","","","","","","","TOTAL DEL MES ACTUAL","","","",""
"","","","","","","","Mes","12/2026","","",""`;

const POLI = `"","20/07/2026","","","","","","","","","","","","","","","","","",""
"1/07/2026","59,1","116,7","69,7","10,7","720,1152","1092,1484","1872,2544","120,0192","7,58%","9,65%","3,59%","8,19%","6,31%","","","Amarillo","6,12%"
"1/08/2026","123","261,8","177,1","38","1440,2304","2184,2968","5304,7208","240,0384","7,87%","10,70%","3,23%","13,67%","6,14%","▼ bajó"
"1/12/2026","0","57,7","78,9","19,8","0","0","0","0","","100,00%","100,00%","100,00%","100,00%","▲ subió"`;

describe('lectura de las hojas', () => {
  it('numero entiende la coma decimal', () => {
    expect(numero('85,9')).toBe(85.9);
    expect(numero('12,2%')).toBe(12.2);
    expect(numero('')).toBeNull();
  });
  it('madera: pesadas por día (se suman las del mismo día) y factores de conversión', () => {
    const m = parsearMadera(parseCsv(MADERA));
    expect(m.dias).toEqual([
      { fecha: '2026-12-16', listonesKg: 37.6, placasKg: 37.6 },
      { fecha: '2026-12-17', listonesKg: 6.2, placasKg: 0 },
      { fecha: '2026-12-18', listonesKg: 42.1, placasKg: 0 },
    ]);
    expect(m.kgPorPie2).toBe(1.18);
    expect(m.kgPorM2).toEqual({ chapadur: 3.07, mdf15: 10.64, mdf9: 7.06 });
  });
  it('poliéster: una fila por mes con desperdicio y consumo por tipo', () => {
    const p = parsearPoliester(parseCsv(POLI));
    expect(p.map((x) => x.mes)).toEqual(['2026-07', '2026-08', '2026-12']);
    expect(p[0]!.desperdicioKg).toEqual([59.1, 116.7, 69.7, 10.7]);
    expect(p[0]!.consumoKg[0]).toBeCloseTo(720.1152);
  });
});

describe('cuentas', () => {
  const madera = parsearMadera(parseCsv(MADERA));
  const poli = parsearPoliester(parseCsv(POLI));
  it('rangoDe: mes, trimestre y fechas', () => {
    expect(rangoDe({ anio: 2026, periodo: 'M1', del: '', al: '' }, '2026-12-21')).toEqual({ del: '2026-02-01', al: '2026-02-28' });
    expect(rangoDe({ anio: 2026, periodo: 'T4', del: '', al: '' }, '2026-12-21')).toEqual({ del: '2026-10-01', al: '2026-12-31' });
    expect(rangoDe({ anio: 2026, periodo: 'ACU', del: '', al: '' }, '2026-12-21')).toEqual({ del: '2026-01-01', al: '2026-12-21' });
    expect(rangoDe({ anio: 2026, periodo: 'M0', del: '2026-12-17', al: '' }, '2026-12-21')).toEqual({ del: '2026-12-17', al: '2026-12-21' });
  });
  const consumo = [
    { fecha: '2026-12-16', pie2: 1000, placasKg: 500 },
    { fecha: '2026-12-17', pie2: 500, placasKg: 0 },
    { fecha: '2026-12-30', pie2: 9999, placasKg: 9999 },
  ];
  it('madera: desperdicio de la hoja ÷ consumo de Odoo de los mismos días', () => {
    const t = maderaTotales(madera, consumo, { del: '2026-12-16', al: '2026-12-17' });
    expect(t.kg).toBeCloseTo(81.4);
    expect(t.pie2).toBeCloseTo((37.6 + 6.2) / 1.18);
    expect(t.pctListones!).toBeCloseTo(((37.6 + 6.2) / 1.18 / 1500) * 100);
    expect(t.pctPlacas!).toBeCloseTo((37.6 / 500) * 100);
    expect(maderaTotales(madera, [], { del: '2026-12-01', al: '2026-12-31' }).pctListones).toBeNull();
  });
  it('poliéster: % como la hoja (desperdicio ÷ (consumo + desperdicio)) y sin % si falta el consumo', () => {
    const jul = poliesterTotales(poli, { del: '2026-07-01', al: '2026-07-31' });
    expect(jul.pctPorTipo[0]!).toBeCloseTo(7.58, 2);
    expect(jul.pct!).toBeCloseTo(6.31, 2);
    const dic = poliesterTotales(poli, { del: '2026-12-01', al: '2026-12-31' });
    expect(dic.pct).toBeNull();
    expect(dic.mesesSinConsumo).toEqual(['2026-12']);
    expect(dic.desperdicioTotalKg).toBeCloseTo(156.4);
  });
  it('evolutivo: 12 meses con el total de madera + poliéster', () => {
    const e = evolutivoAnual(madera, consumo, poli, 2026);
    expect(e).toHaveLength(12);
    expect(e[7]!.poliesterKg).toBeCloseTo(599.9);
    expect(e[11]!.maderaKg).toBeCloseTo(85.9 + 37.6);
  });
});
