import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { leerPeriodoDeUrl } from '@/lib/mes-desde-url';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import ResumenIndicador from '@/components/shared/ResumenIndicador';
import { contarPorSemaforo, indiceGeneral, indicePorProveedor, PESO_CANTIDAD, PESO_PLAZO } from '@/lib/tablero-central/resolvers/califProveedoresCalc';
import type { CumplimientoProveedoresData, LineaCumplimiento } from '@/lib/odoo/cumplimiento-proveedores';

type EstadoPlazo = 'a-tiempo' | 'tarde' | 'sin-entregar' | 'en-plazo';
type EstadoCant = 'completa' | 'faltante' | 'sobrante';

interface LineaEval extends LineaCumplimiento {
  estado: EstadoPlazo;
  /** Días entre la fecha prometida y la 1.ª recepción (o hoy, si no llegó nada). */
  dias: number;
  primeraRecepcion: string | null;
  ultimaRecepcion: string | null;
  /** Días que el proveedor dijo que iba a tardar: pedido → fecha prometida. */
  plazoPrometido: number | null;
  /** Días que tardó en llegar: pedido → 1.ª recepción. */
  plazoReal: number | null;
  /** Recibido neto de devoluciones (= columna "Recibido" de la OC en Odoo). */
  neto: number;
  pct: number;
  cant: EstadoCant;
  /** Llegó una cantidad distinta de la pedida pero dentro de la tolerancia de cantidad. */
  dentroTol: boolean;
  /** % de cantidad que cuenta: 100 si está dentro de la tolerancia, si no el real con tope 100. */
  pctEf: number;
}

interface ResumenProveedor {
  proveedor: string;
  lineas: number;
  aTiempo: number;
  tarde: number;
  sinEntregar: number;
  pctATiempo: number;
  demoraProm: number | null;
  plazoPrometidoProm: number | null;
  plazoRealProm: number | null;
  pctCantidad: number;
  faltantes: number;
  sobrantes: number;
}

