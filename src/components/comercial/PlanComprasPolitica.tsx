import { useMemo, useState } from 'react';
import Tip from '@/components/shared/Tip';
import { ABASTECIMIENTOS, type Abast, type DeDonde, type ExcepcionInsumo, type FilaExcepcion, type FilaInsumo, type Fuente, type ParametrosPolitica, type PlanComprasMp } from '@/lib/plan-compras-mp-tipos';

const INPUT = 'w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-right text-xs text-slate-100 tabular-nums';
/** Campo de la política: input al editar, texto plano en solo lectura (el estilo general del sitio le pone borde a todo input). */
function Campo({ editar, value, onChange, inputMode = 'decimal' }: { editar: boolean; value: string; onChange: (v: string) => void; inputMode?: 'decimal' | 'numeric' }) {
  return editar ? <input className={INPUT} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} /> : <span className="inline-block w-16 text-right text-xs tabular-nums text-slate-200">{value}</span>;
}
const CTRL = 'h-7 w-full rounded border border-slate-700 bg-slate-900 px-2 text-slate-100';
const BTN = 'rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50';
const N = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('es-AR') : (Math.round(x * 100) / 100).toLocaleString('es-AR'));
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export const COLOR_FUENTE: Record<DeDonde, string> = {
  Excepción: 'text-accent-orange font-medium',
  Odoo: 'text-accent-cyan',
  Planilla: 'text-accent-purple',
  Política: 'text-slate-300',
  Calculado: 'text-accent-emerald',
};

/** Valor con hover que dice de dónde sale (subrayado punteado, color según la fuente). */
export function ConFuente({ f, children }: { f: Fuente; children: React.ReactNode }) {
  return (
    <Tip text={`De: ${f.de}\n${f.detalle}`} className={`cursor-help border-b border-dotted border-slate-600 ${f.de === 'Excepción' ? COLOR_FUENTE.Excepción : ''}`}>
      {children}
    </Tip>
  );
}

/** Bolita de color al lado del nombre del insumo; el detalle va en el hover. */
export const COLOR_MARCA = { excepcion: 'bg-accent-amber', tarde: 'bg-accent-rose', nuevo: 'bg-fuchsia-400' } as const;
export function Punto({ tipo, text }: { tipo: keyof typeof COLOR_MARCA; text: string }) {
  return <Tip text={text} className={`inline-block h-2.5 w-2.5 shrink-0 cursor-help rounded-full ${COLOR_MARCA[tipo]}`}><span className="sr-only">{tipo}</span></Tip>;
}
/** Qué significa cada bolita (va arriba de las listas). */
export function LeyendaMarcas({ nuevo = false }: { nuevo?: boolean }) {
  const items: [keyof typeof COLOR_MARCA, string][] = [['excepcion', 'Excepción: no sigue la regla general (pasá el mouse para ver el motivo)'], ['tarde', 'Llega tarde: en Odoo 8 de cada 10 OC tardan más que el lead time del plan']];
  if (nuevo) items.push(['nuevo', 'No está en la política de la planilla: entra como nuevo']);
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
      {items.map(([t, l]) => <span key={t} className="inline-flex items-center gap-1.5"><span className={`inline-block h-2.5 w-2.5 rounded-full ${COLOR_MARCA[t]}`} />{l}</span>)}
    </p>
  );
}

async function postPolitica(body: unknown): Promise<void> {
  const r = await fetch('/api/plan-compras-politica', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!r.ok || !j?.ok) throw new Error(j?.error ?? 'No se pudo guardar');
}

