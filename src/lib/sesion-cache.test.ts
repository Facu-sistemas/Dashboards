import { describe, expect, it } from 'vitest';
import { SESION_TTL_MS, claveSesion, guardarSesion, leerSesion, olvidarSesion } from './sesion-cache';

const T0 = 1_800_000_000_000;
const UNA_HORA = 3_600_000;

describe('claveSesion', () => {
  it('usa solo las cookies de Supabase, sin importar el orden', () => {
    expect(claveSesion('a=1; sb-x-auth-token.1=B; sb-x-auth-token.0=A')).toBe(claveSesion('sb-x-auth-token.0=A; sb-x-auth-token.1=B; z=2'));
  });
  it('sesiones distintas dan claves distintas', () => {
    expect(claveSesion('sb-x=A')).not.toBe(claveSesion('sb-x=B'));
  });
  it('sin cookies de sesión no hay clave', () => {
    expect(claveSesion(null)).toBeNull();
    expect(claveSesion('tema=oscuro')).toBeNull();
  });
});

describe('memoria de sesión', () => {
  it('devuelve lo guardado hasta que pasa el TTL', () => {
    guardarSesion('k1', 'ana', T0 + UNA_HORA, T0);
    expect(leerSesion('k1', T0 + SESION_TTL_MS - 1)).toBe('ana');
    expect(leerSesion('k1', T0 + SESION_TTL_MS)).toBeUndefined();
  });
  it('no guarda si el token está por renovarse', () => {
    guardarSesion('k2', 'ana', T0 + 100_000, T0);
    expect(leerSesion('k2', T0)).toBeUndefined();
  });
  it('corta antes del TTL si el token se renueva antes', () => {
    guardarSesion('k3', 'ana', T0 + 150_000, T0);
    expect(leerSesion('k3', T0 + 29_000)).toBe('ana');
    expect(leerSesion('k3', T0 + 30_000)).toBeUndefined();
  });
  it('al salir se olvida', () => {
    guardarSesion('k4', 'ana', T0 + UNA_HORA, T0);
    olvidarSesion('k4');
    expect(leerSesion('k4', T0)).toBeUndefined();
  });
});
