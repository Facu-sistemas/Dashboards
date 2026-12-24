import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { MAI_DATOS } from '@/lib/espumado-mai-datos';
import {
  ESTADO_VACIO, armarDias, calcularStock, claveSku, crearSkus, idealDe, indicesVenta, normalizarPedidos, pedidosIniciales, sumarDia,
  type MaiEstado,
} from '@/lib/espumado-mai';
import type { MaiVivo } from '@/pages/api/espumado-mai-vivo';
import { MaiProvider, Aviso, Btn, type MaiUi } from './espumado-mai/contexto';
import PlanVista from './espumado-mai/PlanVista';
import CargarVista from './espumado-mai/CargarVista';
import VentaVista from './espumado-mai/VentaVista';
import StockVista from './espumado-mai/StockVista';
import DiaVista from './espumado-mai/DiaVista';
import ConsumoVista from './espumado-mai/ConsumoVista';
import IdealVista from './espumado-mai/IdealVista';

const VISTAS = [
  { id: 'plan', label: 'Plan del espumador', C: PlanVista },
  { id: 'cargar', label: 'Cargar (espumador)', C: CargarVista },
  { id: 'venta', label: 'Venta de block', C: VentaVista },
  { id: 'stock', label: 'Stock', C: StockVista },
  { id: 'dia', label: 'Ver un día', C: DiaVista },
  { id: 'consumo', label: 'Consumo', C: ConsumoVista },
  { id: 'ideal', label: 'Stock ideal', C: IdealVista },
] as const;

const KEY_LOCAL = 'espumado-mai-v1';

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

type Guardado = 'cargando' | 'ok' | 'pendiente' | 'guardando' | 'local' | 'conflicto' | 'error';

