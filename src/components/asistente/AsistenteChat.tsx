import { useEffect, useRef, useState } from 'react';

interface Fuente { area: string; tab: string; nombre: string }
interface Msg { de: 'yo' | 'bot'; texto: string; fuentes?: Fuente[]; puedeIa?: boolean; pregunta?: string; modo?: string }

const SUGERENCIAS_TAB = ['¿De dónde salen los datos de esta pestaña?', '¿Cómo se calcula lo principal de acá?'];
const SUGERENCIAS_HOME = ['¿De dónde sale el cumplimiento de proveedores?', '¿Cómo se calcula la Salud de la Cartera?'];

/** Burbuja flotante: pregunta por "de dónde sale este dato". Responde con la ficha de la tab (0 tokens) y solo usa IA si hace falta. */
export default function AsistenteChat({ ubicacion }: { ubicacion?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }); }, [msgs, cargando, abierto]);

  async function enviar(pregunta: string, ia = false, detalle = false) {
    const p = pregunta.trim();
    if (!p || cargando) return;
    if (!ia && !detalle) setMsgs((m) => [...m, { de: 'yo', texto: p }]);
    setTexto('');
    setCargando(true);
    try {
      // La ruta (/area/tab) le dice al buscador dónde está parado el usuario: "este dato" se resuelve por la pestaña abierta.
      // Mínimo 2 s de "escribiendo": una respuesta instantánea se siente brusca. Corre en paralelo, no suma a la espera real.
      const [r] = await Promise.all([
        fetch('/api/asistente', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pregunta: p, ruta: location.pathname, ia, detalle }),
        }),
        new Promise((ok) => setTimeout(ok, 2000)),
      ]);
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      const d = j.data;
      setMsgs((m) => [...m, { de: 'bot', texto: d.respuesta, fuentes: d.fuentes, puedeIa: d.puedeIa, pregunta: p, modo: d.modo }]);
    } catch {
      setMsgs((m) => [...m, { de: 'bot', texto: 'No pude responder ahora. Probá de nuevo en un momento.' }]);
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="fixed bottom-4 left-4 z-40 print:hidden">
      {abierto && (
        <div role="dialog" aria-label="Asistente" className="mb-3 flex h-[28rem] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
          <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
            <img src="/icons/claude-claude-code.gif" alt="" className="h-7 w-7 [image-rendering:pixelated]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-100">Asistente</p>
              <p className="truncate text-[11px] text-slate-500">{ubicacion ? `Estás en ${ubicacion}` : 'De dónde sale cada dato'}</p>
            </div>
            <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="rounded-full px-2 text-slate-400 hover:text-slate-100">✕</button>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {msgs.length === 0 && (
              <div className="space-y-2 text-slate-400">
                <p>Preguntame de dónde sale un dato o cómo se calcula. Si estás en una pestaña, "esto" o "acá" se refiere a ella.</p>
                {(ubicacion ? SUGERENCIAS_TAB : SUGERENCIAS_HOME).map((s) => (
                  <button key={s} type="button" onClick={() => enviar(s)} className="block w-full rounded-xl border border-slate-700 px-3 py-1.5 text-left text-xs text-slate-300 hover:border-brand-500">{s}</button>
                ))}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.de === 'yo' ? 'flex justify-end' : 'flex'}>
                <div className={`max-w-[92%] whitespace-pre-line rounded-2xl px-3 py-2 ${m.de === 'yo' ? 'bg-brand-500/20 text-slate-100' : 'bg-slate-800 text-slate-200'}`}>
                  {m.texto}
                  {m.fuentes && m.fuentes.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.fuentes.map((f) => (
                        <a key={f.area + f.tab} href={`/${f.area}/${f.tab}`} className="rounded-full border border-slate-600 px-2 py-0.5 text-[11px] text-slate-300 hover:border-brand-500 hover:text-brand-400">{f.nombre}</a>
                      ))}
                    </div>
                  )}
                  {m.modo === 'ficha' && m.pregunta && (
                    <div className="mt-2 flex gap-3 text-[11px] text-brand-400">
                      <button type="button" onClick={() => enviar(m.pregunta!, false, true)} className="hover:underline">Ver detalle</button>
                      {m.puedeIa && <button type="button" onClick={() => enviar(m.pregunta!, true)} className="hover:underline">Explicámelo mejor</button>}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {cargando && (
              <div className="flex" role="status" aria-label="El asistente está respondiendo">
                <div className="flex items-center gap-1 rounded-2xl bg-slate-800 px-3 py-3">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="h-1.5 w-1.5 rounded-full bg-slate-400 motion-safe:animate-bounce" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            )}
            <div ref={fin} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); enviar(texto); }} className="flex gap-2 border-t border-slate-800 p-2">
            <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} placeholder="¿De dónde sale…?" className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-brand-500" />
            <button type="submit" disabled={cargando || texto.trim().length < 2} className="rounded-xl bg-brand-500 px-3 text-sm font-semibold text-white disabled:opacity-40">Ir</button>
          </form>
        </div>
      )}
      <button type="button" onClick={() => setAbierto((a) => !a)} aria-label="Abrir asistente" aria-expanded={abierto} className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-900 shadow-lg transition-colors hover:border-brand-500">
        <img src="/icons/claude-claude-code.gif" alt="" className="h-8 w-8 [image-rendering:pixelated]" />
      </button>
    </div>
  );
}
