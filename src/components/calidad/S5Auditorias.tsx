import { useMemo, useState } from 'react';
import { fmtFecha, hoyIso } from './sgc-calc';
import {
  AREAS_INTERIOR, calcAuditoria, ESCALA, es4S, fmtPct2 as fmtPct, itemsDe, NOMBRE_S, nuevoIdLocal, pesoItem, SECTORES_EXTERIOR, semaforo,
  type Auditoria, type NumS, type TipoAuditoria,
} from './s5-calc';
import { btnCls, btnPrimCls, Campo, Chip, inputCls, Modal, Section, useSgcEditable } from './sgc-ui';
import { PctSem } from './s5-ui';

const vacia = (tipo: TipoAuditoria): Auditoria => ({
  id: nuevoIdLocal(),
  tipo,
  area: (tipo === 'interior' ? AREAS_INTERIOR[0] : SECTORES_EXTERIOR[0]) ?? '',
  fecha: hoyIso(),
  auditor: '',
  responsable: '',
  puntajes: {},
  manual: null,
  observaciones: '',
});

export default function S5Auditorias({
  auditorias,
  onGuardar,
  onBorrar,
}: {
  auditorias: Auditoria[];
  onGuardar: (a: Auditoria) => Promise<boolean>;
  onBorrar: (id: string) => Promise<boolean>;
}) {
  const editable = useSgcEditable();
  const [filtroTipo, setFiltroTipo] = useState<'todas' | TipoAuditoria>('todas');
  const [filtroArea, setFiltroArea] = useState('');
  const [edit, setEdit] = useState<{ a: Auditoria; nueva: boolean } | null>(null);

  const areas = useMemo(() => [...new Set(auditorias.filter((a) => filtroTipo === 'todas' || a.tipo === filtroTipo).map((a) => a.area))].sort(), [auditorias, filtroTipo]);
  const lista = useMemo(
    () =>
      auditorias
        .filter((a) => (filtroTipo === 'todas' || a.tipo === filtroTipo) && (!filtroArea || a.area === filtroArea))
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.area.localeCompare(b.area)),
    [auditorias, filtroTipo, filtroArea]
  );

  return (
    <Section
      title="Auditorías cargadas"
      subtitle="Una auditoría por área (interior) o por sector (exterior). Al guardar, el seguimiento y los gráficos se actualizan solos."
      actions={
        editable && (
          <div className="flex gap-2">
            <button className={btnCls} onClick={() => setEdit({ a: vacia('interior'), nueva: true })}>＋ Interior</button>
            <button className={btnCls} onClick={() => setEdit({ a: vacia('exterior'), nueva: true })}>＋ Exterior</button>
          </div>
        )
      }
    >
      <div className="flex flex-wrap gap-2 text-sm">
        <select className={`${inputCls} !w-auto`} value={filtroTipo} onChange={(e) => { setFiltroTipo(e.target.value as typeof filtroTipo); setFiltroArea(''); }}>
          <option value="todas">Interiores y exteriores</option>
          <option value="interior">Solo interiores</option>
          <option value="exterior">Solo exteriores</option>
        </select>
        <select className={`${inputCls} !w-auto`} value={filtroArea} onChange={(e) => setFiltroArea(e.target.value)}>
          <option value="">Todas las áreas</option>
          {areas.map((a) => <option key={a}>{a}</option>)}
        </select>
        <span className="self-center text-xs text-slate-500">{lista.length} auditorías</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-medium">Fecha</th>
              <th className="pr-3 font-medium" title="Interior = área de planta · Exterior = sector del predio">Tipo</th>
              <th className="pr-3 font-medium">Área / sector</th>
              <th className="pr-3 font-medium">Auditor</th>
              <th className="px-2 text-right font-medium" title="Puntos obtenidos ÷ (5 × ítems evaluados)">%</th>
              {([1, 2, 3, 4] as NumS[]).map((s) => <th key={s} className="px-2 text-right font-medium" title={s === 4 ? `${NOMBRE_S[4].hint}. Las demás áreas no se evalúan en 4S (—) y su % no cambia.` : NOMBRE_S[s].hint}>{NOMBRE_S[s].corto}</th>)}
              <th className="px-2 text-right font-medium" title="Ítems con puntaje sobre el total de la planilla">Ítems</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((a) => {
              const r = calcAuditoria(a);
              return (
                <tr key={a.id} onClick={() => setEdit({ a, nueva: false })} className="cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40">
                  <td className="py-2 pr-3 tabular-nums text-slate-300">{fmtFecha(a.fecha)}</td>
                  <td className="pr-3 text-xs text-slate-400">{a.tipo === 'interior' ? 'Interior' : 'Exterior'}</td>
                  <td className="pr-3 text-slate-200">{a.area}</td>
                  <td className="pr-3 text-slate-400">{a.auditor || '—'}</td>
                  <td className="px-2 text-right"><PctSem pct={r.pct} />{r.reprobada && <span className="ml-1 rounded bg-status-red/80 px-1 text-[10px] font-semibold text-white" title="Los dos criterios críticos de Selección (máquinas y equipos; objetos y basura en pisos y pasillos) puntuaron 1: puede provocar accidentes">Reprobada</span>}</td>
                  {([1, 2, 3, 4] as NumS[]).map((s) => <td key={s} className="px-2 text-right text-slate-400">{fmtPct(r.porS[s])}</td>)}
                  <td className="px-2 text-right text-xs text-slate-500">{r.detalle ? `${r.evaluados}/${r.total}` : 'solo %'}</td>
                </tr>
              );
            })}
            {!lista.length && <tr><td colSpan={9} className="py-6 text-center text-slate-500">No hay auditorías con ese filtro.</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && (
        <FormAuditoria
          inicial={edit.a}
          conocidas={auditorias.map((x) => ({ tipo: x.tipo, area: x.area }))}
          nueva={edit.nueva}
          onClose={() => setEdit(null)}
          onGuardar={async (a) => { if (await onGuardar(a)) setEdit(null); }}
          onBorrar={async () => { if (confirm('¿Borrar esta auditoría?') && (await onBorrar(edit.a.id))) setEdit(null); }}
        />
      )}
    </Section>
  );
}