const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const pctFmt = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`);
const diasFmt = (n: number | null) => (n === null ? '—' : `${num.format(Math.round(n * 10) / 10)} d`);
const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const pctClass = (p: number | null) =>
  p === null ? 'text-slate-400' : p >= 90 ? 'text-status-green' : p >= 75 ? 'text-status-yellow' : 'text-status-red';

const plural = (n: number, palabra: string) => `${num.format(n)} ${palabra}${Math.abs(n) === 1 ? '' : 's'}`;

/** "5 días antes", "a tiempo", "1 día tarde", "vencida hace 3 días". */
function resultado(l: { estado: string; dias: number }): string {
  if (l.estado === 'sin-entregar') return `vencida hace ${plural(l.dias, 'día')}`;
  if (l.dias === 0) return 'el día justo';
  return l.dias < 0 ? `${plural(-l.dias, 'día')} antes` : `${plural(l.dias, 'día')} tarde`;
}

/** Tolerancia relativa para considerar "completa" una línea (redondeos de unidad). */
const TOL_CANT = 0.001;
const MAX_FILAS = 500;

function evaluar(l: LineaCumplimiento, hoy: string, tol: number, tolCant: number): LineaEval {
  const primeraRecepcion = l.recepciones[0]?.fecha ?? null;
  const ultimaRecepcion = l.recepciones.at(-1)?.fecha ?? null;
  let estado: EstadoPlazo;
  let dias: number;
  if (primeraRecepcion) {
    dias = diasEntre(l.fechaPrometida, primeraRecepcion);
    estado = dias <= tol ? 'a-tiempo' : 'tarde';
  } else {
    dias = diasEntre(l.fechaPrometida, hoy);
    estado = dias > tol ? 'sin-entregar' : 'en-plazo';
  }
  const neto = l.recibido - l.devuelto;
  const pct = (neto / l.prometido) * 100;
  const dif = neto - l.prometido;
  const exacta = Math.abs(dif) <= l.prometido * TOL_CANT;
  const dentroTol = !exacta && Math.abs(dif) <= l.prometido * (tolCant / 100);
  const cant: EstadoCant = exacta || dentroTol ? 'completa' : dif < 0 ? 'faltante' : 'sobrante';
  const pctEf = cant === 'completa' ? 100 : Math.min(pct, 100);
  const plazoPrometido = l.fechaPedido ? diasEntre(l.fechaPedido, l.fechaPrometida) : null;
  const plazoReal = l.fechaPedido && primeraRecepcion ? diasEntre(l.fechaPedido, primeraRecepcion) : null;
  return { ...l, estado, dias, primeraRecepcion, ultimaRecepcion, plazoPrometido, plazoReal, neto, pct, cant, dentroTol, pctEf };
}

function resumir(proveedor: string, lineas: LineaEval[]): ResumenProveedor {
  let aTiempo = 0, tarde = 0, sinEntregar = 0, demora = 0, sumPct = 0, faltantes = 0, sobrantes = 0;
  let sumPlazoProm = 0, nPlazoProm = 0, sumPlazoReal = 0, nPlazoReal = 0;
  for (const l of lineas) {
    if (l.plazoPrometido !== null) {
      sumPlazoProm += l.plazoPrometido;
      nPlazoProm++;
    }
    if (l.plazoReal !== null) {
      sumPlazoReal += l.plazoReal;
      nPlazoReal++;
    }
    if (l.estado === 'a-tiempo') aTiempo++;
    else if (l.estado === 'tarde') {
      tarde++;
      demora += l.dias;
    } else sinEntregar++;
    sumPct += l.pctEf;
    if (l.cant === 'faltante') faltantes++;
    if (l.cant === 'sobrante') sobrantes++;
  }
  const n = lineas.length;
  return {
    proveedor,
    lineas: n,
    aTiempo,
    tarde,
    sinEntregar,
    pctATiempo: n ? (aTiempo / n) * 100 : 0,
    demoraProm: tarde ? demora / tarde : null,
    plazoPrometidoProm: nPlazoProm ? sumPlazoProm / nPlazoProm : null,
    plazoRealProm: nPlazoReal ? sumPlazoReal / nPlazoReal : null,
    pctCantidad: n ? sumPct / n : 0,
    faltantes,
    sobrantes,
  };
}

/* ---------- Tabla ordenable (botón dentro del th + aria-sort en el th) ---------- */

interface Col<T> {
  key: string;
  label: string;
  tip?: string;
  num?: boolean;
  value?: (r: T) => string | number | null;
}

function useOrden<T>(filas: T[], cols: Col<T>[], inicial: { key: string; dir: 'ascending' | 'descending' }) {
  const [orden, setOrden] = useState(inicial);
  const ordenadas = useMemo(() => {
    const col = cols.find((c) => c.key === orden.key);
    if (!col?.value) return filas;
    const f = orden.dir === 'ascending' ? 1 : -1;
    const v = col.value;
    return [...filas].sort((a, b) => {
      const va = v(a), vb = v(b);
      if (va === null) return 1;
      if (vb === null) return -1;
      return f * (typeof va === 'number' && typeof vb === 'number' ? va - vb : collator.compare(String(va), String(vb)));
    });
  }, [filas, cols, orden]);
  const ordenarPor = (key: string, num?: boolean) =>
    setOrden((o) => (o.key === key ? { key, dir: o.dir === 'ascending' ? 'descending' : 'ascending' } : { key, dir: num ? 'descending' : 'ascending' }));
  return { ordenadas, orden, ordenarPor };
}

function Encabezados<T>({ cols, orden, ordenarPor }: { cols: Col<T>[]; orden: { key: string; dir: string }; ordenarPor: (k: string, n?: boolean) => void }) {
  return (
    <tr>
      {cols.map((c) => {
        const activa = orden.key === c.key;
        const label = c.tip ? (
          <Tip text={c.tip} className="cursor-help border-b border-dotted border-slate-500">
            {c.label}
          </Tip>
        ) : (
          c.label
        );
        return (
          <th
            key={c.key}
            scope="col"
            aria-sort={activa ? (orden.dir as 'ascending' | 'descending') : undefined}
            className={`whitespace-nowrap px-3 py-2 font-medium ${c.num ? 'text-right' : 'text-left'}`}
          >
            {c.value ? (
              <button
                type="button"
                onClick={() => ordenarPor(c.key, c.num)}
                className="inline-flex min-h-6 items-center gap-1 uppercase hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                {label}
                <span aria-hidden="true" className={activa ? 'text-slate-200' : 'text-slate-600'}>
                  {activa ? (orden.dir === 'ascending' ? '▲' : '▼') : '↕'}
                </span>
              </button>
            ) : (
              label
            )}
          </th>
        );
      })}
    </tr>
  );
}

function Kpi({ label, tip, value, className }: { label: string; tip: string; value: ReactNode; className?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600 text-xs uppercase tracking-wide text-slate-400">
        {label}
      </Tip>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${className ?? 'text-slate-100'}`}>{value}</p>
    </div>
  );
}

