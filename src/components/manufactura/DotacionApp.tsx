import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { exigirJson } from '@/lib/respuesta-no-json';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import {
  AREAS_DOTACION,
  MAX_HISTORIAL_DOTACION,
  ROLES_DOTACION,
  type AreaDotacion,
  type AusenciaDotacion,
  type EstadoDotacion,
  type LineaDotacion,
  type PersonaDotacion,
  type PuestoDotacion,
  type RolDotacion,
} from '@/lib/dotacion';

interface DotacionResult {
  personas: PersonaDotacion[];
  ausencias: AusenciaDotacion[];
  desde: string;
  hasta: string;
  disponible: boolean;
  estado: EstadoDotacion;
  actualizado: string | null;
  /** false = todavía hay un solo estado para todos los días. */
  porDia?: boolean;
}

/** Un cambio hecho en la pantalla; se vuelve a aplicar si otra persona guardó en el medio. */
interface Cambio {
  fn: (e: EstadoDotacion) => void;
  msg?: string;
  f: string;
}

type Vista = 'tablero' | 'ausencias' | 'personal';
type Estado = 'ok' | 'cub' | 'falta' | 'vac';

interface Slot {
  linea: LineaDotacion;
  puesto: PuestoDotacion;
  titular: PersonaDotacion | null;
  ausencia: AusenciaDotacion | null;
  cubre: PersonaDotacion | null;
  st: Estado;
}

