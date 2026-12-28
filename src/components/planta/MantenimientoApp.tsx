import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { ThOrden, ordenarFilas, useOrden } from '@/components/rrhh/ordenar';
import { agrupar, agruparMotivos, disponibilidadCriticas, indicadorCriticas, preventivoVsCorrectivo, resumir, ultimoDiaDeMes, ventanaMeses, HORAS_SOSPECHOSAS, JORNADA_POR_DEFECTO, type FilaGrupo, type MaquinaCritica, type ParadaMant, type TipoMant } from '@/lib/mantenimiento';
import { leerPeriodoDeUrl } from '@/lib/mes-desde-url';
import { etiquetaPeriodo, mesesDelPeriodo, type Periodo } from '@/lib/tablero-central/periodo';
import { MantenimientoCabecera, MantenimientoResumen, type Ambito, type PuntoSerie } from './MantenimientoCabecera';
import type { EquipoMant, MantenimientoResult } from '@/lib/odoo/mantenimiento';

interface Props {
  /** Hoy (ISO, hora argentina) calculado en el servidor. */
  hoy: string;
}

const ODOO = 'https://grupofrontera.odoo.com/web#model=maintenance.request&view_type=form&id=';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const inputClass = 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 focus:border-brand-500 focus:outline-none';

/** Glosario de los hovers: de dónde sale cada número. */
const G = {
  total: 'Suma de las horas de parada de las solicitudes detectadas en el período, preventivas + correctivas.\n\nHoras de parada = horas corridas entre "Fecha y Hora de detección del problema" y "Fecha y Hora de reparación" (Odoo › Mantenimiento › Solicitudes, campo Duración).',
  preventivo: 'Horas de parada de las solicitudes con Tipo de mantenimiento = Preventivo. El % es sobre el total de horas de parada.',
  correctivo: 'Horas de parada de las solicitudes con Tipo de mantenimiento = Correctivo (fallas y roturas). El % es sobre el total de horas de parada.',
  trabajo: 'Horas corridas entre "Fecha y Hora de intervención de Mantenimiento" y "Fecha y Hora de reparación": el tiempo que el técnico estuvo trabajando sobre la máquina. Las solicitudes sin intervención o con fechas que no cierran no suman.',
  revisar: `Solicitudes con fechas que faltan o no cierran (por ejemplo, la reparación antes de la detección) o con más de ${HORAS_SOSPECHOSAS} hs de parada. Hay que corregirlas en Odoo: la duración se recalcula sola al guardar.`,
  maquina: 'Campo "Equipo" de la solicitud (la máquina). Tocá una fila para ver sus solicitudes abajo.',
  codigo: 'Código interno de la máquina (Odoo › Mantenimiento › Equipos, campo Código).',
  paradas: 'Cantidad de solicitudes detectadas en el período.',
  hsPrev: 'Horas de parada de las solicitudes preventivas.',
  hsCorr: 'Horas de parada de las solicitudes correctivas.',
  hsTotal: 'Preventivo + correctivo: horas corridas entre detección y reparación.',
  tecnico: 'Campo "Equipo de mantenimiento" de la solicitud: en Odoo cada equipo es un técnico. Tocá una fila para ver sus solicitudes abajo.',
  hsAtendidas: 'Horas de parada (detección → reparación) de las solicitudes que tuvo asignadas el técnico. Incluye la espera hasta que llegó.',
  hsTrabajo: 'Horas corridas entre la intervención y la reparación: el tiempo trabajando sobre las máquinas.',
  criticoPct: 'Horas de parada de las máquinas críticas ÷ horas disponibles de esas máquinas.\n\nHoras disponibles = cantidad de máquinas críticas × días hábiles del período × horas de la jornada. Los días hábiles salen del calendario laboral de Odoo (feriados incluidos). Incluye paradas preventivas y correctivas.',
  criticoParada: 'Suma de las horas de parada (detección → reparación, campo Duración de Odoo) de las solicitudes de las máquinas marcadas como críticas, detectadas en el período.',
  criticoDisp: 'Máquinas críticas × días hábiles del período × horas de la jornada.',
  jornada: 'Horas por día en que se espera que cada máquina esté disponible. Por defecto 8. Se guarda en este navegador.',
  disponibilidad: '100 % − horas de parada ÷ horas disponibles de la máquina (días hábiles del período × jornada). Nunca baja de 0 %.',
  motivos: 'Campo "Tipo de problema" de la solicitud (Falla, Rotura…), agrupado. Las solicitudes sin ese dato van a "Sin motivo cargado".',
  promedio: 'Horas de trabajo ÷ solicitudes con intervención y reparación cargadas.',
};

