import { Fragment, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { COLOR_FUENTE, ConFuente, ExcepcionForm, LeyendaMarcas, Punto } from './PlanComprasPolitica';
import type { EnvioOdoo, FilaReabastecimiento } from '@/pages/api/plan-compras-reabastecimiento';

type Datos = { generado: string; filas: FilaReabastecimiento[]; envios: EnvioOdoo[]; registroDisponible: boolean; historia: string[]; meses: string[] };
type Resultado = { actualizadas: number; errores: { nombre: string; error: string }[]; aviso?: string };

const D = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('es-AR') : (Math.round(x * 100) / 100).toLocaleString('es-AR'));
const SELECT = 'rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200';
const BTN = 'rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50';
const POR_ENVIO = 120;
/** «Metros» → «m», «kg» → «kg», «Unidades» → «u»; el resto tal cual en minúscula. */
const unidadCorta = (u: string) => (/^metros?$/i.test(u) ? 'm' : /^(kg|kilos?|kilogramos?)$/i.test(u) ? 'kg' : /^unidad(es)?$/i.test(u) ? 'u' : u.toLowerCase());
const ORDEN_CLASE: Record<string, number> = { A: 0, B: 1, C: 2, 'Sin consumo': 3 };
const fecha = (iso: string) => new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

const igual = (f: FilaReabastecimiento) => !!f.odoo && Math.abs(f.odoo.min - f.propuesto.min) < 0.01 && Math.abs(f.odoo.max - f.propuesto.max) < 0.01 && Math.abs(f.odoo.multiplo - f.propuesto.multiplo) < 0.01;
/** Cuánto cambia el mínimo respecto de Odoo (para ordenar y mostrar). */
const cambioMin = (f: FilaReabastecimiento) => (!f.odoo ? null : f.odoo.min > 0 ? (f.propuesto.min - f.odoo.min) / f.odoo.min : f.propuesto.min > 0 ? Infinity : 0);

