import { describe, expect, it } from 'vitest';
import { armarSeguimiento, porLinea, type Auditoria } from './s5-calc';

const a = (tipo: Auditoria['tipo'], area: string, fecha: string, manual: number): Auditoria => ({
  id: `${area}-${fecha}`, tipo, area, fecha, auditor: '', responsable: '', puntajes: {}, manual, observaciones: '',
});

describe('seguimiento 5S: cada mes cuenta solo lo auditado', () => {
  const seg = armarSeguimiento([
    a('interior', 'Área carpintería', '2026-11-19', 40),
    a('interior', 'Almacén', '2026-11-26', 50),
    a('exterior', 'Carga de camiones', '2026-11-26', 90),
    a('exterior', 'Norte', '2026-12-28', 56),
    a('exterior', 'Sur', '2026-12-28', 62),
  ]);

  it('no arrastra áreas ni sectores de meses anteriores', () => {
    const s3 = porLinea(seg, '3s');
    expect(s3.promedios['2026-12']).toBe(59);
    expect(s3.filas.find((f) => f.area === 'Área carpintería')!.meses['2026-12']).toBeUndefined();
  });

  it('una línea sin auditorías en el mes conserva la columna, sin promedio', () => {
    const s4 = porLinea(seg, '4s');
    expect(s4.meses).toEqual(['2026-11', '2026-12']);
    expect(s4.promedios['2026-12']).toBeNull();
  });
});