const COLOR_AREA: Record<AreaDotacion, string> = { Living: '#e0621c', Colchones: '#2f6fe0' };
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function hoyAr(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}
const addD = (s: string, n: number) => {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diffD = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const dm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const dow = (s: string) => new Date(`${s}T12:00:00Z`).getUTCDay();
const dia = (s: string) => `${DIAS[dow(s)]} ${dm(s)}`;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ok = (s: Slot) => s.st === 'ok' || s.st === 'cub';

const selCls =
  'w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm font-medium text-slate-100 focus:border-brand-500 focus:outline-none';

/** «hoy 14:05», «ayer 09:30» o «28/12 16:20», en hora de Argentina. */
function cuando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const ar = (x: Date) => new Date(x.getTime() - 3 * 3_600_000).toISOString();
  const dia = ar(d).slice(0, 10);
  const hoy = ar(new Date()).slice(0, 10);
  const ayer = ar(new Date(Date.now() - 86_400_000)).slice(0, 10);
  const hora = ar(d).slice(11, 16);
  if (dia === hoy) return `hoy ${hora}`;
  if (dia === ayer) return `ayer ${hora}`;
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)} ${hora}`;
}

function iniciales(nombre: string): string {
  const w = nombre.trim().split(/\s+/);
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase();
}

/** Foto de la ficha del empleado en Odoo (pasa por /api/dotacion-foto); si no tiene foto o falla, muestra las iniciales. */
function Avatar({ p, size = 24 }: { p: PersonaDotacion; size?: number }) {
  const [err, setErr] = useState(false);
  const base = { width: size, height: size, minWidth: size, fontSize: Math.round(size * 0.4) };
  if (err) {
    return (
      <span style={base} className="inline-flex items-center justify-center rounded-full bg-slate-700 font-bold text-slate-200" aria-hidden>
        {iniciales(p.nombre)}
      </span>
    );
  }
  return (
    <img
      src={`/api/dotacion-foto?id=${p.id}`}
      alt=""
      loading="lazy"
      onError={() => setErr(true)}
      style={base}
      className="rounded-full bg-slate-700 object-cover"
    />
  );
}

interface GrupoPersonas {
  label: string;
  personas: PersonaDotacion[];
}

/** Desplegable con buscador y foto: reemplaza al <select> para elegir una persona entre decenas. */
function PersonaSelect({
  value,
  grupos,
  vacio,
  nota,
  onChange,
  ariaLabel,
  title,
  className,
  colorBorde,
  actual,
}: {
  value: PersonaDotacion | null;
  grupos: GrupoPersonas[];
  vacio: string;
  nota: (p: PersonaDotacion) => string;
  onChange: (id: number | null) => void;
  ariaLabel: string;
  title?: string;
  className?: string;
  colorBorde?: string;
  actual?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  const nq = norm(q.trim());
  const filtrados = grupos
    .map((g) => ({ ...g, personas: g.personas.filter((p) => !nq || norm(p.nombre).includes(nq)) }))
    .filter((g) => g.personas.length > 0);
  const primero = filtrados[0]?.personas[0];

  function elegir(id: number | null) {
    setAbierto(false);
    setQ('');
    onChange(id);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={abierto}
        title={title}
        style={{ borderLeft: `5px solid ${colorBorde ?? '#334155'}` }}
        className={`${selCls} flex items-center gap-2 text-left ${className ?? ''}`}
      >
        {value && <Avatar p={value} />}
        <span className={`min-w-0 flex-1 truncate ${actual ? 'line-through opacity-70' : ''}`}>{value ? value.nombre : vacio}</span>
        <span className="text-xs text-slate-500" aria-hidden>▾</span>
      </button>
      {abierto && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded border border-slate-700 bg-slate-900 shadow-lg">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && primero) {
                e.preventDefault();
                elegir(primero.id);
              }
            }}
            placeholder="Buscar por nombre…"
            aria-label="Buscar persona"
            className="w-full border-b border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none"
          />
          <ul className="max-h-64 overflow-y-auto py-1 text-sm">
            <li>
              <button type="button" onClick={() => elegir(null)} className="w-full px-3 py-1.5 text-left text-slate-400 hover:bg-slate-800">
                {vacio}
              </button>
            </li>
            {filtrados.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">Nadie coincide con la búsqueda.</li>}
            {filtrados.map((g) => (
              <Fragment key={g.label}>
                <li className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{g.label}</li>
                {g.personas.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => elegir(p.id)}
                      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-800 ${value?.id === p.id ? 'bg-slate-800' : ''}`}
                    >
                      <Avatar p={p} size={26} />
                      <span className="min-w-0 flex-1 truncate text-slate-100">{p.nombre}</span>
                      <span className="shrink-0 text-xs text-slate-500">{nota(p)}</span>
                    </button>
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, hint, malo, principal }: { label: string; value: string; hint: string; malo?: boolean; principal?: boolean }) {
  return (
    <div
      title={hint}
      className={`rounded-lg border p-3 ${principal ? 'border-status-yellow/60 bg-status-yellow/15' : 'border-slate-800 bg-slate-900'}`}
    >
      <p className={`text-3xl font-extrabold leading-none ${malo ? 'text-status-red' : 'text-slate-100'}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-400">{label}</p>
    </div>
  );
}

function DotacionInner() {
  const query = useApiQuery<DotacionResult>(['dotacion'], '/api/dotacion');
  const data = query.data;
  const qc = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);

  const [vista, setVista] = useState<Vista>('tablero');
  const [F, setF] = useState(hoyAr);
  const [est, setEst] = useState<EstadoDotacion | null>(null);
  const [editando, setEditando] = useState(false);
  const [estadoGuardado, setEstadoGuardado] = useState('');
  const [aviso, setAviso] = useState('');
  const [q, setQ] = useState('');
  const [fArea, setFArea] = useState<'' | AreaDotacion>('');
  const [nuevoRol, setNuevoRol] = useState<Record<string, RolDotacion>>({});
  /** Puesto que se está arrastrando (modo editar) y puesto sobre el que está pasando. */
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [nuevaLinea, setNuevaLinea] = useState<Record<string, { nombre: string; rol: RolDotacion; n: string }>>({});
  const guardarTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoy = hoyAr();

  /** Última versión guardada que vio esta pantalla, el estado vigente y los cambios que todavía no se confirmaron en el servidor. */
  const baseRef = useRef<string | null>(null);
  const estRef = useRef<EstadoDotacion | null>(null);
  const pendRef = useRef<Cambio[]>([]);
  const guardandoRef = useRef(false);
  /** Día que se está viendo y guardando. Cambia recién cuando lo pendiente del anterior quedó guardado. */
  const diaRef = useRef(F);
  /** Se pudo leer lo guardado: sin eso no se guarda, para no pisarlo con la estructura inicial. */
  const disponibleRef = useRef(false);
  const cambiandoRef = useRef(false);
  const [cambiando, setCambiando] = useState(false);
  const [errorGuardado, setErrorGuardado] = useState('');
  const [haciendoPdf, setHaciendoPdf] = useState(false);
  const [errorPdf, setErrorPdf] = useState(false);

  useEffect(() => {
    if (data && est === null) {
      baseRef.current = data.actualizado;
      estRef.current = data.estado;
      disponibleRef.current = data.disponible;
      setEst(data.estado);
    }
  }, [data, est]);

  const personas = data?.personas ?? [];
  const ausencias = data?.ausencias ?? [];
  const porId = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const rolDe = (id: number): RolDotacion => est?.roles[String(id)] ?? 'Operario';
  const ausDe = (pid: number, d: string) => ausencias.find((a) => a.pid === pid && a.desde <= d && d <= a.hasta) ?? null;

  /** Titular de cada puesto → su id (para mostrar «Puesto titular» y no repetir titulares en los desplegables). */
  const titulares = useMemo(() => {
    const m = new Map<number, string>();
    if (est) for (const [pu, id] of Object.entries(est.asig)) m.set(id, pu);
    return m;
  }, [est]);

  function puLabel(puId: string | undefined): string {
    if (!est || !puId) return '';
    for (const l of est.lineas) {
      const p = l.puestos.find((x) => x.id === puId);
      if (p) return `${l.nombre} · ${p.rol}`;
    }
    return '';
  }

  /** Quién está en cada puesto el día F: el titular, o quien lo cubre si el titular está ausente (y no está ya trabajando en otro lado). */
  const plan = useMemo(() => {
    if (!est) return { slots: [] as Slot[], work: new Map<number, string>(), libres: [] as PersonaDotacion[] };
    const work = new Map<number, string>();
    const slots: Slot[] = [];
    for (const linea of est.lineas) {
      for (const puesto of linea.puestos) {
        const titular = porId.get(est.asig[puesto.id] ?? -1) ?? null;
        let ausencia: AusenciaDotacion | null = null;
        let cubre: PersonaDotacion | null = null;
        if (titular) {
          ausencia = ausDe(titular.id, F);
          if (!ausencia) work.set(titular.id, puesto.id);
          else {
            const c = porId.get(est.cubre[String(ausencia.id)] ?? -1);
            if (c && !ausDe(c.id, F)) cubre = c;
          }
        }
        slots.push({ linea, puesto, titular, ausencia, cubre, st: !titular ? 'vac' : ausencia ? (cubre ? 'cub' : 'falta') : 'ok' });
      }
    }
    for (const s of slots) {
      if (!s.cubre) continue;
      if (work.has(s.cubre.id)) {
        s.cubre = null;
        s.st = 'falta';
      } else work.set(s.cubre.id, s.puesto.id);
    }
    const libres = personas.filter((p) => !work.has(p.id) && !ausDe(p.id, F)).sort((a, b) => a.nombre.localeCompare(b.nombre));
    return { slots, work, libres };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [est, F, porId, ausencias, personas]);

  /** Vuelve a leer personas y ausencias de Odoo ignorando lo guardado en memoria; no toca lo que se eligió en la web. */
  async function forzarSync() {
    setSincronizando(true);
    setAviso('');
    try {
      const res = await fetch('/api/dotacion?forzar=1', { headers: { Accept: 'application/json' } });
      exigirJson(res);
      const body = (await res.json()) as { ok: boolean; data?: DotacionResult; error?: string };
      if (!res.ok || !body.ok || !body.data) throw new Error(body.error ?? 'No se pudo leer Odoo');
      qc.setQueryData(['dotacion'], body.data);
      setAviso(`Sincronizado con Odoo: ${body.data.personas.length} personas y ${body.data.ausencias.length} ausencias.`);
    } catch (e) {
      setAviso(`No se pudo sincronizar con Odoo: ${(e as Error).message}`);
    } finally {
      setSincronizando(false);
    }
  }

  function aplicarCambio(base: EstadoDotacion, c: Cambio): EstadoDotacion {
    const n: EstadoDotacion = JSON.parse(JSON.stringify(base));
    c.fn(n);
    // El servidor rechaza textos de más de 240: uno largo no puede trabar el guardado de todo lo demás.
    if (c.msg) n.historial = [{ f: c.f, msg: c.msg.slice(0, 240), por: '' }, ...(n.historial ?? [])].slice(0, MAX_HISTORIAL_DOTACION);
    return n;
  }

  async function leerDia(dia: string): Promise<DotacionResult> {
    const res = await fetch(`/api/dotacion?dia=${dia}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    exigirJson(res);
    const json = (await res.json()) as { ok: boolean; data?: DotacionResult; error?: string };
    if (!res.ok || !json.ok || !json.data?.disponible) throw new Error(json.error ?? 'no se pudo leer lo último guardado');
    disponibleRef.current = true;
    return json.data;
  }

  /** Lee lo último del servidor y le vuelve a aplicar lo que esta pantalla hizo y todavía no se había guardado. */
  async function traerYReaplicar(): Promise<void> {
    const d = await leerDia(diaRef.current);
    baseRef.current = d.actualizado;
    let e = d.estado;
    for (const c of pendRef.current) e = aplicarCambio(e, c);
    estRef.current = e;
    setEst(e);
  }

  async function guardarAhora() {
    if (guardandoRef.current) return;
    if (guardarTimer.current) clearTimeout(guardarTimer.current);
    guardarTimer.current = null;
    guardandoRef.current = true;
    setEstadoGuardado('Guardando…');
    setErrorGuardado('');
    let otraVez = false;
    let reintentar = false;
    try {
      for (let intento = 0; intento < 4; intento++) {
        const actual = estRef.current;
        if (!actual) return;
        const cuantos = pendRef.current.length;
        reintentar = true; // sin respuesta (red caída): se vuelve a probar solo
        const res = await fetch('/api/dotacion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ ...actual, dia: diaRef.current, base: baseRef.current }),
          keepalive: true, // termina de enviarse aunque se cierre la pestaña
        });
        reintentar = res.status >= 500;
        exigirJson(res);
        const json = (await res.json()) as { ok: boolean; error?: string; data?: { actualizado?: string } };
        if (res.ok && json.ok) {
          if (json.data?.actualizado) baseRef.current = json.data.actualizado;
          pendRef.current.splice(0, cuantos);
          if (pendRef.current.length === 0) setEstadoGuardado(`Guardado ${new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}`);
          else otraVez = true;
          return;
        }
        if (!String(json.error ?? '').startsWith('CONFLICTO')) throw new Error(json.error ?? 'error del servidor');
        reintentar = true;
        await traerYReaplicar();
      }
      throw new Error('otra persona está guardando al mismo tiempo');
    } catch (e) {
      setEstadoGuardado('');
      setErrorGuardado((e as Error).message);
      if (reintentar) guardarTimer.current = setTimeout(() => void guardarAhora(), 10_000);
    } finally {
      guardandoRef.current = false;
      if (otraVez) guardarTimer.current = setTimeout(() => void guardarAhora(), 600);
    }
  }

  function guardarSoon() {
    if (!disponibleRef.current) {
      setEstadoGuardado('');
      setErrorGuardado('no se pudo leer la tabla de dotación en Supabase; recargá la página');
      return;
    }
    setEstadoGuardado('Guardando…');
    if (guardarTimer.current) clearTimeout(guardarTimer.current);
    guardarTimer.current = setTimeout(() => void guardarAhora(), 600);
  }

  function mut(fn: (e: EstadoDotacion) => void, msg?: string) {
    const base = estRef.current;
    if (!base || cambiandoRef.current) return;
    const c: Cambio = { fn, msg: msg && diaRef.current !== hoyAr() ? `${msg} (para el ${dm(diaRef.current)})` : msg, f: new Date().toISOString() };
    const nuevo = aplicarCambio(base, c);
    pendRef.current.push(c);
    estRef.current = nuevo;
    setEst(nuevo);
    setAviso(msg ?? '');
    guardarSoon();
  }

  /** Espera a que no quede nada sin guardar. false = algo no se pudo guardar. */
  async function terminarDeGuardar(): Promise<boolean> {
    for (let i = 0; i < 150 && (guardandoRef.current || pendRef.current.length > 0); i++) {
      if (guardandoRef.current) await new Promise((r) => setTimeout(r, 100));
      else {
        const antes = pendRef.current.length;
        await guardarAhora();
        if (pendRef.current.length >= antes) return false;
      }
    }
    return pendRef.current.length === 0;
  }

  /** Cambia de día: primero termina de guardar el que se estaba viendo y después trae cómo quedó guardado el otro. */
  async function irA(dia: string) {
    if (cambiandoRef.current || dia === diaRef.current) return;
    cambiandoRef.current = true;
    setCambiando(true);
    try {
      if (!(await terminarDeGuardar())) {
        setAviso('Hay cambios sin guardar en este día: no se cambió de fecha para no perderlos.');
        return;
      }
      const d = await leerDia(dia);
      diaRef.current = dia;
      baseRef.current = d.actualizado;
      estRef.current = d.estado;
      setEst(d.estado);
      setF(dia);
      setAviso('');
      setEstadoGuardado('');
    } catch (e) {
      setAviso(`No se pudo abrir el ${dm(dia)}: ${(e as Error).message}`);
    } finally {
      cambiandoRef.current = false;
      setCambiando(false);
    }
  }

  /* Pantalla abierta mucho rato: si no hay nada sin guardar, se actualiza sola con lo que cambiaron los demás. Si pasó la medianoche
     mirando «hoy», pasa al día nuevo: lo que se cargue a la mañana no puede caer en el día anterior. */
  useEffect(() => {
    let ultimoHoy = hoyAr();
    const t = setInterval(async () => {
      const ocupado = () => pendRef.current.length > 0 || guardandoRef.current || cambiandoRef.current;
      if (ocupado() || document.hidden || !estRef.current) return;
      const ahora = hoyAr();
      if (ahora !== ultimoHoy) {
        const mirabaHoy = diaRef.current === ultimoHoy;
        ultimoHoy = ahora;
        if (mirabaHoy) return void irA(ahora);
      }
      const dia = diaRef.current;
      try {
        const d = await leerDia(dia);
        if (ocupado() || diaRef.current !== dia || d.actualizado === baseRef.current) return;
        baseRef.current = d.actualizado;
        estRef.current = d.estado;
        setEst(d.estado);
      } catch {
        /* se reintenta en el próximo ciclo */
      }
    }, 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Al salir de la página, lo pendiente se manda en ese momento en vez de esperar; si todavía no se confirmó, el navegador pregunta. */
  useEffect(() => {
    const mandar = () => {
      if (document.hidden && pendRef.current.length > 0) void guardarAhora();
    };
    const avisar = (e: BeforeUnloadEvent) => {
      if (pendRef.current.length === 0) return;
      void guardarAhora();
      e.preventDefault();
    };
    document.addEventListener('visibilitychange', mandar);
    window.addEventListener('beforeunload', avisar);
    return () => {
      document.removeEventListener('visibilitychange', mandar);
      window.removeEventListener('beforeunload', avisar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Mueve un puesto a la posición de otro (en la misma línea o en otra); el titular lo acompaña porque se asigna por id de puesto. */
  function moverPuesto(origenId: string, destinoId: string) {
    if (origenId === destinoId || !est) return;
    const lo = est.lineas.find((l) => l.puestos.some((q) => q.id === origenId));
    const po = lo?.puestos.find((q) => q.id === origenId);
    const ld = destinoId.startsWith('fin:') ? est.lineas.find((l) => l.id === destinoId.slice(4)) : est.lineas.find((l) => l.puestos.some((q) => q.id === destinoId));
    const quien = porId.get(est.asig[origenId] ?? -1);
    const io = lo ? lo.puestos.findIndex((q) => q.id === origenId) : -1;
    const jd = !ld ? -1 : destinoId.startsWith('fin:') ? ld.puestos.length : ld.puestos.findIndex((q) => q.id === destinoId);
    const mismaLinea = ld === lo;
    const lugarFinal = jd - (mismaLinea && io < jd ? 1 : 0) + 1;
    const quienTxt = `${po?.rol ?? 'Puesto'}${quien ? ` (${quien.nombre})` : ''}`;
    const msg = mismaLinea
      ? `${quienTxt} subió/bajó en ${lo?.nombre}: del lugar ${io + 1} al ${lugarFinal}`
      : `${quienTxt} pasó de ${lo?.nombre} (lugar ${io + 1}) a ${ld?.nombre} (lugar ${lugarFinal})`;
    mut((x) => {
      let mov: PuestoDotacion | undefined;
      let desde: { linea: (typeof x.lineas)[number]; i: number } | undefined;
      for (const l of x.lineas) {
        const i = l.puestos.findIndex((p) => p.id === origenId);
        if (i >= 0) {
          mov = l.puestos.splice(i, 1)[0];
          desde = { linea: l, i };
        }
      }
      if (!mov) return;
      if (destinoId.startsWith('fin:')) {
        const fin = x.lineas.find((l) => l.id === destinoId.slice(4));
        if (fin) fin.puestos.push(mov);
        else desde?.linea.puestos.splice(desde.i, 0, mov); // el destino ya no existe (lo borró otra persona): el puesto vuelve a su lugar
        return;
      }
      for (const l of x.lineas) {
        const j = l.puestos.findIndex((p) => p.id === destinoId);
        if (j >= 0) {
          l.puestos.splice(j, 0, mov);
          return;
        }
      }
      desde?.linea.puestos.splice(desde.i, 0, mov); // el puesto destino ya no existe: vuelve a su lugar

    }, msg);
  }

  function autoCubrir() {
    const pool = plan.libres.slice();
    let n = 0;
    let sinGente = 0;
    const cambios: [number, number][] = [];
    for (const s of plan.slots) {
      if (s.st !== 'falta' || !s.ausencia) continue;
      const rol = s.puesto.rol;
      const pick =
        pool.find((p) => p.area === s.linea.area && rolDe(p.id) === rol) ??
        pool.find((p) => p.area !== s.linea.area && rolDe(p.id) === rol) ??
        pool.find((p) => p.area === s.linea.area);
      if (pick) {
        cambios.push([s.ausencia.id, pick.id]);
        pool.splice(pool.indexOf(pick), 1);
        n++;
      } else sinGente++;
    }
    if (n === 0 && sinGente === 0) {
      setAviso('No hay faltantes para cubrir');
      return;
    }
    mut(
      (e) => {
        for (const [aus, pid] of cambios) e.cubre[String(aus)] = pid;
      },
      `Se cubrieron ${n} puesto${n === 1 ? '' : 's'}${sinGente ? `; ${sinGente} sin gente disponible` : ''}`
    );
  }

  if (query.isError) {
    return (
      <p className="rounded border border-status-red/50 bg-status-red/10 p-3 text-sm text-status-red">
        No se pudieron cargar los datos: {(query.error as Error).message}
      </p>
    );
  }
  if (query.isLoading || !data || !est) return <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />;

  const total = plan.slots.length;
  const cubiertos = plan.slots.filter(ok).length;
  const fuera = personas.filter((p) => ausDe(p.id, F)).length;
  const pronto = ausencias.filter((a) => porId.has(a.pid) && a.desde > F && a.desde <= addD(F, 14));
  const fuerHoy = ausencias.filter((a) => porId.has(a.pid) && a.desde <= F && F <= a.hasta).sort((x, y) => x.hasta.localeCompare(y.hasta));
  const tipoCls = (t: string) =>
    t === 'Vacaciones' ? 'bg-brand-500/20 text-brand-400' : t === 'Licencia médica' ? 'bg-status-red/15 text-status-red' : 'bg-status-yellow/20 text-status-yellow';

  function gruposTitular(pu: PuestoDotacion): GrupoPersonas[] {
    return AREAS_DOTACION.map((ar) => ({
      label: ar,
      personas: personas
        .filter((p) => p.area === ar && (!titulares.has(p.id) || titulares.get(p.id) === pu.id))
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
    }));
  }

  function gruposCubre(s: Slot): GrupoPersonas[] {
    const lista = plan.libres.slice();
    if (s.cubre && !lista.includes(s.cubre)) lista.unshift(s.cubre);
    return [
      { label: 'Mismo rol y área', personas: lista.filter((p) => p.area === s.linea.area && rolDe(p.id) === s.puesto.rol) },
      { label: 'Misma área', personas: lista.filter((p) => p.area === s.linea.area && rolDe(p.id) !== s.puesto.rol) },
      { label: 'Otra área (préstamo)', personas: lista.filter((p) => p.area !== s.linea.area) },
    ];
  }

  function SlotView({ s }: { s: Slot }) {
    const colorT = s.titular ? COLOR_AREA[s.titular.area] : undefined;
    const colorC = s.cubre ? COLOR_AREA[s.cubre.area] : undefined;
    return (
      <div
        className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 border-t border-dashed border-slate-800 py-2 first:border-t-0 ${
          editando && sobre === s.puesto.id && arrastrando !== s.puesto.id ? 'border-t-2 !border-solid !border-brand-500' : ''
        } ${editando && arrastrando === s.puesto.id ? 'opacity-40' : ''}`}
        onDragOver={editando ? (e) => { if (arrastrando) { e.preventDefault(); setSobre(s.puesto.id); } } : undefined}
        onDrop={editando ? (e) => { e.preventDefault(); if (arrastrando) moverPuesto(arrastrando, s.puesto.id); setArrastrando(null); setSobre(null); } : undefined}
      >
        <span className="col-span-2 flex items-center gap-1.5 text-xs text-slate-500">
          {editando && (
            <span
              draggable
              onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.puesto.id); setArrastrando(s.puesto.id); }}
              onDragEnd={() => { setArrastrando(null); setSobre(null); }}
              className="cursor-grab select-none rounded px-1 text-base leading-none text-slate-400 hover:bg-slate-800 hover:text-slate-100 active:cursor-grabbing"
              title="Arrastrá para subir o bajar este puesto (también se puede pasar a otra línea). El titular se mueve con él."
              aria-label="Arrastrar puesto"
            >
              ⠿
            </span>
          )}
          {s.puesto.rol}
        </span>
        <div>
          <PersonaSelect
            value={s.titular}
            grupos={gruposTitular(s.puesto)}
            vacio="— Vacante —"
            nota={(p) => `${rolDe(p.id) !== s.puesto.rol ? rolDe(p.id) : ''}${ausDe(p.id, F) ? ' · ausente' : ''}`.replace(/^ · /, '')}
            onChange={(v) =>
              mut(
                (x) => {
                  if (v) x.asig[s.puesto.id] = v;
                  else delete x.asig[s.puesto.id];
                },
                v ? `${porId.get(v)?.nombre} asignado a ${s.linea.nombre} · ${s.puesto.rol}${s.titular ? ` (antes: ${s.titular.nombre})` : ''}` : `${s.linea.nombre} · ${s.puesto.rol}${s.titular ? ` (${s.titular.nombre})` : ''} quedó vacante`
              )
            }
            ariaLabel={`${s.linea.nombre}, ${s.puesto.rol}`}
            title="Titular del puesto: se elige acá y se guarda en la web (Odoo no tiene este dato)"
            colorBorde={colorT}
            actual={s.st === 'falta' || s.st === 'cub'}
            className={s.st === 'vac' ? '!border-status-red/70 bg-status-red/10 text-status-red' : ''}
          />
          {s.titular && !s.ausencia && s.titular.area !== s.linea.area && (
            <span className="mt-1 inline-block rounded-full bg-status-yellow/20 px-2 text-xs font-bold text-status-yellow">préstamo de {s.titular.area}</span>
          )}
          {s.ausencia && s.titular && (
            <>
              <p className="mt-1.5 text-xs text-slate-400" title={`En Odoo: ${s.ausencia.motivo}`}>
                <span className={`rounded px-1.5 py-0.5 font-bold ${tipoCls(s.ausencia.tipo)}`}>{s.ausencia.tipo}</span> vuelve {dia(addD(s.ausencia.hasta, 1))}
              </p>
              <label className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-xs text-slate-400">
                Cubre
                <PersonaSelect
                  value={s.cubre}
                  grupos={gruposCubre(s)}
                  vacio="— Sin cubrir —"
                  nota={(p) => (rolDe(p.id) !== s.puesto.rol ? rolDe(p.id) : '')}
                  onChange={(v) => {
                    const aus = s.ausencia!;
                    mut(
                      (x) => {
                        if (v) x.cubre[String(aus.id)] = v;
                        else delete x.cubre[String(aus.id)];
                      },
                      v ? `${porId.get(v)?.nombre} cubre a ${s.titular!.nombre} hasta ${dm(aus.hasta)}` : `Cobertura de ${s.titular!.nombre} quitada`
                    );
                  }}
                  ariaLabel={`Quién cubre a ${s.titular.nombre}`}
                  colorBorde={colorC}
                  className={s.st === 'falta' ? '!border-status-red/70 bg-status-red/10' : s.st === 'cub' ? 'bg-status-yellow/15' : ''}
                />
              </label>
              {s.cubre && s.cubre.area !== s.linea.area && (
                <span className="mt-1 inline-block rounded-full bg-status-yellow/20 px-2 text-xs font-bold text-status-yellow">préstamo de {s.cubre.area}</span>
              )}
            </>
          )}
        </div>
        {editando ? (
          <button
            onClick={() =>
              mut(
                (x) => {
                  delete x.asig[s.puesto.id];
                  for (const l of x.lineas) l.puestos = l.puestos.filter((p) => p.id !== s.puesto.id);
                },
                `Puesto de ${s.puesto.rol} quitado de ${s.linea.nombre}`
              )
            }
            aria-label="Quitar puesto"
            className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-status-red"
          >
            ×
          </button>
        ) : (
          <span />
        )}
      </div>
    );
  }

  /** Una hoja A4 con el día que se está viendo, tal como está en pantalla. */
  async function descargarPdf() {
    setHaciendoPdf(true);
    setErrorPdf(false);
    try {
      const { generarPdfDotacion } = await import('./dotacion-pdf');
      const conPuesto = new Set(plan.slots.flatMap((s) => (s.titular ? [s.titular.id] : [])));
      const ausentesSinPuesto = personas
        .filter((p) => !conPuesto.has(p.id))
        .flatMap((p) => {
          const ausencia = ausDe(p.id, F);
          return ausencia ? [{ nombre: p.nombre, ausencia }] : [];
        })
        .sort((a, b) => a.nombre.localeCompare(b.nombre));
      generarPdfDotacion({ dia: F, lineas: est!.lineas, slots: plan.slots, libres: plan.libres, ausentesSinPuesto }).save(`lineas-y-dotacion-${F}.pdf`);
    } catch (e) {
      console.error('[dotacion-pdf]', e);
      setErrorPdf(true);
    } finally {
      setHaciendoPdf(false);
    }
  }

  const Tablero = (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi principal label={`puestos cubiertos · ${F === hoy ? 'hoy ' : ''}${dia(F)}`} value={`${cubiertos} / ${total}`} hint="Puestos con su titular presente o con alguien que lo cubre ese día" />
        <Kpi label="sin cubrir" value={String(total - cubiertos)} malo={total - cubiertos > 0} hint="Puestos vacantes, o con el titular ausente y nadie que lo cubra" />
        <Kpi label="de vacaciones o licencia" value={String(fuera)} hint="Personas de Living y Colchones con una ausencia aprobada en Odoo ese día" />
        <Kpi label="libres para cubrir" value={String(plan.libres.length)} hint="Personas que ese día no están ausentes ni ocupando un puesto" />
        <Kpi label="salen en los próximos 14 días" value={String(pronto.length)} hint="Ausencias aprobadas en Odoo que empiezan en las próximas dos semanas" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={autoCubrir}
          className="rounded bg-brand-500 px-3 py-1.5 text-sm font-medium text-white"
          title="Asigna a cada puesto sin cubrir una persona libre: primero mismo área y rol, después otra área con el mismo rol, después cualquiera del área"
        >
          Cubrir faltantes automáticamente
        </button>
        <button onClick={() => setEditando((v) => !v)} className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:text-slate-100">
          {editando ? 'Listo' : 'Editar puestos'}
        </button>
        <button
          type="button"
          onClick={descargarPdf}
          disabled={haciendoPdf}
          className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:text-slate-100 disabled:opacity-50"
          title={`Una hoja A4 apaisada con el día que estás viendo (${dia(F)}): quién trabaja en cada puesto, quién falta, quién cubre y quién queda libre.\nLíneas, titulares y coberturas: lo elegido en esta pantalla. Vacaciones y licencias: ausencias aprobadas en Odoo; la licencia médica sale solo como «Licencia».`}
        >
          {haciendoPdf ? 'Generando…' : errorPdf ? 'No se pudo, reintentar' : 'PDF para imprimir (A4)'}
        </button>
        <span className="text-xs text-slate-500">{estadoGuardado}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-7">
          {AREAS_DOTACION.map((ar) => {
            const ss = plan.slots.filter((s) => s.linea.area === ar);
            return (
              <section key={ar}>
                <h3 className="mb-3 flex flex-wrap items-center gap-2 text-lg font-bold text-slate-100">
                  <span className="h-3.5 w-3.5 rounded" style={{ background: COLOR_AREA[ar] }} />
                  {ar}
                  <small className="text-sm font-normal text-slate-400">
                    {ss.filter(ok).length} de {ss.length} puestos cubiertos
                  </small>
                </h3>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {est.lineas
                    .filter((l) => l.area === ar)
                    .map((l) => {
                      const sl = ss.filter((s) => s.linea === l);
                      const k = sl.filter(ok).length;
                      return (
                        <article key={l.id} className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                          <header className="flex items-center justify-between gap-2">
                            {editando ? (
                              <input
                                key={`${l.id}-${l.nombre}`}
                                defaultValue={l.nombre}
                                maxLength={60}
                                aria-label={`Nombre de la línea ${l.nombre}`}
                                title="Editá el nombre de la línea y apretá Enter o salí del campo para guardarlo"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                  if (e.key === 'Escape') {
                                    (e.target as HTMLInputElement).value = l.nombre;
                                    (e.target as HTMLInputElement).blur();
                                  }
                                }}
                                onBlur={(e) => {
                                  const v = e.target.value.trim();
                                  if (!v || v === l.nombre) {
                                    e.target.value = l.nombre;
                                    return;
                                  }
                                  mut(
                                    (x) => {
                                      const lin = x.lineas.find((y) => y.id === l.id);
                                      if (lin) lin.nombre = v;
                                    },
                                    `${l.nombre} ahora se llama ${v}`
                                  );
                                }}
                                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-base font-semibold text-slate-100 focus:border-brand-500 focus:outline-none"
                              />
                            ) : (
                              <h4 className="text-base font-semibold text-slate-100">{l.nombre}</h4>
                            )}
                            {editando && (
                              <button
                                onClick={() => {
                                  if (!window.confirm(`¿Quitar «${l.nombre}» con sus ${l.puestos.length} puestos? Los titulares quedan libres.`)) return;
                                  mut(
                                    (x) => {
                                      const quitar = x.lineas.find((y) => y.id === l.id);
                                      for (const pu of quitar?.puestos ?? []) delete x.asig[pu.id];
                                      x.lineas = x.lineas.filter((y) => y.id !== l.id);
                                    },
                                    `${l.nombre} quitada`
                                  );
                                }}
                                className="shrink-0 rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-400 hover:text-status-red"
                                title="Quita la línea y todos sus puestos"
                              >
                                Quitar línea
                              </button>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${k < sl.length ? 'bg-status-red text-white' : 'bg-slate-200 text-slate-900'}`}
                              title="Puestos cubiertos de esta línea ese día"
                            >
                              {k}/{sl.length}
                            </span>
                          </header>
                          {l.nota && <p className="mb-1 text-xs text-slate-500">{l.nota}</p>}
                          {sl.map((s) => (
                            <Fragment key={s.puesto.id}>{SlotView({ s })}</Fragment>
                          ))}
                          {editando && arrastrando && (
                            <div
                              onDragOver={(e) => { e.preventDefault(); setSobre(`fin:${l.id}`); }}
                              onDrop={(e) => { e.preventDefault(); moverPuesto(arrastrando, `fin:${l.id}`); setArrastrando(null); setSobre(null); }}
                              className={`mt-1 rounded border border-dashed px-2 py-1.5 text-center text-xs ${sobre === `fin:${l.id}` ? 'border-brand-500 bg-brand-500/10 text-slate-100' : 'border-slate-700 text-slate-500'}`}
                            >
                              Soltar acá para dejarlo al final de {l.nombre}
                            </div>
                          )}
                          {editando && (
                            <div className="mt-2 flex gap-2 border-t border-slate-800 pt-2">
                              <select
                                value={nuevoRol[l.id] ?? 'Operario'}
                                onChange={(e) => setNuevoRol((r) => ({ ...r, [l.id]: e.target.value as RolDotacion }))}
                                className={selCls}
                                aria-label="Rol del nuevo puesto"
                              >
                                {ROLES_DOTACION.map((r) => (
                                  <option key={r}>{r}</option>
                                ))}
                              </select>
                              <button
                                onClick={() =>
                                  mut(
                                    (x) => {
                                      x.lineas.find((y) => y.id === l.id)?.puestos.push({ id: `${l.id}-${Math.random().toString(36).slice(2, 8)}`, rol: nuevoRol[l.id] ?? 'Operario' });
                                    },
                                    `Puesto de ${nuevoRol[l.id] ?? 'Operario'} agregado a ${l.nombre}`
                                  )
                                }
                                className="shrink-0 rounded border border-slate-700 px-2 text-sm text-slate-300 hover:text-slate-100"
                              >
                                + Puesto
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  {editando && (
                    <article className="flex flex-col gap-2 rounded-lg border border-dashed border-slate-700 p-3">
                      <h4 className="text-base font-semibold text-slate-100">Agregar línea a {ar}</h4>
                      <input
                        value={nuevaLinea[ar]?.nombre ?? ''}
                        onChange={(e) => setNuevaLinea((m) => ({ ...m, [ar]: { rol: 'Operario', n: '1', ...m[ar], nombre: e.target.value } }))}
                        placeholder="Nombre (ej. Línea 7)"
                        aria-label={`Nombre de la nueva línea de ${ar}`}
                        maxLength={60}
                        className={selCls}
                      />
                      <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                        <select
                          value={nuevaLinea[ar]?.rol ?? 'Operario'}
                          onChange={(e) => setNuevaLinea((m) => ({ ...m, [ar]: { nombre: '', n: '1', ...m[ar], rol: e.target.value as RolDotacion } }))}
                          aria-label="Rol de los puestos iniciales"
                          title="Rol de los puestos con los que arranca la línea; después se pueden sumar otros roles con «+ Puesto»"
                          className={selCls}
                        >
                          {ROLES_DOTACION.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                        <input
                          inputMode="numeric"
                          value={nuevaLinea[ar]?.n ?? '1'}
                          onChange={(e) => /^\d{0,2}$/.test(e.target.value) && setNuevaLinea((m) => ({ ...m, [ar]: { nombre: '', rol: 'Operario', ...m[ar], n: e.target.value } }))}
                          aria-label="Cantidad de puestos iniciales"
                          title="Cantidad de puestos con los que arranca la línea"
                          className={`${selCls} text-right`}
                        />
                      </div>
                      <button
                        disabled={!(nuevaLinea[ar]?.nombre ?? '').trim() || !Number(nuevaLinea[ar]?.n ?? '1')}
                        onClick={() => {
                          const nl = nuevaLinea[ar]!;
                          const nombre = nl.nombre.trim();
                          const cant = Math.min(30, Math.max(1, Number(nl.n) || 1));
                          const id = `ln-${Math.random().toString(36).slice(2, 8)}`;
                          mut(
                            (x) => {
                              x.lineas.push({
                                id,
                                area: ar,
                                nombre,
                                nota: '',
                                puestos: Array.from({ length: cant }, (_, i) => ({ id: `${id}-${i + 1}`, rol: nl.rol })),
                              });
                            },
                            `${nombre} agregada a ${ar}`
                          );
                          setNuevaLinea((m) => ({ ...m, [ar]: { nombre: '', rol: nl.rol, n: '1' } }));
                        }}
                        className="rounded border border-brand-500 px-3 py-1.5 text-sm text-slate-100 hover:bg-brand-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        + Línea
                      </button>
                    </article>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        <aside className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4 text-sm">
          <h3 className="font-semibold text-slate-200">Libres para cubrir</h3>
          {AREAS_DOTACION.map((ar) => {
            const ps = plan.libres.filter((p) => p.area === ar);
            return (
              <div key={ar}>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{ar}</h4>
                {ps.length ? (
                  <div className="flex flex-col gap-1.5">
                    {ps.map((p) => (
                      <span
                        key={p.id}
                        title={`${p.nombre} · ${rolDe(p.id)}`}
                        className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-2 rounded-full border border-slate-700 py-0.5 pl-0.5 pr-3 text-xs text-slate-200"
                        style={{ borderLeft: `4px solid ${COLOR_AREA[p.area]}` }}
                      >
                        <Avatar p={p} size={20} />
                        <span className="truncate">{p.nombre}</span>
                        <i className="text-slate-500 not-italic">{rolDe(p.id)}</i>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Nadie libre</p>
                )}
              </div>
            );
          })}
          <h3 className="font-semibold text-slate-200">Fuera {F === hoy ? 'hoy' : 'ese día'}</h3>
          {fuerHoy.length ? (
            fuerHoy.map((a) => (
              <span key={a.id} className="text-xs text-slate-300">
                <b>{porId.get(a.pid)!.nombre}</b> <span className={`rounded px-1.5 py-0.5 font-bold ${tipoCls(a.tipo)}`}>{a.tipo}</span> vuelve {dia(addD(a.hasta, 1))}
              </span>
            ))
          ) : (
            <p className="text-xs text-slate-500">Nadie</p>
          )}
          <h3 className="font-semibold text-slate-200">Salen en 14 días</h3>
          {pronto.length ? (
            pronto.map((a) => {
              const n = diffD(F, a.desde);
              const tit = titulares.has(a.pid);
              const cub = est.cubre[String(a.id)];
              return (
                <span key={a.id} className="text-xs text-slate-300">
                  <b>{porId.get(a.pid)!.nombre}</b> en {n} día{n > 1 ? 's' : ''} · {dm(a.desde)} al {dm(a.hasta)}
                  {tit && !cub ? <span className="text-status-yellow"> · sin reemplazo</span> : ''}
                </span>
              );
            })
          ) : (
            <p className="text-xs text-slate-500">Nadie</p>
          )}
          <h3 className="font-semibold text-slate-200">Últimos movimientos</h3>
          {(est.historial ?? []).length ? (
            <ul className="flex flex-col gap-2">
              {(est.historial ?? []).slice(0, 5).map((h, i) => (
                <li key={`${h.f}-${i}`} className="border-l-2 border-slate-700 pl-2 text-xs text-slate-300" title={`${h.msg} · ${new Date(h.f).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`}>
                  <span className="line-clamp-2 break-words">{h.msg}</span>
                  <span className="block text-[11px] text-slate-500">
                    {cuando(h.f)} · {h.por || 'vos'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">Todavía no hay cambios registrados. Los que se hagan desde ahora aparecen acá.</p>
          )}
        </aside>
      </div>
    </div>
  );

  // Calendario de las próximas 6 semanas.
  const dias42 = Array.from({ length: 42 }, (_, i) => {
    const d = addD(hoy, i);
    const c = { Living: 0, Colchones: 0 };
    for (const a of ausencias) {
      const p = porId.get(a.pid);
      if (p && a.desde <= d && d <= a.hasta) c[p.area]++;
    }
    return { d, c };
  });
  const mx = Math.max(3, ...dias42.map(({ c }) => c.Living + c.Colchones));
  const futuras = ausencias.filter((a) => porId.has(a.pid) && a.hasta >= hoy).sort((x, y) => x.desde.localeCompare(y.desde));

  const Ausencias = (
    <div className="flex flex-col gap-6">
      <p className="rounded border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400">
        Las ausencias se leen de Odoo (Ausencias, ya aprobadas) y se actualizan solas: para cargar o cambiar una hay que hacerlo en Odoo. Acá solo se
        elige quién cubre a cada persona, en el tablero. Las licencias por horas no se muestran porque no sacan a nadie del puesto.
      </p>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-200">Gente fuera, próximas 6 semanas</h3>
        <div className="overflow-x-auto">
          <div className="flex min-w-max gap-1">
            {dias42.map(({ d, c }, i) => {
              const n = c.Living + c.Colchones;
              return (
                <button
                  key={d}
                  onClick={() => {
                    void irA(d);
                    setVista('tablero');
                  }}
                  aria-label={`${dia(d)}: ${n} fuera`}
                  title={`${dia(d)}: ${n} fuera (Living ${c.Living}, Colchones ${c.Colchones}). Tocá para verlo en el tablero`}
                  className={`flex w-8 flex-col items-center gap-0.5 rounded px-0.5 pb-1 pt-0.5 text-[11px] hover:bg-slate-800 ${[0, 6].includes(dow(d)) ? 'bg-slate-900/60' : ''}`}
                >
                  <span className="h-3 text-slate-500">{i === 0 || d.slice(8, 10) === '01' ? MESES[Number(d.slice(5, 7)) - 1] : ''}</span>
                  <span className="flex h-16 w-5 flex-col-reverse overflow-hidden rounded bg-slate-800">
                    <i style={{ height: `${(c.Colchones / mx) * 100}%`, background: COLOR_AREA.Colchones }} />
                    <i style={{ height: `${(c.Living / mx) * 100}%`, background: COLOR_AREA.Living }} />
                  </span>
                  <b className="h-4 text-slate-200">{n || ''}</b>
                  <span className="text-slate-500">{d.slice(8, 10)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex gap-4 text-xs text-slate-400">
          <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_AREA.Living }} />Living</span>
          <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_AREA.Colchones }} />Colchones</span>
          <span>Tocá un día para verlo en el tablero</span>
        </p>
      </section>
      <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="border-b border-slate-800 p-3 text-sm font-semibold text-slate-200">Ausencias de hoy en adelante ({futuras.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/50 text-xs text-slate-400">
              <tr>
                <th className="px-3 py-2">Persona</th>
                <th className="px-3 py-2" title="Tipo de ausencia de Odoo: Vacaciones, enfermedad/accidente (médica) u otra licencia">Tipo</th>
                <th className="px-3 py-2">Desde</th>
                <th className="px-3 py-2">Hasta</th>
                <th className="px-3 py-2 text-right" title="Días corridos entre el primero y el último día">Días</th>
                <th className="px-3 py-2">Puesto</th>
                <th className="px-3 py-2">Cubre</th>
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {futuras.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-500">Sin ausencias aprobadas en Odoo.</td>
                </tr>
              )}
              {futuras.map((a) => {
                const p = porId.get(a.pid)!;
                const c = porId.get(est.cubre[String(a.id)] ?? -1);
                return (
                  <tr key={a.id} className="border-t border-slate-800">
                    <td className="px-3 py-1.5">
                      <b>{p.nombre}</b>
                      <br />
                      <span className="text-xs text-slate-500">{p.area}{a.desde > hoy ? ` · en ${diffD(hoy, a.desde)} días` : ' · de licencia ahora'}</span>
                    </td>
                    <td className="px-3 py-1.5" title={a.motivo}>
                      <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${tipoCls(a.tipo)}`}>{a.tipo}</span>
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">{dia(a.desde)}</td>
                    <td className="px-3 py-1.5 tabular-nums">{dia(a.hasta)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{diffD(a.desde, a.hasta) + 1}</td>
                    <td className="px-3 py-1.5 text-slate-400">{puLabel(titulares.get(a.pid)) || '—'}</td>
                    <td className="px-3 py-1.5">{c ? c.nombre : titulares.has(a.pid) ? <span className="text-status-yellow">Sin cubrir</span> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );

  const filtradas = personas
    .filter((p) => (!fArea || p.area === fArea) && (!q || norm(p.nombre).includes(norm(q))))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  const Personal = (
    <div className="flex flex-col gap-4">
      <p className="rounded border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400">
        Las personas salen de Odoo (empleados activos de los departamentos LIVING y COLCHONES): altas y bajas se hacen en Odoo. Acá solo se define el
        <b> rol</b> de cada una (Operario, Costurera, Embalaje o Resortes), que Odoo no tiene, para sugerir quién cubre a quién.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre"
          aria-label="Buscar"
          className="w-64 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
        />
        <select value={fArea} onChange={(e) => setFArea(e.target.value as '' | AreaDotacion)} aria-label="Filtrar área" className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100">
          <option value="">Todas las áreas</option>
          {AREAS_DOTACION.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <span className="self-center text-xs text-slate-500">{estadoGuardado}</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-950/50 text-xs text-slate-400">
            <tr>
              <th className="px-3 py-2">Nombre</th>
              <th className="px-3 py-2">Área</th>
              <th className="px-3 py-2" title="Puesto de la ficha del empleado en Odoo">Puesto en Odoo</th>
              <th className="px-3 py-2" title="Rol dentro de la línea: se elige acá y se guarda en la web">Rol</th>
              <th className="px-3 py-2">Puesto titular</th>
              <th className="px-3 py-2">{F === hoy ? 'Hoy' : dia(F)}</th>
            </tr>
          </thead>
          <tbody className="text-slate-200">
            {filtradas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">Nadie coincide con la búsqueda.</td>
              </tr>
            )}
            {filtradas.map((p) => {
              const a = ausDe(p.id, F);
              const w = plan.work.get(p.id);
              const t = titulares.get(p.id);
              return (
                <tr key={p.id} className="border-t border-slate-800">
                  <td className="px-3 py-1.5 font-medium">
                    <span className="flex items-center gap-2">
                      <Avatar p={p} size={28} />
                      {p.nombre}
                    </span>
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="rounded-full border border-slate-700 px-2 py-0.5 text-xs" style={{ borderLeft: `4px solid ${COLOR_AREA[p.area]}` }}>{p.area}</span>
                  </td>
                  <td className="px-3 py-1.5 text-slate-400">{p.puesto ?? '—'}</td>
                  <td className="px-3 py-1.5">
                    <select
                      value={rolDe(p.id)}
                      onChange={(e) => mut((x) => { x.roles[String(p.id)] = e.target.value as RolDotacion; })}
                      aria-label={`Rol de ${p.nombre}`}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100"
                    >
                      {ROLES_DOTACION.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-1.5 text-slate-400">{puLabel(t) || '—'}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {a ? (
                      <>
                        <span className={`rounded px-1.5 py-0.5 font-bold ${tipoCls(a.tipo)}`}>{a.tipo}</span> hasta {dm(a.hasta)}
                      </>
                    ) : w ? (
                      w === t ? 'Trabajando' : `Cubre ${puLabel(w)}`
                    ) : (
                      <b>Libre</b>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const VISTAS: { id: Vista; label: string }[] = [
    { id: 'tablero', label: 'Tablero' },
    { id: 'ausencias', label: 'Vacaciones y licencias' },
    { id: 'personal', label: 'Personal' },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3">
        <div className="flex flex-wrap gap-2">
          {VISTAS.map((v) => (
            <button
              key={v.id}
              onClick={() => setVista(v.id)}
              className={`rounded-full border px-4 py-1.5 text-sm ${vista === v.id ? 'border-brand-500 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button disabled={cambiando} onClick={() => void irA(addD(F, -1))} aria-label="Día anterior" className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:text-slate-100">‹</button>
          <input
            type="date"
            value={F}
            onChange={(e) => e.target.value >= '2026-01-01' && void irA(e.target.value)}
            aria-label="Fecha a ver"
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100 focus:border-brand-500 focus:outline-none"
          />
          <button disabled={cambiando} onClick={() => void irA(addD(F, 1))} aria-label="Día siguiente" className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:text-slate-100">›</button>
          <button disabled={cambiando} onClick={() => void irA(hoy)} className="rounded border border-slate-700 px-3 py-1 text-slate-300 hover:text-slate-100">Hoy</button>
          <button
            onClick={() => void forzarSync()}
            disabled={sincronizando}
            title="Vuelve a leer ahora las personas y las ausencias de Odoo (si no, se renuevan solas cada 2 minutos). No cambia lo que elegiste en la web."
            className="rounded border border-brand-500 px-3 py-1 text-slate-100 hover:bg-brand-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sincronizando ? 'Sincronizando…' : 'Forzar sync con Odoo'}
          </button>
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
        </div>
      </div>

      {!disponibleRef.current && (
        <p className="rounded border border-status-yellow/50 bg-status-yellow/10 p-3 text-sm text-slate-200">
          No se pudo leer lo guardado en Supabase. Se ve la estructura inicial de líneas y no se puede guardar. Se vuelve a intentar solo cada 30 segundos.
        </p>
      )}
      {F < data.desde || F > data.hasta ? (
        <p className="rounded border border-status-yellow/50 bg-status-yellow/10 p-3 text-sm text-slate-200">
          Las ausencias se leen de Odoo entre el {dm(data.desde)} y el {dm(data.hasta)}: fuera de ese rango no aparece nadie ausente.
        </p>
      ) : null}

      {errorGuardado && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded border border-status-red bg-status-red/10 p-3 text-sm text-status-red">
          <span>
            <b>Tus últimos cambios no se guardaron.</b> {errorGuardado}. No cierres la página.
          </span>
          <button type="button" onClick={() => void guardarAhora()} className="rounded border border-status-red px-3 py-1 font-semibold">
            Reintentar
          </button>
        </div>
      )}
      <p
        className="text-sm text-slate-400"
        title={'Cada día se guarda por separado en la web (Supabase, tabla dotacion_dias).\nUn día sin cambios propios muestra lo del último día anterior guardado.\nLas personas y las ausencias salen de Odoo (Empleados y Ausencias).'}
      >
        {data.porDia === false
          ? 'Todavía se guarda un solo tablero para todos los días: falta crear la tabla dotacion_dias en Supabase.'
          : F < hoy
            ? `Estás viendo el ${dia(F)}. Lo que cambies acá corrige solo ese día.`
            : `Lo que cambies vale para ${F === hoy ? 'hoy' : `el ${dia(F)}`} y los días que siguen. Los días anteriores quedan como estaban.`}
      </p>

      {aviso && <p className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300">{aviso}</p>}

      <div className={cambiando ? 'pointer-events-none opacity-60' : ''} aria-busy={cambiando}>
        {vista === 'tablero' && Tablero}
        {vista === 'ausencias' && Ausencias}
        {vista === 'personal' && Personal}
      </div>
    </div>
  );
}

export default function DotacionApp() {
  return (
    <QueryProvider>
      <DotacionInner />
    </QueryProvider>
  );
}