async function post(body: unknown) {
  const r = await fetch('/api/plan-compras-reabastecimiento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; data?: Record<string, unknown> } | null;
  if (!r.ok || !j?.ok) throw new Error(j?.error ?? 'No se pudo completar');
  return j.data ?? {};
}

function Contenido() {
  const qc = useQueryClient();
  const q = useApiQuery<Datos>(['plan-compras-reabastecimiento'], '/api/plan-compras-reabastecimiento');
  const [buscar, setBuscar] = useState('');
  const [clase, setClase] = useState('');
  const [categoria, setCategoria] = useState('');
  const [ver, setVer] = useState<'diferencia' | 'exportables' | 'todos' | 'iguales' | 'sinRegla'>('diferencia');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [deshacer, setDeshacer] = useState<string | null>(null);
  const [verEnvio, setVerEnvio] = useState<string | null>(null);
  const [especial, setEspecial] = useState<number | null>(null);
  const data = q.data;

  const categorias = useMemo(() => [...new Set((data?.filas ?? []).map((f) => f.categoria))].sort((a, b) => a.localeCompare(b, 'es')), [data]);
  const filas = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    return (data?.filas ?? [])
      .filter((f) => (!t || f.nombre.toLowerCase().includes(t)) && (!clase || f.clase === clase) && (!categoria || f.categoria === categoria))
      .filter((f) => (ver === 'todos' ? true : ver === 'exportables' ? f.exportable : ver === 'iguales' ? f.exportable && igual(f) : ver === 'sinRegla' ? !f.odoo && f.clase !== 'Sin consumo' : f.exportable && !igual(f)))
      // Primero los A, después B y C; dentro de cada clase, los que más cambian respecto de Odoo.
      .sort((a, b) => (ORDEN_CLASE[a.clase] ?? 9) - (ORDEN_CLASE[b.clase] ?? 9) || Math.min(Math.abs(cambioMin(b) ?? 0), 99) - Math.min(Math.abs(cambioMin(a) ?? 0), 99) || a.nombre.localeCompare(b.nombre, 'es'));
  }, [data, buscar, clase, categoria, ver]);

  if (q.isLoading && !data) return <p className="text-sm text-slate-400">Leyendo el plan y las reglas de Odoo… puede tardar un minuto la primera vez.</p>;
  if (q.error && !data) return <p className="text-sm text-red-400">No se pudo leer: {String((q.error as Error).message)}</p>;
  if (!data) return null;

  const seleccionables = filas.filter((f) => f.exportable && !igual(f));
  const todasMarcadas = seleccionables.length > 0 && seleccionables.every((f) => sel.has(f.productId));
  const marcar = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const elegidas = data.filas.filter((f) => sel.has(f.productId));

  const recargar = async () => {
    await qc.invalidateQueries({ queryKey: ['plan-compras-reabastecimiento'] });
    void qc.invalidateQueries({ queryKey: ['plan-compras-mp'] });
  };

  const aplicar = async () => {
    setConfirmar(false); setResultado(null);
    const ids = [...sel];
    const res: Resultado = { actualizadas: 0, errores: [] };
    try {
      for (let i = 0; i < ids.length; i += POR_ENVIO) {
        setEnviando(`Mandando a Odoo ${Math.min(i + POR_ENVIO, ids.length)} de ${ids.length}…`);
        const d = (await post({ accion: 'aplicar', productIds: ids.slice(i, i + POR_ENVIO) })) as { actualizadas?: number; errores?: { nombre: string; error: string }[]; avisoRegistro?: string };
        res.actualizadas += d.actualizadas ?? 0;
        res.errores.push(...(d.errores ?? []));
        if (d.avisoRegistro) res.aviso = d.avisoRegistro;
      }
    } catch (e) {
      res.errores.push({ nombre: 'Envío', error: (e as Error).message });
    }
    setEnviando(''); setResultado(res); setSel(new Set());
    await recargar();
  };

  const deshacerEnvio = async (lote: string) => {
    setDeshacer(null); setResultado(null); setEnviando('Volviendo las reglas al valor anterior…');
    try {
      const d = (await post({ accion: 'deshacer', lote })) as { deshechas?: number; errores?: { nombre: string; error: string }[] };
      setResultado({ actualizadas: d.deshechas ?? 0, errores: d.errores ?? [], aviso: `Deshecho: ${d.deshechas ?? 0} reglas volvieron a su valor anterior.` });
    } catch (e) {
      setResultado({ actualizadas: 0, errores: [{ nombre: 'Deshacer', error: (e as Error).message }] });
    }
    setEnviando('');
    await recargar();
  };

  const sinRegla = data.filas.filter((f) => !f.odoo && f.clase !== 'Sin consumo').length;
  const conDif = data.filas.filter((f) => f.exportable && !igual(f)).length;

  return (
    <div className="space-y-5">
      {!data.registroDisponible && <p className="rounded border border-red-700/50 bg-red-950/30 px-3 py-2 text-xs text-red-200">Falta crear las tablas en Supabase (docs/plan-compras-politica.sql). Sin el registro no se puede deshacer, así que no se manda nada a Odoo.</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        {([
          ['diferencia', conDif, 'insumos con mín/máx distinto al de Odoo (y que se pueden mandar)', 'Mín/máx del plan distinto al de la regla de reabastecimiento de Odoo. Click para ver la lista.'],
          ['iguales', data.filas.filter((f) => f.exportable && igual(f)).length, 'ya iguales en Odoo', 'La regla de Odoo ya tiene el mismo mínimo, máximo y múltiplo que calcula el plan. Click para ver cuáles son.'],
          ['sinRegla', sinRegla, 'con consumo pero sin regla de reabastecimiento en Odoo (hay que crearla en Odoo; desde acá solo se actualizan las que existen)', 'Insumos con consumo (clase A, B o C) que no tienen regla de reabastecimiento en Odoo. Click para ver cuáles son.'],
        ] as const).map(([k, n, texto, tip]) => (
          <button key={k} type="button" title={tip} aria-pressed={ver === k} onClick={() => setVer(k)}
            className={`rounded-lg border p-3 text-left text-xs text-slate-400 transition-colors hover:border-slate-600 ${ver === k ? 'border-sky-600 bg-slate-800' : 'border-slate-800 bg-slate-900'}`}>
            <span className="block text-2xl font-medium text-slate-100 tabular-nums">{D(n)}</span>{texto}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className={SELECT} value={ver} onChange={(e) => setVer(e.target.value as typeof ver)}>
          <option value="diferencia">Solo los que cambian</option>
          <option value="exportables">Todos los que se pueden mandar</option>
          <option value="todos">Todos (también los que no se mandan)</option>
          <option value="iguales">Ya iguales en Odoo</option>
          <option value="sinRegla">Con consumo y sin regla en Odoo</option>
        </select>
        <select className={SELECT} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={SELECT} value={clase} onChange={(e) => setClase(e.target.value)}>
          <option value="">Toda clase</option>
          {['A', 'B', 'C', 'Sin consumo'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className={`${SELECT} w-56`} placeholder="Buscar insumo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <span className="flex-1" />
        <LastUpdated dataUpdatedAt={q.dataUpdatedAt} />
        <button type="button" className={`${BTN} border-sky-700 text-sky-100`} disabled={!sel.size || !!enviando || !data.registroDisponible} onClick={() => setConfirmar(true)}>Mandar {sel.size || ''} a Odoo</button>
      </div>

      {confirmar && (
        <div className="rounded-lg border border-sky-700/60 bg-sky-950/30 p-3 text-xs text-slate-200">
          <p className="mb-2">Se van a cambiar <b>{elegidas.length}</b> reglas de reabastecimiento en Odoo (mínimo, máximo y múltiplo). No se crea ni se borra nada; ubicación y disparo quedan igual. Queda registrado el valor anterior de cada una y se puede deshacer desde «Últimos envíos».</p>
          <ul className="mb-2 max-h-40 overflow-y-auto text-slate-400">
            {elegidas.slice(0, 50).map((f) => <li key={f.productId}>{f.nombre.trim()}: {f.odoo ? `${D(f.odoo.min)} / ${D(f.odoo.max)} · ×${D(f.odoo.multiplo)}` : '—'} → <b className="text-slate-200">{D(f.propuesto.min)} / {D(f.propuesto.max)} · ×{D(f.propuesto.multiplo)}</b></li>)}
            {elegidas.length > 50 && <li>… y {elegidas.length - 50} más</li>}
          </ul>
          <div className="flex gap-2">
            <button type="button" className={`${BTN} border-sky-600 text-sky-100`} onClick={aplicar}>Sí, mandar a Odoo</button>
            <button type="button" className={BTN} onClick={() => setConfirmar(false)}>Cancelar</button>
          </div>
        </div>
      )}
      {enviando && <p className="text-xs text-accent-cyan">{enviando}</p>}
      {resultado && (
        <div className={`rounded border px-3 py-2 text-xs ${resultado.errores.length ? 'border-amber-700/50 bg-amber-950/30 text-amber-100' : 'border-emerald-700/50 bg-emerald-950/30 text-emerald-100'}`}>
          <p>{resultado.aviso ?? `Listo: ${resultado.actualizadas} reglas actualizadas en Odoo.`}</p>
          {resultado.errores.length > 0 && <ul className="mt-1 list-disc pl-5">{resultado.errores.map((e, i) => <li key={i}>{e.nombre}: {e.error}</li>)}</ul>}
        </div>
      )}

      <LeyendaMarcas />
      <div className="overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/60 text-xs text-slate-400">
              <th className="px-1.5 py-2"><input type="checkbox" aria-label="Elegir todos los visibles" checked={todasMarcadas} onChange={() => setSel((s) => { const n = new Set(s); for (const f of seleccionables) { if (todasMarcadas) n.delete(f.productId); else n.add(f.productId); } return n; })} /></th>
              <th className="px-1.5 py-2 text-left font-medium">Insumo</th>
              <th className="px-1.5 py-2 text-center font-medium">Clase</th>
              <th className="px-1.5 py-2 text-left font-medium">Estado</th>
              <th className="px-1.5 py-2 text-right font-medium"><Tip text="Cantidad disponible en Odoo y consumo proyectado del mes que viene (plan de Comercial × coeficiente)." className="cursor-help border-b border-dotted border-slate-600">Stock /<br />consumo mes</Tip></th>
              <th className="px-1.5 py-2 text-right font-medium"><Tip text="La regla de reabastecimiento tal como está hoy en Odoo (se lee al abrir la pestaña). Pasá el mouse para ver quién la tocó por última vez." className="cursor-help border-b border-dotted border-slate-600">Odoo hoy<br /><span className="font-normal">mín / máx · múlt.</span></Tip></th>
              <th className="px-1.5 py-2 text-right font-medium"><Tip text="Lo que calcula el plan con la política de inventario. Pasá el mouse por cada número para ver la cuenta y de dónde sale cada dato." className="cursor-help border-b border-dotted border-slate-600">Propuesto<br /><span className="font-normal">mín / máx · múlt.</span></Tip></th>
              <th className="px-1.5 py-2 text-right font-medium"><Tip text="Cuánto cambia el mínimo propuesto respecto del de Odoo." className="cursor-help border-b border-dotted border-slate-600">Cambio<br />mín.</Tip></th>
              <th className="px-1.5 py-2 text-left font-medium">Nota</th>
              <th className="px-1.5 py-2 text-left font-medium"><Tip text="Ajustar un insumo que no sigue la regla general: su lote mínimo de compra (ej. tela que se compra de a 400 m), el múltiplo, el lead time, dejar el mín/máx que tiene Odoo, poner uno propio o no mandarlo. Queda como excepción con su motivo, visible para todos." className="cursor-help border-b border-dotted border-slate-600">Ajustar</Tip></th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {filas.slice(0, 400).map((f) => {
              const c = cambioMin(f);
              const puede = f.exportable && !igual(f);
              return (
                <Fragment key={f.productId}>
                <tr className={`border-b border-slate-800/60 ${sel.has(f.productId) ? 'bg-sky-950/30' : ''}`}>
                  <td className="px-1.5 py-1.5 text-center"><input type="checkbox" disabled={!puede} checked={sel.has(f.productId)} onChange={() => marcar(f.productId)} aria-label={`Elegir ${f.nombre}`} /></td>
                  <td className="w-48 min-w-48 max-w-48 px-1.5 py-1.5 text-slate-200"><span className="flex items-center gap-1"><span className="flex w-6 shrink-0 items-center gap-1">{f.excepcion && <Punto tipo="excepcion" text={`Excepción: ${f.excepcion}`} />}{f.leadTimeReal?.masLento && <Punto tipo="tarde" text={`Llega tarde. ${f.fuentes.leadTime.detalle}`} />}</span><span className="flex min-h-[2.5em] min-w-0 items-center leading-tight"><span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]" title={`${f.nombre} · ${f.categoria} · ${f.abastecimiento} · ${f.proveedor}`}>{f.nombre}</span></span></span></td>
                  <td className="px-1.5 py-1.5 text-center"><ConFuente f={f.fuentes.clase}>{f.clase === 'Sin consumo' ? '—' : f.clase}</ConFuente></td>
                  <td className="min-w-[8.5rem] px-1.5 py-1.5 leading-tight text-slate-400">{f.estado}</td>
                  <td className="whitespace-nowrap px-1.5 py-1.5 text-right text-slate-300"><Tip text={`De: Odoo\nStock disponible hoy (free_qty: lo que hay menos lo reservado): ${D(f.stock)} ${unidadCorta(f.unidad)}.${f.ocEnCamino > 0 ? ` Además hay ${D(f.ocEnCamino)} en OC en camino, que no están sumados acá.` : ''}`} className="cursor-help border-b border-dotted border-slate-600">{D(f.stock)}</Tip> / <ConFuente f={f.fuenteConsumo}>{D(f.consumoMes)}</ConFuente></td>
                  <td className="whitespace-nowrap px-1.5 py-1.5 text-right text-slate-300">{f.odoo ? <Tip text={`Regla ${f.odoo.ubicacion}, disparo ${f.odoo.trigger}. Última modificación: ${f.odoo.modificadoPor} el ${fecha(f.odoo.modificadoEn)}.`} className="cursor-help border-b border-dotted border-slate-600">{D(f.odoo.min)} / {D(f.odoo.max)} · ×{D(f.odoo.multiplo)}</Tip> : <span className="text-slate-600">sin regla</span>}</td>
                  <td className="whitespace-nowrap px-1.5 py-1.5 text-right text-slate-100">
                    <ConFuente f={f.fuentes.minMax}>{D(f.propuesto.min)} / {D(f.propuesto.max)}</ConFuente>
                    {' · '}
                    <ConFuente f={f.fuentes.multiplo}><span className={COLOR_FUENTE[f.fuentes.multiplo.de]}>×{D(f.propuesto.multiplo)}</span></ConFuente>
                  </td>
                  <td className={`px-1.5 py-1.5 text-right ${c === null ? 'text-slate-600' : c > 0 ? 'text-accent-orange' : c < 0 ? 'text-accent-cyan' : 'text-slate-500'}`}>
                    <Tip className="cursor-help" text={!f.odoo ? 'Este insumo no tiene regla de reabastecimiento en Odoo: no hay mínimo actual con qué comparar.' : `Cambio del mínimo = (propuesto − Odoo hoy) ÷ Odoo hoy\n(${D(f.propuesto.min)} − ${D(f.odoo.min)}) ÷ ${D(f.odoo.min)} = ${c === null || !Number.isFinite(c) ? (f.odoo.min > 0 ? '—' : 'no se puede dividir: hoy el mínimo es 0') : `${c > 0 ? '+' : ''}${Math.round(c * 100)} %`}\nMáximo: Odoo ${D(f.odoo.max)} → propuesto ${D(f.propuesto.max)}. Múltiplo: Odoo ${D(f.odoo.multiplo)} → propuesto ${D(f.propuesto.multiplo)}.`}>
                      {c === null ? '—' : !Number.isFinite(c) ? 'nuevo' : `${c > 0 ? '+' : ''}${Math.round(c * 100)}%`}
                    </Tip>
                  </td>
                  <td className="px-1.5 py-1.5 leading-tight text-slate-500">
                    {!f.exportable ? f.motivoNoExportable : igual(f) ? 'Ya está igual en Odoo' : <ConFuente f={f.fuentes.leadTime}><span className={COLOR_FUENTE[f.fuentes.leadTime.de]}>lead time {f.fuentes.leadTime.de.toLowerCase()}</span></ConFuente>}
                    {f.lote > 0 && <span className="block"><ConFuente f={f.fuentes.minimoCompra}><span className={COLOR_FUENTE[f.fuentes.minimoCompra.de]}>lote {D(f.lote)} {unidadCorta(f.unidad)}</span></ConFuente></span>}
                    {f.multiplo > 1 && <span className="block"><ConFuente f={f.fuentes.multiplo}><span className={COLOR_FUENTE[f.fuentes.multiplo.de]}>de a {D(f.multiplo)}</span></ConFuente></span>}
                  </td>
                  <td className="px-1.5 py-1.5 leading-tight"><button type="button" className="text-left text-accent-orange hover:underline" onClick={() => setEspecial(especial === f.productId ? null : f.productId)}>{especial === f.productId ? 'Cerrar' : f.excepcion ? 'Editar' : 'Ajustar'}</button></td>
                </tr>
                {especial === f.productId && (
                  <tr className="border-b border-slate-800"><td colSpan={10} className="p-2">
                    <ExcepcionForm fila={f.paraExcepcion} onCerrar={() => setEspecial(null)} onGuardado={() => { setEspecial(null); setSel((s) => { const n = new Set(s); n.delete(f.productId); return n; }); void recargar(); }} />
                  </td></tr>
                )}
                </Fragment>
              );
            })}
            {filas.length === 0 && <tr><td colSpan={10} className="px-2 py-4 text-center text-xs text-slate-500">Nada para mostrar con estos filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {filas.length > 400 && <p className="text-xs text-slate-500">Se muestran los primeros 400 de {filas.length}: usá los filtros.</p>}

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-200"><Tip text="Cada envío guarda el valor anterior de cada regla. «Deshacer» las vuelve a ese valor, salvo las que alguien cambió en Odoo después (esas no se tocan)." className="cursor-help border-b border-dotted border-slate-600">Últimos envíos a Odoo</Tip></h3>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60 text-xs text-slate-400"><th className="px-2 py-1.5 text-left font-medium">Cuándo</th><th className="px-2 py-1.5 text-left font-medium">Quién</th><th className="px-2 py-1.5 text-right font-medium">Reglas</th><th className="px-2 py-1.5 text-left font-medium">Estado</th><th /></tr></thead>
            <tbody>
              {data.envios.map((e) => (
                <Fragment key={e.lote}>
                  <tr className="border-b border-slate-800/60">
                    <td className="whitespace-nowrap px-2 py-1.5 text-slate-300">{fecha(e.fecha)}</td>
                    <td className="px-2 py-1.5 text-slate-300">{e.usuario}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{e.reglas}</td>
                    <td className="px-2 py-1.5 text-xs text-slate-400">{e.deshechas === 0 ? 'Aplicado' : e.deshechas === e.reglas ? 'Deshecho' : `Deshecho en parte (${e.deshechas})`}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs">
                      <button type="button" className="mr-3 text-sky-400 hover:underline" onClick={() => setVerEnvio(verEnvio === e.lote ? null : e.lote)}>{verEnvio === e.lote ? 'Ocultar' : 'Ver detalle'}</button>
                      {e.deshechas < e.reglas && (deshacer === e.lote
                        ? <><button type="button" className="mr-2 text-accent-orange hover:underline" disabled={!!enviando} onClick={() => deshacerEnvio(e.lote)}>Sí, deshacer</button><button type="button" className="text-slate-400 hover:underline" onClick={() => setDeshacer(null)}>No</button></>
                        : <button type="button" className="text-accent-orange hover:underline" disabled={!!enviando} onClick={() => setDeshacer(e.lote)}>Deshacer</button>)}
                    </td>
                  </tr>
                  {verEnvio === e.lote && (
                    <tr className="border-b border-slate-800 bg-slate-900/50">
                      <td colSpan={5} className="px-4 py-2 text-xs text-slate-400">
                        <ul className="max-h-60 overflow-y-auto">
                          {e.detalle.map((d, i) => <li key={i} className={d.deshecho ? 'line-through opacity-60' : ''}>{d.nombre.trim()}: {D(d.antes.min)} / {D(d.antes.max)} · ×{D(d.antes.multiplo)} → {D(d.despues.min)} / {D(d.despues.max)} · ×{D(d.despues.multiplo)}</li>)}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {data.envios.length === 0 && <tr><td colSpan={5} className="px-2 py-3 text-center text-xs text-slate-500">Todavía no se mandó nada a Odoo desde acá.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function ReabastecimientoApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
