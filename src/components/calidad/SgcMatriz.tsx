import { Fragment, useEffect, useMemo, useState } from 'react';
import { ACTIVIDADES, FASES, type AreaSgc, type EstadoItem, type MatrizSgc } from './sgc-types';
import { ESTADO_ITEM, SGC_UMBRAL_AMARILLO, SGC_UMBRAL_VERDE, fmtPct, nuevoId, resumenMatriz, semaforoSgc, type AvanceArea } from './sgc-calc';
import { Barra, Chip, Dot, ESTADO_CELDA, PctSem, Section, btnCls, inputCls, useSgcEditable } from './sgc-ui';

type Orden = 'planilla' | 'peor' | 'mejor';
const ESTADOS: EstadoItem[] = ['terminado', 'en_proceso', 'pendiente', 'revisar', 'na'];
/** Columnas agrupadas por fase (en la planilla "Aplicación N/C" quedaba entre las de documentación). */
const COLUMNAS = FASES.flatMap((f) => ACTIVIDADES.filter((a) => a.fase === f.id));

interface Menu {
  areaId: string;
  actId: string;
  x: number;
  y: number;
}

export default function SgcMatriz({
  matriz,
  onChange,
  foco,
  onFocoUsado,
}: {
  matriz: MatrizSgc;
  onChange: (m: MatrizSgc) => void;
  foco: string | null;
  onFocoUsado: () => void;
}) {
  const res = useMemo(() => resumenMatriz(matriz), [matriz]);
  const [orden, setOrden] = useState<Orden>('planilla');
  const [buscar, setBuscar] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const editable = useSgcEditable();
  const [nueva, setNueva] = useState('');
  const [menu, setMenu] = useState<Menu | null>(null);

  // Llegada desde el Resumen: abre el diagnóstico del área elegida.
  useEffect(() => {
    if (!foco) return;
    setAbierta(foco);
    setBuscar('');
    requestAnimationFrame(() => document.getElementById(`sgc-area-${foco}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    onFocoUsado();
  }, [foco, onFocoUsado]);

  useEffect(() => {
    if (!menu) return;
    const cerrar = () => setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && cerrar();
    window.addEventListener('click', cerrar);
    window.addEventListener('scroll', cerrar, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('click', cerrar);
      window.removeEventListener('scroll', cerrar, true);
      window.removeEventListener('keydown', esc);
    };
  }, [menu]);

  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const f = res.areas.filter((a) => !q || a.area.nombre.toLowerCase().includes(q));
    if (orden === 'planilla') return f;
    const v = (a: AvanceArea) => a.pct ?? (orden === 'peor' ? 101 : -1);
    return [...f].sort((a, b) => (orden === 'peor' ? v(a) - v(b) : v(b) - v(a)));
  }, [res, orden, buscar]);

  const setArea = (id: string, patch: (a: AreaSgc) => AreaSgc) =>
    onChange({ ...matriz, areas: matriz.areas.map((a) => (a.id === id ? patch(a) : a)) });

  const setEstado = (areaId: string, actId: string, e: EstadoItem | null) =>
    setArea(areaId, (a) => ({ ...a, estados: { ...a.estados, [actId]: e } }));

  const mover = (id: string, d: -1 | 1) => {
    const i = matriz.areas.findIndex((a) => a.id === id);
    const j = i + d;
    if (j < 0 || j >= matriz.areas.length) return;
    const areas = [...matriz.areas];
    [areas[i], areas[j]] = [areas[j]!, areas[i]!];
    onChange({ ...matriz, areas });
  };

  const agregar = () => {
    const nombre = nueva.trim();
    if (!nombre) return;
    onChange({ ...matriz, areas: [...matriz.areas, { id: nuevoId('ar'), nombre, estados: {} }] });
    setNueva('');
  };

  const cuenta = { verde: 0, amarillo: 0, rojo: 0, gris: 0 };
  for (const a of res.areas) cuenta[semaforoSgc(a.pct)]++;

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="Avance por área y actividad"
        subtitle={
          editable
            ? 'Tocá un casillero para cambiarle el estado. Tocá el nombre de un área para ver qué le falta.'
            : 'Tocá el nombre de un área para ver qué está bien y qué le falta. Pasá el mouse por un casillero para ver su estado.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar área…" className={`${inputCls} w-40`} />
            <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className={`${inputCls} w-auto`} title="Orden de las filas">
              <option value="planilla">Orden de la planilla</option>
              <option value="peor">Más atrasadas primero</option>
              <option value="mejor">Más avanzadas primero</option>
            </select>
            {editable && (
              <button onClick={() => setEditando((v) => !v)} className={`${btnCls} ${editando ? 'border-brand-500 text-brand-400' : ''}`}>
                {editando ? 'Listo' : 'Editar áreas'}
              </button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
          {ESTADOS.map((e) => (
            <span key={e} className="flex items-center gap-1.5" title={ESTADO_ITEM[e].hint}>
              <span className={`flex h-4 w-4 items-center justify-center rounded text-[10px] ${ESTADO_CELDA[e].cls}`}>{ESTADO_CELDA[e].icon}</span>
              {ESTADO_ITEM[e].label}
            </span>
          ))}
          <span className="flex items-center gap-1.5" title="Todavía no se cargó. Cuenta como pendiente.">
            <span className={`h-4 w-4 rounded ${ESTADO_CELDA.vacio.cls}`} />
            Sin cargar
          </span>
          <span className="ml-auto flex items-center gap-3" title={`Semáforo del área: rojo hasta ${SGC_UMBRAL_AMARILLO - 1}%, amarillo de ${SGC_UMBRAL_AMARILLO}% a ${SGC_UMBRAL_VERDE - 1}%, verde desde ${SGC_UMBRAL_VERDE}%.`}>
            <span className="flex items-center gap-1"><Dot sem="verde" /> {cuenta.verde}</span>
            <span className="flex items-center gap-1"><Dot sem="amarillo" /> {cuenta.amarillo}</span>
            <span className="flex items-center gap-1"><Dot sem="rojo" /> {cuenta.rojo}</span>
            {cuenta.gris > 0 && <span className="flex items-center gap-1"><Dot sem="gris" /> {cuenta.gris} sin datos</span>}
          </span>
        </div>

        <div className="-mx-4 overflow-x-auto px-4">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-slate-900" />
                <th className="bg-slate-900" />
                {FASES.map((f) => {
                  const n = COLUMNAS.filter((c) => c.fase === f.id).length;
                  return (
                    <th
                      key={f.id}
                      colSpan={n}
                      className="border-b border-l border-slate-800 px-1 pb-1 text-center text-[11px] font-medium uppercase tracking-wide text-slate-400"
                      title={`Fase ${f.id}: pesa ${Math.round(f.peso * 100)}% en el avance de cada área.`}
                    >
                      {f.id}. {f.nombre} <span className="text-slate-600">· {Math.round(f.peso * 100)}%</span>
                    </th>
                  );
                })}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-slate-900 px-2 pb-2 text-left align-bottom text-xs font-medium text-slate-400">Área</th>
                <th
                  className="bg-slate-900 px-2 pb-2 text-left align-bottom text-xs font-medium text-slate-400"
                  title="Avance del área: promedio de cada fase (terminado = 100%, en proceso = 50%, el resto 0%; 'no aplica' no cuenta), ponderado por el peso de la fase."
                >
                  Avance
                </th>
                {COLUMNAS.map((c, i) => (
                  <th
                    key={c.id}
                    title={c.nombre}
                    className={`h-28 px-0.5 pb-2 align-bottom text-[11px] font-normal text-slate-400 ${i === 0 || COLUMNAS[i - 1]!.fase !== c.fase ? 'border-l border-slate-800' : ''}`}
                  >
                    <span className="inline-block whitespace-nowrap [writing-mode:vertical-rl] rotate-180">{c.corto}</span>
                  </th>
                ))}
                {editando && <th />}
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => {
                const { area, pct } = fila;
                const abiertaEsta = abierta === area.id;
                return (
                  <Fragment key={area.id}>
                    <tr id={`sgc-area-${area.id}`} className={`group ${abiertaEsta ? 'bg-slate-800/40' : 'hover:bg-slate-800/30'}`}>
                      <td className="sticky left-0 z-10 max-w-[16rem] bg-slate-900 py-1 pr-2 group-hover:bg-slate-800/60">
                        {editando ? (
                          <input
                            value={area.nombre}
                            onChange={(e) => setArea(area.id, (a) => ({ ...a, nombre: e.target.value }))}
                            className={`${inputCls} py-1`}
                          />
                        ) : (
                          <button
                            onClick={() => setAbierta(abiertaEsta ? null : area.id)}
                            className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-slate-200 hover:text-white"
                            title="Ver qué está bien y qué falta en esta área"
                          >
                            <Dot sem={semaforoSgc(pct)} />
                            <span className="truncate">{area.nombre}</span>
                            <span className="ml-auto text-xs text-slate-500">{abiertaEsta ? '▴' : '▾'}</span>
                          </button>
                        )}
                      </td>
                      <td className="w-32 px-2 py-1" title={`${fila.terminadas} terminadas, ${fila.enProceso} en proceso, ${fila.pendientes + fila.sinCargar + fila.revisar} pendientes de ${fila.aplicables} que aplican`}>
                        <div className="flex items-center gap-2">
                          <Barra pct={pct} className="w-16" />
                          <PctSem pct={pct} className="w-9 text-right text-xs" />
                        </div>
                      </td>
                      {COLUMNAS.map((c, i) => {
                        const e = area.estados[c.id] ?? null;
                        const est = ESTADO_CELDA[e ?? 'vacio'];
                        return (
                          <td key={c.id} className={`p-0.5 text-center ${i === 0 || COLUMNAS[i - 1]!.fase !== c.fase ? 'border-l border-slate-800 pl-1' : ''}`}>
                            <button
                              onClick={(ev) => {
                                ev.stopPropagation();
                                if (!editable) return;
                                const r = ev.currentTarget.getBoundingClientRect();
                                setMenu({ areaId: area.id, actId: c.id, x: r.left, y: r.bottom + 4 });
                              }}
                              title={`${area.nombre} · ${c.nombre}: ${e ? ESTADO_ITEM[e].label : 'Sin cargar'}`}
                              className={`flex h-7 w-7 items-center justify-center rounded text-xs font-semibold transition ${editable ? 'hover:scale-110 hover:ring-2 hover:ring-slate-400' : 'cursor-default'} ${est.cls}`}
                            >
                              {est.icon}
                            </button>
                          </td>
                        );
                      })}
                      {editando && (
                        <td className="whitespace-nowrap pl-2">
                          <button onClick={() => mover(area.id, -1)} className="px-1 text-slate-400 hover:text-white" title="Subir">↑</button>
                          <button onClick={() => mover(area.id, 1)} className="px-1 text-slate-400 hover:text-white" title="Bajar">↓</button>
                          <button
                            onClick={() => confirm(`¿Quitar "${area.nombre}" de la matriz?`) && onChange({ ...matriz, areas: matriz.areas.filter((a) => a.id !== area.id) })}
                            className="px-1 text-status-red hover:opacity-80"
                            title="Quitar área"
                          >
                            ✕
                          </button>
                        </td>
                      )}
                    </tr>
                    {abiertaEsta && !editando && (
                      <tr>
                        <td colSpan={COLUMNAS.length + 2} className="bg-slate-800/40 px-3 pb-4 pt-1">
                          <Diagnostico fila={fila} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="sticky left-0 z-10 bg-slate-900 pt-3 text-xs text-slate-400" title="Promedio de las áreas con datos cargados.">
                  Total implementación
                </td>
                <td className="px-2 pt-3"><PctSem pct={res.total} /></td>
                {COLUMNAS.map((c, i) => {
                  const a = res.actividades.find((x) => x.actividad.id === c.id)!;
                  return (
                    <td
                      key={c.id}
                      className={`pt-3 text-center text-[11px] ${i === 0 || COLUMNAS[i - 1]!.fase !== c.fase ? 'border-l border-slate-800' : ''}`}
                      title={`${c.nombre}: ${a.terminadas} de ${a.aplicables} áreas terminadas (en proceso suma la mitad).`}
                    >
                      <PctSem pct={a.pct} />
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>

        {editando && (
          <div className="flex gap-2">
            <input
              value={nueva}
              onChange={(e) => setNueva(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && agregar()}
              placeholder="Nombre de la nueva área…"
              className={`${inputCls} max-w-xs`}
            />
            <button onClick={agregar} className={btnCls}>+ Agregar área</button>
          </div>
        )}
      </Section>

      {menu && (
        <div
          className="fixed z-50 flex flex-col gap-0.5 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl"
          style={{ left: Math.min(menu.x, window.innerWidth - 180), top: Math.min(menu.y, window.innerHeight - 220) }}
          onClick={(e) => e.stopPropagation()}
        >
          {[...ESTADOS, null].map((e) => {
            const actual = (matriz.areas.find((a) => a.id === menu.areaId)?.estados[menu.actId] ?? null) === e;
            return (
              <button
                key={e ?? 'vacio'}
                onClick={() => {
                  setEstado(menu.areaId, menu.actId, e);
                  setMenu(null);
                }}
                className={`flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-800 ${actual ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded text-[11px] ${ESTADO_CELDA[e ?? 'vacio'].cls}`}>{ESTADO_CELDA[e ?? 'vacio'].icon}</span>
                {e ? ESTADO_ITEM[e].label : 'Sin cargar'}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Diagnostico({ fila }: { fila: AvanceArea }) {
  const listas = { bien: [] as string[], proceso: [] as string[], falta: [] as string[], revisar: [] as string[] };
  for (const a of COLUMNAS) {
    const e = fila.area.estados[a.id] ?? null;
    if (e === 'terminado') listas.bien.push(a.nombre);
    else if (e === 'en_proceso') listas.proceso.push(a.nombre);
    else if (e === 'revisar') listas.revisar.push(a.nombre);
    else if (e !== 'na') listas.falta.push(e === null ? `${a.nombre} (sin cargar)` : a.nombre);
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {fila.porFase.map((f) => (
          <Chip key={f.fase.id} sem={semaforoSgc(f.pct)} title={`${f.aplicables} actividades que aplican en la fase. Pesa ${Math.round(f.fase.peso * 100)}%.`}>
            {f.fase.nombre}: {f.pct === null ? 'no aplica' : fmtPct(f.pct)}
          </Chip>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Lista titulo="Está bien" sem="verde" items={listas.bien} vacio="Todavía nada terminado." />
        <Lista titulo="En proceso" sem="amarillo" items={[...listas.proceso, ...listas.revisar.map((r) => `${r} (a revisar)`)]} vacio="Nada en proceso." />
        <Lista titulo="Falta arrancar" sem="rojo" items={listas.falta} vacio="No queda nada pendiente. 🎉" />
      </div>
    </div>
  );
}

function Lista({ titulo, sem, items, vacio }: { titulo: string; sem: 'verde' | 'amarillo' | 'rojo'; items: string[]; vacio: string }) {
  return (
    <div className="rounded-md border border-slate-800 bg-slate-900 p-3">
      <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-400">
        <Dot sem={sem} /> {titulo} <span className="text-slate-600">({items.length})</span>
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500">{vacio}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-xs text-slate-300">
          {items.map((i) => (
            <li key={i}>• {i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
