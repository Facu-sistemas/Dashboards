import { describe, expect, it } from 'vitest';
import {
  aHoraArgentina,
  aHoras,
  alertasPersona,
  aPagar,
  aplicarExcepcion,
  cuentaDia,
  quincenaAnterior,
  truncarHoras,
  tiempoExtraDia,
  tipoDia,
  totalQuincena,
  type DiaParaAlertas,
  type DiaParaTotal,
  type FichadaArg,
} from './rrhh-horas-extras-reglas';

// Casos del plan `docs/Plan_tab_horas_extras_para_Facu.md` (fichadas reales de Odoo, 2Q nov 2026) y del pedido de RRHH.

const seg = (t: string) => {
  const [h, m, s] = t.split(':').map(Number);
  return h! * 3600 + m! * 60 + (s ?? 0);
};
/** Fichada en hora argentina; salida null = sin check_out; `fechaSalida` para las que cruzan de día. */
const f = (fecha: string, entrada: string, salida: string | null, fechaSalida = fecha): FichadaArg => ({
  entrada: { fecha, seg: seg(entrada) },
  salida: salida === null ? null : { fecha: fechaSalida, seg: seg(salida) },
});
const sinFeriados = new Set<string>();
const feriados2Qnov = new Set(['2026-11-23']);
/** Horas decimales -> segundos (para armar totales de la tabla de B.4). */
const hs = (h: number) => Math.round(h * 3600);

describe('B.1 tipoDia', () => {
  it('distingue hábil, sábado, domingo y feriado', () => {
    expect(tipoDia('2026-11-20', sinFeriados)).toBe('habil');
    expect(tipoDia('2026-11-07', sinFeriados)).toBe('sabado');
    expect(tipoDia('2026-11-08', sinFeriados)).toBe('domingo');
    expect(tipoDia('2026-11-23', feriados2Qnov)).toBe('feriado');
  });
});

describe('aHoraArgentina', () => {
  it('pasa el UTC de Odoo a la hora argentina (UTC−3)', () => {
    expect(aHoraArgentina('2026-11-20 17:18:00')).toEqual({ fecha: '2026-11-20', seg: seg('14:18:00') });
    expect(aHoraArgentina('2026-11-21 01:30:00')).toEqual({ fecha: '2026-11-20', seg: seg('22:30:00') });
  });
});

describe('B.2 tiempoExtraDia', () => {
  it('T1 Dotta 418, 20/11: salida − 14:18; llegar antes no suma', () => {
    const r = tiempoExtraDia('2026-11-20', [f('2026-11-20', '05:41:57', '16:50:08')], 'habil');
    expect(r.error).toBeNull();
    expect(r.segundos).toBe(seg('02:32:08'));
    expect(aHoras(r.segundos)).toBe(2.5356);
  });

  it('T2 Rossi 482, 30/11: no descuenta la llegada tarde', () => {
    const r = tiempoExtraDia('2026-11-30', [f('2026-11-30', '06:06:40', '15:55:18')], 'habil');
    expect(aHoras(r.segundos)).toBe(1.6217);
  });

  it('T3 Rossi 482, 25/11: menos de 30 min no cuenta', () => {
    const r = tiempoExtraDia('2026-11-25', [f('2026-11-25', '05:59:25', '14:31:57')], 'habil');
    expect(aHoras(r.segundos)).toBe(0.2325);
    expect(cuentaDia(r.segundos)).toBe(false);
  });

  it('T4 Monges 738, 16/11: 30 min 9 s pasa el mínimo', () => {
    const r = tiempoExtraDia('2026-11-16', [f('2026-11-16', '05:50:07', '14:48:09')], 'habil');
    expect(r.segundos).toBe(30 * 60 + 9);
    expect(aHoras(r.segundos)).toBe(0.5025);
    expect(cuentaDia(r.segundos)).toBe(true);
  });

  it('T5 Grande 740, 19/11: borde, 0,5006 h', () => {
    const r = tiempoExtraDia('2026-11-19', [f('2026-11-19', '06:54:49', '14:48:02')], 'habil');
    expect(aHoras(r.segundos)).toBe(0.5006);
    expect(cuentaDia(r.segundos)).toBe(true);
  });

  it('T6 Coronel 459, 25/11: con varios registros vale la última salida', () => {
    const r = tiempoExtraDia('2026-11-25', [f('2026-11-25', '06:02:45', '10:00:00'), f('2026-11-25', '10:30:00', '15:38:41')], 'habil');
    expect(aHoras(r.segundos)).toBe(1.3447);
  });

  it('T7 Coronel 459, 30/11: sin salida da 0 y error', () => {
    const r = tiempoExtraDia('2026-11-30', [f('2026-11-30', '15:30:16', null)], 'habil');
    expect(r.segundos).toBe(0);
    expect(r.error?.codigo).toBe('sin_salida');
    expect(r.error?.nivel).toBe('error');
  });

  it('T8 Usandivares 74, sábado 07/11: salida 14:18:00 exacta da 0 y error', () => {
    const r = tiempoExtraDia('2026-11-07', [f('2026-11-07', '05:56:07', '14:18:00')], 'sabado');
    expect(r.segundos).toBe(0);
    expect(r.error?.codigo).toBe('salida_cargada_finde');
  });

  it('T9 feriado 23/11: cuenta todo lo trabajado', () => {
    const r = tiempoExtraDia('2026-11-23', [f('2026-11-23', '06:00:00', '12:00:00')], 'feriado');
    expect(aHoras(r.segundos)).toBe(6);
  });

  it('T10 sábado desde la entrada real (pregunta 66 abierta)', () => {
    const r = tiempoExtraDia('2026-11-28', [f('2026-11-28', '05:50:00', '11:50:00')], 'sabado');
    expect(aHoras(r.segundos)).toBe(6);
  });

  it('sábado con dos tramos: se suman', () => {
    const r = tiempoExtraDia('2026-11-28', [f('2026-11-28', '06:00:00', '09:00:00'), f('2026-11-28', '09:30:00', '12:00:00')], 'sabado');
    expect(aHoras(r.segundos)).toBe(5.5);
  });

  it('una fichada que cierra en otra fecha da 0 y error', () => {
    const r = tiempoExtraDia('2026-11-20', [f('2026-11-20', '06:00:00', '14:30:00', '2026-11-23')], 'habil');
    expect(r.segundos).toBe(0);
    expect(r.error?.codigo).toBe('cruza_dias');
  });

  it('salida antes de las 14:18 en día hábil: 0 sin error', () => {
    const r = tiempoExtraDia('2026-11-20', [f('2026-11-20', '06:00:00', '13:00:00')], 'habil');
    expect(r).toEqual({ segundos: 0, error: null });
  });
});