function EspumadoMaiInner() {
  const sk = useMemo(() => crearSkus(MAI_DATOS), []);
  const iVenta = useMemo(() => indicesVenta(sk), [sk]);
  const skIdx = useMemo(() => {
    const m = new Map<string, number>();
    sk.forEach((x, i) => m.set(claveSku(x), i));
    return (k: string) => m.get(k) ?? (/^\d+$/.test(k) ? +k : undefined);
  }, [sk]);

  const vivoQ = useApiQuery<MaiVivo>(['espumado-mai-vivo'], '/api/espumado-mai-vivo');
  const vivo = vivoQ.data;
  const hoy = vivo?.hoy ?? hoyLocal();

  const [vista, setVista] = useState<(typeof VISTAS)[number]['id']>('plan');
  const [st, setSt] = useState<MaiEstado | null>(null);
  const [guardado, setGuardado] = useState<Guardado>('cargando');
  const stRef = useRef<MaiEstado | null>(null);
  const baseRef = useRef<string | null>(null);
  const modoLocal = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const cola = useRef<Promise<void>>(Promise.resolve());

  const [ui, setUiRaw] = useState<MaiUi>(() => {
    const h = hoyLocal();
    return { desde: sumarDia(h, 1), hasta: sumarDia(h, 2), solo: true, fechaSel: h, tipoSel: 0, colSel: null, modo: 'p90', porMed: false, desdeC: '2026-10-01', diaSel: null, vMes: `${h.slice(5, 7)}/26` };
  });
  const setUi = useCallback((p: Partial<MaiUi>) => setUiRaw((u) => ({ ...u, ...p })), []);

  const armar = useCallback((datos: unknown): MaiEstado => {
    const e: MaiEstado = { ...structuredClone(ESTADO_VACIO), ...((datos as Partial<MaiEstado>) ?? {}) };
    e.ped2 = normalizarPedidos(e.ped2 ?? pedidosIniciales(MAI_DATOS, sk), sk);
    return e;
  }, [sk]);

  /* carga inicial: lo guardado en el servidor; si no hay tabla, lo del navegador */
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await fetch('/api/espumado-mai-estado', { headers: { Accept: 'application/json' } });
        const j = await r.json();
        if (!vivo) return;
        if (!r.ok || !j.ok) throw new Error(j.error ?? 'Error');
        if (j.data.disponible) {
          baseRef.current = j.data.actualizadoEn;
          const e = armar(j.data.datos);
          stRef.current = e;
          setSt(e);
          setGuardado('ok');
        } else {
          modoLocal.current = true;
          let local: unknown = null;
          try { local = JSON.parse(localStorage.getItem(KEY_LOCAL) ?? 'null'); } catch { /* vacío */ }
          const e = armar(local);
          stRef.current = e;
          setSt(e);
          setGuardado('local');
        }
      } catch {
        if (!vivo) return;
        setGuardado('error');
      }
    })();
    return () => { vivo = false; };
  }, [armar]);

  const persistir = useCallback(async () => {
    const actual = stRef.current;
    if (!actual) return;
    if (modoLocal.current) {
      try { localStorage.setItem(KEY_LOCAL, JSON.stringify(actual)); } catch { /* sin espacio */ }
      return setGuardado('local');
    }
    setGuardado('guardando');
    try {
      const r = await fetch('/api/espumado-mai-estado', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ datos: actual, base: baseRef.current }) });
      const j = await r.json();
      if (!r.ok || !j.ok) return setGuardado(String(j.error ?? '').startsWith('CONFLICTO') ? 'conflicto' : 'error');
      baseRef.current = j.data.actualizadoEn;
      setGuardado(stRef.current === actual ? 'ok' : 'pendiente');
    } catch {
      setGuardado('error');
    }
  }, []);

  const mutar = useCallback((fn: (s: MaiEstado) => void) => {
    const base = stRef.current;
    if (!base) return;
    const n = structuredClone(base);
    fn(n);
    n.ped2 = normalizarPedidos(n.ped2 ?? [], sk);
    stRef.current = n;
    setSt(n);
    setGuardado((g) => (g === 'conflicto' ? g : 'pendiente'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { cola.current = cola.current.then(persistir); }, 500);
  }, [persistir, sk]);

  const dias = useMemo(() => (st ? armarDias(MAI_DATOS, st) : []), [st]);
  const stock = useMemo(() => calcularStock(MAI_DATOS, dias), [dias]);
  const ideal = useMemo(() => (st ? idealDe(sk, st) : []), [st, sk]);

  const corteDe = useCallback((f: string) => vivo?.corte.dias[f] ?? MAI_DATOS.corte[f], [vivo]);

  if (!st) {
    return guardado === 'error'
      ? <Aviso tono="bad">No se pudo cargar la pestaña. Recargá la página.</Aviso>
      : <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />;
  }

  const Vista = VISTAS.find((v) => v.id === vista)!.C;
  const msg: Record<Guardado, { t: string; c: string }> = {
    cargando: { t: '', c: '' },
    ok: { t: 'Guardado', c: 'text-status-green' },
    pendiente: { t: 'Guardando…', c: 'text-slate-400' },
    guardando: { t: 'Guardando…', c: 'text-slate-400' },
    local: { t: 'Guardado solo en este navegador', c: 'text-status-yellow' },
    conflicto: { t: 'Cambios sin guardar', c: 'text-status-red' },
    error: { t: 'No se pudo guardar', c: 'text-status-red' },
  };

  return (
    <MaiProvider valor={{ sk, st, mutar, ui, setUi, hoy, dias, stock, ideal, vivo, corteDe, skIdx, iVenta, clientes: MAI_DATOS.cli, cortesComunes: MAI_DATOS.cortes }}>
      <div className="flex flex-col gap-4">
        <Aviso tono="info">
          Adaptación de la previsualización de Mai. El stock parte de la planilla «Análisis de block» al 21/12 y se mueve con lo que se carga acá; se corrige con un conteo físico.
          El corte de poliéster se lee en vivo de la hoja de Mai.
        </Aviso>
        {guardado === 'local' && (
          <Aviso>Falta crear la tabla en Supabase (docs/espumado-mai-schema.sql): mientras tanto lo que cargues queda solo en este navegador y no lo ve nadie más.</Aviso>
        )}
        {guardado === 'conflicto' && (
          <Aviso tono="bad">
            Otra persona guardó cambios mientras tenías la pantalla abierta, y lo último que hiciste no se guardó para no pisarlos.{' '}
            <button type="button" className="underline" onClick={() => window.location.reload()}>Recargar</button>
          </Aviso>
        )}
        {guardado === 'error' && <Aviso tono="bad">No se pudo guardar. Revisá la conexión; los cambios siguen en pantalla.</Aviso>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {VISTAS.map((v) => <Btn key={v.id} on={v.id === vista} onClick={() => setVista(v.id)}>{v.label}</Btn>)}
          </div>
          <span className={`text-xs ${msg[guardado].c}`}>{msg[guardado].t}</span>
        </div>
        <Vista />
      </div>
    </MaiProvider>
  );
}

export default function EspumadoMaiApp() {
  return (
    <QueryProvider>
      <EspumadoMaiInner />
    </QueryProvider>
  );
}
