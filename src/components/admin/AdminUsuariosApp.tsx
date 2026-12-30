import { useEffect, useMemo, useState } from 'react';
import { AREAS } from '@/lib/areas.config';
import { conectado, haceCuanto, inactiva, nombreRuta, ultimaActividad, type Presencia } from '@/lib/admin-tipos';
import { CopiarAcceso, botonCls, fechaHora, generarPassword, inputCls, llamar, primarioCls } from './comunes';

export interface UsuarioConPermisos {
  id: string;
  username: string;
  nombreCompleto: string | null;
  rol: 'dev' | 'usuario';
  /** Marca "Líder": ve RRHH > Solicitudes y da el segundo check de la doble aprobación. */
  esLider: boolean;
  areasActivas: string[];
  sesionMaxMinutos: number | null;
  ultimoIngreso: string | null;
  suspendida: boolean;
}

interface Props {
  usuarios: UsuarioConPermisos[];
  /** null = falta correr docs/administracion-dev.sql. */
  presencia: Presencia[] | null;
  /** Hora del servidor al armar la página (ms), para que el primer dibujo coincida con el HTML. */
  generadoEn: number;
}

type Filtro = 'todas' | 'conectadas' | 'inactivas' | 'suspendidas';

const TODAS = AREAS.map((a) => a.slug);

/** Áreas que casi nadie necesita: la mayoría de las cuentas ve todo menos esto. */
const AREAS_ESPECIALES = ['test', 'fichaje'];
const TODAS_MENOS_ESPECIALES = TODAS.filter((s) => !AREAS_ESPECIALES.includes(s));

/** Minúsculas y sin acentos, para que "almacen" encuentre "Almacén". */
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function mismasAreas(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}

/**
 * Selector de áreas compartido por "Cuentas existentes" y "Agregar cuenta": atajos para marcar muchas
 * de una vez (Todas, Todas menos Test y Fichaje, Ninguna, Invertir) y las casillas individuales para el detalle.
 */
