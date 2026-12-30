import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import UsoBaseDatosApp from '@/components/test/UsoBaseDatosApp';
import type { CorteBase, EstadoCron, EstadoSistema } from '@/lib/admin-tipos';
import { Estado, FaltaSql, Tarjeta, botonCls, fechaHora } from './comunes';

const NOMBRE_CRON: Record<string, string> = {
  'calidad-sgc-cierre': 'Cierre mensual del SGC',
  'tablero-central-cierre': 'Cierre del Tablero central',
  'rrhh-postulaciones-limpieza': 'Limpieza de postulaciones y registros',
  'planificador-cargas-foto': 'Foto del Planificador de cargas',
};

const ESTADO_CRON: Record<EstadoCron['estado'], { texto: string; clase: string; ayuda: string }> = {
  ok: { texto: 'Bien', clase: 'text-status-green', ayuda: 'La última corrida terminó sin errores.' },
  error: { texto: 'Falló', clase: 'text-status-red', ayuda: 'La última corrida terminó con error: mirá el detalle.' },
  corriendo: { texto: 'Corriendo', clase: 'text-slate-300', ayuda: 'Empezó hace menos de 2 minutos.' },
  cortado: { texto: 'Se cortó', clase: 'text-status-red', ayuda: 'Empezó y nunca terminó: lo más probable es que haya pasado el límite de 60 s de Vercel.' },
  atrasado: { texto: 'No corrió', clase: 'text-status-red', ayuda: 'Pasó más de una hora y media de su horario y no hay ninguna corrida.' },
  'sin-datos': { texto: 'Sin registros', clase: 'text-slate-500', ayuda: 'Se registra desde la primera corrida posterior a publicar este cambio.' },
};

function duracion(c: CorteBase): string {
  const min = Math.round((Date.parse(c.fin) - Date.parse(c.inicio)) / 60_000);
  if (min < 1) return 'menos de 1 min';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

function Cortes({ cortes }: { cortes: CorteBase[] | null }) {
  const mes = (cortes ?? []).filter((c) => Date.now() - Date.parse(c.fin) < 30 * 86_400_000);
  const minutos = Math.round(mes.reduce((s, c) => s + Date.parse(c.fin) - Date.parse(c.inicio), 0) / 60_000);
  return (
    <Tarjeta titulo="Cortes de la base de datos" ayuda="Ratos en que Supabase no contestó dos intentos seguidos de 6 s. Los avisan los navegadores que estaban abiertos: si no había nadie usando la web, no queda anotado. La duración va desde el primer aviso hasta el último, así que el corte real puede haber sido algo más largo.">
      {!cortes ? (
        <p className="text-sm text-status-yellow">Falta correr <code>docs/base-cortes.sql</code> en Supabase para guardar los cortes. El cartel anda igual.</p>
      ) : (
        <>
          <p className="text-sm text-slate-300">
            {mes.length === 0 ? 'Ninguno en los últimos 30 días.' : `${mes.length} en los últimos 30 días, ${minutos} min en total.`}
          </p>
          {cortes.length > 0 && (
            <ul className="max-h-64 divide-y divide-slate-800/60 overflow-y-auto text-sm" tabIndex={0} aria-label="Lista de cortes">
              {cortes.map((c) => (
                <li key={c.inicio} className="flex flex-wrap justify-between gap-x-4 py-1.5 text-slate-300">
                  <span>{fechaHora(c.inicio)}</span>
                  <span className="text-slate-400">{duracion(c)} · {c.motivo}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Tarjeta>
  );
}

/** "15 2 * * *" (UTC) → "23:15" de Argentina. */
function horaArgentina(horario: string): string {
  const [m, h] = horario.split(' ').map(Number);
  return `${String((h! + 21) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function Inner() {
  const q = useApiQuery<EstadoSistema>(['admin-sistema'], '/api/admin/panel?ver=sistema');
  const d = q.data;
  return (
    <>
      <div className="flex justify-end">
        <button type="button" onClick={() => void q.refetch()} disabled={q.isFetching} className={botonCls}>
          {q.isFetching ? 'Revisando…' : 'Volver a revisar'}
        </button>
      </div>
      {!d ? (
        <Estado cargando={q.isLoading} error={q.error} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {d.servicios.map((s) => (
              <Tarjeta key={s.nombre} titulo={s.nombre} ayuda="Una consulta mínima hecha recién desde el servidor, con el tiempo que tardó en contestar.">
                <p className={`text-xl font-semibold ${s.ok ? 'text-status-green' : 'text-status-red'}`}>{s.ok ? 'Responde' : 'No responde'}</p>
                <p className="break-words text-xs text-slate-500">{s.error ?? `${s.ms.toLocaleString('es-AR')} ms`}</p>
              </Tarjeta>
            ))}
            <Tarjeta titulo="Versión publicada" ayuda="Commit de Git con el que Vercel armó lo que está online.">
              <p className="font-mono text-xl font-semibold text-slate-100">{d.version?.commit ?? 'Local'}</p>
              <p className="break-words text-xs text-slate-500">{d.version ? `${d.version.rama} · ${d.version.mensaje}` : 'Corriendo en tu compu.'}</p>
            </Tarjeta>
          </div>

          <Cortes cortes={d.cortes} />

          <Tarjeta titulo="Tareas automáticas" ayuda="Crons de vercel.json. Vercel puede correrlos hasta una hora después del horario.">
            {!d.crons ? (
              <FaltaSql />
            ) : (
              <div tabIndex={0} role="region" aria-label="Tareas automáticas" className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-400">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Tarea</th>
                      <th className="py-1.5 pr-3 font-medium" title="Hora de Argentina, todos los días">Horario</th>
                      <th className="py-1.5 pr-3 font-medium" title="Cuándo empezó la última corrida (hora de Argentina)">Última corrida</th>
                      <th className="py-1.5 pr-3 font-medium">Estado</th>
                      <th className="py-1.5 font-medium" title="Lo que contestó la tarea al terminar">Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.crons.map((c) => {
                      const e = ESTADO_CRON[c.estado];
                      return (
                        <tr key={c.cron} className="border-t border-slate-800/60 align-top text-slate-300">
                          <td className="py-1.5 pr-3" title={c.cron}>{NOMBRE_CRON[c.cron] ?? c.cron}</td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">{c.horarios.map(horaArgentina).sort().join(' y ')}</td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-slate-400">{c.ultima ? fechaHora(c.ultima.inicio) : '—'}</td>
                          <td className={`whitespace-nowrap py-1.5 pr-3 font-medium ${e.clase}`} title={e.ayuda}>{e.texto}</td>
                          <td className="max-w-xs break-words py-1.5 font-mono text-xs text-slate-500">{c.ultima?.detalle || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>
        </>
      )}
    </>
  );
}

export default function SistemaAdmin() {
  return (
    <div className="flex flex-col gap-4">
      <QueryProvider><Inner /></QueryProvider>
      <UsoBaseDatosApp />
    </div>
  );
}
