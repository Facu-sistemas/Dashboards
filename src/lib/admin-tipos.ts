/** Tipos y reglas de Administración compartidos entre servidor y navegador. */
import { AREAS } from './areas.config';

export interface Cartel {
  texto: string;
  tono: 'info' | 'aviso' | 'urgente';
  /** ISO; null = hasta que se saque a mano. */
  hasta: string | null;
  /** Identifica cada publicación: si alguien lo cerró y se publica otro, vuelve a aparecer. */
  id: string;
}

/** Clave "area/pestaña" → mensaje para los usuarios. */
export type Mantenimiento = Record<string, string>;

export interface ConfigWeb {
  cartel: Cartel | null;
  mantenimiento: Mantenimiento;
}

export interface CambioHistorial {
  id: number;
  en: string;
  actor: string;
  accion: string;
  cuenta: string;
  detalle: string;
}

export interface CorridaCron {
  cron: string;
  inicio: string;
  fin: string | null;
  ok: boolean | null;
  detalle: string;
}

export interface EstadoCron {
  cron: string;
  horarios: string[];
  estado: 'ok' | 'error' | 'corriendo' | 'cortado' | 'atrasado' | 'sin-datos';
  ultima: CorridaCron | null;
}

export interface EstadoServicio {
  nombre: string;
  ok: boolean;
  ms: number;
  error?: string;
}

/** Un rato en que la base no respondió. `fin` es la última vez que se comprobó que seguía sin responder. */
export interface CorteBase {
  inicio: string;
  fin: string;
  motivo: string;
}

export interface EstadoSistema {
  /** null = falta correr docs/base-cortes.sql. */
  cortes: CorteBase[] | null;
  servicios: EstadoServicio[];
  version: { commit: string; mensaje: string; rama: string } | null;
  /** null = falta correr docs/administracion-dev.sql. */
  crons: EstadoCron[] | null;
}

export interface UsoPestana {
  ruta: string;
  visitas: number;
  cuentas: string[];
  ultima: string;
}

export interface Presencia {
  userId: string;
  ruta: string;
  vistoEn: string;
}

/** El navegador avisa cada 3 min mientras la pestaña está a la vista: hasta 5 min sin aviso se cuenta como conectado. */
export const LATIDO_MS = 3 * 60_000;
export const CONECTADO_MS = 5 * 60_000;
export const DIAS_INACTIVA = 30;
/** Cada cuánto se vuelve a preguntar mientras la base no responde. */
export const REINTENTO_BASE_MS = 15_000;
/** Un navegador puede avisar de un corte hasta un día después (si lo apagaron en el medio). */
export const CORTE_VALIDO_MS = 24 * 3_600_000;

export const TODAS_LAS_PESTANAS = AREAS.flatMap((a) => a.tabs.map((t) => ({ ruta: `${a.slug}/${t.slug}`, area: a.name, nombre: t.name })));
const PESTANAS = new Map(TODAS_LAS_PESTANAS.map((t) => [t.ruta, t]));

export const esPestana = (ruta: string) => PESTANAS.has(ruta);

export function nombreRuta(ruta: string): string {
  const t = PESTANAS.get(ruta);
  if (t) return `${t.area} › ${t.nombre}`;
  return ruta === '' ? 'Inicio' : ruta.startsWith('admin') ? 'Administración' : ruta;
}

export function cartelVigente(cartel: Cartel | null, ahora = Date.now()): Cartel | null {
  if (!cartel?.texto) return null;
  return cartel.hasta && Date.parse(cartel.hasta) <= ahora ? null : cartel;
}

export const conectado = (vistoEn: string | null | undefined, ahora = Date.now()) => !!vistoEn && ahora - Date.parse(vistoEn) <= CONECTADO_MS;

/** Última señal de la cuenta: lo más nuevo entre el último ingreso con contraseña y la última pantalla abierta. */
export function ultimaActividad(ultimoIngreso: string | null, vistoEn: string | null): string | null {
  if (!ultimoIngreso || !vistoEn) return ultimoIngreso ?? vistoEn;
  return Date.parse(ultimoIngreso) > Date.parse(vistoEn) ? ultimoIngreso : vistoEn;
}

export function inactiva(ultima: string | null, ahora = Date.now()): boolean {
  return !ultima || ahora - Date.parse(ultima) > DIAS_INACTIVA * 86_400_000;
}

export function haceCuanto(iso: string, ahora = Date.now()): string {
  const min = Math.floor((ahora - Date.parse(iso)) / 60_000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}

const TOLERANCIA_CRON_MS = 90 * 60_000; // Vercel puede atrasar un cron hasta una hora.
const CORTE_CRON_MS = 2 * 60_000; // El límite de una función es 60 s: pasado esto sin terminar, se cortó.

/** Última hora UTC en que tendría que haber corrido un cron diario ("m h * * *"). */
export function ultimaPrevista(horario: string, ahora: number): number {
  const [m, h] = horario.split(' ').map(Number);
  const d = new Date(ahora);
  const hoy = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
  return hoy <= ahora ? hoy : hoy - 86_400_000;
}

export function estadoCron(cron: string, horarios: string[], corridas: CorridaCron[], ahora = Date.now()): EstadoCron {
  const propias = corridas.filter((c) => c.cron === cron).sort((a, b) => Date.parse(b.inicio) - Date.parse(a.inicio));
  const ultima = propias[0] ?? null;
  const base = { cron, horarios, ultima };
  if (!ultima) return { ...base, estado: 'sin-datos' };
  // Atrasado: pasó la hora prevista (más la tolerancia) y no hay ninguna corrida desde entonces.
  const prevista = Math.max(...horarios.map((h) => ultimaPrevista(h, ahora - TOLERANCIA_CRON_MS)));
  if (Date.parse(ultima.inicio) < prevista - 60_000) return { ...base, estado: 'atrasado' };
  if (!ultima.fin) return { ...base, estado: ahora - Date.parse(ultima.inicio) > CORTE_CRON_MS ? 'cortado' : 'corriendo' };
  return { ...base, estado: ultima.ok ? 'ok' : 'error' };
}
