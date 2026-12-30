import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { AREAS } from '@/lib/areas.config';
import { cartelVigente, nombreRuta, type Cartel, type ConfigWeb } from '@/lib/admin-tipos';
import { Estado, Tarjeta, botonCls, fechaHora, inputCls, llamar, primarioCls } from './comunes';

const RUTA = '/api/admin/panel?ver=avisos';
const DURACIONES = [
  { valor: '30', texto: '30 minutos' },
  { valor: '60', texto: '1 hora' },
  { valor: '240', texto: '4 horas' },
  { valor: '1440', texto: '1 día' },
  { valor: '', texto: 'Hasta que lo saque' },
];

function Inner() {
  const client = useQueryClient();
  const q = useApiQuery<ConfigWeb>(['admin-avisos'], RUTA);
  const [texto, setTexto] = useState('');
  const [tono, setTono] = useState<Cartel['tono']>('info');
  const [minutos, setMinutos] = useState('60');
  const [ruta, setRuta] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(body: unknown, alTerminar?: () => void) {
    setGuardando(true);
    setError(null);
    try {
      client.setQueryData(['admin-avisos'], await llamar<ConfigWeb>('/api/admin/panel', 'PUT', body));
      alTerminar?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!q.data) return <Estado cargando={q.isLoading} error={q.error} />;
  const cartel = cartelVigente(q.data.cartel);
  const enMantenimiento = Object.entries(q.data.mantenimiento);

  return (
    <div className="flex flex-col gap-4">
      {error && <Estado cargando={false} error={new Error(error)} />}

      <Tarjeta titulo="Cartel para todos" ayuda="Aparece arriba de todas las pantallas, salvo en los ficheros. En las que ya están abiertas tarda hasta 3 minutos.">
        {cartel && (
          <div className="flex flex-wrap items-center gap-3 rounded border border-slate-700 bg-slate-950/40 p-3 text-sm text-slate-200">
            <span className="flex-1">«{cartel.texto}»</span>
            <span className="text-xs text-slate-500">{cartel.hasta ? `Hasta ${fechaHora(cartel.hasta)}` : 'Sin vencimiento'}</span>
            <button type="button" disabled={guardando} onClick={() => void guardar({ type: 'sacarCartel' })} className={botonCls}>Sacar</button>
          </div>
        )}
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar({ type: 'cartel', texto, tono, minutos: minutos ? Number(minutos) : null }, () => setTexto(''));
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Texto
            <input required maxLength={200} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="ej: A las 15 se reinicia el sistema, guarden lo que estén haciendo" className={inputCls} />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Tipo
              <select value={tono} onChange={(e) => setTono(e.target.value as Cartel['tono'])} className={inputCls}>
                <option value="info">Información</option>
                <option value="aviso">Aviso</option>
                <option value="urgente">Urgente</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Duración
              <select value={minutos} onChange={(e) => setMinutos(e.target.value)} className={inputCls}>
                {DURACIONES.map((d) => <option key={d.valor} value={d.valor}>{d.texto}</option>)}
              </select>
            </label>
          </div>
          <button type="submit" disabled={guardando || !texto.trim()} className={primarioCls}>{cartel ? 'Reemplazar cartel' : 'Publicar cartel'}</button>
        </form>
      </Tarjeta>

      <Tarjeta titulo="Pestañas en mantenimiento" ayuda="Quien entra ve tu mensaje en lugar de la pestaña. Las cuentas dev la siguen viendo normal, con un aviso arriba.">
        {enMantenimiento.map(([r, m]) => (
          <div key={r} className="flex flex-wrap items-center gap-3 rounded border border-slate-700 bg-slate-950/40 p-3 text-sm">
            <span className="flex-1 text-slate-200">{nombreRuta(r)}{m && <span className="block text-xs text-slate-500">{m}</span>}</span>
            <button type="button" disabled={guardando} onClick={() => void guardar({ type: 'mantenimiento', ruta: r, mensaje: null })} className={botonCls}>Volver a habilitar</button>
          </div>
        ))}
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar({ type: 'mantenimiento', ruta, mensaje }, () => { setRuta(''); setMensaje(''); });
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Pestaña
            <select required value={ruta} onChange={(e) => setRuta(e.target.value)} className={inputCls}>
              <option value="">Elegí una…</option>
              {AREAS.map((a) => (
                <optgroup key={a.slug} label={a.name}>
                  {a.tabs.map((t) => <option key={t.slug} value={`${a.slug}/${t.slug}`}>{t.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Mensaje (opcional)
            <input maxLength={300} value={mensaje} onChange={(e) => setMensaje(e.target.value)} placeholder="ej: Estamos corrigiendo los números, vuelve hoy a la tarde" className={inputCls} />
          </label>
          <button type="submit" disabled={guardando || !ruta} className={primarioCls}>Poner en mantenimiento</button>
        </form>
      </Tarjeta>
    </div>
  );
}

export default function AvisosAdmin() {
  return <QueryProvider><Inner /></QueryProvider>;
}