const ESTADO_LABEL: Record<EstadoPlazo, string> = {
  'a-tiempo': 'A tiempo',
  tarde: 'Tarde',
  'sin-entregar': 'Sin entregar',
  'en-plazo': 'En plazo',
};
const ESTADO_CLS: Record<EstadoPlazo, string> = {
  'a-tiempo': 'bg-emerald-500/15 text-status-green',
  tarde: 'bg-amber-500/15 text-status-yellow',
  'sin-entregar': 'bg-red-500/15 text-status-red',
  'en-plazo': 'bg-slate-700 text-slate-300',
};
const CANT_LABEL: Record<EstadoCant, string> = { completa: 'Completa', faltante: 'Faltante', sobrante: 'Sobrante' };

type FiltroDetalle = 'todas' | 'tarde' | 'sin-entregar' | 'faltante' | 'sobrante';
const FILTROS: { key: FiltroDetalle; label: string }[] = [
  { key: 'todas', label: 'Todas' },
  { key: 'tarde', label: 'Llegaron tarde' },
  { key: 'sin-entregar', label: 'Vencidas sin entregar' },
  { key: 'faltante', label: 'Con faltante' },
  { key: 'sobrante', label: 'Con sobrante' },
];

const indiceDe = (p: ResumenProveedor) => (PESO_PLAZO * p.pctATiempo + PESO_CANTIDAD * p.pctCantidad) / (PESO_PLAZO + PESO_CANTIDAD);

const COLS_PROV: Col<ResumenProveedor>[] = [
  { key: 'proveedor', label: 'Proveedor', value: (r) => r.proveedor },
  { key: 'indice', label: 'Índice', num: true, value: (r) => indiceDe(r), tip: 'Calificación del proveedor: (% a tiempo × 25 + % cantidad × 15) ÷ 40. El promedio de esta columna, sin filtros ni tolerancias, es «Calificación de proveedores» del Tablero central.' },
  { key: 'lineas', label: 'Líneas', num: true, value: (r) => r.lineas, tip: 'Líneas de OC con fecha prometida dentro del período ya vencida (o ya recibidas). Una línea = un producto pedido en una OC.' },
  { key: 'pctATiempo', label: '% a tiempo', num: true, value: (r) => r.pctATiempo, tip: 'Líneas cuya 1.ª recepción (remito validado en Odoo) fue el día prometido o antes, más la tolerancia elegida ÷ líneas evaluadas.\nLas vencidas sin entregar cuentan como no cumplidas.' },
  { key: 'tarde', label: 'Tarde', num: true, value: (r) => r.tarde, tip: 'Líneas que llegaron después de la fecha prometida (+ tolerancia).' },
  { key: 'sinEntregar', label: 'Sin entregar', num: true, value: (r) => r.sinEntregar, tip: 'Líneas con fecha prometida vencida (+ tolerancia) y ningún remito recibido todavía.' },
  { key: 'plazoPrometidoProm', label: 'Dijo que tardaba', num: true, value: (r) => r.plazoPrometidoProm, tip: 'Promedio de días entre que se confirmó la OC y la fecha prometida de entrega.' },
  { key: 'plazoRealProm', label: 'Tardó', num: true, value: (r) => r.plazoRealProm, tip: 'Promedio de días entre que se confirmó la OC y el primer remito recibido (solo líneas que llegaron).' },
  { key: 'demoraProm', label: 'Demora prom.', num: true, value: (r) => r.demoraProm, tip: 'Promedio de días de atraso de las líneas que llegaron tarde (fecha de 1.ª recepción − fecha prometida).' },
  { key: 'pctCantidad', label: '% cantidad', num: true, value: (r) => r.pctCantidad, tip: 'Cuánto mandó contra lo que prometió: promedio por línea de (cantidad recibida por remitos ÷ cantidad de la OC), con tope 100% para que un sobrante no tape un faltante.\nLas líneas dentro de la tolerancia de cantidad cuentan 100%. Lo recibido es neto de devoluciones al proveedor.' },
  { key: 'faltantes', label: 'Con faltante', num: true, value: (r) => r.faltantes, tip: 'Líneas donde lo recibido es menor a lo pedido en la OC, fuera de la tolerancia de cantidad.' },
  { key: 'sobrantes', label: 'Con sobrante', num: true, value: (r) => r.sobrantes, tip: 'Líneas donde lo recibido supera lo pedido en la OC, fuera de la tolerancia de cantidad.' },
];

