import { useEffect, useMemo, useState } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import { BLOQUES_CATALOGO } from '@/lib/espumado-catalogo';
import { evaluarLimite, type EstadoLimite, type LimiteEspumado, type PlanFila } from '@/lib/espumado-plan';
import type { PlanLinea, PlanOrigen } from '@/lib/supabase/espumado-plan';
import type { CorteIgnorada, CorteLinea } from '@/lib/espumado-corte-sheet';

interface PlanResult {
  desde: string;
  hasta: string;
  dias: string[];
  stockAl: string;
  disponible: boolean;
  stockDisponible: boolean;
  lineas: PlanLinea[];
  corte: {
    origen: 'hoja' | 'web';
    error: string | null;
    url: string;
    lineas: CorteLinea[];
    ignoradas: CorteIgnorada[];
    diasEnHoja: string[];
  };
  plan: PlanFila[];
}

type Linea = Omit<PlanLinea, 'fecha'> & { fecha: string };

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const MAX_DIAS = 7;
const TIPOS = [...new Set(BLOQUES_CATALOGO.map((b) => b.tipo))];
const medidasDe = (tipo: string) => BLOQUES_CATALOGO.filter((b) => b.tipo === tipo).map((b) => b.medida);

function hoyLocal(): string {
  const d = new Date();
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 10);
}

