import { describe, expect, it } from 'vitest';
import { cadenciaLatidoMs, enFranjaIntensa, enHorarioNocturno, msHastaProximoRefuerzo, umbralSinSenalMs } from './franjas-consulta';

// Argentina es UTC−3 todo el año: 09:00Z = 06:00 en Argentina.
const arg = (hhmmss: string) => new Date(`2026-12-04T${hhmmss}-03:00`);

describe('franjas de consulta', () => {
  it('las franjas son ±15 min de las 6:00 y las 14:18', () => {
    expect(enFranjaIntensa(arg('05:44:59'))).toBe(false);
    expect(enFranjaIntensa(arg('05:45:00'))).toBe(true);
    expect(enFranjaIntensa(arg('06:15:59'))).toBe(true);
    expect(enFranjaIntensa(arg('06:16:00'))).toBe(false);
    expect(enFranjaIntensa(arg('14:02:59'))).toBe(false);
    expect(enFranjaIntensa(arg('14:03:00'))).toBe(true);
    expect(enFranjaIntensa(arg('14:33:59'))).toBe(true);
    expect(enFranjaIntensa(arg('14:34:00'))).toBe(false);
    expect(enFranjaIntensa(arg('00:30:00'))).toBe(false);
  });

  it('la noche va de 18:00 a 5:00', () => {
    expect(enHorarioNocturno(arg('17:59:59'))).toBe(false);
    expect(enHorarioNocturno(arg('18:00:00'))).toBe(true);
    expect(enHorarioNocturno(arg('00:00:00'))).toBe(true);
    expect(enHorarioNocturno(arg('04:59:59'))).toBe(true);
    expect(enHorarioNocturno(arg('05:00:00'))).toBe(false);
  });

  it('cuenta hasta el próximo cambio a un ritmo más frecuente, incluso pasando la medianoche', () => {
    expect(msHastaProximoRefuerzo(arg('04:00:00'))).toBe(60 * 60_000);
    expect(msHastaProximoRefuerzo(arg('05:10:00'))).toBe(35 * 60_000);
    expect(msHastaProximoRefuerzo(arg('10:00:00'))).toBe((14 * 60 + 3 - 10 * 60) * 60_000);
    expect(msHastaProximoRefuerzo(arg('20:00:00'))).toBe((24 * 60 - 20 * 60 + 5 * 60) * 60_000);
  });

  it('el latido va cada minuto en las franjas, cada 3 min de día y cada hora de noche, sin pasarse del próximo cambio', () => {
    expect(cadenciaLatidoMs(arg('06:00:00'))).toBe(60_000);
    expect(cadenciaLatidoMs(arg('10:00:00'))).toBe(180_000);
    expect(cadenciaLatidoMs(arg('17:00:00'))).toBe(180_000);
    expect(cadenciaLatidoMs(arg('20:00:00'))).toBe(3_600_000);
    expect(cadenciaLatidoMs(arg('00:00:00'))).toBe(3_600_000);
    // La última de la noche cae antes de las 5:00 (a las 4:20 faltan 40 min).
    expect(cadenciaLatidoMs(arg('04:20:00'))).toBe(40 * 60_000);
    expect(cadenciaLatidoMs(arg('05:30:00'))).toBe(180_000);
    expect(cadenciaLatidoMs(arg('05:43:00'))).toBe(120_000);
    expect(cadenciaLatidoMs(arg('05:44:30'))).toBe(60_000);
    expect(cadenciaLatidoMs(arg('04:59:30'))).toBe(60_000);
  });

  it('el umbral de "sin señal" sigue la cadencia del último latido', () => {
    expect(umbralSinSenalMs(arg('06:00:00'))).toBe(150_000);
    expect(umbralSinSenalMs(arg('10:00:00'))).toBe(450_000);
    expect(umbralSinSenalMs(arg('22:00:00'))).toBe(9_000_000);
  });
});