function FormAuditoria({ inicial, conocidas, nueva, onClose, onGuardar, onBorrar }: { inicial: Auditoria; conocidas: { tipo: TipoAuditoria; area: string }[]; nueva: boolean; onClose: () => void; onGuardar: (a: Auditoria) => Promise<void>; onBorrar: () => void }) {
  const editable = useSgcEditable();
  const [a, setA] = useState(inicial);
  const [soloPct, setSoloPct] = useState(inicial.manual !== null && !Object.keys(inicial.puntajes).length);
  const [guardando, setGuardando] = useState(false);
  const [areaNueva, setAreaNueva] = useState(false);
  const opcionesArea = [...new Set([...(a.tipo === 'interior' ? AREAS_INTERIOR : SECTORES_EXTERIOR), ...conocidas.filter((c) => c.tipo === a.tipo).map((c) => c.area), inicial.area])].sort((x, y) => x.localeCompare(y, 'es'));
  const items = itemsDe(a.tipo, a.area);
  const con4S = es4S(a.tipo, a.area);
  const r = calcAuditoria(soloPct ? { ...a, puntajes: {} } : { ...a, manual: null });
  const setPunt = (id: string, v: number | 'na') => setA((x) => ({ ...x, puntajes: { ...x.puntajes, [id]: x.puntajes[id] === v ? undefined! : v } }));
  const listo = (soloPct ? a.manual !== null : r.evaluados > 0) && a.area.trim() !== '';

  const guardar = async () => {
    setGuardando(true);
    // Solo se guardan los ítems que corresponden al área (si se cambió de un área 4S a otra, los de 4S se descartan).
    const validos = new Set(items.map((i) => i.id));
    const limpio: Auditoria = soloPct ? { ...a, puntajes: {} } : { ...a, manual: null, puntajes: Object.fromEntries(Object.entries(a.puntajes).filter(([k, v]) => v !== undefined && validos.has(k))) };
    await onGuardar(limpio);
    setGuardando(false);
  };

  return (
    <Modal
      title={`${nueva ? 'Nueva auditoría' : 'Auditoría'} · ${a.tipo === 'interior' ? 'interior' : 'exterior'}`}
      onClose={onClose}
      footer={
        <>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-400">Resultado:</span>
            <Chip sem={semaforo(r.pct)}>{fmtPct(r.pct)}</Chip>
            {!soloPct && r.reprobada && <Chip sem="rojo" title="Los dos criterios críticos de Selección (máquinas y equipos; objetos y basura en pisos y pasillos) puntuaron 1: puede provocar accidentes">Reprobada</Chip>}
            {!soloPct && <span className="text-xs text-slate-500">{r.evaluados}/{r.total} ítems · 1S {fmtPct(r.porS[1])} · 2S {fmtPct(r.porS[2])} · 3S {fmtPct(r.porS[3])}{con4S && <> · 4S {fmtPct(r.porS[4])}</>}</span>}
          </div>
          {editable && (
            <div className="flex gap-2">
              {!nueva && <button className={`${btnCls} !border-status-red/50 text-status-red`} onClick={onBorrar}>Borrar</button>}
              <button className={btnPrimCls} disabled={!listo || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          )}
        </>
      }
    >
      <fieldset disabled={!editable} className="contents">
        <div className="grid grid-cols-2 gap-3">
          <Campo label={a.tipo === 'interior' ? 'Área de planta' : 'Sector del predio'}>
            {areaNueva ? (
              <div className="flex gap-1">
                <input autoFocus className={inputCls} value={a.area} onChange={(e) => setA({ ...a, area: e.target.value })} placeholder={a.tipo === 'interior' ? 'Nombre del área nueva' : 'Nombre del sector nuevo'} />
                <button type="button" className={btnCls} title="Volver a la lista" onClick={() => { setAreaNueva(false); setA({ ...a, area: opcionesArea[0] ?? '' }); }}>↩</button>
              </div>
            ) : (
              <select className={inputCls} value={a.area} onChange={(e) => { if (e.target.value === '__nueva') { setAreaNueva(true); setA({ ...a, area: '' }); } else setA({ ...a, area: e.target.value }); }}>
                {opcionesArea.map((x) => <option key={x}>{x}</option>)}
                <option value="__nueva">＋ Otra / nueva…</option>
              </select>
            )}
          </Campo>
          <Campo label="Fecha de la auditoría" hint="Define a qué mes pertenece: por área y mes vale la última auditoría">
            <input type="date" className={inputCls} value={a.fecha} onChange={(e) => setA({ ...a, fecha: e.target.value })} />
          </Campo>
          <Campo label="Auditor"><input className={inputCls} value={a.auditor} onChange={(e) => setA({ ...a, auditor: e.target.value })} placeholder="Quién evaluó" /></Campo>
          <Campo label="Responsable 5S del sector"><input className={inputCls} value={a.responsable} onChange={(e) => setA({ ...a, responsable: e.target.value })} /></Campo>
        </div>

        <label className="mt-4 flex items-center gap-2 text-xs text-slate-400" title="Para cargar un resultado viejo del que solo se conoce el porcentaje">
          <input type="checkbox" checked={soloPct} onChange={(e) => setSoloPct(e.target.checked)} />
          Cargar solo el porcentaje (sin puntuar ítem por ítem)
        </label>

        {soloPct ? (
          <Campo label="% de cumplimiento" className="mt-3 max-w-40">
            <input type="number" min={0} max={100} step={0.01} className={inputCls} value={a.manual ?? ''} onChange={(e) => setA({ ...a, manual: e.target.value === '' ? null : Number(e.target.value) })} />
          </Campo>
        ) : (
          <div className="mt-3 flex flex-col gap-1">
            <p className="text-xs text-slate-500">Puntuá de 1 (muy mal) a 5 (excelente). "N/A" saca el ítem del cálculo. Lo que dejes sin marcar no cuenta.</p>
            {con4S && <p className="rounded border border-brand-500/40 bg-brand-500/10 px-2 py-1 text-xs text-slate-300">Esta área es de la <b>Línea 4S</b>: además de 1S, 2S y 3S se evalúa la 4S (Estandarización) y entra en su %.</p>}
            {items.map((i, idx) => (
              <div key={i.id}>
                {(idx === 0 || items[idx - 1]?.s !== i.s || items[idx - 1]?.grupo !== i.grupo) && (
                  <h4 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-brand-400" title={NOMBRE_S[i.s].hint}>
                    {NOMBRE_S[i.s].corto} · {NOMBRE_S[i.s].nombre}{a.tipo === 'interior' ? ` · ${i.grupo}` : ''}
                  </h4>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/60 py-1.5">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="text-sm text-slate-200">{i.texto}{pesoItem(i) > 1 && <span className="ml-1.5 rounded border border-brand-500/50 px-1 text-[10px] font-semibold text-brand-400" title="Este criterio pondera doble en el resultado">×{pesoItem(i)}</span>}</p>
                    {i.escala && typeof a.puntajes[i.id] === 'number' && (
                      <p className="mt-0.5 text-xs text-slate-500">{a.puntajes[i.id]} · {i.escala[(a.puntajes[i.id] as number) - 1]}</p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    {ESCALA.map((e) => {
                      const on = a.puntajes[i.id] === e.v;
                      return (
                        <button key={e.v} type="button" title={i.escala ? `${e.hint}: ${i.escala[e.v - 1]}` : e.hint} onClick={() => setPunt(i.id, e.v)}
                          className={`h-7 w-7 rounded text-xs font-semibold transition ${on ? (e.v <= 2 ? 'bg-status-red text-white' : e.v === 3 ? 'bg-status-yellow text-slate-950' : 'bg-status-green text-white') : 'border border-slate-700 text-slate-400 hover:bg-slate-800'}`}>
                          {e.v}
                        </button>
                      );
                    })}
                    <button type="button" title="No aplica: no cuenta en el cálculo" onClick={() => setPunt(i.id, 'na')}
                      className={`h-7 rounded px-1.5 text-xs transition ${a.puntajes[i.id] === 'na' ? 'bg-slate-600 text-white' : 'border border-slate-700 text-slate-500 hover:bg-slate-800'}`}>N/A</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <Campo label="Observaciones" className="mt-4">
          <textarea className={inputCls} rows={2} value={a.observaciones} onChange={(e) => setA({ ...a, observaciones: e.target.value })} />
        </Campo>
      </fieldset>
    </Modal>
  );
}
