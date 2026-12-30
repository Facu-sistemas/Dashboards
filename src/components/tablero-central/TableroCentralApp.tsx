import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { exigirJson } from '@/lib/respuesta-no-json';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import Tip from '@/components/shared/Tip';
import { AREAS } from '@/lib/areas.config';
import { ANCLAS } from '@/lib/tablero-central/anclas';
import { AREAS_TABLERO, INDICADORES, type AreaTablero, type Indicador } from '@/lib/tablero-central/catalogo';
import { etiquetaPeriodo, mesesDelPeriodo, valorDelPeriodo, type Periodo } from '@/lib/tablero-central/periodo';
import { COL, SOFT, CHIP } from './estilos';
import { CLAVE_ACCIONES, abierta } from './PlanAccionPanel';
import type { Accion } from '@/lib/supabase/tablero-central-acciones';
import { ETIQUETA, desvio, estadoDe, formatearValor, type Estado } from '@/lib/tablero-central/semaforo';

/** Títulos que se muestran en las tarjetas en lugar del nombre del catálogo (solo texto: no cambia el cálculo). */
const TITULO_VISIBLE: Record<string, string> = {
  'presupuesto-comercial': 'Presupuesto Área Comercial',
  'auditoria-5s-global': 'Orden y Limpieza "Global 5S"',
  'auditoria-5s-3s': 'Orden y Limpieza "Línea 3S"',
  'auditoria-5s-almacen': 'Orden y Limpieza "Almacén 4S"',
  'auditoria-calidad': 'Auditoría de calidad',
  'productividad-mo': 'Eficiencia Productiva',
  'cumpl-planificacion': 'Planificación vs Real',
  'plan-consensuado': 'Consensuado vs Real',
  'costo-no-calidad-produccion': 'CNC "Producción"',
  'auditoria-5s-deposito': 'Orden y Limpieza "Depósito P. Terminado"',
  'costo-no-calidad-logistica': 'CNC "Logística"',
  'nc-abiertas-logistica': 'No Conformidades "Logística"',
  'nc-abiertas-produccion': 'No Conformidades "Producción"',
  'nc-abiertas-administracion': 'No Conformidades "Administración"',
  'costo-no-calidad-comercial': 'CNC "Comercial"',
  'plan-venta': 'Plan de Venta vs Real',
};
/** Grupo en el que se muestra la tarjeta cuando no es el del catálogo (solo ubicación en pantalla; el código no cambia). */
const SECTOR_VISIBLE: Record<string, string> = {
  'plazo-produccion': 'Planta',
  'plazo-produccion-colchones': 'Planta',
};
/** Tarjetas que no se muestran en el tablero ni cuentan en sus totales. Siguen en el catálogo, y las demás conservan su código. */
const OCULTOS = new Set(['desvio-entrega', 'stock-rotacion', 'participacion-kanban', 'auditoria-5s-4s', 'nc-abiertas-comercial']);
const INDICADORES_VISIBLES: Indicador[] = INDICADORES.map((ind) => ({ ...ind, nombre: TITULO_VISIBLE[ind.id] ?? ind.nombre, sector: SECTOR_VISIBLE[ind.id] ?? ind.sector }));

interface Meta {
  mes: string;
  mesActual: string;
  /** Versión desplegada: las líneas guardadas por otra versión se recalculan. */
  version: string;
  enVivo: boolean;
  fotosDisponible: boolean;
  esDev: boolean;
  areasPermitidas: string[];
  proximaFoto: string;
  meses: string[];
  /** Último cálculo guardado de cada indicador y de su línea ('valor:<id>:<mes>' / 'serie:<id>:<mes>'). */
  cache: Record<string, { datos: unknown; calculadoEn: string }>;
}

interface ValorIndicador {
  periodos?: { trimestre: number | null; acumulado: number | null };
  valor: number | null;
  detalle?: string;
  objetivo?: number;
  secundario?: { etiqueta: string; texto: string; ayuda?: string; semaforos?: { rojo: number; amarillo: number; verde: number } };
  mesDato?: string;
  calculadoEn?: string;
}
/** La línea de 12 meses son casi todos meses cerrados: si se calculó hace menos de esto, se reutiliza la guardada (el último punto se pisa con el número recién calculado). */
const TENDENCIA_VIGENTE_MS = 6 * 60 * 60 * 1000;

interface Tendencia {
  /** Versión que la calculó; null si algún mes falló. */
  version?: string | null;
  meses: string[];
  serie: (number | null)[];
  objetivos: (number | null)[];
}

/** "hace 5 min", "hace 3 h", "hace 2 días". */
function haceCuanto(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

/**
 * Cola para no saturar a Odoo: como mucho `max` cálculos a la vez. Sin esto, abrir el tablero mandaba ~40 pedidos juntos y
 * mientras tanto las demás pantallas de la web (que también consultan Odoo) quedaban esperando.
 */
function crearCola(max: number) {
  let activos = 0;
  const espera: (() => void)[] = [];
  return async function enCola<T>(tarea: () => Promise<T>): Promise<T> {
    if (activos >= max) await new Promise<void>((r) => espera.push(r));
    activos++;
    try {
      return await tarea();
    } finally {
      activos--;
      espera.shift()?.();
    }
  };
}
/** Una sola cola para todo el tablero: los números del mes primero, la historia después. */
const colaOdoo = crearCola(4);

async function pedir<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  exigirJson(res);
  const body = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!res.ok || !body.ok || body.data === undefined) throw new Error(body.error ?? 'Error');
  return body.data;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const textoFecha = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
/** Son 5 áreas: con dos columnas (celular) General ocupa la fila entera, para que no quede una tarjeta suelta al final. */
const ANCHO_AREA: Partial<Record<AreaTablero, string>> = { gen: 'col-span-2 sm:col-span-1' };
const CODIGO_AREA: Record<AreaTablero, string> = { gen: 'GEN', com: 'COM', log: 'LOG', prod: 'PRO', adm: 'ADM' };

