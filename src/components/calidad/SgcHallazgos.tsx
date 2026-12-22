import { useMemo, useState } from 'react';
import type { Eficacia, Esfuerzo, EstadoHallazgo, Hallazgo, SiNo, TipoHallazgo } from './sgc-types';
import { EFICACIA, ESFUERZO, ESTADO_HALLAZGO, TIPO_HALLAZGO, diasEntre, fmtFecha, hoyIso, nuevoId, prioridadHallazgo } from './sgc-calc';
import { abiertasPorDueno, duenoDe, DUENOS_SGC, OBJETIVO_NC_ABIERTAS, type DuenoSgc } from './sgc-duenos';
import { Campo, Chip, Dot, Modal, Section, btnCls, btnPrimCls, inputCls, useSgcEditable } from './sgc-ui';

const VACIO: Omit<Hallazgo, 'id'> = {
  numero: '',
  fecha: null,
  origen: 'Auditoría SGC',
  requisito: '',
  tipo: 'nc',
  descripcion: '',
  responsable: '',
  impacto: '',
  esfuerzo: null,
  estado: 'sin_tratamiento',
  rep: '',
};

export default function SgcHallazgos({
  hallazgos,
  onChange,
  filtroInicial,
  duenoInicial = null,
}: {
  hallazgos: Hallazgo[];
  onChange: (h: Hallazgo[]) => void;
  filtroInicial: EstadoHallazgo | 'abiertos' | 'todos';
  duenoInicial?: string | null;
}) {
  const [estado, setEstado] = useState<EstadoHallazgo | 'abiertos' | 'todos'>(filtroInicial);
  const [tipo, setTipo] = useState<TipoHallazgo | 'todos'>('todos');
  const [resp, setResp] = useState('todos');
  const [dueno, setDueno] = useState<DuenoSgc | 'sin-dueno' | 'todos'>(() => (DUENOS_SGC.some((d) => d.id === duenoInicial) ? (duenoInicial as DuenoSgc) : 'todos'));
  const [origen, setOrigen] = useState('todos');
  const [buscar, setBuscar] = useState('');
  const editable = useSgcEditable();
  const origenes = useMemo(() => [...new Set(hallazgos.map((h) => h.origen).filter(Boolean))].sort(), [hallazgos]);
  const [edit, setEdit] = useState<Hallazgo | null>(null);
  const hoy = hoyIso();

  const responsables = useMemo(() => [...new Set(hallazgos.map((h) => h.responsable).filter(Boolean))].sort(), [hallazgos]);

  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return hallazgos
      .filter(
        (h) =>
          (estado === 'todos' || (estado === 'abiertos' ? h.estado !== 'finalizado' : h.estado === estado)) &&
          (tipo === 'todos' || h.tipo === tipo) &&
          (resp === 'todos' || h.responsable === resp) &&
          (dueno === 'todos' || (duenoDe(h.responsable) ?? 'sin-dueno') === dueno) &&
          (origen === 'todos' || h.origen === origen) &&
          (!q || `${h.numero} ${h.requisito} ${h.descripcion} ${h.responsable} ${h.accionInmediata ?? ''} ${h.accionCorrectiva ?? ''}`.toLowerCase().includes(q))
      )
      // Urgencia primero; a igual urgencia, lo más reciente arriba.
      .sort((a, b) => prioridadHallazgo(a) - prioridadHallazgo(b) || (b.fecha ?? '').localeCompare(a.fecha ?? ''));
  }, [hallazgos, estado, tipo, resp, dueno, origen, buscar]);

  // Tablero por dueño: cuántos hallazgos abiertos tiene cada uno (lo finalizado ya no cuenta). El objetivo de todos es cero.
  const porDueno = useMemo(() => abiertasPorDueno(hallazgos), [hallazgos]);

  // Tablero por responsable (el original de Laura, sigue conviviendo con el de dueños): cuántos abiertos tiene cada uno.
  const porResp = useMemo(() => {
    const m = new Map<string, { sin: number; proc: number; fin: number }>();
    for (const h of hallazgos) {
      const k = h.responsable || 'Sin asignar';
      const v = m.get(k) ?? { sin: 0, proc: 0, fin: 0 };
      if (h.estado === 'sin_tratamiento') v.sin++;
      else if (h.estado === 'en_proceso') v.proc++;
      else v.fin++;
      m.set(k, v);
    }
    return [...m.entries()].sort((a, b) => b[1].sin * 10 + b[1].proc - (a[1].sin * 10 + a[1].proc));
  }, [hallazgos]);

  const guardar = (h: Hallazgo) => {
    onChange(hallazgos.some((x) => x.id === h.id) ? hallazgos.map((x) => (x.id === h.id ? h : x)) : [...hallazgos, h]);
    setEdit(null);
  };

  const cambiarEstado = (id: string, e: EstadoHallazgo) => onChange(hallazgos.map((h) => (h.id === id ? { ...h, estado: e } : h)));

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Hallazgos abiertos por dueño"
        subtitle={`Objetivo de cada dueño: ${OBJETIVO_NC_ABIERTAS} no conformidades abiertas. Cuando un hallazgo se finaliza deja de contar. Tocá un dueño para filtrar la lista.`}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[...DUENOS_SGC, ...(porDueno['sin-dueno'].abiertas ? [{ id: 'sin-dueno' as const, nombre: 'Sin dueño asignado', detalle: 'Responsables que no pertenecen a ningún dueño' }] : [])].map((d) => {
            const v = porDueno[d.id];
            const sem = v.abiertas === 0 ? 'bg-status-green' : v.sin > 0 ? 'bg-status-red' : 'bg-status-yellow';
            const activo = dueno === d.id;
            return (
              <button
                key={d.id}
                onClick={() => setDueno(activo ? 'todos' : d.id)}
                title={`${d.nombre}: ${v.sin} sin tratamiento y ${v.proc} en proceso. ${d.detalle}.`}
                className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-left transition ${activo ? 'border-brand-500 bg-slate-800' : 'border-slate-800 hover:border-slate-600'}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-100">{d.nombre}</span>
                  <span className={`h-2.5 w-2.5 rounded-full ${sem}`} />
                </span>
                <span className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold text-slate-50">{v.abiertas}</span>
                  <span className="text-xs text-slate-400">abiertas · objetivo {OBJETIVO_NC_ABIERTAS}</span>
                </span>
                {v.abiertas === 0 ? (
                  <span className="text-xs text-status-green">Sin hallazgos abiertos</span>
                ) : (
                  <span className="flex flex-col gap-0.5 text-xs text-slate-400">
                    <span>
                      <span className="text-status-red">{v.sin} sin tratamiento</span> · <span className="text-status-yellow">{v.proc} en proceso</span>
                    </span>
                    {v.porResponsable.map(([r, n]) => (
                      <span key={r} className="flex justify-between gap-2">
                        <span className="truncate">{r}</span>
                        <span className="text-slate-200">{n}</span>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="¿Quién tiene hallazgos abiertos?" subtitle="Detalle por responsable, dentro de cada dueño. Tocá un responsable para filtrar la lista. Rojo = sin tratamiento, amarillo = en proceso, verde = cerrado.">
        <div className="flex flex-wrap gap-2">
          {porResp.map(([r, v]) => {
            const total = v.sin + v.proc + v.fin;
            return (
              <button
                key={r}
                onClick={() => setResp(resp === r ? 'todos' : r)}
                title={`${r}: ${v.sin} sin tratamiento, ${v.proc} en proceso, ${v.fin} finalizados`}
                className={`flex min-w-[9rem] flex-col gap-1.5 rounded-md border px-3 py-2 text-left transition ${resp === r ? 'border-brand-500 bg-slate-800' : 'border-slate-800 hover:border-slate-600'}`}
              >
                <span className="flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span className="truncate">{r}</span>
                  <span className="font-semibold text-slate-100">{v.sin + v.proc}</span>
                </span>
                <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <span className="bg-status-red" style={{ width: `${(v.sin / total) * 100}%` }} />
                  <span className="bg-status-yellow" style={{ width: `${(v.proc / total) * 100}%` }} />
                  <span className="bg-status-green" style={{ width: `${(v.fin / total) * 100}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section
        title={`No conformidades, observaciones y oportunidades de mejora (${filas.length})`}
        subtitle="Ordenadas por urgencia: primero las no conformidades sin tratamiento. Tocá una fila para ver el detalle o editarla."
        actions={
          editable && (
            <button onClick={() => setEdit({ id: nuevoId('h'), ...VACIO, fecha: hoy })} className={btnPrimCls}>
              + Nueva no conformidad
            </button>
          )
        }
      >
        <div className="flex flex-wrap gap-2">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar…" className={`${inputCls} w-48`} />
          <select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} className={`${inputCls} w-auto`}>
            <option value="abiertos">Abiertos</option>
            <option value="sin_tratamiento">Sin tratamiento</option>
            <option value="en_proceso">En proceso</option>
            <option value="finalizado">Finalizados</option>
            <option value="todos">Todos</option>
          </select>
          <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} className={`${inputCls} w-auto`}>
            <option value="todos">Todos los tipos</option>
            {(Object.keys(TIPO_HALLAZGO) as TipoHallazgo[]).map((t) => (
              <option key={t} value={t}>{TIPO_HALLAZGO[t].label}</option>
            ))}
          </select>
          <select value={resp} onChange={(e) => setResp(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="todos">Todos los responsables</option>
            {responsables.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <select value={origen} onChange={(e) => setOrigen(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="todos">Todos los orígenes</option>
            {origenes.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </div>

        {filas.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No hay hallazgos con estos filtros.</p>
        ) : (
          <div className="flex flex-col divide-y divide-slate-800">
            {filas.map((h) => {
              const e = ESTADO_HALLAZGO[h.estado];
              const dias = h.fecha && h.estado !== 'finalizado' ? diasEntre(h.fecha, hoy) : null;
              return (
                <div key={h.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:gap-4">
                  <button onClick={() => setEdit(h)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                    <Dot sem={e.sem} className="mt-1.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-200" title={TIPO_HALLAZGO[h.tipo].label}>
                          {TIPO_HALLAZGO[h.tipo].corto}
                        </span>
                        {h.numero && <span className="text-slate-500">N° {h.numero}</span>}
                        {h.requisito && <span className="text-slate-400" title="Requisito de la norma">{h.requisito}</span>}
                        <span className="text-slate-500">· {h.responsable || 'Sin responsable'}</span>
                        {h.esfuerzo && (
                          <span className="text-brand-400" title={ESFUERZO[h.esfuerzo].hint}>· {ESFUERZO[h.esfuerzo].label}</span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-slate-200">{h.descripcion}</p>
                      {(h.eficacia || h.acEstado || h.costoNoCalidad === 'si' || h.codigoAccion) && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {h.eficacia && <Chip sem={EFICACIA[h.eficacia].sem} title={EFICACIA[h.eficacia].hint}>{EFICACIA[h.eficacia].label}</Chip>}
                          {h.acEstado && (
                            <Chip sem={h.acEstado === 'cerrada' ? 'verde' : 'amarillo'} title="Acción correctiva abierta o cerrada">
                              AC {h.acEstado}{h.codigoAccion && h.codigoAccion !== 'n/a' ? ` · ${h.codigoAccion}` : ''}
                            </Chip>
                          )}
                          {h.costoNoCalidad === 'si' && <Chip sem="rojo" title="El desvío tiene un costo de no calidad">Costo de no calidad</Chip>}
                          {h.inversion === 'si' && <Chip sem="gris" title={h.inversionDetalle || 'Necesita inversión'}>Necesita inversión</Chip>}
                        </div>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        {h.origen}
                        {h.fecha && ` · ${fmtFecha(h.fecha)}`}
                        {dias !== null && dias > 0 && (
                          <span className={dias > 90 ? 'text-status-red' : ''} title="Días desde la auditoría sin cerrar">
                            {' '}· abierto hace {dias} días
                          </span>
                        )}
                      </p>
                    </div>
                  </button>
                  <select
                    value={h.estado}
                    disabled={!editable}
                    onChange={(ev) => cambiarEstado(h.id, ev.target.value as EstadoHallazgo)}
                    className={`${inputCls} shrink-0 disabled:opacity-70 md:w-44`}
                    title={editable ? 'Cambiar el grado de cumplimiento' : 'Grado de cumplimiento (solo lectura)'}
                  >
                    {(Object.keys(ESTADO_HALLAZGO) as EstadoHallazgo[]).map((k) => (
                      <option key={k} value={k}>{ESTADO_HALLAZGO[k].label}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {edit && (
        <EditorHallazgo
          inicial={edit}
          nuevo={!hallazgos.some((x) => x.id === edit.id)}
          onGuardar={guardar}
          onBorrar={() => {
            onChange(hallazgos.filter((x) => x.id !== edit.id));
            setEdit(null);
          }}
          onCerrar={() => setEdit(null)}
        />
      )}
    </div>
  );
}

function SelSiNo({ v, on }: { v: SiNo | undefined; on: (v: SiNo) => void }) {
  return (
    <select value={v ?? ''} onChange={(e) => on(e.target.value as SiNo)} className={inputCls}>
      <option value="">—</option>
      <option value="si">Sí</option>
      <option value="no">No</option>
    </select>
  );
}

function EditorHallazgo({
  inicial,
  nuevo,
  onGuardar,
  onBorrar,
  onCerrar,
}: {
  inicial: Hallazgo;
  nuevo: boolean;
  onGuardar: (h: Hallazgo) => void;
  onBorrar: () => void;
  onCerrar: () => void;
}) {
  const [h, setH] = useState(inicial);
  const editable = useSgcEditable();
  const set = <K extends keyof Hallazgo>(k: K, v: Hallazgo[K]) => setH((x) => ({ ...x, [k]: v }));
  return (
    <Modal
      title={nuevo ? 'Nuevo hallazgo' : `Hallazgo ${h.numero ? `N° ${h.numero}` : ''}`}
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
            <button onClick={() => confirm('¿Borrar este hallazgo?') && onBorrar()} className="text-sm text-status-red hover:underline">
              Borrar
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button onClick={onCerrar} className={btnCls}>Cancelar</button>
            <button onClick={() => onGuardar(h)} disabled={!h.descripcion.trim()} className={`${btnPrimCls} disabled:opacity-40`}>
              Guardar
            </button>
          </div>
        </>
        )
      }
    >
      <fieldset disabled={!editable} className="contents">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo label="Tipo">
          <select value={h.tipo} onChange={(e) => set('tipo', e.target.value as TipoHallazgo)} className={inputCls}>
            {(Object.keys(TIPO_HALLAZGO) as TipoHallazgo[]).map((t) => (
              <option key={t} value={t}>{TIPO_HALLAZGO[t].label}</option>
            ))}
          </select>
        </Campo>
        <Campo label="Grado de cumplimiento">
          <select value={h.estado} onChange={(e) => set('estado', e.target.value as EstadoHallazgo)} className={inputCls}>
            {(Object.keys(ESTADO_HALLAZGO) as EstadoHallazgo[]).map((k) => (
              <option key={k} value={k}>{ESTADO_HALLAZGO[k].label}</option>
            ))}
          </select>
        </Campo>
        <Campo label="Número asignado">
          <input value={h.numero} onChange={(e) => set('numero', e.target.value)} className={inputCls} placeholder="Ej. 01-C" />
        </Campo>
        <Campo label="Fecha de control">
          <input type="date" value={h.fecha ?? ''} onChange={(e) => set('fecha', e.target.value || null)} className={inputCls} />
        </Campo>
        <Campo label="Origen">
          <input value={h.origen} onChange={(e) => set('origen', e.target.value)} className={inputCls} list="sgc-origenes" />
          <datalist id="sgc-origenes">
            <option value="Auditoría SGC" />
            <option value="Auditoría de celdas" />
            <option value="Auditoría externa" />
          </datalist>
        </Campo>
        <Campo label="Requisito de la norma">
          <input value={h.requisito} onChange={(e) => set('requisito', e.target.value)} className={inputCls} placeholder="Ej. 8.7.1" />
        </Campo>
        <Campo label="Responsable">
          <input value={h.responsable} onChange={(e) => set('responsable', e.target.value)} className={inputCls} placeholder="Área o persona" />
        </Campo>
        <Campo label="Prioridad (impacto / esfuerzo)" hint="Criterio de la hoja Status auditorías">
          <select value={h.esfuerzo ?? ''} onChange={(e) => set('esfuerzo', (e.target.value || null) as Esfuerzo | null)} className={inputCls}>
            <option value="">Sin definir</option>
            {(Object.keys(ESFUERZO) as Esfuerzo[]).map((k) => (
              <option key={k} value={k}>{ESFUERZO[k].label} — {ESFUERZO[k].hint}</option>
            ))}
          </select>
        </Campo>
        <Campo label="Descripción y evidencia" className="sm:col-span-2">
          <textarea value={h.descripcion} onChange={(e) => set('descripcion', e.target.value)} rows={6} className={inputCls} />
        </Campo>
        <Campo label="Impacto (objetivos / procesos afectados)">
          <input value={h.impacto} onChange={(e) => set('impacto', e.target.value)} className={inputCls} placeholder="Ej. P5/C1" />
        </Campo>
        <Campo label="¿Necesita REP / A3? N°">
          <input value={h.rep} onChange={(e) => set('rep', e.target.value)} className={inputCls} />
        </Campo>
      </div>

      <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-slate-500">Tratamiento</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo label="¿Costo de no calidad?">
          <SelSiNo v={h.costoNoCalidad} on={(v) => set('costoNoCalidad', v)} />
        </Campo>
        <Campo label="¿Análisis de causa?" hint="5 porqué, espina de pescado">
          <SelSiNo v={h.analisisCausa} on={(v) => set('analisisCausa', v)} />
        </Campo>
        <Campo label="¿Necesita inversión?">
          <SelSiNo v={h.inversion} on={(v) => set('inversion', v)} />
        </Campo>
        <Campo label="Acción inmediata (contención)" className="sm:col-span-3">
          <textarea value={h.accionInmediata ?? ''} onChange={(e) => set('accionInmediata', e.target.value)} rows={2} className={inputCls} />
        </Campo>
        <Campo label="Acción correctiva (eliminar efecto y causa)" className="sm:col-span-3">
          <textarea value={h.accionCorrectiva ?? ''} onChange={(e) => set('accionCorrectiva', e.target.value)} rows={2} className={inputCls} />
        </Campo>
        <Campo label="Código de acción correctiva">
          <input value={h.codigoAccion ?? ''} onChange={(e) => set('codigoAccion', e.target.value)} className={inputCls} />
        </Campo>
        <Campo label="Acción correctiva">
          <select value={h.acEstado ?? ''} onChange={(e) => set('acEstado', e.target.value as Hallazgo['acEstado'])} className={inputCls}>
            <option value="">—</option>
            <option value="abierta">Abierta</option>
            <option value="cerrada">Cerrada</option>
          </select>
        </Campo>
        <Campo label="Eficacia de las acciones">
          <select value={h.eficacia ?? ''} onChange={(e) => set('eficacia', e.target.value as Eficacia)} className={inputCls}>
            <option value="">Sin evaluar</option>
            <option value="satisfactoria">Satisfactoria</option>
            <option value="en_proceso">En proceso</option>
            <option value="no_satisfactoria">No satisfactoria</option>
          </select>
        </Campo>
        <Campo label="Acción preventiva" className="sm:col-span-3">
          <textarea value={h.accionPreventiva ?? ''} onChange={(e) => set('accionPreventiva', e.target.value)} rows={2} className={inputCls} />
        </Campo>
        <Campo label="Tipo de inversión / observaciones" className="sm:col-span-3">
          <textarea value={h.inversionDetalle ?? ''} onChange={(e) => set('inversionDetalle', e.target.value)} rows={2} className={inputCls} />
        </Campo>
      </div>
      <div className="mt-3">
        <Chip sem={ESTADO_HALLAZGO[h.estado].sem}>{ESTADO_HALLAZGO[h.estado].label}</Chip>
      </div>
      </fieldset>
    </Modal>
  );
}
