import { describe, expect, it } from 'vitest';
import { leerTerminoPago } from './termino-pago';

describe('leerTerminoPago', () => {
  it('anticipado, contado y plazos', () => {
    expect(leerTerminoPago('PROVEEDORES - Pago anticipado')).toEqual({ anticipado: true, dias: 0 });
    expect(leerTerminoPago('PROVEEDORES - Contado')).toEqual({ anticipado: false, dias: 0 });
    expect(leerTerminoPago('PROVEEDORES - 45 dias')).toEqual({ anticipado: false, dias: 45 });
    expect(leerTerminoPago('PROVEEDORES - 30/60 dias')).toEqual({ anticipado: false, dias: 45 });
    expect(leerTerminoPago('30, 60 , 90, 120, 150 y 180 dias')).toEqual({ anticipado: false, dias: 105 });
    expect(leerTerminoPago('Contado Maximo 15 dias fecha factura')).toEqual({ anticipado: false, dias: 15 });
    expect(leerTerminoPago('Immediate Payment')).toEqual({ anticipado: false, dias: 0 });
  });
  it('sin dato', () => {
    expect(leerTerminoPago('')).toBeNull();
    expect(leerTerminoPago(null)).toBeNull();
    expect(leerTerminoPago('Presupuesto')).toBeNull();
  });
});