interface Cuenta {
  verde: number;
  amarillo: number;
  rojo: number;
  /** Sin fuente conectada o sin dato del mes (ya terminaron de calcularse). */
  sinDato: number;
  total: number;
}
/** % que cumplen sobre los que tienen dato (los "sin dato" no suman ni restan). */
const pctCumplen = (c: Cuenta) => (c.verde + c.amarillo + c.rojo ? Math.round((c.verde / (c.verde + c.amarillo + c.rojo)) * 100) : null);
/** Anillo de 4 tramos: cumplen, alerta, no cumplen y sin dato (gris). */
function anillo(c: Cuenta): string {
  const t = c.verde + c.amarillo + c.rojo + c.sinDato;
  if (!t) return 'rgb(var(--slate-500) / 0.25)';
  const a = (c.verde / t) * 360;
  const b = ((c.verde + c.amarillo) / t) * 360;
  const r = ((c.verde + c.amarillo + c.rojo) / t) * 360;
  return `conic-gradient(${COL.verde} 0deg ${a}deg, ${COL.amarillo} ${a}deg ${b}deg, ${COL.rojo} ${b}deg ${r}deg, rgb(var(--slate-500) / 0.45) ${r}deg 360deg)`;
}

function Anillo({ cuenta, size, fuente }: { cuenta: Cuenta; size: number; fuente: number }) {
  const p = pctCumplen(cuenta);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: anillo(cuenta) }}>
      <span className="flex flex-col items-center justify-center rounded-full bg-slate-950 font-extrabold tabular-nums text-slate-100" style={{ position: 'absolute', inset: Math.round(size * 0.115), fontSize: fuente }}>
        {p == null ? '—' : `${p}%`}
        {size >= 90 && <small className="text-[9px] font-extrabold tracking-widest text-slate-500">CUMPLEN</small>}
      </span>
    </span>
  );
}

/** "Gerencia General > Ventas" a partir de la ruta del destino. */
function nombreDestino(destino: string): string {
  const [, area, tab] = destino.split('/');
  const a = AREAS.find((x) => x.slug === area);
  const t = a?.tabs.find((x) => x.slug === tab);
  return a && t ? `${a.name} > ${t.name}` : destino;
}

function hoverDe(ind: Indicador, valor: number | null, objetivo: number, tieneAcceso: boolean, detalle?: string): string {
  const l = [
    `${ind.nombre}${ind.descripcion ? ` — ${ind.descripcion}` : ''}`,
    `Cómo se calcula: ${ind.formula}`,
    `Fuente: ${ind.fuenteDato}`,
    `Objetivo${objetivo !== ind.objetivo ? ` del mes (sale de ${ind.origenObjetivo ?? 'Odoo'})` : ''}: ${ind.direccion === '+' ? 'al menos' : 'hasta'} ${formatearValor(ind, objetivo)} · alerta dentro del ${Math.round(ind.tolerancia * 100)}%`,
    `Frecuencia: ${ind.frecuencia} · Responsable: ${ind.responsable}`,
  ];
  if (detalle) l.push(`Cruce de este mes: ${detalle}`);
  if (valor == null && !detalle) l.push(ind.resolver ? 'Este mes no hay dato para calcularlo.' : 'Todavía no está conectado a una fuente: se muestra "Sin dato".');
  if (ind.destino) {
    l.push(tieneAcceso ? `Click para abrir el detalle: ${nombreDestino(ind.destino)}.` : `El detalle vive en ${nombreDestino(ind.destino)}, un área a la que tu cuenta no tiene acceso.`);
  }
  return l.join('\n');
}

