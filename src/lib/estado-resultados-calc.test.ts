import { describe, expect, it } from 'vitest';
import { armarLineas, clasificar, esProductoFlete, mesesCerrados, sumasVacias, unDeCategoria } from './estado-resultados-calc';

describe('unDeCategoria', () => {
  it('mapea las categorías de Odoo a unidades', () => {
    expect(unDeCategoria('Colchones / Espuma')).toBe('colchones');
    expect(unDeCategoria('Colchones/bonificacion')).toBe('colchones');
    expect(unDeCategoria('Sillon / Lean')).toBe('living');
    expect(unDeCategoria('PI / Block Espuma')).toBe('block');
    expect(unDeCategoria('Reventa / Almohadas')).toBe('reventa');
    expect(unDeCategoria('Scrap')).toBe('otros');
    expect(unDeCategoria('Financiero')).toBeNull();
  });
  it('detecta los productos de flete', () => {
    expect(esProductoFlete('NOTA DE CREDITO FLETE')).toBe(true);
    expect(esProductoFlete('FLETE CLIENTES')).toBe(true);
    expect(esProductoFlete('COLCHON FLETERO')).toBe(false);
  });
});

describe('clasificar', () => {
  const nov = '2026-11';
  it('mano de obra: directa por sector de línea, indirecta si no', () => {
    expect(clasificar({ cuenta: '4.2.0.90.001 SUELDOS Y JORNALES', sector: 'LIVING' }, nov)).toMatchObject({ destino: 'mod', directo: 'living' });
    expect(clasificar({ cuenta: '4.2.0.90.001 SUELDOS Y JORNALES', sector: 'ESPUMADO' }, nov)).toMatchObject({ destino: 'mod', directo: 'colchones' });
    expect(clasificar({ cuenta: '4.2.0.90.001 SUELDOS Y JORNALES', sector: 'FINANZAS' }, nov)).toMatchObject({ destino: 'moi', reparto: 'facturacion' });
  });
  it('desde 2027 los sueldos por área son mano de obra; en 2026 no cambia nada', () => {
    const ene = '2027-01';
    expect(clasificar({ cuenta: '4.2.0.10.023 SUELDOS PRODUCCION', sector: 'LIVING' }, ene)).toMatchObject({ destino: 'mod', directo: 'living' });
    expect(clasificar({ cuenta: '4.2.0.10.023 SUELDOS PRODUCCION', sector: 'MANTENIMIENTO' }, ene).destino).toBe('moi');
    expect(clasificar({ cuenta: '4.2.0.30.009 SUELDOS ADMINISTRACION', sector: 'FINANZAS' }, ene).destino).toBe('moi');
    expect(clasificar({ cuenta: '4.2.0.80.001 SUELDO LOGISTICA', sector: 'TRANSPORTE PROPIO' }, ene).destino).toBe('logistica');
    expect(clasificar({ cuenta: '4.2.0.30.013 INDEMNIZACION ADMINISTRACION', sector: 'FINANZAS' }, ene)).toMatchObject({ destino: 'costo_fijo', reparto: 'masa_salarial' });
    expect(clasificar({ cuenta: '4.2.0.10.018 SEGURO DE VIDA PRODUCCION', sector: 'LIVING' }, nov).destino).toBe('costo_fijo');
  });
  it('transporte va a logística con cualquier cuenta', () => {
    expect(clasificar({ cuenta: '4.2.0.90.001 SUELDOS Y JORNALES', sector: 'TRANSPORTE PROPIO' }, nov).destino).toBe('logistica');
    expect(clasificar({ cuenta: '4.2.0.80.008 ALQUILER DE CAMIONES', sector: 'TRANSPORTE DE TERCEROS' }, nov).destino).toBe('logistica');
  });
  it('excluye lo que no es gasto y las compras de materia prima', () => {
    expect(clasificar({ cuenta: '1.2.0.10.007 MEJORAS INMUEBLES', sector: 'GASTOS GENERALES' }, nov).destino).toBe('excluida');
    expect(clasificar({ cuenta: '4.2.0.10.029 COMPRA DE MATERIA PRIMA', sector: 'COMPRAS MATERIA PRIMA' }, nov).destino).toBe('excluida');
  });
  it('costo fijo: por la regla de la cuenta aunque tenga sector de línea (como Anto)', () => {
    expect(clasificar({ cuenta: '4.2.0.10.027 MATERIALES PARA PRODUCCION', sector: 'COLCHONES' }, nov)).toMatchObject({ destino: 'costo_fijo', directo: null, reparto: 'masa_salarial' });
    expect(clasificar({ cuenta: '4.2.0.50.002 INTERESES POR DESCUENTO', sector: 'FINANZAS' }, nov)).toMatchObject({ destino: 'costo_fijo', reparto: 'facturacion' });
    expect(clasificar({ cuenta: '4.2.0.10.037 PROTOTIPOS', sector: 'DISEÑO' }, nov)).toMatchObject({ destino: 'costo_fijo', directo: 'living' });
    expect(clasificar({ cuenta: '4.2.0.10.019 INSUMOS VARIOS', sector: 'COLCHONES' }, nov).motivo).toMatch(/sin reparto/);
  });
  it('intereses a clientes solo desde abril 2026', () => {
    expect(clasificar({ cuenta: '4.1.0.20.006 INTERESES A CLIENTES', sector: 'FINANZAS' }, '2026-04').destino).toBe('intereses');
    expect(clasificar({ cuenta: '4.1.0.20.006 INTERESES A CLIENTES', sector: 'FINANZAS' }, '2026-03').destino).toBe('excluida');
  });
});

describe('armarLineas', () => {
  it('aplica las fórmulas del ER', () => {
    const s = sumasVacias();
    s.ventas.colchones = 1000;
    s.flete.colchones = 100;
    s.mp.colchones = 400;
    s.mod.colchones = 100;
    s.cfFacturacionRepartido.colchones = 150;
    s.moiRepartido.colchones = 50;
    s.logisticaRepartido.colchones = 100;
    s.unidades.colchones = 10;
    const l = Object.fromEntries(armarLineas(s).map((x) => [x.clave, x.valores]));
    expect(l.contrib!.colchones).toBe(500);
    expect(l.pct_contrib!.colchones).toBe(50);
    expect(l.ganancia!.colchones).toBe(300); // 500 + 100 − 150 − 50 − 100
    expect(l.pct_rent!.colchones).toBeCloseTo((300 / 1100) * 100);
    expect(l.ticket!.colchones).toBe(100);
    expect(l.mp!.colchones).toBe(-400);
  });
});

describe('mesesCerrados', () => {
  it('no cuenta el mes en curso', () => {
    expect(mesesCerrados(2026, '2026-12-29')).toBe(11);
    expect(mesesCerrados(2025, '2026-12-29')).toBe(12);
    expect(mesesCerrados(2027, '2027-01-05')).toBe(0);
    expect(mesesCerrados(2028, '2027-01-05')).toBe(0);
  });
});
