import { useMemo, useState } from 'react';
import type { Accion, EstadoAccion } from './sgc-types';
import { fmtFecha, hoyIso, nuevoId, situacionAccion, type SituacionAccion } from './sgc-calc';
import { Campo, Chip, Modal, Section, btnCls, btnPrimCls, inputCls, useSgcEditable } from './sgc-ui';

const ESTADOS: { v: EstadoAccion; label: string }[] = [
  { v: 'pendiente', label: 'Pendiente' },
  { v: 'en_proceso', label: 'En proceso' },
  { v: 'finalizado', label: 'Finalizado' },
];

type Filtro = 'abiertas' | SituacionAccion | 'todas';
const FILTROS: { v: Filtro; label: string; hint: string }[] = [
  { v: 'abiertas', label: 'Abiertas', hint: 'Todo lo que no está finalizado, salvo las antiguas' },
  { v: 'vencida', label: 'Vencidas', hint: 'Pasó la fecha comprometida y no se finalizó' },
  { v: 'por_vencer', label: 'Vencen esta semana', hint: 'Fecha comprometida dentro de los próximos 7 días' },
  { v: 'sin_fecha', label: 'Sin fecha', hint: 'Sin fecha comprometida o recurrentes' },
  { v: 'antigua', label: 'Antiguas', hint: 'No finalizadas con fecha comprometida antes de 2026 (minutas heredadas de la planilla). No cuentan como abiertas ni vencidas.' },
  { v: 'finalizada', label: 'Finalizadas', hint: '' },
  { v: 'todas', label: 'Todas', hint: '' },
];