const COLS_DET: Col<LineaEval>[] = [
  { key: 'oc', label: 'OC', value: (r) => r.oc },
  { key: 'proveedor', label: 'Proveedor', value: (r) => r.proveedor },
  { key: 'producto', label: 'Producto', value: (r) => r.producto },
  { key: 'fechaPedido', label: 'Se pidió', value: (r) => r.fechaPedido || null, tip: 'Fecha de confirmación de la orden de compra en Odoo (si no tiene, la fecha de la orden).' },
  { key: 'fechaPrometida', label: 'Dijeron que llegaba', value: (r) => r.fechaPrometida, tip: '"Fecha prevista" de la línea de la OC en Odoo: la fecha de entrega que se cargó al hacer el pedido. Debajo, en cuántos días después del pedido.' },
  { key: 'primeraRecepcion', label: 'Llegó', value: (r) => r.primeraRecepcion, tip: 'Fecha del primer remito de entrada (WH/IN) validado en Odoo para esta línea. Debajo, cuántos días tardó desde el pedido. Si hubo entregas parciales, también la fecha de la última.' },
  { key: 'dias', label: 'Resultado', num: true, value: (r) => r.dias, tip: 'Llegó − Dijeron que llegaba, en días. Si no llegó nada, días vencidos a hoy.' },
  { key: 'prometido', label: 'Prometido', num: true, value: (r) => r.prometido, tip: 'Cantidad de la línea de la OC, en su unidad de medida.' },
  { key: 'recibido', label: 'Mandó', num: true, value: (r) => r.neto, tip: 'Lo que entró por remitos de entrada para esta línea menos lo devuelto al proveedor, en la unidad de la OC. Es la misma cifra que la columna "Recibido" de la OC en Odoo.' },
  { key: 'dif', label: 'Diferencia', num: true, value: (r) => r.neto - r.prometido, tip: 'Mandó − Prometido. Negativo = faltante, positivo = sobrante. Si queda dentro de la tolerancia de cantidad se marca como "Cantidad aceptada".' },
  { key: 'pct', label: '%', num: true, value: (r) => r.pct, tip: 'Mandó ÷ Prometido.' },
  { key: 'remitos', label: 'Remitos' },
  { key: 'estado', label: 'Estado', value: (r) => r.estado },
];

/* ---------- App ---------- */

const hoyLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

function desdeMeses(meses: number): string {
  const [y, m] = hoyLocal().split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1 - (meses - 1), 1)).toISOString().slice(0, 10);
}

const PRESETS = [
  { meses: 1, label: 'Este mes' },
  { meses: 3, label: 'Últimos 3 meses' },
  { meses: 6, label: 'Últimos 6 meses' },
  { meses: 12, label: 'Últimos 12 meses' },
];

