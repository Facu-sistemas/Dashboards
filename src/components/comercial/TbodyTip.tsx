import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * <tbody> con un solo panel de detalle para todas sus celdas. Cada celda con `data-tip="clave"` muestra el texto que devuelve `explicar(clave)`,
 * calculado recién al pasar el mouse (así una tabla de cientos de filas × 13 meses no arma miles de textos ni de componentes).
 * El detalle no sale pegado al mouse (tapaba la tabla): va en un panel fijo abajo a la derecha que crece para arriba.
 * La celda que se está mirando queda marcada; con un clic el panel queda fijo (para leerlo o copiar) hasta cerrarlo o hacer clic en otra celda.
 */
export default function TbodyTip({ explicar, className, children }: { explicar: (clave: string) => string | null; className?: string; children: ReactNode }) {
  const [tip, setTip] = useState<{ texto: string; fijo: boolean } | null>(null);
  const marcada = useRef<HTMLElement | null>(null);

  const marcar = (el: HTMLElement | null) => {
    if (marcada.current && marcada.current !== el) marcada.current.style.outline = '';
    if (el) { el.style.outline = '2px solid rgb(250 204 21 / 0.8)'; el.style.outlineOffset = '-2px'; }
    marcada.current = el;
  };
  const cerrar = () => { marcar(null); setTip(null); };

  useEffect(() => {
    if (!tip?.fijo) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [tip?.fijo]);
  useEffect(() => () => marcar(null), []);

  const textoDe = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
    const texto = el ? explicar(el.dataset.tip ?? '') : null;
    return { el, texto };
  };

  return (
    <tbody
      className={className}
      onMouseOver={(e) => {
        if (tip?.fijo) return;
        const { el, texto } = textoDe(e);
        if (!el || !texto) { cerrar(); return; }
        marcar(el);
        setTip({ texto, fijo: false });
      }}
      onMouseLeave={() => { if (!tip?.fijo) cerrar(); }}
      onClick={(e) => {
        const { el, texto } = textoDe(e);
        if (!el || !texto) return;
        marcar(el);
        setTip({ texto, fijo: true });
      }}
    >
      {children}
      {tip && createPortal(
        <aside
          className={`fixed bottom-4 right-4 z-50 flex max-h-[75vh] w-[30rem] max-w-[calc(100vw-2rem)] flex-col rounded-md border border-slate-600 bg-slate-950 text-left text-xs font-normal normal-case leading-relaxed text-slate-200 shadow-xl ${tip.fijo ? '' : 'pointer-events-none'}`}
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-700 px-3 py-1.5 text-[11px] text-slate-400">
            <span>{tip.fijo ? 'Detalle fijo · Esc o ✕ para cerrar' : 'Detalle de la celda · clic para dejarlo fijo'}</span>
            {tip.fijo && (
              <button type="button" onClick={cerrar} className="rounded px-1.5 text-slate-300 hover:bg-slate-800" aria-label="Cerrar detalle">✕</button>
            )}
          </div>
          <div className="overflow-y-auto whitespace-pre-line p-3">{tip.texto}</div>
        </aside>,
        document.body,
      )}
    </tbody>
  );
}