export default function SgcAcciones({ acciones, onChange, filtroInicial }: { acciones: Accion[]; onChange: (a: Accion[]) => void; filtroInicial: Filtro }) {
  const [filtro, setFiltro] = useState<Filtro>(filtroInicial);
  const [buscar, setBuscar] = useState('');
  const [edit, setEdit] = useState<Accion | null>(null);
  const hoy = hoyIso();

  const conSit = useMemo(() => acciones.map((a) => ({ a, s: situacionAccion(a, hoy) })), [acciones, hoy]);
  const cuenta = useMemo(() => {
    const c: Record<string, number> = { abiertas: 0, todas: acciones.length };
    for (const { a, s } of conSit) {
      c[s.sit] = (c[s.sit] ?? 0) + 1;
      if (a.estado !== 'finalizado' && s.sit !== 'antigua') c.abiertas!++;
    }
    return c;
  }, [conSit, acciones.length]);

  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const orden: Record<SituacionAccion, number> = { vencida: 0, por_vencer: 1, en_curso: 2, sin_fecha: 3, antigua: 4, finalizada: 5 };
    return conSit
      .filter(
        ({ a, s }) =>
          (filtro === 'todas' || (filtro === 'abiertas' ? a.estado !== 'finalizado' && s.sit !== 'antigua' : s.sit === filtro)) &&
          (!q || `${a.actividad} ${a.accion} ${a.responsable} ${a.indicador}`.toLowerCase().includes(q))
      )
      .sort((x, y) => orden[x.s.sit] - orden[y.s.sit] || (x.a.fechaCompromiso ?? '9').localeCompare(y.a.fechaCompromiso ?? '9'));
  }, [conSit, filtro, buscar]);

  const guardar = (a: Accion) => {
    onChange(acciones.some((x) => x.id === a.id) ? acciones.map((x) => (x.id === a.id ? a : x)) : [a, ...acciones]);
    setEdit(null);
  };

  const editable = useSgcEditable();
  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Plan de acción (minutas de trabajo)"
        subtitle="Objetivo: asegurar la calidad de los procesos productivos y productos. Se mide por cumplimiento de las actividades. Rojo = vencida, amarillo = en proceso o vence esta semana."
        actions={
          editable && (
            <button
              onClick={() => setEdit({ id: nuevoId('a'), fechaReunion: hoy, actividad: '', accion: '', indicador: '', responsable: '', fechaCompromiso: null, frecuencia: '', estado: 'pendiente' })}
              className={btnPrimCls}
            >
              + Nueva acción
            </button>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {FILTROS.map((f) => (
            <button
              key={f.v}
              title={f.hint}
              onClick={() => setFiltro(f.v)}
              className={`rounded-full px-3 py-1 text-xs transition ${filtro === f.v ? 'bg-brand-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              {f.label} <span className="opacity-70">{cuenta[f.v] ?? 0}</span>
            </button>
          ))}
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar actividad o responsable…" className={`${inputCls} ml-auto w-60`} />
        </div>

        {filas.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No hay acciones con este filtro.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="pb-2 pr-3 font-medium">Situación</th>
                  <th className="pb-2 pr-3 font-medium">Actividad</th>
                  <th className="pb-2 pr-3 font-medium">Quién</th>
                  <th className="pb-2 pr-3 font-medium" title="Fecha comprometida de realización">Compromiso</th>
                  <th className="pb-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filas.map(({ a, s }) => (
                  <tr key={a.id} className="align-top hover:bg-slate-800/30">
                    <td className="py-2 pr-3">
                      <Chip sem={s.sem}>{s.texto}</Chip>
                    </td>
                    <td className="max-w-xl py-2 pr-3">
                      <button onClick={() => setEdit(a)} className="text-left">
                        <p className="text-slate-200 hover:text-white">{a.actividad}</p>
                        {(a.accion || a.indicador) && (
                          <p className="mt-0.5 text-xs text-slate-500">
                            {a.accion}
                            {a.accion && a.indicador && ' · '}
                            {a.indicador && <span title="Indicador e impacto">{a.indicador}</span>}
                          </p>
                        )}
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-xs text-slate-300">{a.responsable || '—'}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-xs text-slate-300" title={a.fechaReunion ? `Reunión del ${fmtFecha(a.fechaReunion)}` : undefined}>
                      {a.fechaCompromiso ? fmtFecha(a.fechaCompromiso) : a.frecuencia || '—'}
                    </td>
                    <td className="py-2">
                      <select
                        value={a.estado}
                        disabled={!editable}
                        onChange={(e) => onChange(acciones.map((x) => (x.id === a.id ? { ...x, estado: e.target.value as EstadoAccion } : x)))}
                        className={`${inputCls} py-1 disabled:opacity-70 md:w-32`}
                      >
                        {ESTADOS.map((e) => (
                          <option key={e.v} value={e.v}>{e.label}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {edit && (
        <EditorAccion
          inicial={edit}
          nuevo={!acciones.some((x) => x.id === edit.id)}
          onGuardar={guardar}
          onBorrar={() => {
            onChange(acciones.filter((x) => x.id !== edit.id));
            setEdit(null);
          }}
          onCerrar={() => setEdit(null)}
        />
      )}
    </div>
  );
}

function EditorAccion({ inicial, nuevo, onGuardar, onBorrar, onCerrar }: { inicial: Accion; nuevo: boolean; onGuardar: (a: Accion) => void; onBorrar: () => void; onCerrar: () => void }) {
  const [a, setA] = useState(inicial);
  const editable = useSgcEditable();
  const set = <K extends keyof Accion>(k: K, v: Accion[K]) => setA((x) => ({ ...x, [k]: v }));
  return (
    <Modal
      title={nuevo ? 'Nueva acción' : editable ? 'Editar acción' : 'Acción'}
      onClose={onCerrar}
      footer={
        !editable ? (
          <>
            <span className="text-xs text-slate-500">Solo lectura: lo editan Laura y el dev.</span>
            <button onClick={onCerrar} className={btnCls}>Cerrar</button>
          </>
        ) : (
        <>
          {!nuevo ? (
            <button onClick={() => confirm('¿Borrar esta acción?') && onBorrar()} className="text-sm text-status-red hover:underline">Borrar</button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button onClick={onCerrar} className={btnCls}>Cancelar</button>
            <button onClick={() => onGuardar(a)} disabled={!a.actividad.trim()} className={`${btnPrimCls} disabled:opacity-40`}>Guardar</button>
          </div>
        </>
        )
      }
    >
      <fieldset disabled={!editable} className="contents">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="Actividad" className="sm:col-span-2">
          <textarea value={a.actividad} onChange={(e) => set('actividad', e.target.value)} rows={2} className={inputCls} />
        </Campo>
        <Campo label="Mejoras / acciones" className="sm:col-span-2">
          <input value={a.accion} onChange={(e) => set('accion', e.target.value)} className={inputCls} />
        </Campo>
        <Campo label="Indicador e impacto">
          <input value={a.indicador} onChange={(e) => set('indicador', e.target.value)} className={inputCls} placeholder="Ej. P5-6, 5S, OEE" />
        </Campo>
        <Campo label="¿Quién?">
          <input value={a.responsable} onChange={(e) => set('responsable', e.target.value)} className={inputCls} />
        </Campo>
        <Campo label="Fecha de reunión">
          <input type="date" value={a.fechaReunion ?? ''} onChange={(e) => set('fechaReunion', e.target.value || null)} className={inputCls} />
        </Campo>
        <Campo label="Fecha comprometida" hint="Si pasa esta fecha sin finalizar, la acción se pone en rojo">
          <input type="date" value={a.fechaCompromiso ?? ''} onChange={(e) => set('fechaCompromiso', e.target.value || null)} className={inputCls} />
        </Campo>
        <Campo label="Si es recurrente (sin fecha fija)">
          <input value={a.frecuencia} onChange={(e) => set('frecuencia', e.target.value)} className={inputCls} placeholder="Ej. semanal, a fin de mes" />
        </Campo>
        <Campo label="Estado">
          <select value={a.estado} onChange={(e) => set('estado', e.target.value as EstadoAccion)} className={inputCls}>
            {ESTADOS.map((e) => (
              <option key={e.v} value={e.v}>{e.label}</option>
            ))}
          </select>
        </Campo>
      </div>
      </fieldset>
    </Modal>
  );
}