function usarColores(): Record<TipoMant, string> {
  const leer = () => (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light');
  const [claro, setClaro] = useState(false);
  useEffect(() => {
    setClaro(leer());
    const h = () => setClaro(leer());
    window.addEventListener('themechange', h);
    return () => window.removeEventListener('themechange', h);
  }, []);
  // Paleta categórica validada (dataviz): azul = preventivo, naranja = correctivo, con su paso para cada tema.
  return claro ? { preventivo: '#257de0', correctivo: '#f47230' } : { preventivo: '#338ced', correctivo: '#e76624' };
}

const nf1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hs = (v: number) => `${nf1.format(v)} hs`;
const pct = (v: number, t: number) => (t > 0 ? `${Math.round((v / t) * 100)}%` : '—');

/** "2026-12-17 13:30:00" (UTC) → "17/12 10:30" en hora argentina. */
function fechaHora(utc: string | null): string {
  if (!utc) return '—';
  const d = new Date(Date.parse(utc.replace(' ', 'T') + 'Z') - 3 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fechaCorta = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

function Kpi({ titulo, valor, detalle, tip, color, alerta }: { titulo: string; valor: string; detalle: string; tip: string; color?: string; alerta?: boolean }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip text={tip} className="inline-flex cursor-help items-center gap-1.5 text-xs uppercase tracking-wide text-slate-500">
        {color && <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden />}
        {titulo} <span className="opacity-60">ⓘ</span>
      </Tip>
      <p className={`mt-1 text-2xl font-semibold ${alerta ? 'text-amber-400' : 'text-slate-100'}`}>{valor}</p>
      <p className="mt-0.5 text-xs text-slate-500">{detalle}</p>
    </div>
  );
}

/** Barra apilada preventivo / correctivo, proporcional al máximo de la tabla. */
function Barra({ prev, corr, max, colores }: { prev: number; corr: number; max: number; colores: Record<TipoMant, string> }) {
  if (max <= 0) return null;
  const w = (v: number) => `${(v / max) * 100}%`;
  return (
    <div className="flex h-2.5 w-full min-w-24 gap-0.5" aria-hidden>
      {prev > 0 && <div className="h-full rounded-sm" style={{ width: w(prev), background: colores.preventivo }} />}
      {corr > 0 && <div className="h-full rounded-sm" style={{ width: w(corr), background: colores.correctivo }} />}
    </div>
  );
}

interface CriticasResp {
  equipos: EquipoMant[];
  disponible: boolean;
  criticas: { equipoId: number; nombre: string; sector: string }[];
}

type Filtro = { tipo: 'equipo' | 'tecnico'; valor: string } | null;

function TablaGrupo({
  filas,
  por,
  colores,
  filtro,
  onElegir,
}: {
  filas: FilaGrupo[];
  por: 'equipo' | 'tecnico';
  colores: Record<TipoMant, string>;
  filtro: Filtro;
  onElegir: (v: string) => void;
}) {
  const { orden, alternar } = useOrden();
  const ordenadas = ordenarFilas(filas, orden, {
    clave: (f) => f.clave,
    codigo: (f) => f.codigo || null,
    paradas: (f) => f.paradas,
    prev: (f) => f.horasPreventivo,
    corr: (f) => f.horasCorrectivo,
    horas: (f) => f.horas,
    trabajo: (f) => f.horasTrabajo,
    promedio: (f) => (f.conTrabajo ? f.horasTrabajo / f.conTrabajo : null),
  });
  const max = Math.max(0, ...filas.map((f) => f.horas));
  const th = 'whitespace-nowrap px-3 py-2 font-medium';
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <ThOrden col="clave" orden={orden} alternar={alternar} className={th} title={por === 'equipo' ? G.maquina : G.tecnico}>
              {por === 'equipo' ? 'Máquina' : 'Técnico'}
            </ThOrden>
            {por === 'equipo' && (
              <ThOrden col="codigo" orden={orden} alternar={alternar} className={th} title={G.codigo}>
                Código
              </ThOrden>
            )}
            <ThOrden col="paradas" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.paradas}>
              {por === 'equipo' ? 'Paradas' : 'Solicitudes'}
            </ThOrden>
            {por === 'equipo' ? (
              <>
                <ThOrden col="prev" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsPrev}>
                  Preventivo
                </ThOrden>
                <ThOrden col="corr" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsCorr}>
                  Correctivo
                </ThOrden>
                <ThOrden col="horas" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsTotal}>
                  Horas de parada
                </ThOrden>
              </>
            ) : (
              <>
                <ThOrden col="horas" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsAtendidas}>
                  Horas de parada
                </ThOrden>
                <ThOrden col="trabajo" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsTrabajo}>
                  Horas de trabajo
                </ThOrden>
                <ThOrden col="promedio" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.promedio}>
                  Promedio
                </ThOrden>
              </>
            )}
            <th className={`${th} w-1/4`} title="Horas de parada: azul preventivo, naranja correctivo. El largo es relativo a la fila con más horas.">
              <span className="sr-only">Gráfico</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {ordenadas.map((f) => {
            const activa = filtro?.tipo === por && filtro.valor === f.clave;
            return (
              <tr
                key={f.clave}
                onClick={() => onElegir(f.clave)}
                className={`cursor-pointer hover:bg-slate-800/60 ${activa ? 'bg-brand-500/10' : ''}`}
                title={`${f.clave}: ${hs(f.horas)} de parada (preventivo ${hs(f.horasPreventivo)}, correctivo ${hs(f.horasCorrectivo)}) en ${f.paradas} ${f.paradas === 1 ? 'solicitud' : 'solicitudes'}. Clic para ver el detalle.`}
              >
                <td className="px-3 py-2 text-slate-200">{f.clave}</td>
                {por === 'equipo' && <td className="whitespace-nowrap px-3 py-2 text-slate-400">{f.codigo || "—"}</td>}
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{f.paradas}</td>
                {por === 'equipo' ? (
                  <>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{hs(f.horasPreventivo)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{hs(f.horasCorrectivo)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums text-slate-100">{hs(f.horas)}</td>
                  </>
                ) : (
                  <>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{hs(f.horas)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums text-slate-100">{hs(f.horasTrabajo)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{f.conTrabajo ? hs(f.horasTrabajo / f.conTrabajo) : '—'}</td>
                  </>
                )}
                <td className="px-3 py-2">
                  <Barra prev={f.horasPreventivo} corr={f.horasCorrectivo} max={max} colores={colores} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Detalle({ paradas, colores }: { paradas: ParadaMant[]; colores: Record<TipoMant, string> }) {
  const { orden, alternar } = useOrden();
  const filas = ordenarFilas(paradas, orden, {
    fecha: (p) => p.deteccion,
    nombre: (p) => p.nombre,
    equipo: (p) => p.equipo,
    tipo: (p) => p.tipo,
    tecnico: (p) => p.tecnico || null,
    reporto: (p) => p.reportadoPor || null,
    parada: (p) => p.horasParada,
    trabajo: (p) => p.horasTrabajo,
  });
  const th = 'px-3 py-2 font-medium';
  if (paradas.length === 0) return <p className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">No hay solicitudes con este filtro.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <ThOrden col="fecha" orden={orden} alternar={alternar} className={th} title="Fecha y Hora de detección del problema (hora argentina).">
              Detección
            </ThOrden>
            <ThOrden col="nombre" orden={orden} alternar={alternar} className={th} title="Título de la solicitud en Odoo. Clic en el nombre para abrirla.">
              Solicitud
            </ThOrden>
            <ThOrden col="equipo" orden={orden} alternar={alternar} className={th} title={G.maquina}>
              Máquina
            </ThOrden>
            <ThOrden col="tipo" orden={orden} alternar={alternar} className={th} title="Tipo de mantenimiento (y tipo de problema en los correctivos).">
              Tipo
            </ThOrden>
            <ThOrden col="tecnico" orden={orden} alternar={alternar} className={th} title={G.tecnico}>
              Técnico
            </ThOrden>
            <ThOrden col="reporto" orden={orden} alternar={alternar} className={th} title='Campo "Empleado" de la solicitud: quien reportó el problema.'>
              Reportó
            </ThOrden>
            <th className={th} title="Fecha y Hora de intervención de Mantenimiento → Fecha y Hora de reparación (hora argentina).">
              Intervención → reparación
            </th>
            <ThOrden col="parada" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsTotal}>
              Parada
            </ThOrden>
            <ThOrden col="trabajo" orden={orden} alternar={alternar} className={`${th} text-right`} title={G.hsTrabajo}>
              Trabajo
            </ThOrden>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {filas.map((p) => (
            <tr key={p.id} className={p.alertas.length ? 'bg-amber-500/5' : ''}>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-300">{fechaHora(p.deteccion)}</td>
              <td className="px-3 py-2">
                <a href={ODOO + p.id} target="_blank" rel="noreferrer" className="text-slate-200 hover:text-brand-400 hover:underline">
                  {p.nombre}
                </a>
                {p.alertas.length > 0 && (
                  <Tip text={p.alertas.join('\n')} className="ml-1.5 cursor-help text-amber-400">
                    <span aria-label="Revisar fechas">⚠</span>
                  </Tip>
                )}
              </td>
              <td className="px-3 py-2 text-slate-300">
                {p.equipo || '—'}
                {p.codigo && <span className="ml-1 text-xs text-slate-500">{p.codigo}</span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-slate-300">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: colores[p.tipo] }} aria-hidden />
                {p.tipo === 'preventivo' ? 'Preventivo' : 'Correctivo'}
                {p.tipoProblema && <span className="text-slate-500"> · {p.tipoProblema}</span>}
              </td>
              <td className="px-3 py-2 text-slate-300">{p.tecnico || '—'}</td>
              <td className="px-3 py-2 text-slate-400">{p.reportadoPor || '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-400">
                {fechaHora(p.intervencion)} → {fechaHora(p.reparacion)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-100">{hs(p.horasParada)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{p.horasTrabajo === null ? '—' : hs(p.horasTrabajo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const sectorDe = (e: EquipoMant) => e.categoria || 'Sin sector';

/** Máquinas críticas elegidas (con su sector) a partir de la respuesta de /api/mantenimiento-criticas. */
function criticasDe(resp: CriticasResp | undefined): MaquinaCritica[] {
  const ids = new Set((resp?.criticas ?? []).map((c) => c.equipoId));
  return (resp?.equipos ?? []).filter((e) => ids.has(e.id)).map((e) => ({ equipoId: e.id, nombre: e.nombre, codigo: e.codigo, sector: sectorDe(e) }));
}

/** Todas las máquinas activas de Odoo (para calcular disponible/parado sin tener que marcar críticas). */
function todasDe(resp: CriticasResp | undefined): MaquinaCritica[] {
  return (resp?.equipos ?? []).map((e) => ({ equipoId: e.id, nombre: e.nombre, codigo: e.codigo, sector: sectorDe(e) }));
}

/** Horas de la jornada de las máquinas (se guarda en este navegador). */
function useJornada(): [number, (v: number) => void] {
  const [jornada, setJornada] = useState(JORNADA_POR_DEFECTO);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem('mant-jornada'));
      if (v > 0 && v <= 24) setJornada(v);
    } catch {
      /* sin localStorage */
    }
  }, []);
  const cambiar = (v: number) => {
    setJornada(v);
    try {
      localStorage.setItem('mant-jornada', String(v));
    } catch {
      /* sin localStorage */
    }
  };
  return [jornada, cambiar];
}

function MaquinasCriticas({ paradas: todas, diasHabiles, periodo, jornada, onJornada }: { paradas: ParadaMant[]; diasHabiles: number; periodo: string; jornada: number; onJornada: (v: number) => void }) {
  const queryClient = useQueryClient();
  const equipos = useApiQuery<CriticasResp>(['mantenimiento-criticas'], '/api/mantenimiento-criticas');
  const [abierto, setAbierto] = useState(false);
  const [busca, setBusca] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);

  const idsCriticos = new Set((equipos.data?.criticas ?? []).map((c) => c.equipoId));
  const listaCriticas = criticasDe(equipos.data);
  const ind = indicadorCriticas(todas, listaCriticas, diasHabiles, jornada);
  const paradasCriticas = todas.filter((p) => idsCriticos.has(p.equipoId));
  const motivos = agruparMotivos(paradasCriticas);

  const alternar = async (e: EquipoMant) => {
    setGuardando(true);
    setErrorGuardar(null);
    try {
      const res = await fetch('/api/mantenimiento-criticas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equipoId: e.id, nombre: e.nombre, sector: sectorDe(e), critica: !idsCriticos.has(e.id) }),
      });
      const body = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo guardar');
      await queryClient.invalidateQueries({ queryKey: ['mantenimiento-criticas'] });
    } catch (err) {
      setErrorGuardar(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  };

  const porSector = new Map<string, EquipoMant[]>();
  for (const e of equipos.data?.equipos ?? []) {
    if (busca && !`${e.nombre} ${e.codigo}`.toLowerCase().includes(busca.toLowerCase())) continue;
    porSector.set(sectorDe(e), [...(porSector.get(sectorDe(e)) ?? []), e]);
  }
  const sectores = [...porSector.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-4" aria-label="Máquinas críticas">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-200">Parada de máquinas críticas <span className="font-normal text-slate-500">· {periodo}</span></h3>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <Tip text={G.jornada} className="cursor-help text-xs uppercase tracking-wide text-slate-500">
              Jornada (hs/día) <span className="opacity-60">ⓘ</span>
            </Tip>
            <input type="number" min={1} max={24} step={0.5} value={jornada} onChange={(e) => onJornada(Math.min(24, Math.max(1, Number(e.target.value) || JORNADA_POR_DEFECTO)))} className={`${inputClass} w-24`} />
          </label>
          <button type="button" onClick={() => setAbierto((a) => !a)} className="rounded border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:border-slate-500">
            {abierto ? 'Cerrar selección' : `Elegir máquinas críticas (${idsCriticos.size})`}
          </button>
        </div>
      </div>

      {equipos.isLoading ? (
        <p className="text-sm text-slate-400">Cargando máquinas…</p>
      ) : equipos.isError ? (
        <p className="text-sm text-rose-300">No se pudieron cargar las máquinas de Odoo.</p>
      ) : ind.maquinas === 0 ? (
        <p className="rounded border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">Marcá las máquinas críticas para calcularlo.</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium" title={G.maquina}>Máquina crítica</th>
                    <th className="px-3 py-2 font-medium">Sector</th>
                    <th className="px-3 py-2 text-right font-medium" title={G.paradas}>Paradas</th>
                    <th className="px-3 py-2 text-right font-medium" title={G.criticoParada}>Hs parada</th>
                    <th className="px-3 py-2 text-right font-medium" title={G.disponibilidad}>Disponibilidad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {ind.filas.map((f) => (
                    <tr key={f.equipoId} title={`${f.nombre}: ${hs(f.horasParada)} de parada sobre ${hs(f.horasDisponibles)} disponibles = ${nf1.format(100 - f.disponibilidad)}% parada, ${nf1.format(f.disponibilidad)}% disponible.`}>
                      <td className="px-3 py-2 text-slate-200">{f.nombre}{f.codigo && <span className="ml-1 text-xs text-slate-500">{f.codigo}</span>}</td>
                      <td className="px-3 py-2 text-slate-400">{f.sector}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{f.paradas}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{hs(f.horasParada)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums text-slate-100">{nf1.format(f.disponibilidad)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium" title={G.motivos}>Motivo de parada (críticas)</th>
                    <th className="px-3 py-2 text-right font-medium">Paradas</th>
                    <th className="px-3 py-2 text-right font-medium">Horas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {motivos.length === 0 ? (
                    <tr><td colSpan={3} className="px-3 py-2 text-slate-500">Sin paradas de críticas en el período.</td></tr>
                  ) : (
                    motivos.map((m) => (
                      <tr key={m.motivo}>
                        <td className="px-3 py-2 text-slate-200">{m.motivo}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-300">{m.paradas}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-300">{hs(m.horas)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {abierto && equipos.data && (
        <div className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm">
          {!equipos.data.disponible && <p className="text-amber-400">Falta crear la tabla en Supabase (docs/mantenimiento-maquinas-criticas.sql): por ahora no se pueden guardar las máquinas críticas.</p>}
          {errorGuardar && <p className="text-rose-300">{errorGuardar}</p>}
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar máquina o código…" className={inputClass} />
          <p className="text-xs text-slate-500">Máquinas activas de Odoo (Mantenimiento › Equipos), agrupadas por su categoría, que usamos como sector. Tildá las críticas.</p>
          <div className="grid max-h-80 gap-3 overflow-y-auto md:grid-cols-2">
            {sectores.map(([sector, lista]) => (
              <fieldset key={sector} className="flex flex-col gap-1">
                <legend className="text-xs font-semibold uppercase tracking-wide text-slate-400">{sector}</legend>
                {lista.map((e) => (
                  <label key={e.id} className="inline-flex cursor-pointer items-center gap-2 text-slate-300">
                    <input type="checkbox" checked={idsCriticos.has(e.id)} disabled={guardando || !equipos.data!.disponible} onChange={() => alternar(e)} />
                    {e.nombre}
                    {e.codigo && <span className="text-xs text-slate-500">{e.codigo}</span>}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function MantenimientoInner({ hoy }: Props) {
  const colores = usarColores();
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [tipoPeriodo, setTipoPeriodo] = useState<Periodo>('mes');
  const [tipo, setTipo] = useState<'' | TipoMant>('');
  const [filtro, setFiltro] = useState<Filtro>(null);
  const [soloRevisar, setSoloRevisar] = useState(false);
  const [jornada, setJornada] = useJornada();

  // El Tablero central abre este detalle con ?mes=YYYY-MM (y &periodo=trimestre|acumulado).
  useEffect(() => {
    const p = leerPeriodoDeUrl();
    if (!p) return;
    setMes(p.mes > hoy.slice(0, 7) ? hoy.slice(0, 7) : p.mes);
    setTipoPeriodo(p.tipo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Una sola consulta con los 12 meses que terminan en el mes elegido: alcanza para el período y para las barras de la cabecera.
  const ventana = ventanaMeses(mes, 12);
  const desde = `${ventana[0]}-01`;
  const finMes = ultimoDiaDeMes(mes);
  const hasta = finMes < hoy ? finMes : hoy;
  const query = useApiQuery<MantenimientoResult>(['mantenimiento', desde, hasta], `/api/mantenimiento?desde=${desde}&hasta=${hasta}`);
  const equipos = useApiQuery<CriticasResp>(['mantenimiento-criticas'], '/api/mantenimiento-criticas');
  const criticas = useMemo(() => criticasDe(equipos.data), [equipos.data]);
  const todasMaq = useMemo(() => todasDe(equipos.data), [equipos.data]);
  const [ambitoElegido, setAmbito] = useState<Ambito>('todas');
  const ambito: Ambito = ambitoElegido === 'criticas' && criticas.length > 0 ? 'criticas' : 'todas';
  const base = ambito === 'criticas' ? criticas : todasMaq;

  const data = query.data;
  const todas = data?.paradas ?? [];
  const mesesPeriodo = mesesDelPeriodo(tipoPeriodo, mes);
  const enPeriodo = todas.filter((p) => mesesPeriodo.includes(p.fecha.slice(0, 7)));
  // Antes de la primera solicitud cargada en Odoo no hay dato: esos meses no cuentan como «disponibles».
  const primerMes = todas.reduce<string | null>((min, p) => (p.fecha && (min === null || p.fecha.slice(0, 7) < min) ? p.fecha.slice(0, 7) : min), null);
  const conDatos = (m: string) => primerMes !== null && m >= primerMes;
  const diasPeriodo = mesesPeriodo.filter(conDatos).reduce((s, m) => s + (data?.diasHabilesPorMes[m] ?? 0), 0);
  const disp = disponibilidadCriticas(enPeriodo, base, diasPeriodo, jornada);
  const serie: PuntoSerie[] = ventana.map((m) => ({
    mes: m,
    disponibilidad: conDatos(m) ? disponibilidadCriticas(todas.filter((p) => p.fecha.slice(0, 7) === m), base, data?.diasHabilesPorMes[m] ?? 0, jornada).disponibilidad : null,
    parcial: m === hoy.slice(0, 7),
  }));
  const nombrePeriodo = tipoPeriodo === 'mes' ? `${mayus(MESES[Number(mes.slice(5)) - 1]!)} ${mes.slice(0, 4)}` : (etiquetaPeriodo(tipoPeriodo, mes) ?? mes);
  const prevCorr = preventivoVsCorrectivo(enPeriodo);

  const delTipo = tipo ? enPeriodo.filter((p) => p.tipo === tipo) : enPeriodo;
  const resumen = resumir(delTipo);
  const porEquipo = agrupar(delTipo, 'equipo');
  const porTecnico = agrupar(delTipo, 'tecnico');
  const detalle = delTipo.filter(
    (p) =>
      (!filtro || (filtro.tipo === 'equipo' ? (p.equipo || 'Sin asignar') === filtro.valor : (p.tecnico || 'Sin asignar') === filtro.valor)) &&
      (!soloRevisar || p.alertas.length > 0),
  );
  const elegir = (por: 'equipo' | 'tecnico') => (v: string) => setFiltro((f) => (f?.tipo === por && f.valor === v ? null : { tipo: por, valor: v }));
  const rangoTxt = `${fechaCorta(`${mesesPeriodo[0]}-01`)} al ${fechaCorta(mesesPeriodo[mesesPeriodo.length - 1] === hoy.slice(0, 7) ? hoy : ultimoDiaDeMes(mesesPeriodo[mesesPeriodo.length - 1]!))}`;

  return (
    <div className="flex flex-col gap-6">
      <MantenimientoCabecera
        mes={mes}
        tipoPeriodo={tipoPeriodo}
        hoy={hoy}
        serie={serie}
        disp={disp}
        colores={colores}
        tipo={tipo}
        onTipo={setTipo}
        ambito={ambito}
        onAmbito={setAmbito}
        nTodas={todasMaq.length}
        nCriticas={criticas.length}
        onPeriodo={(m, t) => {
          setMes(m);
          setTipoPeriodo(t);
          setFiltro(null);
        }}
        actualizado={<LastUpdated dataUpdatedAt={query.dataUpdatedAt} />}
      />

      {query.isError && <p className="rounded border border-rose-900 bg-rose-950/40 p-3 text-sm text-rose-300">No se pudieron cargar las solicitudes de mantenimiento. Probá de nuevo en un momento.</p>}

      {data && (
        <MantenimientoResumen
          disp={disp}
          diasHabiles={diasPeriodo}
          jornada={jornada}
          prev={prevCorr}
          paradasPrev={enPeriodo.filter((p) => p.tipo === 'preventivo').length}
          paradasCorr={enPeriodo.filter((p) => p.tipo === 'correctivo').length}
          periodo={nombrePeriodo}
          ambito={ambito}
        />
      )}

      {data && <MaquinasCriticas paradas={enPeriodo} diasHabiles={diasPeriodo} periodo={rangoTxt} jornada={jornada} onJornada={setJornada} />}

      {query.isLoading ? (
        <p className="text-sm text-slate-400">Cargando solicitudes de Odoo…</p>
      ) : data && enPeriodo.length === 0 ? (
        <p className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
          No hay solicitudes de mantenimiento detectadas en {nombrePeriodo} ({rangoTxt}).
        </p>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi titulo="Horas de parada" valor={hs(resumen.horas)} detalle={`${resumen.paradas} ${resumen.paradas === 1 ? 'solicitud' : 'solicitudes'}`} tip={G.total} />
            <Kpi
              titulo="Preventivo"
              valor={hs(resumen.preventivo.horas)}
              detalle={`${pct(resumen.preventivo.horas, resumen.horas)} del total · ${resumen.preventivo.paradas} sol.`}
              tip={G.preventivo}
              color={colores.preventivo}
            />
            <Kpi
              titulo="Correctivo"
              valor={hs(resumen.correctivo.horas)}
              detalle={`${pct(resumen.correctivo.horas, resumen.horas)} del total · ${resumen.correctivo.paradas} sol.`}
              tip={G.correctivo}
              color={colores.correctivo}
            />
            <Kpi titulo="Horas de trabajo" valor={hs(resumen.horasTrabajo)} detalle="intervención → reparación" tip={G.trabajo} />
            <Kpi titulo="Para revisar" valor={String(resumen.conAlertas)} detalle="fechas que faltan o no cierran" tip={G.revisar} alerta={resumen.conAlertas > 0} />
          </div>

          {resumen.horas > 0 && (
            <section aria-label="Preventivo contra correctivo" className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-slate-200">
                Preventivo vs correctivo <span className="font-normal text-slate-500">· objetivo ≥ 70% de las horas en preventivo (indicador del Tablero central)</span>
              </h3>
              <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
              {/* Torta: cuánto de las horas de parada es preventivo y cuánto correctivo. */}
              <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label={`Preventivo ${pct(resumen.preventivo.horas, resumen.horas)}, correctivo ${pct(resumen.correctivo.horas, resumen.horas)} de las horas de parada`}>
                {(() => {
                  // Con radio 15,9155 la circunferencia mide 100: cada porcentaje es una unidad del trazo.
                  let acumulado = 0;
                  return (['preventivo', 'correctivo'] as const).map((t) => {
                    const parte = (resumen[t].horas / resumen.horas) * 100;
                    const el = (
                      <circle
                        key={t}
                        cx="21"
                        cy="21"
                        r="15.9155"
                        fill="none"
                        stroke={colores[t]}
                        strokeWidth="9"
                        strokeDasharray={`${parte} ${100 - parte}`}
                        strokeDashoffset={-acumulado}
                      >
                        <title>{`${t === 'preventivo' ? 'Preventivo' : 'Correctivo'}: ${hs(resumen[t].horas)} (${pct(resumen[t].horas, resumen.horas)} de las horas de parada) en ${resumen[t].paradas} solicitudes.`}</title>
                      </circle>
                    );
                    acumulado += parte;
                    return el;
                  });
                })()}
              </svg>
              <div className="flex flex-col gap-2 text-sm text-slate-300">
                <p className="text-xs text-slate-500">De las {hs(resumen.horas)} de parada del período:</p>
                {(['preventivo', 'correctivo'] as const).map((t) => (
                  <span key={t} className="inline-flex items-center gap-2" title={`${t === 'preventivo' ? 'Preventivo' : 'Correctivo'}: ${resumen[t].paradas} solicitudes.`}>
                    <span className="inline-block h-3 w-3 rounded-sm" style={{ background: colores[t] }} aria-hidden />
                    {t === 'preventivo' ? 'Preventivo' : 'Correctivo'} {hs(resumen[t].horas)} · <b className="text-slate-100">{pct(resumen[t].horas, resumen.horas)}</b>
                  </span>
                ))}
              </div>
              </div>
            </section>
          )}

          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-slate-200">Horas de parada por máquina</h3>
              <TablaGrupo filas={porEquipo} por="equipo" colores={colores} filtro={filtro} onElegir={elegir('equipo')} />
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-slate-200">Horas por técnico</h3>
              <TablaGrupo filas={porTecnico} por="tecnico" colores={colores} filtro={filtro} onElegir={elegir('tecnico')} />
            </section>
          </div>

          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-200">
                Solicitudes{filtro ? ` · ${filtro.valor}` : ''} <span className="font-normal text-slate-500">({detalle.length})</span>
              </h3>
              <div className="flex items-center gap-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-400">
                  <input type="checkbox" checked={soloRevisar} onChange={(e) => setSoloRevisar(e.target.checked)} />
                  Solo para revisar
                </label>
                {filtro && (
                  <button type="button" onClick={() => setFiltro(null)} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:border-slate-500">
                    Quitar filtro ✕
                  </button>
                )}
              </div>
            </div>
            <Detalle paradas={detalle} colores={colores} />
          </section>
        </>
      ) : null}
    </div>
  );
}

export default function MantenimientoApp(props: Props) {
  return (
    <QueryProvider>
      <MantenimientoInner {...props} />
    </QueryProvider>
  );
}