describe('B.3 cuentaDia', () => {
  it('30:00 justos cuentan; 29:59 no', () => {
    expect(cuentaDia(1800)).toBe(true);
    expect(cuentaDia(1799)).toBe(false);
  });
});

describe('B.4 totalQuincena y truncado R4', () => {
  it.each([
    ['418 Dotta', 15.18, 15],
    ['482 Rossi', 11.93, 11],
    ['74 Usandivares', 8.75, 8],
    ['738 Monges', 1.51, 1],
    ['701 Peyrano', 0.98, 1],
    ['604 Luque', 12.0, 12],
  ])('2Q nov %s: %s h -> %s', (_n, horas, base) => {
    expect(truncarHoras(hs(horas))).toBe(base);
  });

  it.each([
    [12.61, 12],
    [8.12, 8],
    [7.47, 7],
    [7.44, 7],
    [7.78, 7],
    [6.83, 6],
    [5.88, 5],
    [5.87, 5],
    [5.8, 5],
    [7.82, 7],
    [5.0, 5],
    [4.81, 4],
    [1.0, 1],
    [0.99, 1],
    [0.56, 0],
    [0.51, 0],
  ])('1Q nov con el truncado del 07/12: %s h -> %s', (horas, base) => {
    expect(truncarHoras(hs(horas))).toBe(base);
  });

  it('trunca: la media hora no sube y la hora justa sí cuenta', () => {
    expect(truncarHoras(hs(12.5))).toBe(12);
    expect(truncarHoras(seg('00:56:59'))).toBe(0);
    expect(truncarHoras(seg('00:57:00'))).toBe(1); // tolerancia de 3 min
    expect(truncarHoras(seg('01:00:00'))).toBe(1);
    expect(truncarHoras(seg('10:49:12'))).toBe(10);
  });

  it('suma solo los días que cuentan', () => {
    const dias: DiaParaTotal[] = [
      { tipo: 'habil', segundos: seg('00:31:00'), cuenta: true },
      { tipo: 'habil', segundos: seg('00:20:00'), cuenta: false },
      { tipo: 'habil', segundos: seg('01:00:00'), cuenta: true },
    ];
    expect(totalQuincena(dias)).toEqual({ segundos: seg('01:31:00'), horasExactas: 1.5167, base: 1 });
  });
});

describe('B.5 aplicarExcepcion', () => {
  const habil = (h: number): DiaParaTotal => ({ tipo: 'habil', segundos: hs(h), cuenta: true });
  const sabado = (h: number): DiaParaTotal => ({ tipo: 'sabado', segundos: hs(h), cuenta: true });

  it('sin excepción: la base (Dotta 2Q nov 15,18 -> 15)', () => {
    expect(aplicarExcepcion([habil(15.18)], null, false).calculado).toBe(15);
  });
  it('no_cobra: 0 (Coronel 11,06; Angulo 3,28)', () => {
    expect(aplicarExcepcion([habil(11.06)], 'no_cobra', false).calculado).toBe(0);
    expect(aplicarExcepcion([habil(3.28)], 'no_cobra', false).calculado).toBe(0);
  });
  it('solo_sabados con todo hábil: 0 (Girón 4,70; Bischoff 3,28 en la 2Q nov)', () => {
    expect(aplicarExcepcion([habil(4.7)], 'solo_sabados', false).calculado).toBe(0);
    expect(aplicarExcepcion([habil(3.28)], 'solo_sabados', false).calculado).toBe(0);
  });
  it('solo_sabados: Girón 1Q nov, sábado 5,79 h -> 5 (truncado)', () => {
    expect(aplicarExcepcion([habil(2.62), sabado(5.79)], 'solo_sabados', false).calculado).toBe(5);
  });
  it('mensualizado: 0', () => {
    expect(aplicarExcepcion([habil(3.47)], null, true).calculado).toBe(0);
  });
});