function sumarDia(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
function etiquetaDia(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return `${DIAS[dow]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

const inputCls =
  'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';

function EditorLineas({
  titulo,
  ayuda,
  origen,
  fecha,
  lineas,
  conProducto,
  onChange,
}: {
  titulo: string;
  ayuda: string;
  origen: PlanOrigen;
  fecha: string;
  lineas: Linea[];
  conProducto: boolean;
  onChange: (nuevas: Linea[]) => void;
}) {
  const [producto, setProducto] = useState('');
  const [colchones, setColchones] = useState('');
  const [tipo, setTipo] = useState(TIPOS[0]!);
  const [medida, setMedida] = useState(medidasDe(TIPOS[0]!)[0]!);
  const [bloques, setBloques] = useState('');

  const propias = lineas.filter((l) => l.origen === origen && l.fecha === fecha);
  const totalBloques = propias.reduce((a, l) => a + l.bloques, 0);

  function agregar() {
    const n = Math.trunc(Number(bloques));
    if (!n || n < 1) return;
    onChange([
      ...lineas,
      { fecha, origen, producto: producto.trim(), colchones: Math.max(0, Math.trunc(Number(colchones)) || 0), tipo, medida, bloques: n },
    ]);
    setProducto('');
    setColchones('');
    setBloques('');
  }

  function quitar(l: Linea) {
    onChange(lineas.filter((x) => x !== l));
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-200">{titulo}</h3>
        <span className="text-xs text-slate-400" title="Suma de los bloques cargados en esta lista">
          {nf.format(totalBloques)} bloques
        </span>
      </div>
      <p className="mb-3 text-xs text-slate-500">{ayuda}</p>

      <div className="flex flex-wrap items-end gap-2">
        {conProducto && (
          <>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Producto a cortar
              <input
                value={producto}
                onChange={(e) => setProducto(e.target.value)}
                placeholder="ESPUMA COMFORT 140x190"
                className={`${inputCls} w-52`}
                title="Solo informativo: el nombre del colchón o espuma que se corta, como en la planilla de corte"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Colchones
              <input
                inputMode="numeric"
                value={colchones}
                onChange={(e) => /^\d*$/.test(e.target.value) && setColchones(e.target.value)}
                placeholder="0"
                className={`${inputCls} w-20 text-right`}
                title="Cuántos se cortan de ese producto (columna B de la planilla de corte). No entra en el cálculo, queda de referencia"
              />
            </label>
          </>
        )}
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Tipo de bloque
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value);
              setMedida(medidasDe(e.target.value)[0]!);
            }}
            className={inputCls}
          >
            {TIPOS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Medida
          <select value={medida} onChange={(e) => setMedida(e.target.value)} className={inputCls}>
            {medidasDe(tipo).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Bloques
          <input
            inputMode="numeric"
            value={bloques}
            onChange={(e) => /^\d*$/.test(e.target.value) && setBloques(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && agregar()}
            placeholder="0"
            className={`${inputCls} w-20 text-right`}
          />
        </label>
        <button
          onClick={agregar}
          disabled={!bloques || Number(bloques) < 1}
          className="rounded border border-brand-500 px-3 py-1.5 text-sm text-slate-100 hover:bg-brand-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Agregar
        </button>
      </div>

      {propias.length > 0 && (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-slate-400">
            <tr>
              {conProducto && <th className="py-1 pr-2">Producto</th>}
              {conProducto && <th className="py-1 pr-2 text-right">Colch.</th>}
              <th className="py-1 pr-2">Bloque</th>
              <th className="py-1 pr-2 text-right">Bloques</th>
              <th />
            </tr>
          </thead>
          <tbody className="text-slate-300">
            {propias.map((l, i) => (
              <tr key={i} className="border-t border-slate-800/70">
                {conProducto && <td className="py-1 pr-2">{l.producto || '—'}</td>}
                {conProducto && <td className="py-1 pr-2 text-right tabular-nums">{l.colchones || ''}</td>}
                <td className="py-1 pr-2">
                  {l.tipo} <span className="text-slate-500">{l.medida}</span>
                </td>
                <td className="py-1 pr-2 text-right font-medium tabular-nums">{l.bloques}</td>
                <td className="py-1 text-right">
                  <button onClick={() => quitar(l)} className="text-slate-500 hover:text-status-red" title="Quitar esta línea">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function CorteHoja({ corte, dias, actualizando, onActualizar }: { corte: PlanResult['corte']; dias: string[]; actualizando: boolean; onActualizar: () => void }) {
  const total = corte.lineas.reduce((a, l) => a + l.bloques, 0);
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-200">Corte de poliéster · leído de la planilla de Google</h3>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-400">{nf.format(total)} bloques</span>
          <a href={corte.url} target="_blank" rel="noreferrer" className="text-brand-400 hover:underline">
            Abrir «Plan. Corte Polieter»
          </a>
          <button
            onClick={onActualizar}
            disabled={actualizando}
            className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-slate-100 disabled:opacity-40"
            title="Vuelve a leer la planilla (se guarda hasta 1 minuto)"
          >
            {actualizando ? 'Leyendo…' : 'Actualizar desde la planilla'}
          </button>
        </div>
      </div>
      <p className="mb-3 text-xs text-slate-500">
        Se lee sola de la pestaña «Plan. Corte Polieter»: no hay que volver a escribirla acá. La columna del bloque se interpreta como «cantidad color
        medida» (ej. «8 CELESTE 276» = 8 bloques 24 CELESTE 188 x 276). Si cambiás algo en la planilla, tocá «Actualizar».
      </p>

      <div className={`grid gap-4 ${dias.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {dias.map((d) => {
          const lineas = corte.lineas.filter((l) => l.fecha === d);
          const ign = corte.ignoradas.filter((l) => l.fecha === d);
          const enHoja = corte.diasEnHoja.includes(d);
          return (
            <div key={d}>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-300">
                {etiquetaDia(d)} · {nf.format(lineas.reduce((a, l) => a + l.bloques, 0))} bloques
              </h4>
              {!enHoja ? (
                <p className="rounded border border-amber-900 bg-amber-950/40 p-2 text-xs text-amber-300">
                  La planilla todavía no tiene el día {etiquetaDia(d)} (falta la fila con el nombre del día y la fecha).
                </p>
              ) : lineas.length === 0 ? (
                <p className="text-xs text-slate-500">La planilla tiene el día, pero ninguna fila con bloque.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="py-1 pr-2">Producto</th>
                      <th className="py-1 pr-2 text-right">Colch.</th>
                      <th className="py-1 pr-2" title="Lo que dice la columna del bloque en la planilla">Planilla</th>
                      <th className="py-1 pr-2" title="Cómo se interpretó: tipo y medida del catálogo">Bloque</th>
                      <th className="py-1 text-right">Bloques</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {lineas.map((l, i) => (
                      <tr key={i} className="border-t border-slate-800/70" title={l.aviso}>
                        <td className="py-1 pr-2">{l.producto}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{l.colchones || ''}</td>
                        <td className="py-1 pr-2 text-slate-500">{l.texto}</td>
                        <td className="py-1 pr-2">
                          {l.tipo} <span className="text-slate-500">{l.medida}</span>
                          {l.aviso && <span className="ml-1 text-status-yellow">⚠</span>}
                        </td>
                        <td className="py-1 text-right font-medium tabular-nums">{l.bloques}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {ign.length > 0 && (
                <ul className="mt-2 flex flex-col gap-0.5 text-xs text-slate-500">
                  {ign.map((g, i) => (
                    <li key={i} title={g.motivo}>
                      No se suma: {g.producto} → «{g.texto}»
                    </li>
                  ))}
                </ul>
              )}
              {lineas.filter((l) => l.aviso).map((l, i) => (
                <p key={i} className="mt-1 text-xs text-status-yellow">
                  ⚠ {l.producto}: {l.aviso}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const COLOR_LIMITE: Record<EstadoLimite, string> = {
  ok: 'text-status-green',
  cerca: 'text-status-yellow',
  pasado: 'text-status-red',
};
const TEXTO_LIMITE: Record<EstadoLimite, string> = {
  ok: 'Dentro del límite',
  cerca: 'Cerca del tope',
  pasado: 'Se pasa del límite',
};

function LimitePanel({ limite }: { limite: LimiteEspumado }) {
  const pct = Math.min(100, limite.tope ? (limite.total / limite.tope) * 100 : 0);
  const barra = limite.estado === 'ok' ? 'bg-status-green' : limite.estado === 'cerca' ? 'bg-status-yellow' : 'bg-status-red';
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-200">Límite de espumado</h3>
        <span
          className={`text-sm font-semibold ${COLOR_LIMITE[limite.estado]}`}
          title="Verde hasta el 90 % del tope, amarillo hasta el tope y rojo si lo pasa. No recorta el plan: solo avisa."
        >
          {TEXTO_LIMITE[limite.estado]}
        </span>
      </div>
      <p className="mb-3 text-xs text-slate-500">
        Regla de la planilla «LIMITES - ALERTA DE CANTIDAD A PRODUCIR»: 70 bloques cada dos días de corte (35 por día), con alerta al 90 % (63). Para{' '}
        {limite.dias} {limite.dias === 1 ? 'día' : 'días'} el tope es de {nf.format(limite.tope)} y la alerta de {nf.format(Math.round(limite.operativo))}.
      </p>
      <div className="mb-3 flex items-center gap-3">
        <span className="w-40 shrink-0 text-sm text-slate-300" title="Total a producir de la tabla de abajo (corte + kanban + agrega + venta)">
          Total a producir
        </span>
        <div className="relative h-3 flex-1 rounded bg-slate-800">
          <div className={`h-3 rounded ${barra}`} style={{ width: `${pct}%` }} />
          <div
            className="absolute top-0 h-3 border-l border-slate-300"
            style={{ left: `${limite.tope ? (limite.operativo / limite.tope) * 100 : 0}%` }}
            title={`Alerta al 90 %: ${nf.format(Math.round(limite.operativo))} bloques`}
          />
        </div>
        <span className="w-28 shrink-0 text-right text-sm tabular-nums text-slate-200">
          {nf.format(limite.total)} / {nf.format(limite.tope)}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {limite.partes.map((p) => (
          <div key={p.nombre} className="rounded border border-slate-800 bg-slate-950/40 p-2" title={p.ayuda}>
            <p className="text-xs text-slate-400">{p.nombre}</p>
            <p className={`text-sm font-semibold tabular-nums ${COLOR_LIMITE[p.estado]}`}>
              {nf.format(p.valor)} <span className="font-normal text-slate-500">/ {nf.format(Math.round(p.limite * 10) / 10)}</span>
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function imprimir(dias: string[], filas: PlanFila[], limite: LimiteEspumado, totalKg: number) {
  const w = window.open('', '_blank');
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const corto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const cabDias = dias.map((d) => `<th>Corte ${corto(d)}</th>`).join('');
  const body = filas
    .map(
      (f) =>
        `<tr><td>${esc(f.tipo)}</td><td>${esc(f.medida)}</td>${f.corte.map((n) => `<td class="n">${n || ''}</td>`).join('')}<td class="n">${f.kanban || ''}</td><td class="n">${f.agrega || ''}</td><td class="n">${f.venta || ''}</td><td class="n t">${f.total}</td></tr>`
    )
    .join('');
  const total = filas.reduce((a, f) => a + f.total, 0);
  const emitido = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });
  const vigencia = dias.length === 1 ? etiquetaDia(dias[0]!) : `${etiquetaDia(dias[0]!)} al ${etiquetaDia(dias[dias.length - 1]!)}`;
  const color = limite.estado === 'ok' ? '#1a7f37' : limite.estado === 'cerca' ? '#9a6700' : '#cf222e';
  const partes = limite.partes.map((p) => `${esc(p.nombre)}: ${p.valor} / ${Math.round(p.limite * 10) / 10}`).join(' · ');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Plan de espumado</title>
<style>body{font-family:Arial,sans-serif;margin:24px;color:#111}.cab{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px}
.cab img{height:44px}.cab h1{font-size:20px;margin:0 0 2px}.cab p{margin:0;font-size:12px;color:#444;text-align:right}p.s{margin:4px 0;color:#333;font-size:13px}
table{border-collapse:collapse;width:100%;font-size:14px;margin-top:8px}th,td{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eee}
.n{text-align:right}.t{font-weight:bold}tfoot td{font-weight:bold;background:#f3f3f3}.lim{font-weight:bold;color:${color}}</style></head><body>
<div class="cab"><div><img src="${location.origin}/Logo FL.svg" alt="Frontera Living" onerror="this.style.display='none'"><h1>Plan de espumado</h1></div>
<p><b>Fecha de vigencia:</b> ${esc(vigencia)}<br>Emitido: ${esc(emitido)}</p></div>
<p class="s">${total} bloques · ${nf.format(totalKg)} kg · <span class="lim">${esc(TEXTO_LIMITE[limite.estado])}: ${total} de ${limite.tope} (alerta ${Math.round(limite.operativo)})</span></p>
<p class="s">${partes}</p>
<table><thead><tr><th>Tipo</th><th>Medida</th>${cabDias}<th>Kanban</th><th>Agrega</th><th>Venta</th><th>Total a producir</th></tr></thead>
<tbody>${body}</tbody><tfoot><tr><td colspan="${dias.length + 5}">Total</td><td class="n">${total}</td></tr></tfoot></table>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
  w.document.close();
}

export default function EspumadoPlanPanel() {
  const [desde, setDesde] = useState(() => sumarDia(hoyLocal(), 1));
  const [hasta, setHasta] = useState(() => sumarDia(hoyLocal(), 2));
  const dias = useMemo(() => {
    const out: string[] = [];
    for (let d = desde; d <= hasta && out.length < MAX_DIAS; d = sumarDia(d, 1)) out.push(d);
    return out;
  }, [desde, hasta]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [soloConPlan, setSoloConPlan] = useState(true);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const query = useApiQuery<PlanResult>(['espumado-plan', desde, hasta], `/api/espumado-plan?desde=${desde}&hasta=${hasta}`);
  const data = query.data;

  useEffect(() => {
    if (!data || data.desde !== desde || data.hasta !== hasta) return;
    setLineas(data.lineas);
    setSucio(false);
  }, [data, desde, hasta]);

  function cambiar(nuevas: Linea[]) {
    setLineas(nuevas);
    setSucio(true);
    setAviso(null);
  }

  // El plan se recalcula en vivo con lo que se está cargando; el stock y el ideal vienen del servidor.
  const filas = useMemo(() => {
    if (!data) return [];
    const hoja: Linea[] = data.corte.origen === 'hoja' ? data.corte.lineas.map(({ fecha, producto, colchones, tipo, medida, bloques }) => ({ fecha, origen: 'corte' as const, producto, colchones, tipo, medida, bloques })) : [];
    const todas = [...lineas, ...hoja];
    const suma = (origen: PlanOrigen, f: PlanFila, fecha: string) =>
      todas.filter((l) => l.origen === origen && l.fecha === fecha && l.tipo === f.tipo && l.medida === f.medida).reduce((a, l) => a + l.bloques, 0);
    return data.plan.map((f) => {
      const corte = data.dias.map((d) => suma('corte', f, d));
      const corteTotal = corte.reduce((a, n) => a + n, 0);
      const agrega = suma('agrega', f, data.dias[0]!);
      const venta = suma('venta', f, data.dias[0]!);
      const total = corteTotal + f.kanban + agrega + venta;
      return { ...f, corte, corteTotal, agrega, venta, total, totalKg: Math.round(total * f.kgUnidad) };
    });
  }, [data, lineas]);

  const limite = useMemo(() => evaluarLimite(filas, data?.dias.length ?? dias.length), [filas, data, dias.length]);
  const visibles = soloConPlan ? filas.filter((f) => f.total > 0) : filas;
  const totales = filas.reduce(
    (a, f) => ({ corte: a.corte + f.corteTotal, kanban: a.kanban + f.kanban, agrega: a.agrega + f.agrega, venta: a.venta + f.venta, total: a.total + f.total, kg: a.kg + f.totalKg }),
    { corte: 0, kanban: 0, agrega: 0, venta: 0, total: 0, kg: 0 }
  );

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    try {
      const porDia = dias.map((fecha) => ({
        fecha,
        lineas: lineas
          .filter((l) => l.fecha === fecha)
          .map(({ origen, producto, colchones, tipo, medida, bloques }) => ({ origen, producto, colchones, tipo, medida, bloques })),
      }));
      const res = await fetch('/api/espumado-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dias: porDia }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? 'No se pudo guardar');
      setAviso({ ok: true, texto: 'Plan guardado.' });
      await query.refetch();
    } catch (e) {
      setAviso({ ok: false, texto: (e as Error).message });
    } finally {
      setGuardando(false);
    }
  }

  function cambiarRango(nuevoDesde: string, nuevoHasta: string) {
    if (sucio && !window.confirm('Hay cambios sin guardar en este plan. ¿Descartarlos y cambiar de días?')) return;
    let h = nuevoHasta < nuevoDesde ? nuevoDesde : nuevoHasta;
    const tope = sumarDia(nuevoDesde, MAX_DIAS - 1);
    if (h > tope) h = tope;
    setDesde(nuevoDesde);
    setHasta(h);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
          <label className="flex items-center gap-2">
            Cortes de poliéster desde
            <input
              type="date"
              value={desde}
              onChange={(e) => e.target.value && cambiarRango(e.target.value, hasta < e.target.value ? sumarDia(e.target.value, 1) : hasta)}
              className={inputCls}
            />
          </label>
          <label className="flex items-center gap-2">
            hasta
            <input
              type="date"
              value={hasta}
              min={desde}
              max={sumarDia(desde, MAX_DIAS - 1)}
              onChange={(e) => e.target.value && cambiarRango(desde, e.target.value)}
              className={inputCls}
              title={`Hasta ${MAX_DIAS} días`}
            />
          </label>
          <span className="text-slate-400">
            {dias.length} {dias.length === 1 ? 'día' : 'días'}: {etiquetaDia(desde)}
            {dias.length > 1 ? ` al ${etiquetaDia(dias[dias.length - 1]!)}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
          <button
            onClick={() => imprimir(data?.dias ?? dias, filas.filter((f) => f.total > 0), limite, totales.kg)}
            disabled={totales.total === 0}
            className="rounded border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            title="Abre el plan en una hoja lista para imprimir y dárselo al espumador"
          >
            Imprimir plan
          </button>
          <button
            onClick={guardar}
            disabled={!sucio || guardando || !data?.disponible}
            className="rounded bg-brand-500 px-4 py-1.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {guardando ? 'Guardando…' : 'Guardar plan'}
          </button>
        </div>
      </div>

      {aviso && (
        <p className={`rounded border p-3 text-sm ${aviso.ok ? 'border-emerald-900 bg-emerald-950/40 text-status-green' : 'border-red-900 bg-red-950/50 text-red-300'}`}>
          {aviso.texto}
        </p>
      )}
      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}
      {data && !data.disponible && (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
          Falta crear la tabla <code>espumado_plan</code> en Supabase (el SQL está en <code>src/lib/supabase/espumado-plan.ts</code>). Mientras tanto no se
          puede guardar el plan.
        </p>
      )}

      {query.isLoading || !data ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <>
          {data.corte.origen === 'hoja' ? (
            <CorteHoja corte={data.corte} dias={data.dias} actualizando={query.isFetching} onActualizar={() => void query.refetch()} />
          ) : (
            <>
              <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-300">
                No se pudo leer la planilla «Plan. Corte Polieter» ({data.corte.error}). Mientras tanto cargá el corte a mano acá abajo.{' '}
                <button onClick={() => void query.refetch()} className="underline">Reintentar</button>
              </p>
              <div className="grid gap-4 lg:grid-cols-2">
                {data.dias.map((d) => (
                  <EditorLineas
                    key={d}
                    titulo={`Corte de poliéster · ${etiquetaDia(d)}`}
                    ayuda="Lo que se corta ese día y con qué bloque. Es lo que hoy se carga en «Plan. Corte Polieter» (ej. «8 CELESTE 276» = 8 bloques 24 CELESTE 188 x 276)."
                    origen="corte"
                    fecha={d}
                    lineas={lineas}
                    conProducto
                    onChange={cambiar}
                  />
                ))}
              </div>
            </>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <EditorLineas
              titulo="Venta de bloques"
              ayuda={`Bloques que hay que dejar listos para vender (columna «venta» de la planilla de planificación). Se guardan en el primer día del rango, ${etiquetaDia(data.dias[0]!)}.`}
              origen="venta"
              fecha={data.dias[0]!}
              lineas={lineas}
              conProducto={false}
              onChange={cambiar}
            />
            <EditorLineas
              titulo="Agregar a mano"
              ayuda="Bloques extra que decida sumar el planificador (columna «agrega»), por ejemplo para completar la capacidad de espumado del día."
              origen="agrega"
              fecha={data.dias[0]!}
              lineas={lineas}
              conProducto={false}
              onChange={cambiar}
            />
          </div>

          <LimitePanel limite={limite} />

          <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 p-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-200">Plan para el espumador</h3>
                <p className="text-xs text-slate-500">
                  Total a producir = corte de {data.dias.length === 1 ? 'el día' : `los ${data.dias.length} días`} + kanban + agrega + venta. El kanban es lo que falta para llegar al stock ideal, con el stock
                  al cierre de {etiquetaDia(data.stockAl)} (lo que se cargó en «Stock y carga»).
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={soloConPlan}
                  onChange={(e) => setSoloConPlan(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-brand-500 focus:ring-brand-500"
                />
                Solo medidas con algo para producir
              </label>
            </div>
            {!data.stockDisponible && (
              <p className="border-b border-slate-800 bg-amber-950/30 px-4 py-2 text-xs text-amber-300">
                No se pudo leer el stock cargado (falta la tabla <code>espumado_dia</code>): el kanban se calcula con stock 0.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-950/50 text-xs text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Medida</th>
                    {data.dias.map((d) => (
                      <th key={d} className="px-3 py-2 text-right" title={`Bloques que piden los cortes de poliéster del ${etiquetaDia(d)}`}>
                        Corte {d.slice(8, 10)}/{d.slice(5, 7)}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right" title="Stock final del último día cargado en «Stock y carga» (unidades)">Stock</th>
                    <th className="px-3 py-2 text-right" title="Stock ideal de la planilla «kamban»: lo que se quiere tener siempre en el depósito">Ideal</th>
                    <th className="px-3 py-2 text-right" title="Lo que falta para llegar al ideal: máximo entre 0 e ideal − stock">Kanban</th>
                    <th className="px-3 py-2 text-right" title="Lo que se agrega a mano en «Agregar a mano»">Agrega</th>
                    <th className="px-3 py-2 text-right" title="Bloques para vender cargados en «Venta de bloques»">Venta</th>
                    <th className="px-3 py-2 text-right" title="Corte de todos los días del rango + kanban + agrega + venta">Total a producir</th>
                    <th className="px-3 py-2 text-right" title="Total a producir × kg por unidad de cada medida (tabla de medidas)">Kg</th>
                  </tr>
                </thead>
                <tbody className="text-slate-200">
                  {visibles.length === 0 && (
                    <tr>
                      <td colSpan={9 + data.dias.length} className="px-3 py-6 text-center text-sm text-slate-500">
                        Todavía no hay nada para producir: cargá los cortes de poliéster arriba.
                      </td>
                    </tr>
                  )}
                  {visibles.map((f, i) => {
                    const primera = i === 0 || visibles[i - 1]!.tipo !== f.tipo;
                    const celda = (n: number) => (n ? nf.format(n) : <span className="text-slate-700">·</span>);
                    return (
                      <tr key={`${f.tipo}|${f.medida}`} className={`border-slate-800 ${primera ? 'border-t' : ''}`}>
                        <td className="px-3 py-1.5 font-medium">{primera ? f.tipo : ''}</td>
                        <td className="px-3 py-1.5 text-slate-400">{f.medida}</td>
                        {f.corte.map((n, k) => (
                          <td key={k} className="px-3 py-1.5 text-right tabular-nums">{celda(n)}</td>
                        ))}
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{nf.format(f.stock)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{nf.format(f.ideal)}</td>
                        <td className={`px-3 py-1.5 text-right tabular-nums ${f.kanban ? 'text-status-yellow' : ''}`}>{celda(f.kanban)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{celda(f.agrega)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{celda(f.venta)}</td>
                        <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{celda(f.total)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{f.total ? nf.format(f.totalKg) : ''}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t border-slate-700 bg-slate-950/40 font-semibold">
                    <td className="px-3 py-2" colSpan={2}>
                      Total
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums" colSpan={data.dias.length}>
                      {nf.format(totales.corte)}
                    </td>
                    <td colSpan={2} />
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(totales.kanban)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(totales.agrega)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(totales.venta)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{nf.format(totales.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-400">{nf.format(totales.kg)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
