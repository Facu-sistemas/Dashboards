import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * <tbody> con un solo tooltip para todas sus celdas. Cada celda con `data-tip="clave"` muestra el texto que devuelve `explicar(clave)`,
 * calculado recién al pasar el mouse (así una tabla de cientos de filas × 13 meses no arma miles de textos ni de componentes).
 */
export default function TbodyTip({ explicar, className, children }: { explicar: (clave: string) => string | null; className?: string; children: ReactNode }) {
  const [tip, setTip] = useState<{ x: number; y: number; texto: string } | null>(null);
  return (
    <tbody
      className={className}
      onMouseOver={(e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
        if (!el) { setTip(null); return; }
        const texto = explicar(el.dataset.tip ?? '');
        if (!texto) { setTip(null); return; }
        const r = el.getBoundingClientRect();
        const ancho = 400;
        const alto = Math.min(420, 40 + texto.length * 0.6);
        const x = Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8));
        const y = r.bottom + 6 + alto > window.innerHeight ? Math.max(8, r.top - alto - 6) : r.bottom + 6;
        setTip({ x, y, texto });
      }}
      onMouseLeave={() => setTip(null)}
    >
      {children}
      {tip && createPortal(
        <span
          className="pointer-events-none fixed z-50 w-[25rem] whitespace-pre-line rounded-md border border-slate-600 bg-slate-950 p-3 text-left text-xs font-normal normal-case leading-relaxed text-slate-200 shadow-xl"
          style={{ left: tip.x, top: tip.y }}
        >
          {tip.texto}
        </span>,
        document.body,
      )}
    </tbody>
  );
}