describe('B.6 aPagar', () => {
  it('sin ajuste: el calculado', () => {
    expect(aPagar(15, null)).toEqual({ valor: 15, origen: 'calculo' });
  });
  it('ajustes reales de la 1Q nov: Usandivares 13 -> 12, Monges 8 -> 6', () => {
    expect(aPagar(13, 12)).toEqual({ valor: 12, origen: 'persona' });
    expect(aPagar(8, 6)).toEqual({ valor: 6, origen: 'persona' });
  });
  it('un ajuste en 0 también es ajuste', () => {
    expect(aPagar(5, 0)).toEqual({ valor: 0, origen: 'persona' });
  });
});

describe('B.7 alertasPersona', () => {
  const dia = (p: Partial<DiaParaAlertas>): DiaParaAlertas => ({
    fecha: '2026-11-30',
    tipo: 'habil',
    segundos: 0,
    cuenta: false,
    error: null,
    tardeSeg: 0,
    salidaSeg: null,
    licencia: null,
    fichado: true,
    ...p,
  });
  const base = { excepcion: null, debeHs: 0, debeDetalle: '', horasExactas: 0, calculado: 0, aPagar: 0 } as const;

  it('tarde_y_extra: llegó tarde y pasó el mínimo el mismo día (T2 Rossi)', () => {
    const a = alertasPersona({ ...base, dias: [dia({ segundos: seg('01:37:18'), cuenta: true, tardeSeg: 400, salidaSeg: seg('15:55:18') })], horasExactas: 1.62 });
    expect(a.map((x) => x.codigo)).toEqual(['tarde_y_extra']);
    expect(a[0]!.detalle).toContain('6,7 min tarde');
    expect(a[0]!.detalle).toContain('15:55');
  });

  it('los errores de los días pasan a la persona', () => {
    const r = tiempoExtraDia('2026-11-30', [f('2026-11-30', '15:30:16', null)], 'habil');
    const a = alertasPersona({ ...base, dias: [dia({ error: r.error })] });
    expect(a.map((x) => [x.codigo, x.nivel])).toEqual([['sin_salida', 'error']]);
  });

  it('debe_horas solo si además tiene horas extras', () => {
    expect(alertasPersona({ ...base, dias: [], debeHs: 0.4, debeDetalle: 'llegadas tarde' }).length).toBe(0);
    expect(alertasPersona({ ...base, dias: [], debeHs: 0.4, debeDetalle: 'llegadas tarde', horasExactas: 2 })[0]!.codigo).toBe('debe_horas');
  });

  it('excepcion_con_horas: no_cobra con días que cuentan', () => {
    const a = alertasPersona({ ...base, excepcion: 'no_cobra', dias: [dia({ segundos: hs(1.34), cuenta: true })] });
    expect(a.map((x) => x.codigo)).toEqual(['excepcion_con_horas']);
  });

  it('excepcion_con_horas: solo_sabados avisa por los hábiles, no por el sábado', () => {
    expect(alertasPersona({ ...base, excepcion: 'solo_sabados', dias: [dia({ tipo: 'sabado', segundos: hs(5.79), cuenta: true })] }).length).toBe(0);
    expect(alertasPersona({ ...base, excepcion: 'solo_sabados', dias: [dia({ segundos: hs(2), cuenta: true })] })[0]!.codigo).toBe('excepcion_con_horas');
  });

  it('licencia_y_fichada y ajuste_mayor', () => {
    const a = alertasPersona({ ...base, dias: [dia({ licencia: 'Vacaciones' })], calculado: 3, aPagar: 4 });
    expect(a.map((x) => x.codigo)).toEqual(['licencia_y_fichada', 'ajuste_mayor']);
  });
});

describe('quincenaAnterior', () => {
  it('2Q -> 1Q del mismo mes y 1Q -> 2Q del mes anterior', () => {
    expect(quincenaAnterior('2026-11-16')).toEqual({ desde: '2026-11-01', hasta: '2026-11-15' });
    expect(quincenaAnterior('2026-12-01')).toEqual({ desde: '2026-11-16', hasta: '2026-11-30' });
    expect(quincenaAnterior('2026-01-01')).toEqual({ desde: '2025-12-16', hasta: '2025-12-31' });
    expect(quincenaAnterior('2026-03-01')).toEqual({ desde: '2026-02-16', hasta: '2026-02-28' });
  });
});
