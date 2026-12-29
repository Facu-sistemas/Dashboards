import { useEffect, useRef, useState } from 'react';
import type { KioscoLatido } from '@/lib/supabase/fichaje-kioscos';
import type { JornadaPersona, MarcaFichaje, UltimasDePersona } from '@/lib/supabase/fichaje-marcas';
import { calcularFaltantes } from '@/lib/fichaje-faltantes';
import { umbralSinSenalMs } from '@/lib/franjas-consulta';

interface Props {
  marcas: MarcaFichaje[];
  /** Primera entrada y última salida por persona y día (últimos 90 días), para saber quién suele venir. */
  jornadas: JornadaPersona[];
  /** empleadoId → motivo, de quienes hoy no tienen que venir (licencias aprobadas en RRHH). */
  ausentes: Record<number, string>;
  /** Por persona: dónde y cuándo fue su última entrada y su última salida. */
  ultimas: UltimasDePersona[];
  /** Última señal de vida de cada celular de quiosco. */
  latidos: KioscoLatido[];
  /** username → nombre completo de la cuenta (sirve como nombre de la ubicación, p. ej. "Entrada principal"). */
  nombresKioscos: Record<string, string>;
  /** Mensaje de Supabase si no se pudo leer la tabla (no existe, falta un permiso, etc.). */
  error: string | null;
}

const MAX_FILAS = 60;
/** Cuentas de los celulares oficiales de la fábrica; el resto (ficherotest, el dev) son de prueba. */
const ES_OFICIAL = /^fichero[123]$/;
const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const FORMATO_DIA = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' });

function iniciales(n: string): string {
  return n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('');
}