/** Cómo se arma la clase ABC y la política, con los meses de hoy (para que nadie dude de qué meses mira). */
export function explicacionPolitica(data: PlanComprasMp): string {
  const p = data.politica;
  const h = data.historia.meses;
  const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const nom = (k: string) => `${MES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const m = data.meses;
  const proximo = (() => { const [y, mm] = h[h.length - 1]!.split('-').map(Number); const d = new Date(Date.UTC(y!, mm!, 1)); return `${MES[d.getUTCMonth()]}`; })();
  return [
    `1) Coeficiente de consumo: lo que se consumió en Odoo en los últimos ${h.length} meses cerrados (${h.map(nom).join(', ')}) ÷ lo que se produjo en esos mismos meses. Es «cuánto insumo lleva cada colchón o sillón». Se mueve solo: cuando cierra ${proximo}, entra ${proximo} y sale ${nom(h[0]!)}.`,
    `2) Consumo proyectado: coeficiente × el plan de Comercial de cada mes (${m[0]!.etiqueta} a ${m[m.length - 1]!.etiqueta}). Si Comercial cambia el plan en Odoo, cambia el consumo.`,
    `3) Clase ABC: consumo proyectado × costo de todo ese horizonte. Se ordenan los insumos de mayor a menor y se acumula: A hasta el ${Math.round(p.claseAHasta * 100)} % del total, B hasta el ${Math.round(p.claseBHasta * 100)} %, C el resto. Un A puede pasar a B el mes que viene si baja su consumo o el plan.`,
    `4) Seguridad y punto de pedido: se usa el consumo del mes que viene (${m[1]?.etiqueta ?? ''}) ÷ 4,33 = consumo semanal. Seguridad = semanas de la matriz (según origen y clase) × consumo semanal. Punto de pedido (= mínimo de Odoo) = (lead time + seguridad) × consumo semanal. Máximo = mínimo + 1 mes de consumo.`,
    `5) Lead time de cada insumo: la excepción cargada acá; si no, el lead time propio de la planilla; si no, ${p.leadTimeDesdeOdoo ? 'el plazo de entrega del proveedor en Odoo; si no, ' : ''}el de la política por origen. Múltiplo y mínimo por compra: la excepción; si no, Odoo (múltiplo de la regla de reabastecimiento y cantidad mínima del proveedor, cuando son mayores que 1); si no, la planilla. Pasá el mouse por cada número para ver de dónde salió y qué dice cada fuente.`,
    `6) Plazo real: para cada insumo se mide en Odoo cuánto tardaron de verdad las OC del último año (de la confirmación al primer remito). Si 8 de cada 10 tardan bastante más que el lead time que usa el plan, aparece la bolita roja («llega tarde») y se puede cargar el plazo real como excepción con un clic.`,
  ].join('\n\n');
}

const TIP_DRIVERS = 'Algunos insumos no se proyectan con la producción de colchones o sillones sino con el total de su grupo: pocket, EPS, sommier y tela living. Acá se carga cuánto se proyecta de cada grupo; el cálculo lo reparte entre los insumos del grupo según la parte que consumió cada uno en los últimos meses cerrados. Arrancan con los valores de la planilla (600 pocket por mes, 150 EPS por semana, 15 % de sommier, 10,2 m por sillón). Al guardar se recalculan el Plan, el Presupuesto + y −, el Mín/máx a Odoo e Inventario inmovilizado.';

function MatrizPolitica({ p, editar, onChange }: { p: ParametrosPolitica; editar: boolean; onChange: (p: ParametrosPolitica) => void }) {
  const setLt = (a: Abast, v: string) => onChange({ ...p, leadTimeDias: { ...p.leadTimeDias, [a]: Number(v.replace(',', '.')) } });
  const setSeg = (a: Abast, c: 'A' | 'B' | 'C', v: string) => onChange({ ...p, seguridadSemanas: { ...p.seguridadSemanas, [a]: { ...p.seguridadSemanas[a], [c]: Number(v.replace(',', '.')) } } });
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-800 text-xs text-slate-400">
          <th className="px-2 py-1.5 text-left font-medium">Origen</th>
          <th className="px-2 py-1.5 text-right font-medium"><Tip text="Días desde que se emite la OC hasta que llega, cuando el insumo no tiene un plazo propio (excepción, Odoo o planilla)." className="cursor-help border-b border-dotted border-slate-600">Lead time (días)</Tip></th>
          {(['A', 'B', 'C'] as const).map((c) => <th key={c} className="px-2 py-1.5 text-right font-medium"><Tip text={`Semanas de stock de seguridad para los insumos clase ${c} de cada origen.`} className="cursor-help border-b border-dotted border-slate-600">Seguridad {c} (sem)</Tip></th>)}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {ABASTECIMIENTOS.map((a) => (
          <tr key={a} className="border-b border-slate-800/60">
            <td className="whitespace-nowrap px-2 py-1 text-slate-300">{a}</td>
            <td className="px-2 py-1 text-right"><Campo editar={editar} value={String(p.leadTimeDias[a])} onChange={(v) => setLt(a, v)} /></td>
            {(['A', 'B', 'C'] as const).map((c) => <td key={c} className="px-2 py-1 text-right"><Campo editar={editar} value={String(p.seguridadSemanas[a][c])} onChange={(v) => setSeg(a, c, v)} /></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function resumenExcepcion(x: ExcepcionInsumo): string {
  const partes: string[] = [];
  if (x.leadTimeDias != null) partes.push(`lead time ${N(x.leadTimeDias)} días`);
  if (x.seguridadSemanas != null) partes.push(`seguridad ${N(x.seguridadSemanas)} sem`);
  if (x.claseFija) partes.push(`clase ${x.claseFija} fija`);
  if (x.multiplo != null) partes.push(`de a ${N(x.multiplo)}`);
  if (x.minimoCompra != null) partes.push(`mínimo por compra ${N(x.minimoCompra)}`);
  if (x.coeficiente != null) partes.push(`coeficiente ${x.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 })}`);
  if (x.minFijo != null) partes.push(`mín. Odoo ${N(x.minFijo)}`);
  if (x.maxFijo != null) partes.push(`máx. Odoo ${N(x.maxFijo)}`);
  if (x.noExportar) partes.push('no se manda a Odoo');
  return partes.join(' · ');
}

type Borrador = Record<'leadTimeDias' | 'seguridadSemanas' | 'multiplo' | 'minimoCompra' | 'coeficiente' | 'minFijo' | 'maxFijo', string> & { claseFija: string; noExportar: boolean; motivo: string };
const aTexto = (v: number | null) => (v == null ? '' : String(v));

/** Formulario de excepción de un insumo. Muestra al lado de cada campo el valor que usa hoy y de dónde sale. */
export function ExcepcionForm({ fila, onCerrar, onGuardado }: { fila: FilaExcepcion; onCerrar: () => void; onGuardado: () => void }) {
  const x = fila.excepcion;
  const [b, setB] = useState<Borrador>({
    leadTimeDias: aTexto(x?.leadTimeDias ?? null), seguridadSemanas: aTexto(x?.seguridadSemanas ?? null), multiplo: aTexto(x?.multiplo ?? null),
    minimoCompra: aTexto(x?.minimoCompra ?? null), coeficiente: aTexto(x?.coeficiente ?? null), minFijo: aTexto(x?.minFijo ?? null), maxFijo: aTexto(x?.maxFijo ?? null),
    claseFija: x?.claseFija ?? '', noExportar: x?.noExportar ?? false, motivo: x?.motivo ?? '',
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const campos: [keyof Borrador, string, string, Fuente][] = [
    ['leadTimeDias', 'Lead time (días)', `${N(fila.leadTimeDias)} días`, fila.fuentes.leadTime],
    ['seguridadSemanas', 'Seguridad (semanas)', `${N(fila.seguridadSemanas)} sem`, fila.fuentes.seguridad],
    ['multiplo', 'Se compra de a (múltiplo)', fila.multiplo > 0 ? N(fila.multiplo) : 'sin múltiplo', fila.fuentes.multiplo],
    ['minimoCompra', 'Mínimo por compra', fila.minimoCompra > 0 ? N(fila.minimoCompra) : 'sin mínimo', fila.fuentes.minimoCompra],
    ['coeficiente', 'Coeficiente (u por unidad del driver)', fila.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 }), fila.fuentes.coeficiente],
    ['claseFija', 'Clase fija', fila.clase === 'Sin consumo' ? 'sin consumo' : `clase ${fila.clase}`, fila.fuentes.clase],
    ['minFijo', 'Mínimo fijo para Odoo', N(fila.minimo), fila.fuentes.minMax],
    ['maxFijo', 'Máximo fijo para Odoo', N(fila.maximo), fila.fuentes.minMax],
  ];
  const guardar = async () => {
    setGuardando(true); setError('');
    try {
      await postPolitica({ accion: 'excepcion', excepcion: { productId: fila.productId, ...b, claseFija: b.claseFija || null } });
      onGuardado();
    } catch (e) { setError((e as Error).message); } finally { setGuardando(false); }
  };
  const borrar = async () => {
    setGuardando(true); setError('');
    try { await postPolitica({ accion: 'borrar-excepcion', productId: fila.productId }); onGuardado(); } catch (e) { setError((e as Error).message); } finally { setGuardando(false); }
  };
  return (
    <div className="rounded-lg border border-amber-700/50 bg-slate-950 p-3 text-xs">
      <div className="mb-2 flex items-center gap-2">
        <b className="text-sm text-accent-orange">Excepción · {fila.nombre}</b>
        <span className="text-slate-400">Completá solo lo que no sigue la regla general; lo vacío sigue igual.</span>
        <button type="button" className="ml-auto text-slate-400 hover:text-slate-200" onClick={onCerrar}>Cerrar ✕</button>
      </div>
      {[campos.slice(0, 4), campos.slice(4)].map((grupo, gi) => (
        <fieldset key={gi} className="mb-2">
          <legend className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{gi === 0 ? 'Cómo se compra' : 'Cálculo y lo que va a Odoo'}</legend>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
            {grupo.map(([k, l, hoy, f]) => (
              <label key={k} className="grid min-w-0 gap-0.5">
                <span className="truncate text-slate-400" title={l}>{l}</span>
                {k === 'claseFija' ? (
                  <select className={CTRL} value={b.claseFija} onChange={(e) => setB({ ...b, claseFija: e.target.value })}>
                    <option value="">La que calcule el ABC</option>
                    {['A', 'B', 'C'].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                ) : (
                  <input className={CTRL} inputMode="decimal" placeholder={`hoy: ${hoy}`} value={b[k] as string} onChange={(e) => setB({ ...b, [k]: e.target.value })} />
                )}
                <span className="truncate text-slate-500">hoy {hoy} · <ConFuente f={f}><span className={COLOR_FUENTE[f.de]}>{f.de}</span></ConFuente></span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {(fila.leadTimeReal || fila.reglaOdoo) && (
        <div className="mb-2 grid gap-3 lg:grid-cols-2">
          <div className={`rounded border border-slate-800 p-2 ${fila.leadTimeReal?.masLento ? 'text-accent-rose' : 'text-slate-400'}`}>
            <b className="mb-0.5 block text-slate-300">Plazo real en Odoo</b>
            {fila.leadTimeReal ? (
              <>
                {fila.leadTimeReal.n} OC del último año (confirmación → primer remito): mediana {fila.leadTimeReal.mediana} días · 8 de cada 10 en {fila.leadTimeReal.p80} días o menos · la más lenta {fila.leadTimeReal.max}. Con {N(fila.leadTimeDias)} días llegaron tarde {fila.leadTimeReal.tarde} de {fila.leadTimeReal.n}.
                <button type="button" className="mt-1 block text-sky-400 hover:underline" onClick={() => setB({ ...b, leadTimeDias: String(fila.leadTimeReal!.p80), motivo: b.motivo || `No siempre llega en fecha: 8 de cada 10 OC llegaron en ${fila.leadTimeReal!.p80} días o menos (medido en Odoo, ${fila.leadTimeReal!.n} OC del último año)` })}>Usar el plazo real ({fila.leadTimeReal.p80} días)</button>
              </>
            ) : 'Sin compras recibidas en el último año para medirlo.'}
          </div>
          <div className="rounded border border-slate-800 p-2 text-slate-400">
            <b className="mb-0.5 block text-slate-300">Regla en Odoo hoy</b>
            {fila.reglaOdoo ? (
              <>
                Mínimo {N(fila.reglaOdoo.min)} / máximo {N(fila.reglaOdoo.max)} (lo tocó {fila.reglaOdoo.modificadoPor}). El plan calcula {N(fila.minimo)} / {N(fila.maximo)}. Para otro número, escribilo en «Mínimo fijo» y «Máximo fijo».
                <button type="button" className="mt-1 block text-sky-400 hover:underline" onClick={() => setB({ ...b, minFijo: String(fila.reglaOdoo!.min), maxFijo: String(fila.reglaOdoo!.max), motivo: [b.motivo.trim(), `Se mantiene el mín/máx que cargó ${fila.reglaOdoo!.modificadoPor} en Odoo (${N(fila.reglaOdoo!.min)} / ${N(fila.reglaOdoo!.max)})`].filter(Boolean).join('. ') })}>Dejar lo que tiene Odoo</button>
              </>
            ) : 'No tiene regla de reabastecimiento en Odoo.'}
          </div>
        </div>
      )}
      <label className="grid gap-0.5">
        <span className="text-slate-400">Motivo (obligatorio: es lo que ven todos en el hover)</span>
        <input className={CTRL} placeholder="Ej.: el MDF se compra por pallet de 301,95 m² y el proveedor entrega en 21 días" value={b.motivo} onChange={(e) => setB({ ...b, motivo: e.target.value })} />
      </label>
      {error && <p className="mt-2 text-red-400">{error}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={`${BTN} border-amber-700 text-accent-orange`} disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar excepción'}</button>
        {x && <button type="button" className={BTN} disabled={guardando} onClick={borrar}>Borrar excepción (vuelve a la regla general)</button>}
        <label className="ml-auto flex items-center gap-2">
          <input type="checkbox" checked={b.noExportar} onChange={(e) => setB({ ...b, noExportar: e.target.checked })} />
          <span className="text-slate-300">No mandar su mín/máx a Odoo</span>
        </label>
      </div>
    </div>
  );
}

/** Sección «Política de inventario»: la ven todos; la editan Marly, Jacqueline y dev. */
export default function PlanComprasPolitica({ data, onGuardado }: { data: PlanComprasMp; onGuardado: () => void }) {
  const editor = !!data.puedeEditar && data.politicaOrigen.tablaDisponible;
  const [borrador, setP] = useState<ParametrosPolitica>(data.politica);
  const [editando, setEditando] = useState(false);
  // Sin editar se muestra siempre lo último guardado (vuelve recalculado después de guardar).
  const p = editando ? borrador : data.politica;
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [nueva, setNueva] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const porId = useMemo(() => new Map(data.filas.map((f) => [f.productId, f])), [data.filas]);
  const porNombre = useMemo(() => new Map(data.filas.map((f) => [f.nombre.trim(), f])), [data.filas]);
  const cambio = JSON.stringify(p) !== JSON.stringify(data.politica);

  const guardar = async () => {
    setGuardando(true); setError('');
    try { await postPolitica({ accion: 'parametros', datos: p }); setEditando(false); onGuardado(); } catch (e) { setError((e as Error).message); } finally { setGuardando(false); }
  };
  const filaAbierta = abierta !== null ? porId.get(abierta) : undefined;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-200"><Tip text={explicacionPolitica(data)} className="cursor-help border-b border-dotted border-slate-600">Política de inventario</Tip></h3>
        <span className="text-xs text-slate-500">
          {data.politicaOrigen.editada ? `Editada por ${data.politicaOrigen.actualizadoPor ?? '—'} el ${fecha(data.politicaOrigen.actualizadoEn)}` : 'Valores de la planilla Presupuesto_MP_Compras (todavía no se editó en la web)'}
          {' · '}{editor ? 'Podés editarla.' : 'Solo lectura: la editan Marly, Jacqueline y dev.'}
        </span>
        {editor && !editando && <button type="button" className={`${BTN} ml-auto`} onClick={() => { setP(data.politica); setEditando(true); }}>Editar política</button>}
        {editando && (
          <span className="ml-auto flex gap-2">
            <button type="button" className={BTN} onClick={() => { setP(data.politica); setEditando(false); setError(''); }}>Cancelar</button>
            <button type="button" className={`${BTN} border-emerald-700 text-emerald-100`} disabled={!cambio || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar y recalcular'}</button>
          </span>
        )}
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="overflow-x-auto rounded-lg border border-slate-800 p-2">
          <MatrizPolitica p={p} editar={editando} onChange={setP} />
        </div>
        <div className="grid content-center gap-3 rounded-lg border border-slate-800 p-3 text-xs text-slate-300">
          <label className="flex items-center gap-2">
            <Tip text="Hasta qué % del consumo proyectado en $ (acumulado de mayor a menor) un insumo es A; de ahí hasta el corte de B es B; el resto, C." className="cursor-help border-b border-dotted border-slate-600">Clase A hasta</Tip>
            <Campo editar={editando} value={String(Math.round(p.claseAHasta * 1000) / 10)} onChange={(v) => setP({ ...p, claseAHasta: Number(v.replace(',', '.')) / 100 })} />%
            <span className="ml-3">B hasta</span>
            <Campo editar={editando} value={String(Math.round(p.claseBHasta * 1000) / 10)} onChange={(v) => setP({ ...p, claseBHasta: Number(v.replace(',', '.')) / 100 })} />%
          </label>
          <label className="flex items-center gap-2">
            <Tip text={`Cuántos meses cerrados se miran para el coeficiente de consumo. Hoy: ${data.historia.meses.join(', ')}.`} className="cursor-help border-b border-dotted border-slate-600">Meses de historia</Tip>
            <Campo editar={editando} inputMode="numeric" value={String(p.mesesHistoria)} onChange={(v) => setP({ ...p, mesesHistoria: Number(v) })} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" disabled={!editando} checked={p.leadTimeDesdeOdoo} onChange={(e) => setP({ ...p, leadTimeDesdeOdoo: e.target.checked })} />
            <Tip text="Tildado: los insumos sin lead time propio en la planilla toman el «Plazo de entrega» de su proveedor en Odoo (ficha del producto › Compra), si es mayor que cero. Destildado: toman el de la política por origen (como la planilla). Antes de tildarlo conviene revisar esos plazos en Odoo: cambian el mínimo de muchos insumos. Una excepción siempre gana. Pasá el mouse por el lead time de cada insumo para ver qué dice Odoo." className="cursor-help border-b border-dotted border-slate-600">Lead time de cada insumo desde Odoo (plazo de entrega del proveedor)</Tip>
          </label>
          <div className="border-t border-slate-800 pt-2">
            <Tip text={TIP_DRIVERS} className="cursor-help border-b border-dotted border-slate-600 font-medium text-slate-200">Drivers de grupo</Tip>
            <div className="mt-2 grid grid-cols-[auto_auto] items-center gap-x-3 gap-y-2">
              <Tip text={`Pocket x18: cuántas unidades del grupo pocket se proyectan por mes. Es el total del grupo; cada insumo con driver «Pocket x18» se lleva la parte que consumió en los últimos meses cerrados. Ej.: si un insumo fue el 30 % del consumo del grupo, su consumo proyectado = 30 % × ${N(p.pocketPorMes)} por mes. El mes en curso toma solo los días que faltan.`} className="cursor-help border-b border-dotted border-slate-600">Pocket por mes (u)</Tip>
              <Campo editar={editando} value={String(p.pocketPorMes)} onChange={(v) => setP({ ...p, pocketPorMes: Number(v.replace(',', '.')) })} />
              <Tip text={`EPS: cuántas unidades del grupo EPS se proyectan por semana. Se pasa a mes × 52 ÷ 12 (${N(p.epsPorSemana)} por semana = ${N(p.epsPorSemana * 52 / 12)} por mes) y se reparte entre los insumos con driver «EPS» según lo que consumió cada uno en los últimos meses cerrados.`} className="cursor-help border-b border-dotted border-slate-600">EPS por semana (u)</Tip>
              <Campo editar={editando} value={String(p.epsPorSemana)} onChange={(v) => setP({ ...p, epsPorSemana: Number(v.replace(',', '.')) })} />
              <Tip text={`Sommier: qué parte de las ventas de colchones del plan lleva sommier. Sommier del mes = ventas de colchones × ${N(p.pctSommier * 100)} %; eso se reparte entre los insumos con driver «Sommier» según lo que consumió cada uno en los últimos meses cerrados.`} className="cursor-help border-b border-dotted border-slate-600">% de sommier</Tip>
              <span className="flex items-center gap-1"><Campo editar={editando} value={String(Math.round(p.pctSommier * 10000) / 100)} onChange={(v) => setP({ ...p, pctSommier: Number(v.replace(',', '.')) / 100 })} />%</span>
              <Tip text={`Tela living: metros de tela por cada sillón equivalente del plan de producción. Metros del mes = sillones × ${N(p.metrosTelaPorSillon)}; se reparte entre las telas con driver «Tela Living» según lo que consumió cada una en los últimos meses cerrados.`} className="cursor-help border-b border-dotted border-slate-600">Metros de tela por sillón</Tip>
              <Campo editar={editando} value={String(p.metrosTelaPorSillon)} onChange={(v) => setP({ ...p, metrosTelaPorSillon: Number(v.replace(',', '.')) })} />
            </div>
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {explicacionPolitica(data).split('\n\n').map((t) => (
          <p key={t.slice(0, 3)} className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs leading-relaxed text-slate-400">
            <b className="text-slate-300">{t.slice(0, t.indexOf(':') + 1)}</b>{t.slice(t.indexOf(':') + 1)}
          </p>
        ))}
      </div>

      <div>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h4 className="text-xs font-semibold text-slate-300"><Tip text="Insumos que no siguen la regla general (ej. MDF por pallet). Lo cargado en una excepción le gana a Odoo, a la planilla y a la política, y siempre lleva el motivo." className="cursor-help border-b border-dotted border-slate-600">Excepciones ({data.excepciones.length})</Tip></h4>
          {editor && (
            <span className="ml-auto flex items-center gap-2">
              <input list="plan-mp-insumos" className="w-72 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200" placeholder="Buscar insumo para cargar una excepción…" value={nueva} onChange={(e) => setNueva(e.target.value)} />
              <datalist id="plan-mp-insumos">{data.filas.map((f) => <option key={f.productId} value={f.nombre.trim()} />)}</datalist>
              <button type="button" className={BTN} disabled={!porNombre.get(nueva.trim())} onClick={() => { const f = porNombre.get(nueva.trim()); if (f) { setAbierta(f.productId); setNueva(''); } }}>Cargar excepción</button>
            </span>
          )}
        </div>
        {filaAbierta && <div className="mb-2"><ExcepcionForm key={filaAbierta.productId} fila={filaAbierta} onCerrar={() => setAbierta(null)} onGuardado={() => { setAbierta(null); onGuardado(); }} /></div>}
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60 text-xs text-slate-400"><th className="px-2 py-1.5 text-left font-medium">Insumo</th><th className="px-2 py-1.5 text-left font-medium">Qué cambia</th><th className="px-2 py-1.5 text-left font-medium">Motivo</th><th className="px-2 py-1.5 text-left font-medium">Quién / cuándo</th>{editor && <th />}</tr></thead>
            <tbody>
              {data.excepciones.map((x) => (
                <tr key={x.productId} className="border-b border-slate-800/60">
                  <td className="px-2 py-1.5 text-accent-orange">{x.nombre.trim()}</td>
                  <td className="px-2 py-1.5 text-slate-300">{resumenExcepcion(x)}</td>
                  <td className="px-2 py-1.5 text-slate-400">{x.motivo}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-xs text-slate-500">{x.actualizadoPor} · {fecha(x.actualizadoEn)}</td>
                  {editor && <td className="px-2 py-1.5 text-right">{porId.has(x.productId) ? <button type="button" className="text-xs text-sky-400 hover:underline" onClick={() => setAbierta(x.productId)}>Editar</button> : <span className="text-xs text-slate-500">no está en el plan</span>}</td>}
                </tr>
              ))}
              {data.excepciones.length === 0 && <tr><td colSpan={editor ? 5 : 4} className="px-2 py-3 text-center text-xs text-slate-500">Sin excepciones: todos los insumos siguen la regla general.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