function Linea({ puntos, color }: { puntos: (number | null)[] | undefined; color: string }) {
  const caja = 'flex h-10 w-[110px] shrink-0 items-end justify-end text-[10px] text-slate-600';
  if (!puntos) return <span className={caja}>cargando historia…</span>;
  const vals = puntos.filter((v): v is number => v != null);
  if (vals.length < 2) return <span className={caja}>sin historia</span>;
  const mn = Math.min(...vals);
  const s = Math.max(...vals) - mn || 1;
  const n = puntos.length;
  const pts = puntos
    .map((v, i) => (v == null ? null : ([(i / (n - 1)) * 100, 32 - ((v - mn) / s) * 28] as const)))
    .filter((p): p is readonly [number, number] => p != null);
  const ult = pts[pts.length - 1]!;
  return (
    <svg aria-hidden="true" width="110" height="40" viewBox="0 0 100 36" preserveAspectRatio="none" className="min-w-0 shrink overflow-visible">
      <polyline points={pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={ult[0]} cy={ult[1]} r="3.5" fill={color} />
    </svg>
  );
}

interface Fila {
  ind: Indicador;
  codigo: string;
  valor: number | null;
  /** Objetivo del mes: el de Odoo/la web si el resolver lo trae, si no el fijo del catálogo. */
  objetivo: number;
  detalle?: string;
  /** Segunda cifra bajo el valor (solo período Mes). */
  secundario?: { etiqueta: string; texto: string; ayuda?: string; semaforos?: { rojo: number; amarillo: number; verde: number } };
  /** Sin nada guardado y calculando: se muestra el esqueleto. */
  cargando: boolean;
  /** Se muestra lo guardado mientras se recalcula por detrás. */
  refrescando: boolean;
  mesDato?: string;
  calculadoEn?: string;
  estado: Estado;
}

/** Clave de sessionStorage que lee AreaLayout para mostrar "Volver al Tablero central" en la pestaña de detalle. */
const CLAVE_VOLVER = 'fl-volver-tablero';

/**
 * Tarjetas vinculadas a Planta > Calidad (CNC): mismo formato que las de su semáforo ($ y cumplimiento en grande; % de la
 * facturación y objetivo en $ en chico). Los $ ya vienen en la ayuda de la cifra secundaria; si ese texto cambia, o el período
 * no es un mes, devuelve null y la tarjeta se ve con el formato general.
 */
function montosCnc(f: Fila): { perdida: string; objetivo: string } | null {
  if (f.ind.destino !== '/planta/calidad-cnc' || f.valor == null) return null;
  const m = /Objetivo \$([\d.]+) ÷ pérdida \$([\d.]+)/.exec(f.secundario?.ayuda ?? '');
  return m ? { objetivo: `$ ${m[1]!.replace(/\.$/, '')}`, perdida: `$ ${m[2]!.replace(/\.$/, '')}` } : null;
}

function Tile({ f, serie, volverA, areasPermitidas, mes, periodo, acciones }: { f: Fila; serie: (number | null)[] | undefined; volverA: string; areasPermitidas: string[]; mes: string; periodo: Periodo; acciones: Accion[] }) {
  const abiertas = acciones.filter(abierta).length;
  const { ind, estado, valor } = f;
  const chip = CHIP[ind.tipo];
  const color = COL[estado];
  // Indicadores que muestran primero los $ (cifra secundaria) y dejan el % abajo. Sin cifra secundaria (trimestre/acumulado) se ven como siempre.
  // Excepción: LOG-01 (diferencias de inventario de producto final) muestra las dos en grande, los $ arriba y el % de cumplimiento abajo.
  const dosCifras = ind.id === 'dif-inventario-pf-monto' && valor != null && !!f.secundario;
  const destacado = ind.destacarSecundario && !dosCifras && valor != null ? f.secundario : undefined;
  const cnc = montosCnc(f);
  const cifraArriba = cnc ? cnc.perdida : dosCifras ? formatearValor(ind, valor!) : null;
  const cuerpo = (
    <div
      className="flex h-full min-h-[190px] flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-left transition hover:-translate-y-0.5 hover:bg-slate-900 hover:shadow-xl"
      style={{ borderTop: `3px solid ${f.cargando ? 'rgb(var(--slate-600))' : color}` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="text-xs font-extrabold tracking-wide text-slate-500">{f.codigo}</span>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-extrabold" style={chip.style} title={chip.nombre}>
            {chip.letra}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" style={{ color, background: SOFT[estado] }}>
          <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
          {f.cargando ? 'Calculando…' : ETIQUETA[estado]}
        </span>
      </div>
      <span className="min-h-[2.6rem] text-[15px] font-bold leading-snug text-slate-100">{ind.nombre}</span>
      {f.cargando ? (
        <div className="mt-auto flex animate-pulse items-end justify-between gap-3" aria-busy="true" aria-label="Calculando">
          <div className="space-y-2">
            <div className="h-6 w-28 rounded bg-slate-800" />
            <div className="h-3 w-24 rounded bg-slate-800/70" />
          </div>
          <div className="h-8 w-[110px] rounded bg-slate-800/60" />
        </div>
      ) : (
        <div className="mt-auto flex flex-col">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <div className="whitespace-nowrap text-2xl font-extrabold leading-none tracking-tight tabular-nums" style={{ color: valor == null ? 'rgb(var(--slate-600))' : color }}>
              {destacado && ind.etiquetaDestacado && <span className="mb-1 block text-[10px] font-bold leading-none tracking-normal text-slate-400">{ind.etiquetaDestacado}</span>}
              {cifraArriba && <span className="mb-1.5 block">{cifraArriba}</span>}
              {cifraArriba ? f.secundario!.texto : destacado ? destacado.texto : valor == null ? '—' : formatearValor(ind, valor)}
            </div>
            <Linea puntos={serie} color={color} />
          </div>
          <div className="min-w-0">

            <div className="mt-1.5 h-4 whitespace-nowrap text-xs font-semibold text-slate-500">
              {cnc ? (
                `${formatearValor(ind, valor!)} de la facturación`
              ) : (
                <>
                  {ind.objetivoPendiente ? 'Objetivo a definir' : `Objetivo ${formatearValor(ind, f.objetivo)}`}
                  {valor != null && !ind.objetivoPendiente && <span className="ml-1.5 font-bold" style={{ color }}>{desvio(valor, f.objetivo)}</span>}
                </>
              )}
            </div>
            {/* Renglón reservado aunque el indicador no tenga dato secundario, para que todas las cards queden alineadas. */}
            <div className={`mt-1 h-4 whitespace-nowrap text-xs font-semibold ${cnc ? 'text-slate-500' : 'text-slate-400'}`} title={f.secundario?.ayuda}>
              {cnc ? (
                `Objetivo ${cnc.objetivo}`
              ) : dosCifras ? (
                'Diferencia neta y cumplimiento'
              ) : destacado ? (
                <>
                  <span className="font-bold tabular-nums text-slate-200">{formatearValor(ind, valor!)}</span> {ind.sufijoDestacado ?? 'de la facturación'}
                </>
              ) : f.secundario && valor != null && (f.secundario.semaforos ? (
                // Cantidad por color, con su rango en chico.
                <span className="flex items-center gap-2 text-base leading-4 tabular-nums">
                  {([['rojo', '<70%'], ['amarillo', '70-79%'], ['verde', '80%+']] as const).map(([k, rango]) => (
                    <span key={k} className="flex items-center gap-1">
                      <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COL[k] }} />
                      <b className="font-extrabold text-slate-100">{f.secundario!.semaforos![k]}</b>
                      <span className="text-[9px] font-medium text-slate-500">{rango}</span>
                    </span>
                  ))}
                </span>
              ) : (
                <>
                  {f.secundario.etiqueta} <span className="font-bold tabular-nums text-slate-200">{f.secundario.texto}</span>
                </>
              ))}
            </div>
            <div
              className="mt-1 flex h-3.5 items-center gap-1 whitespace-nowrap text-[10px] text-slate-600"
              title={f.calculadoEn ? `Calculado el ${new Date(f.calculadoEn).toLocaleString('es-AR')}${f.refrescando ? ' (actualizando…)' : ''}` : undefined}
            >
              {f.mesDato && <span className="shrink-0 font-bold text-amber-500" title={`Último dato disponible: ${nombreMes(f.mesDato)}`}>Dato de {MES_CORTO[Number(f.mesDato.slice(5, 7)) - 1]!.toLowerCase()} {f.mesDato.slice(0, 4)} ·</span>}
              {f.refrescando && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-brand-500" />}
              <span className="min-w-0 truncate">{f.refrescando ? 'actualizando…' : f.calculadoEn ? `${f.mesDato ? '' : 'actualizado '}${haceCuanto(f.calculadoEn)}` : ''}</span>
              {abiertas > 0 && (
                <span className="ml-auto shrink-0 font-bold text-amber-500" title="Acciones del plan de acción sin terminar. Se editan en el detalle del indicador.">
                  {abiertas} {abiertas === 1 ? 'acción abierta' : 'acciones abiertas'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
  // Un indicador que ya es acumulado desde enero (diferencia de inventario) abre su detalle en «Acumulado» aunque el Tablero esté en «Mes».
  const periodoDetalle: Periodo = periodo === 'mes' && ind.acumulado && ind.serieAcumulada ? 'acumulado' : periodo;
  return (
    <Tip text={hoverDe(ind, valor, f.objetivo, !!ind.destino && areasPermitidas.includes(ind.destino.split('/')[1] ?? ''), f.detalle)} className="block h-full">
      {ind.destino && areasPermitidas.includes(ind.destino.split('/')[1] ?? '') ? (
        <a
          href={`${ind.destino}?mes=${f.mesDato ?? mes}${periodoDetalle === 'mes' ? '' : `&periodo=${periodoDetalle}`}${ind.filtro ? `&${new URLSearchParams(ind.filtro)}` : ''}`}
          className="block h-full"
          aria-label={`Ver detalle de ${ind.nombre}`}
          onClick={() => {
            try {
              sessionStorage.setItem(CLAVE_VOLVER, JSON.stringify({ destino: new URL(ind.destino!, location.origin).pathname, volver: volverA, ancla: ANCLAS[ind.id], plan: { id: ind.id, codigo: f.codigo, estado, valor, objetivo: f.objetivo, mesTexto: periodo === 'mes' ? nombreMes(mes) : (etiquetaPeriodo(periodo, mes) ?? nombreMes(mes)) } }));
            } catch {
              /* sin sessionStorage no hay botón de volver; el link anda igual */
            }
          }}
        >
          {cuerpo}
        </a>
      ) : (
        cuerpo
      )}
    </Tip>
  );
}

/** Esqueleto con la misma forma que la pantalla (cabecera, áreas y tarjetas) mientras llega lo primero del servidor. */
function Esqueleto() {
  const bloque = (c: string) => <div className={`rounded bg-slate-800 ${c}`} />;
  return (
    <div className="animate-pulse space-y-5" aria-busy="true" aria-label="Cargando el tablero">
      <div className="grid items-center gap-6 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="space-y-3">
          {bloque('h-3 w-56')}
          {bloque('h-8 w-60')}
          {bloque('h-3 w-40')}
        </div>
        <div className="flex items-end justify-center gap-1">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="w-7">
              <div className="mx-auto w-3.5 rounded-sm bg-slate-800" style={{ height: 10 + ((i * 7) % 24) }} />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-end gap-4">
          <div className="h-[88px] w-[88px] rounded-full border-[10px] border-slate-800" />
          <div className="space-y-2">
            {bloque('h-4 w-24')}
            {bloque('h-4 w-24')}
            {bloque('h-4 w-24')}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:gap-3">
        {AREAS_TABLERO.map((a) => (
          <div key={a.id} className={`rounded-2xl border border-slate-800 bg-slate-900/50 px-2 py-3 lg:px-3 ${ANCHO_AREA[a.id] ?? ''}`}>
            {bloque('h-5 w-28 max-w-full')}
            <div className="mt-2.5 flex flex-col items-center gap-2 xl:flex-row xl:justify-between">
              <div className="h-[72px] w-[72px] shrink-0 rounded-full border-[7px] border-slate-800" />
              <div className="space-y-1.5">
                {bloque('h-3 w-20')}
                {bloque('h-3 w-20')}
                {bloque('h-3 w-20')}
                {bloque('h-3 w-20')}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div>
        <div className="mb-3 flex items-center gap-3">
          {bloque('h-4 w-24')}
          <i className="h-px flex-1 bg-slate-800" />
        </div>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex min-h-[190px] flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4" style={{ borderTop: '3px solid rgb(var(--slate-600))' }}>
              <div className="flex justify-between">
                {bloque('h-4 w-24')}
                {bloque('h-5 w-20 rounded-full')}
              </div>
              {bloque('h-4 w-40')}
              <div className="mt-auto flex items-end justify-between">
                <div className="space-y-2">
                  {bloque('h-6 w-28')}
                  {bloque('h-3 w-24')}
                </div>
                {bloque('h-8 w-[110px]')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Contenido() {
  // Mes y área pueden venir en la URL (?mes=2026-11&area=prod): así el botón "Volver al Tablero central" deja todo como estaba.
  const [mesPedido, setMesPedido] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = new URLSearchParams(location.search).get('mes');
    return m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null;
  });
  const [areaSel, setAreaSel] = useState<AreaTablero>(() => {
    if (typeof window === 'undefined') return 'com';
    const a = new URLSearchParams(location.search).get('area');
    return AREAS_TABLERO.some((x) => x.id === a) ? (a as AreaTablero) : 'com';
  });
  const [periodo, setPeriodo] = useState<Periodo>(() => {
    if (typeof window === 'undefined') return 'mes';
    const p = new URLSearchParams(location.search).get('periodo');
    return p === 'trimestre' || p === 'acumulado' ? p : 'mes';
  });
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data: accionesData } = useApiQuery<{ disponible: boolean; acciones: Accion[] }>(CLAVE_ACCIONES, '/api/tablero-central-acciones');
  const accionesDe = (id: string) => (accionesData?.acciones ?? []).filter((a) => a.indicadorId === id);
  const { data, isLoading, error } = useApiQuery<Meta>(['tablero-central', mesPedido], `/api/tablero-central${mesPedido ? `?mes=${mesPedido}` : ''}`);
  const mes = data?.mes;
  // Para las barras de "% que cumplen" al mirar un mes pasado: la respuesta del mes en curso, que ya trae las líneas guardadas.
  const { data: dataActual } = useApiQuery<Meta>(['tablero-central', null], '/api/tablero-central', { enabled: !!data && data.mes !== data.mesActual });
  const [anioActual, mesActualNum] = (data?.mesActual ?? '2026-12').split('-').map(Number) as [number, number];
  const anioSel = Number((mes ?? data?.mesActual ?? '2026-12').slice(0, 4));
  const mesSel = Number((mes ?? data?.mesActual ?? '2026-12').slice(5, 7));
  const anios = Array.from({ length: anioActual - 2025 + 1 }, (_, i) => 2025 + i);
  const elegirPeriodo = (y: number, m: number) => {
    // Si el año elegido no llega a ese mes (futuro), cae al último mes disponible.
    const tope = y === anioActual ? mesActualNum : 12;
    setMesPedido(`${y}-${String(Math.min(m, tope)).padStart(2, '0')}`);
  };

  const conResolver = INDICADORES.filter((i) => i.resolver && !OCULTOS.has(i.id));
  const resultados = useQueries({
    queries: conResolver.map((i) => ({
      queryKey: ['tablero-central-ind', i.id, mes],
      queryFn: () => colaOdoo(() => pedir<ValorIndicador>(`/api/tablero-central?mes=${mes}&ind=${i.id}`)),
      enabled: !!mes,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    })),
  });
  const valorDe = new Map(conResolver.map((i, k) => [i.id, resultados[k]!]));

  // Líneas de tendencia: fetch aparte (no cuenta en el "Actualizando…" global), de a 2 indicadores por vez y recién cuando
  // terminaron los números del mes, para que lo que se ve primero salga antes y Odoo no reciba todo junto.
  const valoresListos = !!mes && resultados.every((r) => !r.isFetching);
  const [series, setSeries] = useState<Record<string, (number | null)[]>>({});
  const [objetivosSerie, setObjetivosSerie] = useState<Record<string, (number | null)[]>>({});
  const [mesesSerie, setMesesSerie] = useState<string[]>([]);
  useEffect(() => {
    if (!mes) return;
    // Arranca con las líneas guardadas en la caché y las va reemplazando por las recién calculadas.
    const guardadas: Record<string, (number | null)[]> = {};
    const objGuardados: Record<string, (number | null)[]> = {};
    for (const i of conResolver) {
      const t = data?.cache[`serie:${i.id}:${mes}`]?.datos as Tendencia | undefined;
      if (!t) continue;
      guardadas[i.id] = t.serie;
      objGuardados[i.id] = t.objetivos;
      setMesesSerie(t.meses);
    }
    setSeries(guardadas);
    setObjetivosSerie(objGuardados);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes]);

  const historiaPedida = useRef<string | null>(null);
  useEffect(() => {
    if (!mes || !valoresListos || historiaPedida.current === mes) return;
    historiaPedida.current = mes;
    let vivo = true;
    const vigente = (id: string) => {
      const g = data?.cache[`serie:${id}:${mes}`];
      const t = g?.datos as Tendencia | undefined;
      return !!g && !!t?.version && t.version === data?.version && Date.now() - Date.parse(g.calculadoEn) < TENDENCIA_VIGENTE_MS;
    };
    // Líneas vigentes: no se piden de nuevo, solo se actualiza su último punto (el mes elegido) con el valor recién calculado.
    const conUltimo = <T,>(serie: T[] | undefined, v: T): T[] => (serie?.length ? [...serie.slice(0, -1), v] : (serie ?? []));
    for (const i of conResolver) {
      const r = valorDe.get(i.id)?.data;
      if (!vigente(i.id) || r?.valor == null) continue;
      setSeries((p) => ({ ...p, [i.id]: conUltimo(p[i.id], r.valor) }));
      setObjetivosSerie((p) => ({ ...p, [i.id]: conUltimo(p[i.id], r.objetivo ?? null) }));
    }
    const cola = conResolver.filter((i) => !vigente(i.id));
    const trabajador = async () => {
      for (let i = cola.shift(); i && vivo; i = cola.shift()) {
        try {
          const r = await colaOdoo(() => pedir<Tendencia>(`/api/tablero-central?mes=${mes}&ind=${i.id}&tendencia=1`));
          if (vivo) {
            setMesesSerie(r.meses);
            setSeries((p) => ({ ...p, [i.id]: r.serie }));
            setObjetivosSerie((p) => ({ ...p, [i.id]: r.objetivos }));
          }
        } catch {
          if (vivo) setSeries((p) => (p[i.id] ? p : { ...p, [i.id]: [] }));
        }
      }
    };
    void Promise.all([trabajador(), trabajador()]);
    return () => {
      vivo = false;
      // Si se cambió de mes a mitad de camino, el mes nuevo vuelve a pedir su historia.
      if (historiaPedida.current === mes) historiaPedida.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes, valoresListos]);

  const filas: Fila[] = useMemo(() => {
    const idxArea: Record<string, number> = {};
    return INDICADORES_VISIBLES.map((ind) => {
      idxArea[ind.area] = (idxArea[ind.area] ?? 0) + 1;
      const q = valorDe.get(ind.id);
      const guardado = data?.cache[`valor:${ind.id}:${mes}`];
      const r: ValorIndicador | undefined = q?.data ?? (guardado ? { ...(guardado.datos as ValorIndicador), calculadoEn: guardado.calculadoEn } : undefined);
      let valor = r?.valor ?? null;
      let objetivo = r?.objetivo ?? ind.objetivo;
      let detalle = r?.detalle;
      let cargando = !!ind.resolver && !r && (!q || q.isLoading);
      // Trimestre / acumulado: se arman desde la serie mensual (esperan a que llegue la historia del indicador).
      if (periodo !== 'mes' && ind.periodoExacto && mes) {
        // Presupuestos: gasto total ÷ presupuesto total, ya calculado con el valor del mes. Un guardado viejo sin esto espera al nuevo.
        valor = r?.periodos?.[periodo] ?? null;
        cargando = !r?.periodos && (!q || q.isFetching);
        detalle = `${etiquetaPeriodo(periodo, mes)}: ${valor == null ? 'ningún mes cerrado con presupuesto' : 'gasto total ÷ presupuesto total de los meses cerrados'}`;
      } else if (periodo !== 'mes' && ind.resolver && mes) {
        const sr = series[ind.id];
        cargando = sr === undefined;
        const p = valorDelPeriodo(ind, mesesDelPeriodo(periodo, mes), mesesSerie, sr, objetivosSerie[ind.id]);
        valor = p.valor;
        objetivo = p.objetivo;
        detalle =
          p.valor == null
            ? `${etiquetaPeriodo(periodo, mes)}: ningún mes del período tiene dato`
            : ind.serieAcumulada
              ? (detalle ?? 'Acumulado desde enero')
              : `${etiquetaPeriodo(periodo, mes)}: ${p.suma ? 'suma' : 'promedio'} de ${p.conDato} de ${p.total} meses con dato${p.suma ? '' : ' (aproximación: promedio de los meses, no el cálculo sobre el total)'}`;
      }
      return {
        ind,
        objetivo,
        codigo: `${CODIGO_AREA[ind.area]}-${String(idxArea[ind.area]).padStart(2, '0')}`,
        valor,
        detalle,
        secundario: periodo === 'mes' ? r?.secundario : undefined,
        cargando,
        refrescando: !!ind.resolver && !q?.data && !!guardado && !!q?.isFetching,
        calculadoEn: r?.calculadoEn,
        mesDato: periodo === 'mes' ? r?.mesDato : undefined,
        estado: estadoDe(ind, valor, objetivo),
      };
    }).filter((f) => !OCULTOS.has(f.ind.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, periodo, series, objetivosSerie, mesesSerie, resultados.map((r) => `${r.isFetching}${r.data?.valor ?? 'x'}${r.data?.objetivo ?? ''}${r.data?.calculadoEn ?? ''}`).join('|')]);

  const cuenta = (lista: Fila[]): Cuenta => {
    const c: Cuenta = { verde: 0, amarillo: 0, rojo: 0, sinDato: 0, total: lista.length };
    for (const f of lista) {
      if (f.cargando) continue;
      if (f.estado === 'sin-dato') c.sinDato++;
      else c[f.estado]++;
    }
    return c;
  };
  const total = cuenta(filas);
  const calculando = filas.filter((f) => f.cargando).length;
  const refrescando = filas.filter((f) => f.refrescando).length;
  // Progreso del cálculo contra Odoo: cuántos indicadores conectados ya terminaron (bien o con error) sobre el total.
  const totalConectados = resultados.length;
  const terminados = resultados.filter((r) => !r.isFetching).length;
  const actualizando = terminados < totalConectados;
  const pctProgreso = totalConectados ? Math.round((terminados / totalConectados) * 100) : 100;

  // "% que cumplen" de los últimos 12 meses, sobre una BASE COMÚN: solo los indicadores que tienen dato en todos los meses
  // cerrados de la ventana. Así las barras comparan lo mismo mes a mes (si no, un indicador que recién empieza a tener dato
  // —por ejemplo los de Logística, que cubren 6 meses— cambia la barra sin que cambie nada en la empresa).
  // El mes en curso no exige dato (puede no tenerlo todavía) y se marca como parcial.
  const lineasListas = conResolver.every((i) => series[i.id] !== undefined);
  // Mirando un mes pasado que entra en los últimos 12, las barras siguen siendo las del mes en curso (solo se mueve el resaltado):
  // así salen al instante en vez de recalcular 12 meses por indicador. Si no hay líneas guardadas, o el mes es más viejo, se usan las propias.
  const barras = (() => {
    const propias = { meses: mesesSerie, series, objetivos: objetivosSerie, listas: lineasListas };
    if (!data || data.mes === data.mesActual || !dataActual) return propias;
    const guardadas = conResolver.flatMap((i) => {
      const t = dataActual.cache[`serie:${i.id}:${data.mesActual}`]?.datos as Tendencia | undefined;
      return t ? [{ id: i.id, t }] : [];
    });
    const meses = guardadas.find((g) => g.t.meses.at(-1) === data.mesActual)?.t.meses;
    if (!meses?.includes(data.mes)) return propias;
    const vigentes = guardadas.filter((g) => g.t.meses.at(-1) === data.mesActual);
    return {
      meses,
      series: Object.fromEntries(vigentes.map((g) => [g.id, g.t.serie])),
      objetivos: Object.fromEntries(vigentes.map((g) => [g.id, g.t.objetivos])),
      listas: true,
    };
  })();
  const cerrados = barras.meses.map((m, k) => ({ m, k })).filter((x) => x.m !== data?.mesActual);
  const base = INDICADORES.filter((ind) => {
    if (OCULTOS.has(ind.id)) return false;
    const sr = barras.series[ind.id];
    return !!sr && cerrados.length > 0 && cerrados.every(({ k }) => sr[k] != null);
  });
  const BASE_MINIMA = 3;
  const tendenciaGlobal = barras.meses.map((m, k) => {
    let ok = 0;
    let n = 0;
    for (const ind of base) {
      const v = barras.series[ind.id]?.[k];
      if (v == null) continue;
      n++;
      if (estadoDe(ind, v, barras.objetivos[ind.id]?.[k] ?? ind.objetivo) === 'verde') ok++;
    }
    const comparable = barras.listas && base.length >= BASE_MINIMA && n > 0;
    return { mes: m, pct: comparable ? Math.round((ok / n) * 100) : null, n, ok, parcial: m === data?.mesActual };
  });

  async function guardarFoto() {
    if (!data) return;
    setGuardando(true);
    setAviso(null);
    try {
      const res = await fetch('/api/tablero-central', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mes: data.mes }) });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'Error');
      setAviso(`Foto de ${nombreMes(data.mes)} guardada.`);
      await qc.invalidateQueries({ queryKey: ['tablero-central'] });
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  if (isLoading && !data) return <Esqueleto />;
  if (error && !data) return <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">No se pudo cargar el tablero: {(error as Error).message}</p>;
  if (!data) return <Esqueleto />;

  const delArea = filas.filter((f) => f.ind.area === areaSel);
  const sectores = [...new Set(delArea.map((f) => f.ind.sector))];

  return (
    <div className="space-y-5">
      {/* Cabecera: período + tendencia + anillo general, en una sola fila */}
      <header className="grid items-center gap-x-8 gap-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 px-5 py-4 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="space-y-2">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-slate-500">Tablero de indicadores · {periodo === 'mes' ? nombreMes(data.mes) : etiquetaPeriodo(periodo, data.mes)}</div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
            <span>Período</span>
            <select
              aria-label="Año"
              value={anioSel}
              onChange={(e) => elegirPeriodo(Number(e.target.value), mesSel)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
            >
              {anios.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Mes"
              value={mesSel}
              onChange={(e) => elegirPeriodo(anioSel, Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
            >
              {MESES.map((nom, i) => (
                <option key={nom} value={i + 1} disabled={anioSel * 12 + i + 1 > anioActual * 12 + mesActualNum}>
                  {nom[0]!.toUpperCase() + nom.slice(1)}
                  {anioSel === anioActual && i + 1 === mesActualNum ? ' (en curso)' : ''}
                </option>
              ))}
            </select>
          </div>
          <span role="group" aria-label="Tipo de período" className="inline-flex overflow-hidden rounded border border-slate-700">
            {(['mes', 1, 2, 3, 4, 'acumulado'] as const).map((k) => {
              const trim = typeof k === 'number';
              const activo = trim ? periodo === 'trimestre' && Math.ceil(mesSel / 3) === k : periodo === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={activo}
                  // Trimestre que todavía no empezó: no hay nada para mostrar.
                  disabled={trim && anioSel * 12 + k * 3 - 2 > anioActual * 12 + mesActualNum}
                  onClick={() => {
                    setPeriodo(trim ? 'trimestre' : k);
                    if (trim) elegirPeriodo(anioSel, k * 3);
                  }}
                  title={trim ? `Trimestre ${k} de ${anioSel} (hasta el último mes disponible)` : k === 'mes' ? 'Solo el mes elegido' : 'De enero hasta el mes elegido'}
                  className={`px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${activo ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 enabled:hover:text-slate-100'}`}
                >
                  {trim ? `Q${k}` : k === 'mes' ? 'Mes' : 'Acumulado'}
                </button>
              );
            })}
          </span>
        </div>

        <div className="flex min-w-0 flex-col items-center gap-1">
          <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">% que cumplen · últimos 12 meses</span>
          <div className="flex max-w-full items-end gap-1 overflow-x-auto pt-1">
            {tendenciaGlobal.map((t) => {
              const pct = t.pct;
              const col = pct == null ? 'rgb(var(--slate-500) / 0.35)' : pct >= 50 ? COL.verde : pct >= 30 ? COL.amarillo : COL.rojo;
              const titulo =
                pct == null
                  ? `${nombreMes(t.mes)}: ${barras.listas ? 'no hay suficientes indicadores con historia para comparar' : 'cargando la historia de los indicadores…'}`
                  : `${nombreMes(t.mes)}: ${t.ok} de ${t.n} indicadores cumplen (${pct}%).${t.parcial ? ' Mes en curso: todavía parcial.' : ''}`;
              return (
                <button
                  key={t.mes}
                  type="button"
                  onClick={() => elegirPeriodo(Number(t.mes.slice(0, 4)), Number(t.mes.slice(5, 7)))}
                  title={titulo}
                  aria-label={titulo}
                  className={`flex w-8 shrink-0 flex-col items-center gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${t.mes === data.mes ? 'bg-slate-800' : 'hover:bg-slate-800/60'}`}
                >
                  <span className="text-[10px] font-bold tabular-nums text-slate-400">{pct == null ? '—' : `${pct}%`}</span>
                  <i
                    className="block w-4 rounded-sm"
                    style={{
                      height: pct == null ? 8 : 8 + (pct / 100) * 48,
                      background: t.parcial && pct != null ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                      border: t.parcial && pct != null ? `1px solid ${col}` : undefined,
                    }}
                  />
                  <span className="text-[10px] font-bold text-slate-500">{MES_CORTO[Number(t.mes.slice(5, 7)) - 1]}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[10px] text-slate-500" title="Para que las barras comparen lo mismo mes a mes, solo cuentan los indicadores que tienen dato en todos los meses. Los que recién empiezan a tener historia (por ejemplo los de Logística o el costo de la no calidad) no entran acá, pero sí en el anillo del mes.">
            {!barras.listas
              ? 'Cargando la historia…'
              : base.length >= BASE_MINIMA
                ? `Base: ${base.length} indicadores con dato en todos los meses · rayado = mes en curso`
                : 'Todavía no hay suficientes indicadores con 12 meses de historia para comparar'}
          </span>
        </div>

        <div className="flex items-center justify-end gap-4">
          <Anillo cuenta={total} size={88} fuente={24} />
          <div className="flex flex-col gap-0.5 text-[13px] font-bold">
            {([['verde', 'cumplen'], ['amarillo', 'en alerta'], ['rojo', 'no cumplen']] as const).map(([k, t]) => (
              <span key={k} className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: COL[k] }} />
                <b className="w-6 text-base tabular-nums text-slate-100">{total[k]}</b>
                <span className="text-slate-500">{t}</span>
              </span>
            ))}
            <span className="flex items-center gap-2 text-xs text-slate-500">
              <i className="h-2.5 w-2.5 rounded-full" style={{ background: COL['sin-dato'] }} />
              <b className="w-6 text-sm tabular-nums">{total.sinDato}</b>
              sin dato
            </span>
          </div>
        </div>
      </header>
      <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-slate-500">
        {actualizando ? (
          <span className="flex items-center gap-2" role="progressbar" aria-valuemin={0} aria-valuemax={totalConectados} aria-valuenow={terminados} aria-label="Indicadores actualizados">
            <span className="relative h-1.5 w-40 overflow-hidden rounded-full bg-slate-800">
              <span className="absolute inset-y-0 left-0 rounded-full bg-brand-500 transition-[width] duration-500 ease-out" style={{ width: `${pctProgreso}%` }} />
            </span>
            <span className="tabular-nums">
              {terminados} de {totalConectados} indicadores
              {refrescando && !calculando ? ' · mostrando el último cálculo guardado mientras se actualiza' : ''}
            </span>
          </span>
        ) : (
          <span>{data.enVivo ? 'En vivo desde Odoo y la web' : 'Foto guardada del cierre del mes'}</span>
        )}
        {!data.esDev ? null : data.fotosDisponible ? (
          <button type="button" onClick={guardarFoto} disabled={guardando} className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:text-slate-100 disabled:opacity-50">
            {guardando ? 'Guardando…' : 'Guardar foto ahora'}
          </button>
        ) : (
          <span className="text-amber-500">Falta correr docs/tablero-central-schema.sql para guardar fotos</span>
        )}
        {aviso && <span className="text-slate-300">{aviso}</span>}
        {data.fotosDisponible && (
          <span title="El último día de cada mes (28, 29, 30 o 31) a las 23 h se guarda sola una foto de todos los indicadores, para armar el historial.">
            Próxima foto automática: {textoFecha(data.proximaFoto)}, 23 h
          </span>
        )}
      </div>

      {/* Selector de área con su anillo */}
      <nav aria-label="Áreas" className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:gap-3">
        {AREAS_TABLERO.map((a) => {
          const lista = filas.filter((f) => f.ind.area === a.id);
          const c = cuenta(lista);
          const sel = a.id === areaSel;
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={sel}
              onClick={() => setAreaSel(a.id)}
              className={`flex min-w-0 flex-col gap-2.5 rounded-2xl border px-2 py-3 text-left transition lg:px-3 ${ANCHO_AREA[a.id] ?? ''} ${sel ? 'border-slate-500 bg-slate-800/80 shadow-lg' : 'border-slate-800 bg-slate-900/50 hover:bg-slate-900'}`}
            >
              <span className="flex w-full items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-extrabold text-slate-100 sm:text-xs lg:text-base" title={a.nombre}>{a.nombre}</span>
                <span className="shrink-0 text-xs font-extrabold tabular-nums" style={{ color: sel ? COL.amarillo : 'rgb(var(--slate-500))' }} title={`${lista.length} indicadores en ${a.nombre}`}>
                  {lista.length}
                </span>
              </span>
              {/* Simétrico: el anillo contra el margen del nombre y la leyenda contra el de la cantidad; en pantallas más chicas, uno debajo del otro y centrados. */}
              <span className="flex w-full flex-col items-center gap-2 xl:flex-row xl:justify-between">
                <Anillo cuenta={c} size={72} fuente={18} />
                <span className="flex flex-col gap-0.5 whitespace-nowrap text-xs font-bold tabular-nums">
                  {(['verde', 'amarillo', 'rojo', 'sinDato'] as const).map((k) => (
                    <span key={k} className="flex items-center gap-1.5" title={`${k === 'sinDato' ? 'Sin dato' : ETIQUETA[k]}: ${c[k]} de ${lista.length} indicadores`}>
                      <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: k === 'sinDato' ? COL['sin-dato'] : COL[k] }} />
                      <b className="w-4 text-right text-[13px] text-slate-100">{c[k]}</b>
                      <span className="text-slate-500">{{ verde: 'cumplen', amarillo: 'en alerta', rojo: 'no cumplen', sinDato: 'sin dato' }[k]}</span>
                    </span>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Sectores del área elegida, de arriba hacia abajo */}
      <div className="space-y-8">
        {sectores.map((sector) => {
          const filasSector = delArea.filter((f) => f.ind.sector === sector);
          return (
            <section key={sector} aria-label={sector}>
              <div className="mb-3 flex items-center gap-3">
                <h3 className="text-sm font-extrabold uppercase tracking-widest" style={{ color: COL.amarillo }}>
                  {sector}
                </h3>
                <i className="h-px flex-1 bg-slate-800" />
                <span className="whitespace-nowrap text-xs font-bold text-slate-500">
                  {filasSector.length} {filasSector.length === 1 ? 'indicador' : 'indicadores'}
                </span>
              </div>
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
                {filasSector.map((f) => (
                  <Tile key={f.ind.id} f={f} serie={series[f.ind.id]} volverA={`/tablero-central/indicadores?mes=${data.mes}&area=${areaSel}${periodo === 'mes' ? '' : `&periodo=${periodo}`}`} mes={data.mes} periodo={periodo} areasPermitidas={data.areasPermitidas} acciones={accionesDe(f.ind.id)} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function TableroCentralApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