function hace(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

function Senal({ latido }: { latido: KioscoLatido }) {
  // Se da por caído con 2,5 veces la cadencia que tenía su último latido (cada minuto en las franjas de entrada y salida, cada 3 min fuera).
  const caido = Date.now() - new Date(latido.ultimoLatido).getTime() > umbralSinSenalMs(new Date(latido.ultimoLatido));
  const problema = !caido && (!latido.camaraActiva || latido.problema);
  const color = caido ? 'text-red-400' : problema ? 'text-amber-300' : 'text-emerald-400';
  return (
    <p className={`mt-1 flex flex-wrap items-center gap-x-3 text-xs ${color}`}>
      <span>{caido ? `Sin señal desde ${hace(latido.ultimoLatido)}` : problema ? (latido.problema ?? 'Cámara apagada') : 'Conectado'}</span>
      {latido.bateria != null && (
        <span className={latido.bateria <= 20 && !latido.cargando ? 'font-medium text-red-400' : latido.bateria <= 40 && !latido.cargando ? 'text-amber-300' : 'text-slate-400'}>
          {latido.cargando ? '⚡' : '🔋'} {latido.bateria}%{caido ? ' (último dato)' : ''}
        </span>
      )}
    </p>
  );
}

/**
 * Fichadas por kiosco (cuenta de celular): cuántas hizo cada uno hoy y cuándo fue su última actividad, más el listado
 * de las últimas marcas. Sirve para ver dónde ficha la gente y para notar un celular que dejó de responder en horario laboral.
 */
export default function FichajeKioscosAdmin({ marcas: marcasIniciales, jornadas, ausentes, ultimas, latidos: latidosIniciales, nombresKioscos, error }: Props) {
  const [marcas, setMarcas] = useState<MarcaFichaje[]>(marcasIniciales);
  const [latidos, setLatidos] = useState<KioscoLatido[]>(latidosIniciales);
  const [sonido, setSonido] = useState(true);
  const [ahora, setAhora] = useState(Date.now());
  const [ultimaConsulta, setUltimaConsulta] = useState<number | null>(null);
  const [verLista, setVerLista] = useState<'adentro' | 'afuera' | null>(null);
  const vistas = useRef<Set<string>>(new Set(marcasIniciales.map((m) => m.id)));
  const ctxAudio = useRef<AudioContext | null>(null);
  const sonidoRef = useRef(sonido);
  sonidoRef.current = sonido;

  // Pitidos cortos: entrada = dos tonos que suben, salida = dos que bajan.
  function pitar(accion: 'entrada' | 'salida') {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = (ctxAudio.current ??= new Ctx());
      if (ctx.state === 'suspended') void ctx.resume();
      const tonos = accion === 'entrada' ? [660, 880] : [880, 520];
      tonos.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = ctx.currentTime + i * 0.16;
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    } catch {
      /* sin audio disponible */
    }
  }

  // Consulta las fichadas cada 5 s (solo con la pestaña visible) y suena por cada una nueva.
  useEffect(() => {
    let vivo = true;
    async function consultar() {
      try {
        const res = await fetch('/api/admin/fichaje-marcas-recientes', { cache: 'no-store' });
        // handleApiRoute envuelve la respuesta: { ok, data: { ok, marcas } }.
        const json = (await res.json()) as { ok: boolean; data?: { marcas?: MarcaFichaje[]; latidos?: KioscoLatido[] } };
        const lista = json.data?.marcas;
        if (!vivo || !res.ok || !json.ok || !lista) return;
        setUltimaConsulta(Date.now());
        // Las señales de vida de los celulares también se refrescan, si no pasan a "sin señal" aunque estén bien.
        if (json.data?.latidos?.length) setLatidos(json.data.latidos);
        const nuevas = lista.filter((m) => !vistas.current.has(m.id));
        if (nuevas.length === 0) return;
        for (const m of nuevas) vistas.current.add(m.id);
        setMarcas(lista);
        if (sonidoRef.current) {
          const ult = nuevas.reduce((a, b) => (a.marcadoEn > b.marcadoEn ? a : b));
          pitar(ult.accion);
        }
      } catch {
        /* se reintenta en la próxima vuelta */
      }
    }
    const t = setInterval(() => {
      if (!document.hidden) void consultar();
    }, 5000);
    // Refresca los "hace X min" aunque no llegue nada nuevo.
    const reloj = setInterval(() => setAhora(Date.now()), 1000);
    // Los navegadores bloquean el audio hasta que la página recibe un gesto: se destraba con el primer clic o tecla.
    const destrabar = () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = (ctxAudio.current ??= new Ctx());
        if (ctx.state === 'suspended') void ctx.resume();
      } catch {
        /* sin audio */
      }
    };
    const alVolver = () => {
      if (!document.hidden) void consultar();
    };
    window.addEventListener('pointerdown', destrabar);
    window.addEventListener('keydown', destrabar);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      vivo = false;
      clearInterval(t);
      clearInterval(reloj);
      window.removeEventListener('pointerdown', destrabar);
      window.removeEventListener('keydown', destrabar);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, []);

  const [filtro, setFiltro] = useState<string>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [periodo, setPeriodo] = useState<'hoy' | 'recientes'>('hoy');
  const [busquedaHist, setBusquedaHist] = useState('');
  const [recargas, setRecargas] = useState<Record<string, 'pidiendo' | 'pedida' | string>>({});

  async function recargar(username: string) {
    setRecargas((r) => ({ ...r, [username]: 'pidiendo' }));
    try {
      const res = await fetch('/api/admin/fichaje-kioscos-recargar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kiosco: username }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo pedir la recarga');
      setRecargas((r) => ({ ...r, [username]: 'pedida' }));
      setTimeout(() => setRecargas((r) => ({ ...r, [username]: '' })), 5000);
    } catch (err) {
      setRecargas((r) => ({ ...r, [username]: (err as Error).message }));
    }
  }

  const hoy = FORMATO_DIA.format(new Date());
  const porKiosco = new Map<string, { total: number; hoy: number; entradas: number; salidas: number; ultima: string }>();
  for (const m of marcas) {
    const k = porKiosco.get(m.kiosco) ?? { total: 0, hoy: 0, entradas: 0, salidas: 0, ultima: m.marcadoEn };
    k.total += 1;
    if (FORMATO_DIA.format(new Date(m.marcadoEn)) === hoy) {
      k.hoy += 1;
      if (m.accion === 'entrada') k.entradas += 1;
      else k.salidas += 1;
    }
    if (m.marcadoEn > k.ultima) k.ultima = m.marcadoEn;
    porKiosco.set(m.kiosco, k);
  }
  const latidoDe = new Map(latidos.map((l) => [l.kiosco, l]));
  for (const l of latidos) if (!porKiosco.has(l.kiosco)) porKiosco.set(l.kiosco, { total: 0, hoy: 0, entradas: 0, salidas: 0, ultima: '' });
  const kioscos = [...porKiosco.entries()].sort((a, b) => b[1].ultima.localeCompare(a[1].ultima));
  const nombre = (username: string) => nombresKioscos[username] || username;

  const texto = busqueda.trim().toLowerCase();
  const personas = texto ? ultimas.filter((p) => p.empleadoNombre.toLowerCase().includes(texto)) : ultimas;
  const celda = (m: UltimasDePersona['entrada']) =>
    m ? (
      <>
        <span className="text-slate-200">{nombre(m.kiosco)}</span> <span className="font-mono text-xs text-slate-500">{FORMATO_FECHA.format(new Date(m.marcadoEn))}</span>
      </>
    ) : (
      <span className="text-slate-600">—</span>
    );

  const textoHist = busquedaHist.trim().toLowerCase();
  const delPeriodo = marcas.filter(
    (m) =>
      (filtro === 'todos' || m.kiosco === filtro) &&
      (periodo === 'recientes' || FORMATO_DIA.format(new Date(m.marcadoEn)) === hoy) &&
      (!textoHist || m.empleadoNombre.toLowerCase().includes(textoHist)),
  );
  const visibles = periodo === 'hoy' ? delPeriodo : delPeriodo.slice(0, MAX_FILAS);
  const personasDistintas = new Set(delPeriodo.map((m) => m.empleadoId)).size;

  // Tiempo promedio entre una fichada y la siguiente (mismo kiosco, hoy). Se descartan pausas de más de 10 min (no hay cola).
  const promedioEntre = (usuario: string | null): number | null => {
    const horas = marcas
      .filter((m) => (usuario === null || m.kiosco === usuario) && FORMATO_DIA.format(new Date(m.marcadoEn)) === hoy)
      .map((m) => new Date(m.marcadoEn).getTime())
      .sort((a, b) => a - b);
    const difs: number[] = [];
    for (let i = 1; i < horas.length; i++) {
      const d = horas[i]! - horas[i - 1]!;
      if (d <= 10 * 60_000) difs.push(d);
    }
    return difs.length ? difs.reduce((a, b) => a + b, 0) / difs.length / 1000 : null;
  };
  // Adentro = su última fichada de hoy fue una entrada; afuera = fue una salida (marcas vienen de la más nueva a la más vieja).
  const ultimaDeHoy = new Map<number, MarcaFichaje>();
  for (const m of marcas) {
    if (FORMATO_DIA.format(new Date(m.marcadoEn)) === hoy && !ultimaDeHoy.has(m.empleadoId)) ultimaDeHoy.set(m.empleadoId, m);
  }
  const listaAdentro = [...ultimaDeHoy.values()].filter((m) => m.accion === 'entrada').sort((a, b) => a.empleadoNombre.localeCompare(b.empleadoNombre, 'es'));
  const listaAfuera = [...ultimaDeHoy.values()].filter((m) => m.accion === 'salida').sort((a, b) => a.empleadoNombre.localeCompare(b.empleadoNombre, 'es'));
  const { faltantes, enLicencia, diasReferencia, modo: modoFaltantes } = calcularFaltantes(jornadas, new Set(ultimaDeHoy.keys()), ausentes, new Date(ahora));
  // Pasada la mitad de la jornada (244 min) los minutos de atraso ya no dicen nada: se muestra solo "no vino".
  const MEDIA_JORNADA_MIN = 244;
  const fmtHora = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;
  const adentro = listaAdentro.length;
  const afuera = listaAfuera.length;
  const listaVisible = verLista === 'adentro' ? listaAdentro : verLista === 'afuera' ? listaAfuera : [];
  const fmtSeg =(s: number | null) => (s === null ? '—' : s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium text-slate-300">Ficheros (fichadas por kiosco)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Cada fichada guarda con qué cuenta de celular se hizo. Como nombre de la ubicación se muestra el «nombre completo» de la cuenta (si no tiene,
          el usuario). Se registra desde que se activó esta función; las fichadas anteriores no tienen kiosco.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-4 text-sm text-amber-200">
          No se pudo leer la tabla <code>fichaje_marcas</code>: {error}. El SQL de la tabla y sus permisos está en{' '}
          <code>src/lib/supabase/fichaje-marcas.ts</code>.
        </p>
      ) : marcas.length === 0 && latidos.length === 0 ? (
        <p className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-6 text-center text-sm text-slate-500">Todavía no hay fichadas registradas.</p>
      ) : (
        <>
          {(() => {
            const tarjeta = ([username, k]: (typeof kioscos)[number]) => {
              const min = k.ultima ? (Date.now() - new Date(k.ultima).getTime()) / 60000 : Infinity;
              const estado = min < 60 ? { color: 'bg-emerald-400', label: 'Activo' } : min < 60 * 12 ? { color: 'bg-amber-400', label: 'Sin actividad' } : { color: 'bg-red-400', label: 'Inactivo' };
              const sel = filtro === username;
              const rec = recargas[username];
              return (
                <div key={username} className="relative">
                <button
                  type="button"
                  onClick={() => setFiltro(sel ? 'todos' : username)}
                  className={`flex h-full w-full items-center gap-4 rounded-xl border p-4 text-left transition-all ${
                    sel ? 'border-brand-500 bg-slate-800 shadow-lg' : 'border-slate-800 bg-slate-900 hover:-translate-y-0.5 hover:border-slate-600'
                  }`}
                >
                  <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-slate-800">
                    <span className="text-2xl font-semibold leading-none text-slate-100">{k.hoy}</span>
                    <span className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">hoy</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-100">{nombre(username)}</p>
                    {nombre(username) !== username && <p className="truncate text-[11px] text-slate-500">{username}</p>}
                    <p className="mt-1 text-xs text-slate-400" title="Fichadas de hoy: entradas y salidas por separado (el número grande es el total)">
                      <span className="block"><strong className="text-slate-200">{k.entradas}</strong> entradas</span>
                      <span className="block"><strong className="text-slate-200">{k.salidas}</strong> salidas</span>
                    </p>
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-400">
                      <span className={`h-2 w-2 rounded-full ${estado.color}`} />
                      {k.ultima ? <span>{estado.label}<span className="block">{hace(k.ultima)}</span></span> : 'Sin fichadas todavía'}
                    </p>
                    {latidoDe.get(username) && <Senal latido={latidoDe.get(username)!} />}
                  </div>
                </button>
                {latidoDe.get(username) && (
                  <button
                    type="button"
                    disabled={rec === 'pidiendo' || rec === 'pedida'}
                    onClick={() => void recargar(username)}
                    title="El celular recarga la página con su próxima señal de vida: en menos de 1 minuto en las franjas de entrada y salida (5:45–6:15 y 14:03–14:33) y hasta 3 minutos el resto del día"
                    className="absolute right-3 top-3 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-60"
                  >
                    {rec === 'pidiendo' ? 'Pidiendo…' : rec === 'pedida' ? 'Pedido ✓' : '↻ Recargar'}
                  </button>
                )}
                {rec && rec !== 'pidiendo' && rec !== 'pedida' && <p className="mt-1 text-xs text-red-400">{rec}</p>}
                </div>
              );
            };
            const oficiales = kioscos.filter(([u]) => ES_OFICIAL.test(u));
            const pruebas = kioscos.filter(([u]) => !ES_OFICIAL.test(u));
            return (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">Oficiales</h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{oficiales.map((e) => tarjeta(e))}</div>
                </div>
                {pruebas.length > 0 && (
                  <details className="group">
                    <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-slate-500 hover:text-slate-300">
                      De prueba ({pruebas.length})
                    </summary>
                    <div className="mt-2 grid gap-3 opacity-80 sm:grid-cols-2 lg:grid-cols-3">{pruebas.map((e) => tarjeta(e))}</div>
                  </details>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-3 items-center justify-items-center gap-x-3 gap-y-1 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 text-center text-xs text-slate-400">
            <button type="button" onClick={() => setVerLista(verLista === 'adentro' ? null : 'adentro')} title="Su última fichada de hoy fue una entrada. Tocá para ver quiénes son" className={`rounded-md px-2 py-1 hover:bg-slate-800 ${verLista === 'adentro' ? 'bg-slate-800' : ''}`}>
              🟢 Trabajando: <strong className="text-sm text-emerald-400">{adentro}</strong>
            </button>
            <button type="button" onClick={() => setVerLista(verLista === 'afuera' ? null : 'afuera')} title="Su última fichada de hoy fue una salida. Tocá para ver quiénes son" className={`rounded-md px-2 py-1 hover:bg-slate-800 ${verLista === 'afuera' ? 'bg-slate-800' : ''}`}>
              🔴 Afuera: <strong className="text-sm text-red-400">{afuera}</strong>
            </button>
            <span>
              Promedio entre fichadas hoy: <strong className="text-sm text-slate-100">{fmtSeg(promedioEntre(null))}</strong>
            </span>
            {kioscos
              .filter(([u]) => ES_OFICIAL.test(u))
              .map(([u]) => (
                <span key={u}>
                  {nombre(u)}: <strong className="text-slate-200">{fmtSeg(promedioEntre(u))}</strong>
                </span>
              ))}
          </div>
          {(
            <details className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <summary className="cursor-pointer text-xs font-medium text-amber-200">
                Faltan por fichar hoy · {faltantes.length}
                {enLicencia.length > 0 && <span className="ml-2 font-normal text-slate-500">({enLicencia.length} de licencia no se cuentan)</span>}
              </summary>
              <p className="mb-2 mt-2 text-xs text-slate-500">
                Gente que suele venir {modoFaltantes === 'semana' ? 'un día como hoy' : 'en días hábiles'} (al menos la mitad de {diasReferencia} días de referencia),
                todavía no tiene ninguna fichada hoy y no está de vacaciones ni licencia en RRHH.
              </p>
              {faltantes.length === 0 && (
                <p className="text-xs text-slate-400">
                  {diasReferencia < 2
                    ? 'Todavía no hay historial suficiente (hacen falta al menos 2 días con fichadas por kiosco).'
                    : 'No falta nadie: todos los que suelen venir ya ficharon hoy.'}
                </p>
              )}
              <ul className="grid max-h-72 gap-x-4 gap-y-1 overflow-y-auto text-xs sm:grid-cols-2 lg:grid-cols-3">
                {faltantes.map((f) => (
                  <li key={f.empleadoId} className="flex items-center justify-between gap-2 border-b border-slate-800/60 py-1">
                    <span className={`truncate ${f.atraso > 0 ? 'text-slate-100' : 'text-slate-500'}`}>{f.empleadoNombre}</span>
                    <span className="shrink-0 font-mono text-slate-500" title={`Vino ${f.vino} de los últimos ${f.de} días como hoy`}>
                      suele {fmtHora(f.entradaTipica)}
                      {f.atraso > MEDIA_JORNADA_MIN ? (
                        <span className="text-red-400"> · no vino</span>
                      ) : f.atraso > 0 ? (
                        <span className="text-amber-300"> · +{Math.round(f.atraso)} min</span>
                      ) : (
                        ''
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {enLicencia.length > 0 && (
                <p className="mt-2 text-xs text-slate-500">
                  De licencia hoy: {enLicencia.map((l) => `${l.empleadoNombre} (${l.motivo})`).join(', ')}.
                </p>
              )}
            </details>
          )}
          {verLista && (
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-medium text-slate-300">
                  {verLista === 'adentro' ? 'Trabajando ahora' : 'Afuera (ya salieron hoy)'} · {listaVisible.length}
                </p>
                <button type="button" onClick={() => setVerLista(null)} className="text-xs text-slate-500 hover:text-slate-200">
                  Cerrar ✕
                </button>
              </div>
              <ul className="grid max-h-72 gap-x-4 gap-y-1 overflow-y-auto text-xs sm:grid-cols-2 lg:grid-cols-3">
                {listaVisible.map((m) => (
                  <li key={m.empleadoId} className="flex items-center justify-between gap-2 border-b border-slate-800/60 py-1">
                    <span className="truncate text-slate-200">{m.empleadoNombre}</span>
                    <span className="shrink-0 font-mono text-slate-500">
                      {nombre(m.kiosco)} · {FORMATO_FECHA.format(new Date(m.marcadoEn)).split(', ').pop()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-slate-300">
                  {periodo === 'hoy' ? 'Fichadas de hoy' : 'Últimas fichadas'} · {filtro === 'todos' ? 'todos los kioscos' : nombre(filtro)}
                </h3>
                <p className="text-xs text-slate-500">
                  {delPeriodo.length} fichadas · {personasDistintas} personas
                  {filtro === 'todos' ? ' — tocá una tarjeta de arriba para ver quiénes ficharon en ese kiosco.' : ' — tocá la tarjeta de nuevo para ver todos.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSonido((s) => !s);
                    pitar('entrada');
                  }}
                  title="Suena cuando alguien entra (tono que sube) o sale (tono que baja) mientras tenés esta pestaña abierta"
                  className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  {sonido ? '🔔 Sonido activado' : '🔕 Sonido apagado'}
                </button>
                <span className="text-[11px] text-slate-500" title="Última vez que se consultaron fichadas nuevas (cada 5 s)">
                  {ultimaConsulta ? `actualizado hace ${Math.max(0, Math.round((ahora - ultimaConsulta) / 1000))} s` : 'esperando…'}
                </span>
                <div className="flex overflow-hidden rounded-md border border-slate-700 text-xs">
                  {(['hoy', 'recientes'] as const).map((per) => (
                    <button
                      key={per}
                      type="button"
                      onClick={() => setPeriodo(per)}
                      className={`px-3 py-1.5 ${periodo === per ? 'bg-slate-700 text-slate-100' : 'bg-slate-900 text-slate-400 hover:text-slate-200'}`}
                    >
                      {per === 'hoy' ? 'Hoy' : 'Recientes'}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  value={busquedaHist}
                  onChange={(e) => setBusquedaHist(e.target.value)}
                  placeholder="Buscar persona…"
                  className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500"
                />
              </div>
            </div>
            {visibles.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-6 text-center text-sm text-slate-500">No hay fichadas para mostrar.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {visibles.map((m) => {
                  const ent = m.accion === 'entrada';
                  return (
                    <li key={m.id} className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm ${ent ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                        {ent ? '↓' : '↑'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-slate-100">{m.empleadoNombre}</p>
                        <p className="truncate text-xs text-slate-500">
                          <span className={ent ? 'text-emerald-400' : 'text-red-400'}>{ent ? 'Entrada' : 'Salida'}</span> · {nombre(m.kiosco)}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-slate-400">{FORMATO_FECHA.format(new Date(m.marcadoEn))}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {periodo === 'recientes' && (
              <p className="text-xs text-slate-500">
                Se muestran hasta {MAX_FILAS}; el resumen usa las últimas {marcas.length}.
              </p>
            )}
          </div>

          <details className="group">
            <summary className="cursor-pointer text-sm text-slate-400 hover:text-slate-200">Última entrada y última salida por persona</summary>
          <div className="mt-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">Dónde y cuándo fue la última entrada y la última salida de cada persona.</p>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar persona…"
                className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>
            {personas.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-6 text-center text-sm text-slate-500">Nadie coincide con la búsqueda.</p>
            ) : (
              <div className="grid gap-2 md:grid-cols-2">
                {personas.map((p) => (
                  <div key={p.empleadoId} className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-300">
                        {iniciales(p.empleadoNombre)}
                      </span>
                      <p className="truncate text-sm font-medium text-slate-100">{p.empleadoNombre}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-emerald-400">↓ Entrada</p>
                        <div className="text-xs">{celda(p.entrada)}</div>
                      </div>
                      <div className="rounded-lg bg-red-500/10 px-2.5 py-1.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-red-400">↑ Salida</p>
                        <div className="text-xs">{celda(p.salida)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-slate-500">{ultimas.length} personas con fichadas registradas desde que se activó esta función.</p>
          </div>

          </details>
        </>
      )}
    </section>
  );
}