function CumplimientoInner() {
  const [desde, setDesde] = useState(() => desdeMeses(6));
  const [hasta, setHasta] = useState(hoyLocal);
  // Al entrar desde el Tablero central (?mes=YYYY-MM) el rango queda en el mes, trimestre o año que se estaba mirando.
  useEffect(() => {
    const p = leerPeriodoDeUrl();
    if (!p) return;
    const desdeMes = p.tipo === 'mes' ? p.mesIdx : p.tipo === 'trimestre' ? p.mesIdx - (p.mesIdx % 3) : 0;
    setDesde(new Date(Date.UTC(p.anio, desdeMes, 1)).toISOString().slice(0, 10));
    const fin = new Date(Date.UTC(p.anio, p.mesIdx + 1, 0)).toISOString().slice(0, 10);
    setHasta(fin < hoyLocal() ? fin : hoyLocal());
  }, []);
  const [tol, setTol] = useState(0);
  // Se guarda lo que se escribe como texto: con un número, al tipear "100" sobre un 0 quedaba "0100".
  const [tolCantTxt, setTolCantTxt] = useState('');
  const tolCant = Math.min(100, Math.max(0, Number(tolCantTxt) || 0));
  const [categoria, setCategoria] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroDetalle>('todas');
  const captionProv = useId();
  const captionDet = useId();

  const rangoOk = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde <= hasta;
  const query = useApiQuery<CumplimientoProveedoresData>(
    ['cumplimiento-proveedores', desde, hasta],
    `/api/cumplimiento-proveedores?desde=${desde}&hasta=${hasta}`,
    { enabled: rangoOk }
  );
  const presetActivo = PRESETS.find((p) => desde === desdeMeses(p.meses) && hasta === hoyLocal())?.meses ?? 0;
  const queryClient = useQueryClient();
  const [sincronizando, setSincronizando] = useState(false);
  const [errorSync, setErrorSync] = useState<string | null>(null);

  /** Descarta la caché del servidor (10 min) y vuelve a leer de Odoo; deja el resultado fresco en la tabla. */
  async function forzarSync() {
    setSincronizando(true);
    setErrorSync(null);
    try {
      const res = await fetch(`/api/cumplimiento-proveedores?desde=${desde}&hasta=${hasta}&refresh=1`, { headers: { Accept: 'application/json' } });
      const body = (await res.json()) as { ok: boolean; data?: CumplimientoProveedoresData; error?: string };
      if (!res.ok || !body.ok || !body.data) throw new Error(body.error ?? 'No se pudo sincronizar con Odoo.');
      queryClient.setQueryData(['cumplimiento-proveedores', desde, hasta], body.data);
    } catch (err) {
      setErrorSync(err instanceof Error ? err.message : 'No se pudo sincronizar con Odoo.');
    } finally {
      setSincronizando(false);
    }
  }

  const categorias = useMemo(
    () => [...new Set((query.data?.lineas ?? []).map((l) => l.categoria))].sort(collator.compare),
    [query.data]
  );

  const evaluadas = useMemo(() => {
    const d = query.data;
    if (!d) return [];
    const q = busqueda.trim().toLowerCase();
    return d.lineas
      .filter((l) => (!categoria || l.categoria === categoria) && (!q || l.proveedor.toLowerCase().includes(q)))
      .map((l) => evaluar(l, d.hoy, tol, tolCant))
      .filter((l) => l.estado !== 'en-plazo');
  }, [query.data, tol, tolCant, categoria, busqueda]);

  const total = useMemo(() => resumir('Total', evaluadas), [evaluadas]);

  const proveedores = useMemo(() => {
    const g = new Map<string, LineaEval[]>();
    for (const l of evaluadas) {
      const arr = g.get(l.proveedor);
      if (arr) arr.push(l);
      else g.set(l.proveedor, [l]);
    }
    return [...g].map(([p, ls]) => resumir(p, ls));
  }, [evaluadas]);

  // El número del Tablero central: siempre sobre todo el período, sin los filtros ni las tolerancias de arriba.
  const oficial = useMemo(() => {
    const provs = query.data ? indicePorProveedor(query.data.lineas, query.data.hoy) : [];
    return { n: provs.length, valor: indiceGeneral(provs), bandas: contarPorSemaforo(provs) };
  }, [query.data]);

  const prov = useOrden(proveedores, COLS_PROV, { key: 'lineas', dir: 'descending' });

  const detalleFiltrado = useMemo(
    () =>
      evaluadas.filter((l) => {
        if (sel && l.proveedor !== sel) return false;
        if (filtro === 'tarde' || filtro === 'sin-entregar') return l.estado === filtro;
        if (filtro === 'faltante' || filtro === 'sobrante') return l.cant === filtro;
        return true;
      }),
    [evaluadas, sel, filtro]
  );
  const det = useOrden(detalleFiltrado, COLS_DET, { key: 'fechaPrometida', dir: 'descending' });
  const resumenSel = sel ? proveedores.find((p) => p.proveedor === sel) : null;

  const controlCls = 'h-9 rounded border border-slate-700 bg-slate-950 px-2.5 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
  const campoCls = 'flex flex-col gap-1 text-xs text-slate-400';
  const grupoTitulo = 'text-xs font-semibold uppercase tracking-wide text-slate-500';
  const tipCls = 'cursor-help border-b border-dotted border-slate-500';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap gap-x-8 gap-y-5">
          <fieldset className="flex flex-col gap-2">
            <legend className={`${grupoTitulo} mb-2`}>
              <Tip text="Se evalúan las líneas de OC cuya fecha prometida (&quot;Fecha prevista&quot; en Odoo) cae entre estas dos fechas. Las que vencen después de hoy todavía no se pueden evaluar." className={tipCls}>
                Fecha prometida
              </Tip>
            </legend>
            <div className="flex flex-wrap items-end gap-3">
              <label className={campoCls}>
                Período
                <select
                  value={presetActivo}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    if (m) {
                      setDesde(desdeMeses(m));
                      setHasta(hoyLocal());
                    }
                  }}
                  className={`${controlCls} w-44`}
                >
                  {presetActivo === 0 && <option value={0}>Personalizado</option>}
                  {PRESETS.map((p) => (
                    <option key={p.meses} value={p.meses}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={campoCls}>
                Desde
                <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} className={controlCls} />
              </label>
              <label className={campoCls}>
                Hasta
                <input type="date" value={hasta} min={desde} max={hoyLocal()} onChange={(e) => setHasta(e.target.value)} className={controlCls} />
              </label>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2 lg:border-l lg:border-slate-800 lg:pl-8">
            <legend className={`${grupoTitulo} mb-2`}>Tolerancias</legend>
            <div className="flex flex-wrap items-end gap-3">
              <label className={campoCls}>
                <Tip text="Días de gracia sobre la fecha prometida: un remito que llega hasta N días después sigue contando a tiempo." className={tipCls}>
                  En días
                </Tip>
                <select value={tol} onChange={(e) => setTol(Number(e.target.value))} className={`${controlCls} w-36`}>
                  {[0, 1, 2, 3, 5, 7].map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? 'Sin tolerancia' : `${d} día${d > 1 ? 's' : ''}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className={campoCls}>
                <Tip text={'Margen de cantidad aceptable sobre lo pedido en la OC, para arriba y para abajo.\nCon 10%: en una línea de 100 unidades, entre 90 y 110 cuenta como completa (100% de cantidad) y no como faltante ni sobrante.'} className={tipCls}>
                  En cantidad (± %)
                </Tip>
                <span className="relative block w-32">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    inputMode="numeric"
                    placeholder="0"
                    value={tolCantTxt}
                    onChange={(e) => setTolCantTxt(e.target.value)}
                    onBlur={() => setTolCantTxt(tolCant > 0 ? String(tolCant) : '')}
                    className={`${controlCls} w-full pr-9`}
                  />
                  <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">%</span>
                </span>
              </label>
            </div>
          </fieldset>


          <div className="ml-auto flex flex-col items-end gap-2 self-end">
            <button
              type="button"
              onClick={forzarSync}
              disabled={sincronizando}
              className="flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded border border-slate-700 px-3 text-sm text-slate-300 transition-colors hover:border-brand-500 hover:text-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden" aria-hidden="true">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${sincronizando ? 'animate-spin' : ''}`}>
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
              </span>
              {sincronizando ? 'Sincronizando…' : 'Forzar sincronización'}
            </button>
            <LastUpdated dataUpdatedAt={query.dataUpdatedAt} />
          </div>
        </div>
        {errorSync && (
          <p role="alert" className="text-xs text-red-400">
            {errorSync}
          </p>
        )}
        <fieldset className="flex flex-col gap-2 border-t border-slate-800 pt-4">
            <legend className={`${grupoTitulo} mb-2`}>Filtrar por</legend>
            <div className="flex flex-wrap items-end gap-3">
              <label className={campoCls}>
                Categoría de producto
                <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className={`${controlCls} w-56`}>
                  <option value="">Todas</option>
                  {categorias.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className={campoCls}>
                Proveedor
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar…"
                  className={`${controlCls} w-52 placeholder:text-slate-500`}
                />
              </label>
            </div>
          </fieldset>
      </div>

      {rangoOk ? (
        query.data && (
          <p className="-mt-3 text-sm text-slate-400">
            Líneas con fecha prometida del <span className="font-medium text-slate-200">{fecha(query.data.desde)}</span> al{' '}
            <span className="font-medium text-slate-200">{fecha(query.data.hasta)}</span>
            {tol > 0 && ` · tolerancia de ${tol} día${tol > 1 ? 's' : ''}`}
            {tolCant > 0 && ` · cantidad aceptada ±${tolCant}%`} · datos de Odoo al {fecha(query.data.hoy)}
          </p>
        )
      ) : (
        <p className="rounded border border-amber-900 bg-amber-950/40 p-3 text-sm text-amber-200">
          Revisá las fechas: "desde" tiene que ser anterior o igual a "hasta".
        </p>
      )}

      {query.isError && (
        <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
          No se pudieron cargar los datos: {(query.error as Error).message}
        </p>
      )}

      {query.isLoading ? (
        <div className="h-64 w-full animate-pulse-slow rounded-lg bg-slate-800/60" />
      ) : (
        <>
          {query.data && (
            <ResumenIndicador
              titulo="Calificación de proveedores"
              tip="Promedio simple del índice de cada proveedor en el período elegido."
              real={(oficial.valor ?? 0) * oficial.n}
              base={oficial.n * 100}
              objetivo={85}
              cuenta={
                <>
                  <p className="tabular-nums">
                    Promedio de <b className="text-slate-100">{num.format(oficial.n)}</b> proveedores
                  </p>
                  <p className="text-xs tabular-nums text-slate-500">
                    {oficial.bandas.rojo} con menos de 70% · {oficial.bandas.amarillo} entre 70 y 79% · {oficial.bandas.verde} con 80% o más
                  </p>
                </>
              }
            >
              Cruza cada línea de orden de compra contra sus remitos de entrada. Cada proveedor saca un índice (entrega a tiempo 25 + cantidad 15, sobre
              40) y todos pesan igual, tengan 1 línea o 100: por eso no coincide con «Entrega a tiempo» de abajo, que suma líneas. Calidad, precio y
              servicio todavía no se miden. No usa los filtros ni las tolerancias.
            </ResumenIndicador>
          )}

          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Entrega a tiempo"
              tip={'Líneas de OC cuya 1.ª recepción fue el día prometido o antes (+ tolerancia) ÷ líneas evaluadas.\nFecha prometida = "Fecha prevista" de la línea de la OC. Fecha de recepción = validación del remito WH/IN en Odoo.'}
              value={pctFmt(total.lineas ? total.pctATiempo : null)}
              className={pctClass(total.lineas ? total.pctATiempo : null)}
            />
            <Kpi
              label="Cantidad entregada"
              tip="Promedio por línea de (cantidad recibida por remitos, neta de devoluciones ÷ cantidad de la OC), con tope 100% por línea. Las líneas dentro de la tolerancia de cantidad cuentan 100%. Las vencidas sin entregar cuentan 0%."
              value={pctFmt(total.lineas ? total.pctCantidad : null)}
              className={pctClass(total.lineas ? total.pctCantidad : null)}
            />
            <Kpi
              label="Líneas evaluadas"
              tip="Líneas de órdenes de compra confirmadas, con fecha prometida en el período y ya vencida (o ya recibidas). No incluye servicios ni líneas todavía en plazo."
              value={num.format(total.lineas)}
            />
            <Kpi
              label="Vencidas sin entregar"
              tip="Líneas con fecha prometida pasada (+ tolerancia) sin ningún remito recibido."
              value={num.format(total.sinEntregar)}
              className={total.sinEntregar ? 'text-status-red' : 'text-slate-100'}
            />
          </section>

          <section
            className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900"
            role="region"
            aria-labelledby={captionProv}
            tabIndex={0}
          >
            <table className="w-full min-w-[64rem] text-sm">
              <caption id={captionProv} className="px-4 pt-3 text-left text-sm font-semibold text-slate-100">
                Cumplimiento por proveedor{' '}
                <span className="font-normal text-slate-500">— tocá un proveedor para ver sus líneas</span>
              </caption>
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <Encabezados cols={COLS_PROV} orden={prov.orden} ordenarPor={prov.ordenarPor} />
              </thead>
              <tbody className="divide-y divide-slate-800">
                {prov.ordenadas.map((p) => {
                  const activa = sel === p.proveedor;
                  return (
                    <tr key={p.proveedor} className={activa ? 'bg-brand-500/15' : 'hover:bg-slate-800/40'}>
                      <th scope="row" className="px-3 py-2 text-left font-medium">
                        <button
                          type="button"
                          aria-pressed={activa}
                          onClick={() => setSel(activa ? null : p.proveedor)}
                          className="text-left text-slate-100 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
                        >
                          {p.proveedor}
                        </button>
                      </th>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-100">{pctFmt(indiceDe(p))}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(p.lineas)}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${pctClass(p.pctATiempo)}`}>{pctFmt(p.pctATiempo)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(p.tarde)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${p.sinEntregar ? 'text-status-red' : 'text-slate-500'}`}>{num.format(p.sinEntregar)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{diasFmt(p.plazoPrometidoProm)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${p.plazoRealProm !== null && p.plazoPrometidoProm !== null && p.plazoRealProm > p.plazoPrometidoProm ? 'text-status-yellow' : 'text-slate-300'}`}>{diasFmt(p.plazoRealProm)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{diasFmt(p.demoraProm)}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${pctClass(p.pctCantidad)}`}>{pctFmt(p.pctCantidad)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(p.faltantes)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{num.format(p.sobrantes)}</td>
                    </tr>
                  );
                })}
                {prov.ordenadas.length === 0 && (
                  <tr>
                    <td colSpan={COLS_PROV.length} className="px-4 py-6 text-center text-slate-500">
                      No hay líneas de compra vencidas en el período con estos filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Detalle — {sel ?? 'todos los proveedores'}
                </h3>
                {sel && (
                  <button type="button" onClick={() => setSel(null)} className="rounded px-2 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100">
                    Ver todos ✕
                  </button>
                )}
                {resumenSel && (
                  <span className="text-xs text-slate-400">
                    {pctFmt(resumenSel.pctATiempo)} a tiempo · {pctFmt(resumenSel.pctCantidad)} de la cantidad
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar líneas">
                {FILTROS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={filtro === f.key}
                    onClick={() => setFiltro(f.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${filtro === f.key ? 'bg-brand-500/20 text-slate-50' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[32rem] overflow-auto" role="region" aria-labelledby={captionDet} tabIndex={0}>
              <table className="w-full min-w-[80rem] text-sm">
                <caption id={captionDet} className="sr-only">
                  Líneas de orden de compra contra remitos recibidos
                </caption>
                <thead className="sticky top-0 z-10 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                  <Encabezados cols={COLS_DET} orden={det.orden} ordenarPor={det.ordenarPor} />
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {det.ordenadas.slice(0, MAX_FILAS).map((l) => {
                    const dif = l.neto - l.prometido;
                    return (
                      <tr key={l.id} className="align-top hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-3 py-1.5 text-slate-100">{l.oc}</td>
                        <td className="px-3 py-1.5 text-slate-300">{l.proveedor}</td>
                        <td className="px-3 py-1.5 text-slate-300">
                          {l.producto}
                          <span className="block text-xs text-slate-500">{l.categoria}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-slate-300">{fecha(l.fechaPedido || null)}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-slate-300">
                          {fecha(l.fechaPrometida)}
                          {l.plazoPrometido !== null && (
                            <span className={`block text-xs ${l.plazoPrometido <= 0 ? 'text-status-yellow' : 'text-slate-500'}`}>
                              {l.plazoPrometido < 0 ? 'antes de confirmar la OC' : l.plazoPrometido === 0 ? 'el mismo día del pedido' : `en ${plural(l.plazoPrometido, 'día')}`}
                            </span>
                          )}
                        </td>
                        <td className={`whitespace-nowrap px-3 py-1.5 ${l.estado === 'tarde' ? 'text-status-yellow' : l.estado === 'sin-entregar' ? 'text-status-red' : 'text-slate-300'}`}>
                          {l.primeraRecepcion ? fecha(l.primeraRecepcion) : 'No llegó'}
                          {l.plazoReal !== null && <span className="block text-xs text-slate-500">tardó {plural(l.plazoReal, 'día')}</span>}
                          {l.ultimaRecepcion && l.ultimaRecepcion !== l.primeraRecepcion && (
                            <span className="block text-xs text-slate-500">última {fecha(l.ultimaRecepcion)}</span>
                          )}
                        </td>
                        <td className={`whitespace-nowrap px-3 py-1.5 text-right ${l.dias > tol ? 'text-status-red' : 'text-status-green'}`}>
                          {resultado(l)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-300">
                          {num.format(l.prometido)} <span className="text-xs text-slate-500">{l.uom}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-200">
                          {num.format(l.neto)}
                          {l.devuelto > 0 && (
                            <span className="block text-xs text-status-yellow">
                              entró {num.format(l.recibido)}, devuelto {num.format(l.devuelto)}
                            </span>
                          )}
                        </td>
                        <td className={`px-3 py-1.5 text-right tabular-nums ${l.cant === 'faltante' ? 'text-status-red' : l.cant === 'sobrante' ? 'text-status-yellow' : 'text-slate-500'}`}>
                          {l.cant === 'completa' && !l.dentroTol ? '0' : `${dif > 0 ? '+' : ''}${num.format(dif)}`}
                        </td>
                        <td className={`px-3 py-1.5 text-right tabular-nums ${pctClass(Math.min(l.pct, 100))}`}>{pctFmt(l.pct)}</td>
                        <td className="px-3 py-1.5 text-xs text-slate-400">
                          {l.recepciones.length === 0
                            ? '—'
                            : l.recepciones.map((r, i) => (
                                <span key={i} className="block whitespace-nowrap">
                                  {r.remito} · {fecha(r.fecha)} · {num.format(r.cantidad)}
                                </span>
                              ))}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${ESTADO_CLS[l.estado]}`}>{ESTADO_LABEL[l.estado]}</span>
                          {l.cant !== 'completa' && <span className="mt-1 block whitespace-nowrap text-xs text-slate-400">{CANT_LABEL[l.cant]}</span>}
                          {l.dentroTol && <span className="mt-1 block whitespace-nowrap text-xs text-slate-400">Cantidad aceptada</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {det.ordenadas.length === 0 && (
                    <tr>
                      <td colSpan={COLS_DET.length} className="px-4 py-6 text-center text-slate-500">
                        Ninguna línea coincide con el filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {det.ordenadas.length > MAX_FILAS && (
              <p className="text-xs text-slate-500">
                Se muestran {MAX_FILAS} de {num.format(det.ordenadas.length)} líneas. Elegí un proveedor o un filtro para acotar.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function CumplimientoProveedoresApp() {
  return (
    <QueryProvider>
      <CumplimientoInner />
    </QueryProvider>
  );
}
