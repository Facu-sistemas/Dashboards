import { useMemo, useState } from 'react';
import type { EstadoItem, ItemCheck } from './sgc-types';
import { ESTADO_ITEM, avanceChecklist, nuevoId } from './sgc-calc';
import { Barra, ESTADO_CELDA, PctSem, Section, btnCls, inputCls, useSgcEditable } from './sgc-ui';

const ESTADOS: EstadoItem[] = ['terminado', 'en_proceso', 'pendiente', 'revisar', 'na'];

/** Lista de pasos con estado (ejercicio de recall, procedimientos del SGC). */
export default function SgcChecklist({
  titulo,
  subtitulo,
  items,
  onChange,
  grupoNuevo,
}: {
  titulo: string;
  subtitulo: string;
  items: ItemCheck[];
  onChange: (i: ItemCheck[]) => void;
  grupoNuevo: string;
}) {
  const [nuevo, setNuevo] = useState('');
  const [editando, setEditando] = useState(false);
  const editable = useSgcEditable();
  const pct = avanceChecklist(items);
  const grupos = useMemo(() => {
    const m = new Map<string, ItemCheck[]>();
    for (const i of items) m.set(i.grupo, [...(m.get(i.grupo) ?? []), i]);
    return [...m.entries()];
  }, [items]);

  const set = (id: string, patch: Partial<ItemCheck>) => onChange(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const agregar = () => {
    if (!nuevo.trim()) return;
    onChange([...items, { id: nuevoId('i'), nombre: nuevo.trim(), grupo: grupoNuevo, estado: null, nota: '' }]);
    setNuevo('');
  };
  const terminados = items.filter((i) => i.estado === 'terminado').length;
  const aplican = items.filter((i) => i.estado !== 'na').length;

  return (
    <Section
      title={titulo}
      subtitle={subtitulo}
      actions={
        <div className="flex items-center gap-3">
          <div className="w-40" title={`${terminados} de ${aplican} terminados (en proceso suma la mitad; no aplica no cuenta)`}>
            <div className="mb-1 flex justify-between text-xs text-slate-400">
              <span>Avance</span>
              <PctSem pct={pct} />
            </div>
            <Barra pct={pct} />
          </div>
          {editable && (
            <button onClick={() => setEditando((v) => !v)} className={`${btnCls} ${editando ? 'border-brand-500 text-brand-400' : ''}`}>
              {editando ? 'Listo' : 'Editar lista'}
            </button>
          )}
        </div>
      }
    >
      {grupos.map(([grupo, lista]) => (
        <div key={grupo || '-'} className="flex flex-col gap-1">
          {grupo && <p className="mt-1 text-xs font-medium uppercase tracking-wide text-slate-500">{grupo}</p>}
          {lista.map((i, n) => (
            <div key={i.id} className="flex flex-col gap-2 rounded-md px-2 py-1.5 hover:bg-slate-800/40 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="w-5 shrink-0 text-right text-xs text-slate-600">{n + 1}</span>
                {editando ? (
                  <input value={i.nombre} onChange={(e) => set(i.id, { nombre: e.target.value })} className={`${inputCls} py-1`} />
                ) : (
                  <span className={`text-sm ${i.estado === 'terminado' ? 'text-slate-400 line-through decoration-slate-600' : 'text-slate-200'}`}>{i.nombre}</span>
                )}
              </div>
              <fieldset disabled={!editable} className="contents">
              <input
                value={i.nota}
                onChange={(e) => set(i.id, { nota: e.target.value })}
                placeholder="Nota / responsable…"
                className={`${inputCls} py-1 sm:w-56`}
              />
              <div className="flex gap-1">
                {ESTADOS.map((e) => (
                  <button
                    key={e}
                    onClick={() => set(i.id, { estado: i.estado === e ? null : e })}
                    title={`${ESTADO_ITEM[e].label}${i.estado === e ? ' (tocá de nuevo para dejarlo sin cargar)' : ''}`}
                    className={`flex h-7 w-7 items-center justify-center rounded text-xs font-semibold transition ${
                      i.estado === e ? ESTADO_CELDA[e].cls : 'border border-slate-700 text-slate-600 hover:border-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {ESTADO_CELDA[e].icon}
                  </button>
                ))}
                {editando && (
                  <button
                    onClick={() => confirm(`¿Quitar "${i.nombre}"?`) && onChange(items.filter((x) => x.id !== i.id))}
                    className="px-1 text-status-red"
                    title="Quitar"
                  >
                    ✕
                  </button>
                )}
              </div>
              </fieldset>
            </div>
          ))}
        </div>
      ))}
      {editando && (
        <div className="flex gap-2">
          <input value={nuevo} onChange={(e) => setNuevo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && agregar()} placeholder="Nuevo ítem…" className={`${inputCls} max-w-md`} />
          <button onClick={agregar} className={btnCls}>+ Agregar</button>
        </div>
      )}
    </Section>
  );
}