function AreaSelector({
  value,
  disabled,
  onToggle,
  onSet,
  copiarDe,
}: {
  value: string[];
  /** Cuentas de las que se pueden copiar las áreas. */
  copiarDe: { username: string; areas: string[] }[];
  disabled?: boolean;
  onToggle: (slug: string) => void;
  onSet: (slugs: string[]) => void;
}) {
  const atajos: { label: string; slugs: string[] }[] = [
    { label: 'Todas', slugs: TODAS },
    { label: 'Todas menos Test y Fichaje', slugs: TODAS_MENOS_ESPECIALES },
    { label: 'Ninguna', slugs: [] },
    { label: 'Invertir', slugs: TODAS.filter((s) => !value.includes(s)) },
  ];

  return (
    <div className={`flex flex-col gap-2 ${disabled ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-slate-500">
          {value.length} de {TODAS.length} áreas
        </span>
        {atajos.map((a) => {
          const activo = a.label !== 'Invertir' && mismasAreas(value, a.slugs);
          return (
            <button
              key={a.label}
              type="button"
              disabled={disabled}
              onClick={() => onSet(a.slugs)}
              className={`rounded border px-2 py-0.5 text-xs transition-colors disabled:cursor-not-allowed ${
                activo
                  ? 'border-brand-500 bg-brand-500/10 text-brand-400'
                  : 'border-slate-700 text-slate-300 hover:border-slate-500 hover:text-slate-100'
              }`}
            >
              {a.label}
            </button>
          );
        })}
        <select
          value=""
          disabled={disabled}
          aria-label="Copiar áreas de otra cuenta"
          title="Deja exactamente las mismas áreas que la cuenta que elijas. No copia la marca de líder ni el límite de sesión."
          onChange={(e) => {
            const cuenta = copiarDe.find((c) => c.username === e.target.value);
            if (cuenta) onSet(cuenta.areas);
          }}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-300"
        >
          <option value="">Copiar de…</option>
          {copiarDe.map((c) => (
            <option key={c.username} value={c.username}>{c.username} ({c.areas.length})</option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
        {AREAS.map((area) => (
          <label key={area.slug} className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={value.includes(area.slug)}
              disabled={disabled}
              onChange={() => onToggle(area.slug)}
              className="accent-brand-500"
            />
            {area.name}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Cambia áreas de una cuenta. Lo usan las tarjetas y la matriz, que comparten el mismo estado. */
type GuardarAreas = (userId: string, slugs: string[], payload: Record<string, unknown>) => Promise<void>;

function toggleArea(guardar: GuardarAreas, userId: string, activas: string[], slug: string) {
  const activo = !activas.includes(slug);
  return guardar(userId, activo ? [...activas, slug] : activas.filter((s) => s !== slug), { type: 'toggleArea', areaSlug: slug, activo });
}

function MatrizAreas({ usuarios, areas, pendientes, guardar }: { usuarios: UsuarioConPermisos[]; areas: Record<string, string[]>; pendientes: Set<string>; guardar: GuardarAreas }) {
  return (
    <div tabIndex={0} role="region" aria-label="Matriz de cuentas y áreas" className="max-h-[75vh] overflow-auto rounded border border-slate-800">
      <table className="border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20 bg-slate-900">
          <tr>
            <th className="sticky left-0 z-10 bg-slate-900 px-3 py-2 text-left align-bottom font-medium text-slate-400">Cuenta</th>
            {AREAS.map((a) => (
              <th key={a.slug} scope="col" className="px-1 py-2 align-bottom font-medium text-slate-400">
                <span className="mx-auto block rotate-180 whitespace-nowrap [writing-mode:vertical-rl]">{a.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {usuarios.map((u) => {
            const activas = areas[u.id] ?? [];
            return (
              <tr key={u.id} className="group">
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap border-t border-slate-800 bg-slate-900 px-3 py-1 text-left font-medium text-slate-200" title={u.nombreCompleto ?? undefined}>
                  {u.username}
                </th>
                {AREAS.map((a) => (
                  <td key={a.slug} className="border-t border-slate-800 p-0 text-center group-hover:bg-slate-800/40">
                    <label className="flex h-7 min-w-8 cursor-pointer items-center justify-center" title={`${u.username} · ${a.name}`}>
                      <input
                        type="checkbox"
                        className="accent-brand-500"
                        aria-label={`${u.username}: ${a.name}`}
                        checked={activas.includes(a.slug)}
                        disabled={pendientes.has(u.id)}
                        onChange={() => void toggleArea(guardar, u.id, activas, a.slug)}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PasswordControl({ usuario }: { usuario: UsuarioConPermisos }) {
  const [abierto, setAbierto] = useState(false);
  const [password, setPassword] = useState('');
  const [guardada, setGuardada] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      await llamar('/api/admin/usuarios', 'PATCH', { type: 'setPassword', userId: usuario.id, password });
      setGuardada(password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) return <button type="button" onClick={() => setAbierto(true)} className={`${botonCls} self-start`}>Cambiar contraseña</button>;
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <input
        value={password}
        onChange={(e) => { setPassword(e.target.value); setGuardada(null); }}
        minLength={8}
        required
        autoComplete="off"
        aria-label={`Contraseña nueva de ${usuario.username}`}
        placeholder="Contraseña nueva"
        className={`${inputCls} w-44`}
      />
      <button type="button" onClick={() => { setPassword(generarPassword()); setGuardada(null); }} className={botonCls}>Generar</button>
      <button type="submit" disabled={guardando || password.length < 8 || guardada === password} className={botonCls}>
        {guardando ? 'Guardando…' : guardada === password ? 'Guardada' : 'Guardar'}
      </button>
      {guardada && <CopiarAcceso username={usuario.username} password={guardada} />}
      <button type="button" onClick={() => { setAbierto(false); setPassword(''); setGuardada(null); setError(null); }} className="px-1 text-xs text-slate-500 hover:text-slate-300">Cerrar</button>
      {error && <span role="alert" className="text-xs text-red-400">{error}</span>}
    </form>
  );
}

async function verComo(userId: string) {
  await llamar('/api/admin/ver-como', 'POST', { userId });
  // Lo guardado en el navegador es del dev: que no se mezcle con lo que vería la otra cuenta.
  for (const k of Object.keys(localStorage)) if (k.startsWith('fl-q:')) localStorage.removeItem(k);
  window.location.href = '/';
}

function SessionLimitControl({
  usuario,
  onError,
}: {
  usuario: UsuarioConPermisos;
  onError: (message: string) => void;
}) {
  const [enabled, setEnabled] = useState(usuario.sesionMaxMinutos != null);
  const [minutos, setMinutos] = useState(String(usuario.sesionMaxMinutos ?? 480));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(true);

  async function persist(sesionMaxMinutos: number | null) {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'setSessionLimit', userId: usuario.id, sesionMaxMinutos }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo actualizar el límite de sesión.');
      setSaved(true);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo actualizar el límite de sesión.');
    } finally {
      setSaving(false);
    }
  }

  function toggleEnabled() {
    const next = !enabled;
    setEnabled(next);
    if (!next) {
      persist(null); // desmarcar quita el límite al toque
    } else {
      setSaved(false); // falta cargar/confirmar los minutos
    }
  }

  const minutosNum = Number(minutos);
  const minutosValidos = Number.isInteger(minutosNum) && minutosNum > 0;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1.5 text-slate-300">
        <input type="checkbox" checked={enabled} onChange={toggleEnabled} className="accent-brand-500" />
        Cerrar sesión sola después de
      </label>
      {enabled && (
        <>
          <input
            type="number"
            min={1}
            step={1}
            value={minutos}
            onChange={(e) => {
              setMinutos(e.target.value);
              setSaved(false);
            }}
            className="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100 focus:border-brand-500 focus:outline-none"
          />
          <span className="text-slate-500">minutos</span>
          <button
            type="button"
            disabled={!minutosValidos || saving || saved}
            onClick={() => persist(minutosNum)}
            className="rounded border border-slate-700 px-2 py-1 text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? 'Guardando…' : saved ? 'Guardado' : 'Guardar'}
          </button>
        </>
      )}
    </div>
  );
}

function DeleteUserButton({ usuario, onError }: { usuario: UsuarioConPermisos; onError: (message: string) => void }) {
  const [deleting, setDeleting] = useState(false);

  async function borrar() {
    if (!window.confirm(`¿Borrar la cuenta "${usuario.username}"? Esto no se puede deshacer.`)) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: usuario.id }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo borrar la cuenta.');
      window.location.reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo borrar la cuenta.');
      setDeleting(false);
    }
  }

  return (
    <button
      type="button"
      disabled={deleting}
      onClick={borrar}
      className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-400 transition-colors hover:border-red-500 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {deleting ? 'Borrando…' : 'Borrar cuenta'}
    </button>
  );
}

function LiderControl({ usuario, onError }: { usuario: UsuarioConPermisos; onError: (message: string) => void }) {
  const [esLider, setEsLider] = useState(usuario.esLider);
  const [saving, setSaving] = useState(false);

  async function cambiar() {
    const next = !esLider;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'setLider', userId: usuario.id, esLider: next }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo cambiar la marca de líder.');
      setEsLider(next);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cambiar la marca de líder.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <label
      className="flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-300"
      title="Un líder ve RRHH > Solicitudes y da el segundo check de las solicitudes de retiro (el otro lo da RRHH). Necesita tener el área RRHH habilitada."
    >
      <input type="checkbox" checked={esLider} disabled={saving} onChange={cambiar} />
      Líder (aprueba solicitudes junto con RRHH)
    </label>
  );
}

function UsuarioRow({
  usuario,
  activas,
  pendiente,
  guardar,
  copiarDe,
  presencia,
  ahora,
  onError,
  onSuspender,
}: {
  usuario: UsuarioConPermisos;
  activas: string[];
  pendiente: boolean;
  guardar: GuardarAreas;
  copiarDe: { username: string; areas: string[] }[];
  presencia: Presencia | undefined;
  ahora: number;
  onError: (message: string) => void;
  onSuspender: () => void;
}) {
  const enLinea = conectado(presencia?.vistoEn, ahora);
  const ultima = ultimaActividad(usuario.ultimoIngreso, presencia?.vistoEn ?? null);
  const ayudaActividad = [
    `Último ingreso con contraseña: ${usuario.ultimoIngreso ? fechaHora(usuario.ultimoIngreso) : 'nunca'}.`,
    presencia ? `Última pantalla: ${nombreRuta(presencia.ruta)}, ${fechaHora(presencia.vistoEn)}.` : 'Todavía no hay registro de pantallas abiertas.',
  ].join(' ');

  return (
    <div className={`flex flex-col gap-2 rounded border bg-slate-950/40 p-3 ${usuario.suspendida ? 'border-status-red/40' : 'border-slate-800'}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {enLinea && <span className="h-2 w-2 rounded-full bg-emerald-500" role="img" aria-label="Conectado ahora" title="Tiene la web abierta (señal en los últimos 5 minutos)" />}
        <span className="text-sm font-medium text-slate-200">{usuario.username}</span>
        {usuario.nombreCompleto && <span className="text-xs text-slate-500">{usuario.nombreCompleto}</span>}
        {usuario.rol === 'dev' && (
          <span className="rounded bg-brand-500/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-brand-400">dev</span>
        )}
        {usuario.rol !== 'dev' && usuario.esLider && (
          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-amber-400">líder</span>
        )}
        {usuario.suspendida && (
          <span className="rounded bg-status-red/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-status-red">suspendida</span>
        )}
        <span className="text-xs text-slate-500" title={ayudaActividad}>
          {enLinea ? `en ${nombreRuta(presencia!.ruta)}` : ultima ? haceCuanto(ultima, ahora) : 'nunca entró'}
        </span>
        {usuario.rol !== 'dev' && (
          <span className="ml-auto flex flex-wrap gap-1.5">
            <button
              type="button"
              className={botonCls}
              title="Navegás la web con los permisos de esta cuenta, en solo lectura. Se sale con el botón de abajo de la pantalla."
              onClick={() => verComo(usuario.id).catch((err: Error) => onError(err.message))}
            >
              Ver como
            </button>
            <button
              type="button"
              className={botonCls}
              onClick={onSuspender}
              title={usuario.suspendida ? 'Vuelve a poder entrar, con los mismos permisos' : 'No puede entrar, pero no se pierde nada. Si está adentro, sale en alrededor de un minuto.'}
            >
              {usuario.suspendida ? 'Reactivar' : 'Suspender'}
            </button>
            <DeleteUserButton usuario={usuario} onError={onError} />
          </span>
        )}
      </div>

      {usuario.rol === 'dev' ? (
        <p className="text-xs text-slate-500">Ve todas las áreas — no gestiona permisos por acá.</p>
      ) : (
        <>
          <AreaSelector
            value={activas}
            disabled={pendiente}
            copiarDe={copiarDe.filter((c) => c.username !== usuario.username)}
            onToggle={(slug) => void toggleArea(guardar, usuario.id, activas, slug)}
            onSet={(slugs) => void guardar(usuario.id, slugs, { type: 'setAreas', areaSlugs: slugs })}
          />
          <LiderControl usuario={usuario} onError={onError} />
          <SessionLimitControl usuario={usuario} onError={onError} />
          <PasswordControl usuario={usuario} />
        </>
      )}
    </div>
  );
}

export default function AdminUsuariosApp({ usuarios: iniciales, presencia: presenciaInicial, generadoEn }: Props) {
  const [usuarios, setUsuarios] = useState(iniciales);
  const [areasDe, setAreasDe] = useState<Record<string, string[]>>(() => Object.fromEntries(iniciales.map((u) => [u.id, u.areasActivas])));
  const [pendientes, setPendientes] = useState<Set<string>>(new Set());
  const [presencia, setPresencia] = useState(presenciaInicial);
  const [ahora, setAhora] = useState(generadoEn);
  const [vista, setVista] = useState<'lista' | 'matriz'>('lista');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [creada, setCreada] = useState<{ username: string; password: string } | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [areas, setAreas] = useState<string[]>([]);
  const [sesionEnabled, setSesionEnabled] = useState(false);
  const [sesionMinutos, setSesionMinutos] = useState('480');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quién está conectado: se refresca cada minuto mientras se mira esta pantalla.
  useEffect(() => {
    if (!presenciaInicial) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      setAhora(Date.now());
      llamar<{ filas: Presencia[] | null }>('/api/admin/panel?ver=conectados', 'GET')
        .then((d) => setPresencia(d.filas))
        .catch(() => {
          /* sin señal: queda lo último y se reintenta en un minuto */
        });
    }, 60_000);
    return () => clearInterval(id);
  }, [presenciaInicial]);

  // Actualización optimista: se muestra el cambio al instante y se revierte si el servidor lo rechaza.
  const guardarAreas: GuardarAreas = async (userId, slugs, payload) => {
    const previas = areasDe[userId] ?? [];
    setErrorLista(null);
    setAreasDe((a) => ({ ...a, [userId]: slugs }));
    setPendientes((p) => new Set(p).add(userId));
    try {
      await llamar('/api/admin/usuarios', 'PATCH', { userId, ...payload });
    } catch (err) {
      setAreasDe((a) => ({ ...a, [userId]: previas }));
      setErrorLista((err as Error).message);
    } finally {
      setPendientes((p) => {
        const n = new Set(p);
        n.delete(userId);
        return n;
      });
    }
  };

  async function cambiarSuspension(u: UsuarioConPermisos) {
    const suspendida = !u.suspendida;
    if (suspendida && !window.confirm(`¿Suspender la cuenta "${u.username}"? No va a poder entrar hasta que la reactives.`)) return;
    setErrorLista(null);
    try {
      await llamar('/api/admin/usuarios', 'PATCH', { type: 'setSuspendida', userId: u.id, suspendida });
      setUsuarios((prev) => prev.map((x) => (x.id === u.id ? { ...x, suspendida } : x)));
    } catch (err) {
      setErrorLista((err as Error).message);
    }
  }

  const presenciaDe = useMemo(() => new Map((presencia ?? []).map((p) => [p.userId, p])), [presencia]);
  const conectados = usuarios.filter((u) => conectado(presenciaDe.get(u.id)?.vistoEn, ahora));
  const copiarDe = usuarios.filter((u) => u.rol !== 'dev').map((u) => ({ username: u.username, areas: areasDe[u.id] ?? [] }));

  const usernameValida = /^[a-z0-9-]+$/.test(username.trim());
  const passwordValida = password.length >= 8;
  const sesionMinutosNum = Number(sesionMinutos);
  const sesionValida = !sesionEnabled || (Number.isInteger(sesionMinutosNum) && sesionMinutosNum > 0);
  const formValido = usernameValida && passwordValida && sesionValida;

  function toggleAreaSeleccionada(slug: string) {
    setAreas((prev) => (prev.includes(slug) ? prev.filter((a) => a !== slug) : [...prev, slug]));
  }

  async function crearCuenta() {
    if (!formValido) return;
    setCreando(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          nombreCompleto: nombreCompleto.trim(),
          areas,
          sesionMaxMinutos: sesionEnabled ? sesionMinutosNum : null,
        }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'No se pudo crear la cuenta.');
      setCreada({ username: username.trim(), password });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la cuenta.');
      setCreando(false);
    }
  }

  // Busca por usuario, nombre, rol o nombre de un área habilitada; cada palabra tiene que aparecer en alguno.
  const visibles = useMemo(() => {
    const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
    return usuarios.filter((u) => {
      const p = presenciaDe.get(u.id);
      if (filtro === 'conectadas' && !conectado(p?.vistoEn, ahora)) return false;
      if (filtro === 'inactivas' && !inactiva(ultimaActividad(u.ultimoIngreso, p?.vistoEn ?? null), ahora)) return false;
      if (filtro === 'suspendidas' && !u.suspendida) return false;
      const texto = normalizar(
        [u.username, u.nombreCompleto ?? '', u.rol, u.esLider ? 'lider líder' : '', ...(areasDe[u.id] ?? []).map((slug) => AREAS.find((a) => a.slug === slug)?.name ?? slug)].join(' '),
      );
      return palabras.every((p) => texto.includes(p));
    });
  }, [usuarios, busqueda, filtro, presenciaDe, ahora, areasDe]);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h2 className="text-sm font-medium text-slate-300">Agregar cuenta de área</h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-slate-300">
            Usuario
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ej: almacen"
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
            />
            {username.length > 0 && !usernameValida && (
              <span className="text-xs text-red-400">Solo minúsculas, números y guiones.</span>
            )}
          </label>

          <label className="flex flex-col gap-1 text-sm text-slate-300">
            Nombre (opcional)
            <input
              type="text"
              value={nombreCompleto}
              onChange={(e) => setNombreCompleto(e.target.value)}
              placeholder="ej: Almacén"
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm text-slate-300 sm:col-span-2">
            Contraseña
            <span className="flex gap-2">
            <input
              type="text"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres — se comparte con el equipo del área"
              className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
            />
            <button type="button" onClick={() => setPassword(generarPassword())} className={botonCls}>Generar</button>
            </span>
            {password.length > 0 && !passwordValida && <span className="text-xs text-red-400">Mínimo 8 caracteres.</span>}
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-slate-300">Áreas habilitadas</span>
          <AreaSelector value={areas} copiarDe={copiarDe} onToggle={toggleAreaSeleccionada} onSet={setAreas} />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={sesionEnabled}
              onChange={(e) => setSesionEnabled(e.target.checked)}
              className="accent-brand-500"
            />
            Cerrar sesión sola después de
          </label>
          {sesionEnabled && (
            <>
              <input
                type="number"
                min={1}
                step={1}
                value={sesionMinutos}
                onChange={(e) => setSesionMinutos(e.target.value)}
                className="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
              />
              <span className="text-xs text-slate-500">minutos</span>
            </>
          )}
          {sesionEnabled && !sesionValida && <span className="text-xs text-red-400">Tiene que ser un entero mayor a 0.</span>}
        </div>

        {error && <p className="text-sm text-red-400">{error}</p>}

        {creada ? (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded border border-status-green/40 bg-status-green/10 p-3 text-sm text-slate-200">
            Cuenta «{creada.username}» creada. Copiá el acceso ahora: la contraseña no se puede volver a ver.
            <CopiarAcceso username={creada.username} password={creada.password} />
            <button type="button" onClick={() => window.location.reload()} className={botonCls}>Listo</button>
          </div>
        ) : (
          <button type="button" disabled={!formValido || creando} onClick={crearCuenta} className={primarioCls}>
            {creando ? 'Creando…' : 'Crear cuenta'}
          </button>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-slate-300">
            Cuentas existentes
            {usuarios.length > 0 && (
              <span className="ml-2 text-xs font-normal text-slate-500">
                {visibles.length === usuarios.length ? usuarios.length : `${visibles.length} de ${usuarios.length}`}
              </span>
            )}
          </h2>
          {usuarios.length > 0 && (
            <div className="relative w-full sm:w-72">
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar por usuario, nombre, rol o área…"
                aria-label="Buscar cuentas"
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-brand-500 focus:outline-none"
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} aria-label="Filtrar cuentas" className={inputCls}>
            <option value="todas">Todas</option>
            <option value="conectadas" disabled={!presencia}>Conectadas ahora</option>
            <option value="inactivas">Inactivas hace más de 30 días</option>
            <option value="suspendidas">Suspendidas</option>
          </select>
          <div role="group" aria-label="Vista" className="flex gap-1.5">
            {(['lista', 'matriz'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)} className={botonCls}>
                {v === 'lista' ? 'Lista' : 'Matriz de áreas'}
              </button>
            ))}
          </div>
          {presencia ? (
            <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-400" title={conectados.map((u) => `${u.username}: ${nombreRuta(presenciaDe.get(u.id)!.ruta)}`).join('\n') || 'Nadie dio señal en los últimos 5 minutos'}>
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              {conectados.length} {conectados.length === 1 ? 'conectada' : 'conectadas'} ahora
            </span>
          ) : (
            <span className="ml-auto text-xs text-status-yellow">Para ver quién está conectado, falta correr docs/administracion-dev.sql</span>
          )}
        </div>
        {filtro === 'inactivas' && (
          <p className="text-xs text-slate-500">Cuenta el último ingreso con contraseña y las pantallas abiertas desde que existe este registro. Una cuenta con la sesión abierta de antes puede figurar inactiva hasta que vuelva a usar la web.</p>
        )}
        {errorLista && <p role="alert" className="text-sm text-red-400">{errorLista}</p>}
        {usuarios.length === 0 ? (
          <p className="text-sm text-slate-500">No hay cuentas todavía.</p>
        ) : visibles.length === 0 ? (
          <p className="text-sm text-slate-500">Ninguna cuenta coincide con la búsqueda.</p>
        ) : vista === 'matriz' ? (
          <MatrizAreas usuarios={visibles.filter((u) => u.rol !== 'dev')} areas={areasDe} pendientes={pendientes} guardar={guardarAreas} />
        ) : (
          <div className="flex flex-col gap-2">
            {visibles.map((u) => (
              <UsuarioRow
                key={u.id}
                usuario={u}
                activas={areasDe[u.id] ?? []}
                pendiente={pendientes.has(u.id)}
                guardar={guardarAreas}
                copiarDe={copiarDe}
                presencia={presenciaDe.get(u.id)}
                ahora={ahora}
                onError={setErrorLista}
                onSuspender={() => void cambiarSuspension(u)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
