import { Fragment, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { descargarCsv } from '@/components/finanzas-test/ui';
import { ESTADOS, type CompraTipo, type Estado, type FilaInsumo, type PlanComprasMp } from '@/lib/plan-compras-mp-tipos';
import PlanComprasPolitica, { COLOR_FUENTE, ConFuente, ExcepcionForm, LeyendaMarcas, Punto } from './PlanComprasPolitica';

const M = (x: number) => (x / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hoyIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const N = (x: number) => Math.round(x).toLocaleString('es-AR');
const D = (x: number) => (Math.abs(x) >= 100 ? N(x) : (Math.round(x * 100) / 100).toLocaleString('es-AR'));
const sum = <T,>(a: T[], f: (r: T) => number) => a.reduce((s, r) => s + (f(r) || 0), 0);

export const COLOR_ESTADO: Record<Estado, string> = {
  'Bajo seguridad · hay que pedir': 'bg-red-500',
  'Bajo seguridad · cubierto con OC': 'bg-orange-400',
  'Bajo punto de pedido': 'bg-amber-400',
  'En rango': 'bg-emerald-500',
  Exceso: 'bg-sky-500',
  Agotándose: 'bg-violet-400',
  'Sin consumo': 'bg-slate-500',
  'Sin consumo ni stock': 'bg-slate-700',
  'Nuevo · sin historia': 'bg-fuchsia-500',
};
const QUE_HACER: Record<Estado, string> = {
  'Bajo seguridad · hay que pedir': 'Pedir ya: aunque llegue lo pedido no alcanza',
  'Bajo seguridad · cubierto con OC': 'Seguir que la OC llegue a tiempo',
  'Bajo punto de pedido': 'Emitir la OC',
  'En rango': 'Nada',
  Exceso: 'No comprar hasta que se consuma',
  Agotándose: 'Consumir hasta agotar (no se repone)',
  'Sin consumo': 'Decidir: vender, devolver, reutilizar o dar de baja',
  'Sin consumo ni stock': 'Nada',
  'Nuevo · sin historia': 'Cargar el coeficiente manual (MP) o el plan de venta mensual (reventa)',
};

const VISTAS = [
  ['resumen', 'Resumen (consumo del mes siguiente)'],
  ['consumo', 'Consumo (u)'],
  ['compra', 'Compra al llegar (u)'],
  ['compraPesos', 'Compra al llegar ($)'],
  ['ocEmitir', 'OC a emitir (u)'],
  ['ocEmitirPesos', 'OC a emitir ($)'],
  ['pago', 'Pago ($)'],
  ['stockCierre', 'Stock al cierre (u)'],
] as const;
type Vista = (typeof VISTAS)[number][0];

const TIP = {
  plan: 'Hoja del año del tablero «Reunión de equipo de gestión» de Odoo (Gerencia General): producción consensuada de colchones (unidades) y de sillones (unidades equivalentes), y ventas consensuadas de colchones. El mes en curso cuenta solo la parte que falta (días hábiles restantes ÷ días hábiles del mes). Si la hoja del año no existe todavía, ese mes queda en 0.',
  consumo: 'Consumo proyectado = coeficiente × driver del mes (producción de colchones, de sillones, sommier, pocket, EPS, tela living o «Mes»). Coeficiente = consumo de los últimos 4 meses cerrados en las órdenes de fabricación ÷ el driver de esos meses (o el coeficiente manual que cargó Compras). Reventa: salidas a clientes. Con método «Agotar stock» nunca supera lo que hay más lo que viene en camino.',
  clase: 'Clase ABC por consumo proyectado en pesos de todo el horizonte (consumo × costo), sobre materia prima y reventa juntas: A = el primer tramo del total acumulado, B el siguiente, C el resto (cortes en «Política de inventario»). Sin consumo = no tiene consumo proyectado. Se recalcula sola cuando cierra un mes o cambia el plan. Pasá el mouse por la clase de cada insumo para ver su % acumulado.',
  origen: 'Origen cargado en la política de Compras (Local, Brasil o China); un insumo nuevo toma el país de su primer proveedor en Odoo. «China c/ respaldo local» tiene seguridad propia.',
  seg: 'Semanas de seguridad según abastecimiento y clase (matriz de «Política de inventario»), o las de la excepción del insumo. En cero si el insumo no se repone o no tiene consumo. Seguridad en unidades = semanas × consumo semanal (consumo del mes que viene ÷ 4,33). Pasá el mouse por cada número para ver la cuenta.',
  pp: 'Punto de pedido = (lead time en semanas + seguridad en semanas) × consumo semanal. Lead time: excepción, si no el plazo de entrega del proveedor en Odoo, si no el de la planilla, si no el de la política por origen.',
  minmax: 'Para la regla de reabastecimiento de Odoo (pestaña «Mín/máx a Odoo»). Mínimo = punto de pedido. Máximo = punto de pedido + 1 mes de consumo (o los fijos de la excepción). En unidades del producto.',
  stock: 'Cantidad disponible para uso en Odoo (free_qty), la misma columna de la descarga Base de insumos. Stock en $ = unidades × costo (el manual de la política, o el estándar de Odoo).',
  oc: 'Unidades pendientes de recibir en órdenes de compra confirmadas, la misma lectura de la descarga de OC pendientes. Se reparten en los 4 primeros meses según su fecha prevista; lo vencido cuenta en el segundo mes.',
  estado: 'Se compara el stock con la seguridad y el punto de pedido, sumando las OC en camino. Exceso = supera el punto de pedido + 1 mes de consumo y el stock supera la seguridad.',
  falta: 'Lo que falta para llegar a la seguridad, en $ (solo los que están bajo seguridad).',
  sobra: 'Capital inmovilizado: todo el stock de lo que no tiene consumo o no se movió en 3 meses, más el stock físico que supera el máximo (punto de pedido + 1 mes) en los que están en exceso. Las OC en camino no cuentan: todavía no están en el depósito.',
  compra: 'Compra al llegar: lo que tiene que llegar cada mes para que la posición (stock + OC en camino − consumo) no quede por debajo de la seguridad del mes siguiente, redondeada al múltiplo y con el mínimo por compra. Solo cuenta desde el primer mes en que una compra nueva puede llegar (lead time del origen). En $ = unidades × costo.',
  ocEmitir: 'OC a emitir: la compra de cada mes corrida un lead time hacia atrás. Lo que llega en el mes m se pide en m − lead time; lo que ya no llega a tiempo se pide en el primer mes. En $ = unidades × costo.',
  pago: 'Pago ($): cuándo sale la plata. La compra de cada mes se paga según el proveedor: anticipo al emitir la OC (parte «% al emitir», como el 30 % de China), el resto a los días de la condición de pago desde la llegada; las compras en «+» suman 21 % de IVA. Incluye lo ya comprado que está en camino (con su condición real de Odoo; las OC con anticipo se consideran pagadas). La última columna es lo que se paga después del horizonte.',
  arancel: 'Arancel de importación: porcentaje que ponés vos sobre la compra en $ de Importación; se paga unos 10 días antes del embarque, o sea, en el mes de la OC. Odoo no tiene el arancel como dato separado (queda mezclado con fletes e impuestos recuperables), por eso es un supuesto a completar.',
  respaldo: 'Parte de la compra de importación que se cubre con el respaldo (local o Brasil) porque la compra principal ya no llega a tiempo: es la compra «de urgencia». En $ = unidades × costo.',
  proyectado: 'Stock al cierre de cada mes × costo vigente, suponiendo que se compra solo según la política: el exceso baja a medida que se consume.',
  quiebre: 'Meses que cubre el stock más lo ya pedido sin compras nuevas, contra el lead time del origen. «No llega a tiempo»: se termina antes de que pueda llegar una compra nueva (aun con el respaldo). «Requiere compra urgente al respaldo»: solo llega a tiempo el respaldo local o de Brasil. Mes de quiebre = primer mes sin cobertura.',
  motivo: 'Por qué está inmovilizado el capital: sin movimiento en 3 meses, línea discontinuada, exceso que no se absorbe con el consumo de un año, o exceso que se absorbe consumiendo (baja solo si no se compra más).',
  tipo: 'Compras «+» (con IVA, OC en Frontera Living), «−» (OC sin IVA, que se facturan en la compañía Presupuesto) e Importación (China y Brasil). Sale de la hoja Proveedores de la planilla; el proveedor es el primero de Odoo.',
};

export function Th({ tip, children, className = '' }: { tip?: string; children: React.ReactNode; className?: string }) {
  return (
    <th className={`whitespace-nowrap px-2 py-2 text-xs font-medium text-slate-400 ${className}`}>
      {tip ? <Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{children}</Tip> : children}
    </th>
  );
}

function Kpi({ label, value, nota, tip }: { label: string; value: string; nota?: string; tip: string }) {
  return (
    <Tip text={tip} className="block h-full cursor-help">
      <div className="flex h-full flex-col gap-1 rounded-lg border border-slate-800 bg-slate-900 p-3">
        <span className="truncate text-xs text-slate-400">{label}</span>
        <span className="text-2xl font-medium tabular-nums text-slate-100">{value}</span>
        <span className="line-clamp-2 min-h-8 text-xs leading-4 text-slate-400">{nota ?? ''}</span>
      </div>
    </Tip>
  );
}

const SELECT = 'rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200';
/** Compra y OC a emitir en $: cada parte al precio de su proveedor (principal y respaldo), no al costo. */
const sumaAnio = (v: number[], idx: number[]) => idx.reduce((s, i) => s + (v[i] ?? 0), 0);

function Contenido() {
  const qc = useQueryClient();
  const q = useApiQuery<PlanComprasMp>(['plan-compras-mp'], '/api/plan-compras-mp');
  const [forzando, setForzando] = useState(false);
  const [tipo, setTipo] = useState('todo');
  const [categoria, setCategoria] = useState('');
  const [clase, setClase] = useState('');
  const [origen, setOrigen] = useState('');
  const [compraTipo, setCompraTipo] = useState('');
  const [estado, setEstado] = useState('');
  const [buscar, setBuscar] = useState('');
  const [vista, setVista] = useState<Vista>('resumen');
  const [limite, setLimite] = useState(150);
  const [arancelPct, setArancelPct] = useState(() => (typeof window === 'undefined' ? '' : window.localStorage.getItem('plan-mp-arancel') ?? ''));
  const aranc = Math.max(0, Number(arancelPct.replace(',', '.')) || 0) / 100;
  const [abierto, setAbierto] = useState<number | null>(null);
  const [excepcionDe, setExcepcionDe] = useState<number | null>(null);
  const [verCat, setVerCat] = useState<'pesos' | 'unidades' | 'ambos'>('pesos');
  const [catAbiertas, setCatAbiertas] = useState<Set<string>>(new Set());
  const [todasOc, setTodasOc] = useState(false);
  const [buscarDetalle, setBuscarDetalle] = useState('');
  const recalcular = () => { void qc.invalidateQueries({ queryKey: ['plan-compras-mp'] }); };

  const forzar = async () => {
    setForzando(true);
    try {
      const r = await fetch('/api/plan-compras-mp?refresh=1');
      const j = await r.json();
      qc.setQueryData(['plan-compras-mp'], j?.data ?? j);
    } finally {
      setForzando(false);
    }
  };

  const data = q.data;
  const categorias = useMemo(() => [...new Set((data?.filas ?? []).filter((f) => tipo === 'todo' || f.tipo === tipo).map((f) => f.categoria))].sort((a, b) => a.localeCompare(b, 'es')), [data, tipo]);
  const sinEstado = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    return (data?.filas ?? []).filter(
      (f) => (tipo === 'todo' || f.tipo === tipo) && (!categoria || f.categoria === categoria) && (!clase || f.clase === clase) && (!origen || f.origen === origen) && (!compraTipo || f.compraTipo === compraTipo) && (!t || f.nombre.toLowerCase().includes(t)),
    );
  }, [data, tipo, categoria, clase, origen, compraTipo, buscar]);
  // Los totales por estado se miran sin el filtro de estado: sirven justamente para elegirlo.
  const filas = useMemo(() => (estado ? sinEstado.filter((f) => f.estado === estado) : sinEstado), [sinEstado, estado]);
  /** Solo para la tabla del detalle: filtra por nombre o categoría sin tocar el resto de la pantalla. */
  const filasDetalle = useMemo(() => {
    const t = buscarDetalle.trim().toLowerCase();
    return t ? filas.filter((f) => f.nombre.toLowerCase().includes(t) || f.categoria.toLowerCase().includes(t)) : filas;
  }, [filas, buscarDetalle]);

  if (q.isLoading && !data) return <p className="text-sm text-slate-400">Leyendo el plan y los insumos de Odoo… puede tardar un minuto la primera vez.</p>;
  if (q.error && !data) return <p className="text-sm text-red-400">No se pudo leer: {String((q.error as Error).message)}</p>;
  if (!data) return null;

  const meses = data.meses;
  const nm = meses.length;
  const anioFin = meses[nm - 1]!.mes.slice(0, 4);
  const idxAnio = meses.map((m, i) => (m.mes.slice(0, 4) === anioFin ? i : -1)).filter((i) => i >= 0);
  const enAnio = (v: number[]) => idxAnio.reduce((s, i) => s + (v[i] ?? 0), 0);
  const conPolitica = filas.filter((f) => f.clase !== 'Sin consumo');
  const dentro = conPolitica.filter((f) => f.estado === 'En rango' || f.estado === 'Bajo punto de pedido').length;
  const hoy = meses[0]!;

  // Presupuesto de compras por mes (sobre lo filtrado): compra al llegar y OC a emitir, en $.
  const porMes = (campo: 'compra' | 'ocEmitir', tipoC?: CompraTipo) =>
    meses.map((_, i) => sum(filas.filter((f) => !tipoC || f.compraTipo === tipoC), (f) => f[campo === 'compra' ? 'compraPesos' : 'ocEmitirPesos'][i] ?? 0));
  // Pago ($) por mes + lo que se paga después del horizonte (último valor).
  const pagoPorMes = (tipoC?: CompraTipo) =>
    Array.from({ length: nm + 1 }, (_, i) => sum(filas.filter((f) => !tipoC || f.compraTipo === tipoC), (f) => f.pago[i] ?? 0));
  // Arancel China: % sobre la compra de importación, en el mes de la OC (≈10 días antes del embarque).
  const arancelPorMes = porMes('ocEmitir', 'Importación').map((x) => x * aranc);
  const ocImp = data?.ocImportacion ?? [];
  const porClase = (c: string) => meses.map((_, i) => sum(filas.filter((f) => f.clase === c), (f) => f.compraPesos[i] ?? 0));
  const respaldoPorMes = meses.map((_, i) => sum(filas, (f) => (f.respaldo[i] ?? 0) * (f.precioRespaldo?.precioArs ?? f.costo)));
  const proyectadoPorMes = meses.map((_, i) => sum(filas, (f) => (f.stockCierre[i] ?? 0) * f.costo));
  const MOTIVOS = ['Sin movimiento 3+ meses', 'Línea discontinuada', 'Exceso que no se absorbe en un año', 'Se absorbe consumiendo'];
  const inmov = filas.filter((f) => f.sobraPesos > 0);
  const quiebres = filas.filter((f) => f.alertaQuiebre).sort((a, b) => a.mesesCubiertos - b.mesesCubiertos || a.clase.localeCompare(b.clase));
  const TIPOS: [string, CompraTipo | undefined][] = [['Total', undefined], ['Compras en +', '+'], ['Compras en −', '−'], ['Importación', 'Importación']];

  // Por categoría (sección 5 del tablero de la planilla).
  const enUnidades = (f: FilaInsumo, pesosV: number) => (f.costo > 0 ? pesosV / f.costo : 0);
  const porCategoria = [...new Set(filas.map((f) => (f.tipo === 'Reventa' ? `Reventa / ${f.categoria}` : f.categoria)))].sort((a, b) => a.localeCompare(b, 'es')).map((c) => {
    const g = filas.filter((f) => (f.tipo === 'Reventa' ? `Reventa / ${f.categoria}` : f.categoria) === c);
    const unidades = [...new Set(g.map((f) => f.unidad || 'u'))];
    return {
      c,
      stock: sum(g, (f) => f.stockPesos), sobra: sum(g, (f) => f.sobraPesos), falta: sum(g, (f) => f.faltaPesos), compra: sum(g, (f) => sumaAnio(f.compraPesos, idxAnio)),
      // Las unidades solo se suman si toda la categoría usa la misma (no se suman metros con kilos).
      unidad: unidades.length === 1 ? unidades[0]! : null,
      stockU: sum(g, (f) => f.stock), sobraU: sum(g, (f) => enUnidades(f, f.sobraPesos)), faltaU: sum(g, (f) => enUnidades(f, f.faltaPesos)), compraU: sum(g, (f) => enAnio(f.compra)),
      insumos: [...g].sort((x, y) => enAnio(y.compra) * y.costo - enAnio(x.compra) * x.costo || y.stockPesos - x.stockPesos),
    };
  });
  const marcarCat = (c: string) => setCatAbiertas((s0) => { const n = new Set(s0); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  /** Celda de la tabla por categoría según el switch: $, unidades o los dos. unidad null = mezcla de unidades (no se suman). */
  const celdaCat = (pesosV: number, u: number, unidad: string | null) => {
    const p = pesosV > 0 ? `$${N(pesosV)}` : '—';
    const corta = unidad === null ? null : (({ Unidades: 'u', Unidad: 'u', 'Unidad de Mil': 'mil u', Par: 'pares' }) as Record<string, string>)[unidad] ?? unidad;
    const uTxt = corta === null ? null : u > 0 ? `${N(u)} ${corta}` : '—';
    if (verCat === 'pesos') return p;
    if (verCat === 'unidades') return uTxt ?? <Tip text="Mezcla unidades de medida (ej. metros y kilos), así que no se suman: abrí la categoría para ver cada insumo en su unidad." className="cursor-help text-slate-500">varias</Tip>;
    return <span className="flex flex-col items-end leading-tight"><span>{p}</span><span className="text-[11px] text-slate-500">{uTxt ?? 'varias unidades'}</span></span>;
  };

  const exportarMinMax = () =>
    descargarCsv(
      'plan_compras_mp_reglas_odoo.csv',
      ['Producto', 'Ubicación', 'Cantidad mínima', 'Cantidad máxima', 'Exportar', 'Clase', 'Estado del stock', 'Proveedor'],
      filas.map((f) => [f.nombre, 'WH/Existencias', Math.round(f.minimo * 100) / 100, Math.round(f.maximo * 100) / 100, ['Bajo', 'En rango', 'Exceso'].some((p) => f.estado.startsWith(p)) ? 'Sí' : 'No', f.clase, f.estado, f.proveedor]),
    );
  const exportarPdfCompras = async () => {
    const { generarPdfComprasProyectadas, nombreArchivoComprasProyectadas } = await import('./plan-compras-mp-pdf');
    const filtros = [
      tipo === 'todo' ? 'materia prima + reventa' : tipo === 'Materia Prima' ? 'solo materia prima' : 'solo reventa',
      categoria && `categoría ${categoria}`,
      clase && `clase ${clase}`,
      origen && `origen ${origen}`,
      compraTipo && `compra ${compraTipo}`,
      estado && `estado ${estado}`,
      buscar.trim() && `búsqueda «${buscar.trim()}»`,
    ].filter(Boolean).join(' · ');
    generarPdfComprasProyectadas(meses, filas, filtros).save(nombreArchivoComprasProyectadas());
  };
  const exportarPresupuesto = () =>
    descargarCsv(
      'plan_compras_mp_presupuesto.csv',
      ['Insumo', 'Categoría', 'Origen', 'Compra (+/−/Imp.)', 'Clase', 'Costo', ...meses.map((m) => `Compra ${m.etiqueta} (u)`), ...meses.map((m) => `OC a emitir ${m.etiqueta} (u)`), ...meses.map((m) => `Compra ${m.etiqueta} ($)`), ...meses.map((m) => `Pago ${m.etiqueta} ($)`), 'Pago posterior ($)', 'Días de pago', '% al emitir la OC'],
      filas.map((f) => [f.nombre, f.categoria, f.origen, f.compraTipo, f.clase, f.costo, ...f.compra, ...f.ocEmitir, ...f.compraPesos, ...f.pago.map(Math.round), Math.round(f.diasPago), Math.round(f.pctEmitir * 100)]),
    );

  const serie = (f: FilaInsumo): number[] | null =>
    vista === 'pago' ? f.pago.slice(0, nm) : vista === 'consumo' ? f.consumo : vista === 'compra' ? f.compra : vista === 'compraPesos' ? f.compraPesos : vista === 'ocEmitir' ? f.ocEmitir : vista === 'ocEmitirPesos' ? f.ocEmitirPesos : vista === 'stockCierre' ? f.stockCierre : null;
  const enPesos = vista === 'compraPesos' || vista === 'ocEmitirPesos' || vista === 'pago';
  const porMesVista = vista !== 'resumen';
  const tipVista = vista === 'pago' ? TIP.pago : vista === 'consumo' ? TIP.consumo : vista.startsWith('compra') ? TIP.compra : vista.startsWith('ocEmitir') ? TIP.ocEmitir : TIP.stock;
  const colsBase = 12 + (porMesVista ? nm : 1);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <select className={`${SELECT} w-full`} value={tipo} onChange={(e) => { setTipo(e.target.value); setCategoria(''); }}>
          <option value="todo">Materia prima + reventa</option>
          <option value="Materia Prima">Solo materia prima</option>
          <option value="Reventa">Solo reventa</option>
        </select>
        <select className={`${SELECT} w-full`} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={`${SELECT} w-full`} value={clase} onChange={(e) => setClase(e.target.value)}>
          <option value="">Toda clase</option>
          {['A', 'B', 'C', 'Sin consumo'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={`${SELECT} w-full`} value={origen} onChange={(e) => setOrigen(e.target.value)}>
          <option value="">Todo origen</option>
          {['Local', 'Brasil', 'China'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={`${SELECT} w-full`} value={compraTipo} onChange={(e) => setCompraTipo(e.target.value)} title={TIP.tipo}>
          <option value="">Compra + / − / Imp.</option>
          {['+', '−', 'Importación'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className={`${SELECT} w-full`} placeholder="Buscar insumo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tip text="PDF para Finanzas: por cada mes, qué OC hay que emitir (insumo, proveedor, cantidad y $ estimado a costo vigente), más un resumen mes a mes con OC a emitir, compra al llegar y pago. Usa los filtros de arriba.">
          <button type="button" onClick={exportarPdfCompras} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Compras proyectadas (PDF)</button>
        </Tip>
        <button type="button" onClick={exportarPresupuesto} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Descargar presupuesto (CSV)</button>
        <button type="button" onClick={exportarMinMax} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Descargar mín/máx para Odoo (CSV)</button>
        <button type="button" onClick={forzar} disabled={forzando} title="Las lecturas de Odoo se guardan unos minutos. Este botón las descarta y vuelve a leer." className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">
          {forzando ? 'Sincronizando…' : 'Forzar sincronización'}
        </button>
        <span className="ml-auto"><LastUpdated dataUpdatedAt={q.dataUpdatedAt} /></span>
      </div>
      </div>

      {data.avisos.map((a) => <p key={a} className="rounded border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">{a}</p>)}

      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Insumos" value={N(filas.length)} nota={`${N(conPolitica.length)} con consumo proyectado`} tip="Insumos de materia prima y reventa que cumplen los filtros de arriba (los mismos de Test › Descargas de Compras: activos y archivados con stock)." />
        <Kpi label="Valor del stock" value={`$${M(sum(filas, (f) => f.stockPesos))}M`} nota="stock disponible × costo" tip={TIP.stock} />
        <Kpi label="Falta para la seguridad" value={`$${M(sum(filas, (f) => f.faltaPesos))}M`} nota={`${N(filas.filter((f) => f.estado.startsWith('Bajo seguridad')).length)} insumos bajo seguridad`} tip={TIP.falta} />
        <Kpi label={`OC a emitir ${anioFin}`} value={`$${M(sum(filas, (f) => sumaAnio(f.ocEmitirPesos, idxAnio)))}M`} nota="mes en que se pide cada OC" tip={TIP.ocEmitir} />
        <Kpi label={`Compra ${anioFin} (al llegar)`} value={`$${M(sum(filas, (f) => sumaAnio(f.compraPesos, idxAnio)))}M`} nota={`${N(sum(filas, (f) => (enAnio(f.compra) > 0 ? 1 : 0)))} insumos con compra`} tip={TIP.compra} />
        <Kpi label="Capital inmovilizado" value={`$${M(sum(filas, (f) => f.sobraPesos))}M`} nota={`${conPolitica.length ? Math.round((dentro / conPolitica.length) * 100) : 0}% de los que tienen consumo, en política`} tip={TIP.sobra} />
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-200">1. Presupuesto de compras</h3>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Concepto ($)</Th>{meses.map((m) => <Th key={m.mes} className="text-right">{m.etiqueta}</Th>)}<Th className="text-right">Total {anioFin}</Th></tr></thead>
            <tbody className="tabular-nums">
              {(['compra', 'ocEmitir'] as const).map((campo) => (
                <Fragment key={campo}>
                  <tr className="border-b border-slate-800 bg-slate-900/40"><td colSpan={nm + 2} className="px-2 py-1.5 text-xs font-semibold text-slate-300"><Tip text={campo === 'compra' ? TIP.compra : TIP.ocEmitir} className="cursor-help border-b border-dotted border-slate-600">{campo === 'compra' ? 'Compra al llegar' : 'OC a emitir (mes en que se pide)'}</Tip></td></tr>
                  {TIPOS.map(([l, t]) => {
                    const v = porMes(campo, t);
                    return (
                      <tr key={`${campo}-${l}`} className="border-b border-slate-800/60">
                        <td className={`whitespace-nowrap px-2 py-1.5 ${t ? 'pl-5 text-slate-400' : 'font-medium text-slate-200'}`}>{l}</td>
                        {v.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                        <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(v))}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
              <tr className="border-b border-slate-800 bg-slate-900/40"><td colSpan={nm + 2} className="px-2 py-1.5 text-xs font-semibold text-slate-300"><Tip text={TIP.clase} className="cursor-help border-b border-dotted border-slate-600">Compra al llegar por clase ABC y por respaldo</Tip></td></tr>
              {(['A', 'B', 'C'] as const).map((c) => {
                const v = porClase(c);
                return (
                  <tr key={`clase-${c}`} className="border-b border-slate-800/60">
                    <td className="whitespace-nowrap px-2 py-1.5 pl-5 text-slate-400">Clase {c}</td>
                    {v.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                    <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(v))}</td>
                  </tr>
                );
              })}
              <tr className="border-b border-slate-800/60">
                <td className="whitespace-nowrap px-2 py-1.5 pl-5 text-slate-400"><Tip text={TIP.respaldo} className="cursor-help border-b border-dotted border-slate-600">De eso, por respaldo (urgencia)</Tip></td>
                {respaldoPorMes.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(respaldoPorMes))}</td>
              </tr>
              <tr className="border-b border-slate-800 bg-slate-900/40"><td colSpan={nm + 2} className="px-2 py-1.5 text-xs font-semibold text-slate-300"><Tip text={TIP.proyectado} className="cursor-help border-b border-dotted border-slate-600">Inventario proyectado al cierre del mes ($)</Tip></td></tr>
              <tr className="border-b border-slate-800/60">
                <td className="whitespace-nowrap px-2 py-1.5 font-medium text-slate-200">Stock al cierre</td>
                {proyectadoPorMes.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{M(x)}</td>)}
                <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(proyectadoPorMes[nm - 1] ?? 0)}</td>
              </tr>
              <tr className="border-b border-slate-800 bg-slate-900/40"><td colSpan={nm + 2} className="px-2 py-1.5 text-xs font-semibold text-slate-300"><Tip text={TIP.pago} className="cursor-help border-b border-dotted border-slate-600">Pago (cuándo sale la plata, con IVA en las compras «+»)</Tip></td></tr>
              {TIPOS.map(([l, t]) => {
                const v = pagoPorMes(t);
                return (
                  <tr key={`pago-${l}`} className="border-b border-slate-800/60">
                    <td className={`whitespace-nowrap px-2 py-1.5 ${t ? 'pl-5 text-slate-400' : 'font-medium text-slate-200'}`}>{l}</td>
                    {v.slice(0, nm).map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                    <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(v.slice(0, nm)))}</td>
                  </tr>
                );
              })}
              {aranc > 0 && (
                <tr className="border-b border-slate-800/60">
                  <td className="whitespace-nowrap px-2 py-1.5 pl-5 text-slate-400"><Tip text={TIP.arancel} className="cursor-help border-b border-dotted border-slate-600">Arancel importación ({arancelPct}%)</Tip></td>
                  {arancelPorMes.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                  <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(arancelPorMes))}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-slate-500">Pago posterior al horizonte: ${M(pagoPorMes()[nm] ?? 0)}M. Millones de pesos, a costo vigente y sin inflación. Sobre los insumos que cumplen los filtros de arriba.</p>
        <div className="mt-3 mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>Por categoría · ver en</span>
          <span className="inline-flex overflow-hidden rounded border border-slate-700" role="group" aria-label="Ver en pesos, unidades o ambos">
            {([['pesos', 'Pesos'], ['unidades', 'Unidades'], ['ambos', 'Ambos']] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={verCat === k} onClick={() => setVerCat(k)} className={`px-3 py-1 ${verCat === k ? 'bg-slate-200 text-slate-900' : 'text-slate-300 hover:bg-slate-800'}`}>{l}</button>
            ))}
          </span>
          <span className="text-slate-500">· hacé clic en una categoría para ver sus insumos</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Categoría</Th><Th className="text-right" tip={TIP.stock}>Estamos en</Th><Th className="text-right" tip={TIP.sobra}>Inmovilizado</Th><Th className="text-right" tip={TIP.falta}>Falta</Th><Th className="text-right" tip={TIP.compra}>Compra {anioFin}</Th></tr></thead>
            <tbody className="tabular-nums">
              {porCategoria.map((c) => {
                const abierta = catAbiertas.has(c.c);
                return (
                  <Fragment key={c.c}>
                    <tr onClick={() => marcarCat(c.c)} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${abierta ? 'bg-slate-900/50' : ''}`} aria-expanded={abierta}>
                      <td className="px-2 py-1.5 text-slate-200"><span className={`mr-1.5 inline-block text-slate-500 transition-transform ${abierta ? 'rotate-90' : ''}`}>▸</span>{c.c} <span className="text-xs text-slate-500">({c.insumos.length})</span></td>
                      <td className="px-2 py-1.5 text-right">{celdaCat(c.stock, c.stockU, c.unidad)}</td>
                      <td className="px-2 py-1.5 text-right">{celdaCat(c.sobra, c.sobraU, c.unidad)}</td>
                      <td className="px-2 py-1.5 text-right">{celdaCat(c.falta, c.faltaU, c.unidad)}</td>
                      <td className="px-2 py-1.5 text-right">{celdaCat(c.compra, c.compraU, c.unidad)}</td>
                    </tr>
                    {abierta && c.insumos.map((f) => (
                      <tr key={f.productId} className="border-b border-slate-800/40 bg-slate-900/30 text-xs">
                        <td className="py-1 pl-7 pr-2 text-slate-300" title={`${f.nombre} · ${f.unidad || 'u'} · costo $${N(f.costo)}`}>{f.nombre}</td>
                        <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.stockPesos, f.stock, f.unidad || 'u')}</td>
                        <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.sobraPesos, enUnidades(f, f.sobraPesos), f.unidad || 'u')}</td>
                        <td className="px-2 py-1 text-right text-slate-300">{celdaCat(f.faltaPesos, enUnidades(f, f.faltaPesos), f.unidad || 'u')}</td>
                        <td className="px-2 py-1 text-right text-slate-300">{celdaCat(sumaAnio(f.compraPesos, idxAnio), enAnio(f.compra), f.unidad || 'u')}</td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
              <tr className="bg-slate-900/60 font-medium text-slate-100">
                <td className="px-2 py-1.5">Total</td>
                <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.stock), 0, null)}</td>
                <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.sobra), 0, null)}</td>
                <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.falta), 0, null)}</td>
                <td className="px-2 py-1.5 text-right">{celdaCat(sum(porCategoria, (c) => c.compra), 0, null)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-slate-200">Comercio exterior</h3>
          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            <Tip text={TIP.arancel} className="cursor-help border-b border-dotted border-slate-600">% arancel importación</Tip>
            <input
              className={`${SELECT} w-20`}
              inputMode="decimal"
              placeholder="0"
              value={arancelPct}
              onChange={(e) => { setArancelPct(e.target.value); try { window.localStorage.setItem('plan-mp-arancel', e.target.value); } catch { /* sin storage */ } }}
            />
          </label>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Importación ($)</Th>{meses.map((m) => <Th key={m.mes} className="text-right">{m.etiqueta}</Th>)}<Th className="text-right">Total {anioFin}</Th></tr></thead>
            <tbody className="tabular-nums">
              {([['Compra al llegar', porMes('compra', 'Importación'), TIP.compra], ['OC a emitir', porMes('ocEmitir', 'Importación'), TIP.ocEmitir], ['Pago (OC, anticipo y saldo)', pagoPorMes('Importación').slice(0, nm), TIP.pago], ...(aranc > 0 ? [['Arancel', arancelPorMes, TIP.arancel] as [string, number[], string]] : [])] as [string, number[], string][]).map(([l, v, tip]) => (
                <tr key={l} className="border-b border-slate-800/60">
                  <td className="whitespace-nowrap px-2 py-1.5 text-slate-200"><Tip text={tip} className="cursor-help border-b border-dotted border-slate-600">{l}</Tip></td>
                  {v.map((x, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{x > 0 ? M(x) : '—'}</td>)}
                  <td className="px-2 py-1.5 text-right font-medium text-slate-100">{M(enAnio(v))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-slate-500">Millones de pesos. OC de importación todavía en camino, por llegada prevista (valor a costo vigente):</p>
        <div className="mt-2 overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">OC</Th><Th className="text-left">Proveedor</Th><Th className="text-left">Insumo</Th><Th className="text-left" tip="Fecha prevista de recepción cargada en la OC de Odoo.">Llegada</Th><Th className="text-right">Pendiente (u)</Th><Th className="text-right" tip="Unidades pendientes × costo vigente del insumo.">Valor ($)</Th><Th className="text-left" tip="Condición de pago de la OC en Odoo; si dice anticipo se la considera pagada.">Condición</Th></tr></thead>
            <tbody className="tabular-nums">
              {ocImp.slice(0, todasOc ? ocImp.length : 3).map((o, i) => (
                <tr key={`${o.orden}-${i}`} className="border-b border-slate-800/60">
                  <td className="whitespace-nowrap px-2 py-1.5 text-slate-200">{o.orden}</td>
                  <td className="px-2 py-1.5 text-slate-300">{o.proveedor}</td>
                  <td className="px-2 py-1.5 text-slate-300">{o.insumo}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-slate-400">{o.llegada}</td>
                  <td className="px-2 py-1.5 text-right">{N(o.pendiente)}</td>
                  <td className="px-2 py-1.5 text-right">${N(o.valor)}</td>
                  <td className="px-2 py-1.5 text-slate-400">{o.condicion || '—'}</td>
                </tr>
              ))}
              {ocImp.length === 0 && <tr><td colSpan={7} className="px-2 py-3 text-center text-slate-500">Sin OC de importación en camino.</td></tr>}
            </tbody>
          </table>
        </div>
        {ocImp.length > 3 && (
          <button type="button" onClick={() => setTodasOc(!todasOc)} className="mt-1.5 text-xs text-sky-400 hover:underline">{todasOc ? 'Ver solo las próximas 3' : `Ver todas (${ocImp.length})`}</button>
        )}
      </section>

      <details className="group rounded-lg border border-slate-800">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-900/60">
          <span className="inline-block transition-transform group-open:rotate-90">▸</span>
          <Tip text={TIP.estado} className="cursor-help border-b border-dotted border-slate-600">2. Dónde estamos respecto de la política</Tip>
          <span className="text-xs font-normal text-slate-500">{estado ? `filtrando el detalle por «${estado}»` : 'grupos por estado del stock, alertas de quiebre y capital inmovilizado'}</span>
        </summary>
        <div className="overflow-x-auto border-t border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Grupo</Th><Th className="text-right">Insumos</Th><Th className="text-right">Stock ($)</Th><Th className="text-right" tip={TIP.falta}>Falta ($)</Th><Th className="text-right" tip={TIP.sobra}>Inmovilizado ($)</Th><Th className="text-left">Qué hay que hacer</Th></tr></thead>
            <tbody className="tabular-nums">
              {ESTADOS.map((e) => {
                const g = sinEstado.filter((f) => f.estado === e);
                const sel = estado === e;
                return (
                  <tr key={e} onClick={() => { setEstado(sel ? '' : e); setLimite(150); }} className={`cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40 ${sel ? 'bg-slate-800/70' : ''}`} title="Clic para ver solo estos insumos abajo">
                    <td className="whitespace-nowrap px-2 py-1.5 text-slate-200"><span className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm ${COLOR_ESTADO[e]}`} />{e}</td>
                    <td className="px-2 py-1.5 text-right">{N(g.length)}</td>
                    <td className="px-2 py-1.5 text-right">${M(sum(g, (f) => f.stockPesos))}M</td>
                    <td className="px-2 py-1.5 text-right">{sum(g, (f) => f.faltaPesos) > 0 ? `$${M(sum(g, (f) => f.faltaPesos))}M` : '—'}</td>
                    <td className="px-2 py-1.5 text-right">{sum(g, (f) => f.sobraPesos) > 0 ? `$${M(sum(g, (f) => f.sobraPesos))}M` : '—'}</td>
                    <td className="px-2 py-1.5 text-slate-400">{QUE_HACER[e]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <section className="border-t border-slate-800 p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-200">Alertas y capital inmovilizado</h3>
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Kpi label="Hay que pedir ya" value={N(sinEstado.filter((f) => f.estado === 'Bajo seguridad · hay que pedir').length)} nota={`$${M(sum(sinEstado.filter((f) => f.estado === 'Bajo seguridad · hay que pedir'), (f) => f.faltaPesos))}M de falta`} tip="Insumos bajo la seguridad que, aunque llegue lo ya pedido, no alcanzan." />
          <Kpi label="Clase A bajo seguridad" value={N(filas.filter((f) => f.clase === 'A' && f.estado.startsWith('Bajo seguridad')).length)} nota={`$${M(sum(filas.filter((f) => f.clase === 'A' && f.estado.startsWith('Bajo seguridad')), (f) => f.faltaPesos))}M de falta`} tip="Los insumos más importantes por consumo ($) que están por debajo de su seguridad." />
          <Kpi label="Stock negativo en Odoo" value={N(filas.filter((f) => f.stock < 0).length)} nota="insumos con cantidad disponible < 0" tip="Cantidad disponible para uso negativa en Odoo: hay consumos o entregas cargados sin ingreso." />
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left" tip={TIP.motivo}>Capital inmovilizado: motivo</Th><Th className="text-right">Insumos</Th><Th className="text-right" tip={TIP.sobra}>Inmovilizado ($)</Th><Th className="text-right">% del inmovilizado</Th></tr></thead>
            <tbody className="tabular-nums">
              {MOTIVOS.map((m) => {
                const g = inmov.filter((f) => f.motivoInmovilizado === m);
                const tot = sum(inmov, (f) => f.sobraPesos);
                return (
                  <tr key={m} className="border-b border-slate-800/60">
                    <td className="px-2 py-1.5 text-slate-200">{m}</td>
                    <td className="px-2 py-1.5 text-right">{N(g.length)}</td>
                    <td className="px-2 py-1.5 text-right">${M(sum(g, (f) => f.sobraPesos))}M</td>
                    <td className="px-2 py-1.5 text-right">{tot > 0 ? `${Math.round((sum(g, (f) => f.sobraPesos) / tot) * 100)}%` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h4 className="mb-1 mt-4 text-xs font-semibold text-slate-300"><Tip text={TIP.quiebre} className="cursor-help border-b border-dotted border-slate-600">Alertas de quiebre proyectado ({N(quiebres.length)}) — por mes de quiebre</Tip></h4>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Insumo</Th><Th className="text-left" tip={TIP.clase}>Clase</Th><Th className="text-left" tip={TIP.quiebre}>Mes de quiebre</Th><Th className="text-left" tip={TIP.quiebre}>Alerta</Th><Th className="text-right" tip={TIP.stock}>Stock (u)</Th><Th className="text-right" tip={TIP.oc}>OC en camino (u)</Th><Th className="text-right" tip={TIP.consumo}>Consumo/mes (u)</Th><Th className="text-left" tip={TIP.origen}>Origen</Th></tr></thead>
            <tbody className="tabular-nums">
              {quiebres.slice(0, 40).map((f) => (
                <tr key={f.productId} className="border-b border-slate-800/60">
                  <td className="px-2 py-1.5 text-slate-200">{f.nombre}</td>
                  <td className="px-2 py-1.5 text-slate-400">{f.clase}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-slate-300">{meses[f.mesesCubiertos]?.etiqueta ?? '—'}</td>
                  <td className="px-2 py-1.5 text-slate-300">{f.alertaQuiebre}</td>
                  <td className="px-2 py-1.5 text-right">{N(f.stock)}</td>
                  <td className="px-2 py-1.5 text-right">{N(f.ocEnCamino)}</td>
                  <td className="px-2 py-1.5 text-right">{N(f.consumo[1] ?? 0)}</td>
                  <td className="px-2 py-1.5 text-slate-400">{f.abastecimiento}</td>
                </tr>
              ))}
              {quiebres.length === 0 && <tr><td colSpan={8} className="px-2 py-3 text-center text-slate-500">Sin alertas de quiebre con estos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
        {quiebres.length > 40 && <p className="mt-1 text-xs text-slate-500">Se muestran los primeros 40 de {N(quiebres.length)}.</p>}
        </section>
      </details>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-slate-200">3. Detalle por insumo ({N(filasDetalle.length)}){estado ? ` · ${estado}` : ''}</h3>
          {estado && <button type="button" onClick={() => setEstado('')} className="text-xs text-sky-400 hover:underline">Quitar filtro de estado</button>}
          <input type="search" aria-label="Buscar insumo en el detalle" className={`${SELECT} w-64`} placeholder="Buscar insumo o categoría…" value={buscarDetalle} onChange={(e) => { setBuscarDetalle(e.target.value); setLimite(150); }} />
          <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">Ver por mes:
            <select className={SELECT} value={vista} onChange={(e) => setVista(e.target.value as Vista)}>
              {VISTAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
        <div className="mb-2"><LeyendaMarcas nuevo /></div>
        {data.sinCruce?.length > 0 && (
          <div className="mb-2 rounded border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            <Tip text="Están en la hoja de la planilla Presupuesto_MP_Compras pero no hay un producto en Odoo con ese nombre (ni con el código anterior). También pasa cuando en Odoo hay dos productos con el mismo nombre: no se puede saber cuál es. Para que entre: corregir el nombre en la planilla, reactivar el producto o dejar uno solo con ese nombre en Odoo." className="cursor-help border-b border-dotted border-amber-600">{data.sinCruce.length === 1 ? '1 insumo de la planilla no está en Odoo' : `${data.sinCruce.length} insumos de la planilla no están en Odoo`}</Tip>
            {' '}(quedan afuera del plan): {data.sinCruce.map((x, i) => <Fragment key={x.nombre}>{i > 0 && ', '}<b className="font-semibold">{x.nombre}</b>{[x.categoria, x.origen, x.metodo].filter(Boolean).length > 0 && <span className="text-amber-300/70"> ({[x.categoria, x.origen, x.metodo].filter(Boolean).join(' · ')})</span>}{x.repetidoEnOdoo?.length > 1 && <span> — en Odoo hay {x.repetidoEnOdoo.length} productos con ese nombre (ID {x.repetidoEnOdoo.join(' y ')}) y no se sabe cuál es: hay que renombrar o archivar el que sobra</span>}</Fragment>)}.
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/60">
                <Th className="text-left">Insumo</Th>
                <Th className="text-left">Categoría</Th>
                <Th className="text-left" tip={TIP.origen}>Origen</Th>
                <Th className="text-center" tip={TIP.clase}>Clase</Th>
                <Th className="text-right" tip={TIP.stock}>Stock (u)</Th>
                <Th className="text-right" tip={TIP.oc}>OC en camino (u)</Th>
                {porMesVista ? meses.map((m) => <Th key={m.mes} className="text-right" tip={tipVista}>{m.etiqueta}</Th>) : <Th className="text-right" tip={TIP.consumo}>Consumo/mes (u)</Th>}
                <Th className="text-right" tip={TIP.seg}>Seguridad (sem)</Th>
                <Th className="text-right" tip={TIP.pp}>Punto de pedido (u)</Th>
                <Th className="text-right" tip={TIP.minmax}>Mín / Máx (u)</Th>
                <Th className="text-left" tip={TIP.estado}>Estado del stock</Th>
                <Th className="text-right" tip={TIP.falta}>Falta ($)</Th>
                <Th className="text-right" tip={TIP.sobra}>Inmovilizado ($)</Th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {filasDetalle.slice(0, limite).map((f) => {
                const s = serie(f);
                const mensual = f.consumo[hoy.factor < 0.999 ? 1 : 0] ?? 0;
                return (
                  <Fragment key={f.productId}>
                    <tr onClick={() => setAbierto(abierto === f.productId ? null : f.productId)} className="cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40" title="Clic para ver de dónde sale su consumo y su compra">
                      <td className="max-w-[22rem] px-2 py-1.5 text-slate-200"><span className="flex items-center gap-1"><span className="flex w-9 shrink-0 items-center gap-1">{f.excepcion && <Punto tipo="excepcion" text={`Excepción: ${f.excepcion.motivo} (${f.excepcion.actualizadoPor ?? ''})`} />}{f.leadTimeReal?.masLento && <Punto tipo="tarde" text={`Llega tarde. ${f.fuentes.leadTime.detalle}`} />}{!f.enPolitica && <Punto tipo="nuevo" text="No está en la política cargada por Compras: entra como nuevo" />}</span><span className="truncate" title={f.nombre}>{f.nombre}</span></span></td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-400">{f.categoria}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-400">{f.abastecimiento}</td>
                      <td className="px-2 py-1.5 text-center text-slate-300"><ConFuente f={f.fuentes.clase}>{f.clase === 'Sin consumo' ? '—' : f.clase}</ConFuente></td>
                      <td className="px-2 py-1.5 text-right">{D(f.stock)}</td>
                      <td className="px-2 py-1.5 text-right">{f.ocEnCamino > 0 ? D(f.ocEnCamino) : '—'}</td>
                      {s ? s.map((v, i) => <td key={i} className="px-2 py-1.5 text-right text-slate-300">{v > 0 ? (enPesos ? N(v) : D(v)) : '—'}</td>) : <td className="px-2 py-1.5 text-right">{mensual > 0 ? D(mensual) : '—'}</td>}
                      <td className="px-2 py-1.5 text-right"><ConFuente f={f.fuentes.seguridad}>{f.seguridadSemanas ? D(f.seguridadSemanas) : '—'}</ConFuente></td>
                      <td className="px-2 py-1.5 text-right">{f.puntoPedidoU > 0 ? <ConFuente f={{ de: 'Calculado', detalle: `${f.fuentes.minMax.detalle}\n\nLead time: ${f.fuentes.leadTime.detalle}` }}>{D(f.puntoPedidoU)}</ConFuente> : '—'}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right">{f.maximo > 0 ? <ConFuente f={f.fuentes.minMax}>{`${D(f.minimo)} / ${D(f.maximo)}`}</ConFuente> : '—'}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-200"><span className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm ${COLOR_ESTADO[f.estado]}`} />{f.estado}</td>
                      <td className="px-2 py-1.5 text-right">{f.faltaPesos > 0 ? `$${N(f.faltaPesos)}` : '—'}</td>
                      <td className="px-2 py-1.5 text-right">{f.sobraPesos > 0 ? `$${N(f.sobraPesos)}` : '—'}</td>
                    </tr>
                    {abierto === f.productId && (
                      <tr className="border-b border-slate-800 bg-slate-900/50">
                        <td colSpan={colsBase} className="px-4 py-3 text-xs text-slate-300">
                          <div className="grid gap-1.5">
                            <p>
                              <b>Consumo histórico</b> ({data.historia.meses.length} meses cerrados): {D(f.consumoHistorico)} u · driver <b>{f.driver || '—'}</b> · método <b>{f.metodo || '—'}</b> · coeficiente <b>{f.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 })}</b> por unidad del driver.
                            </p>
                            <p><b>Costo</b> ${N(f.costo)} · <b>Proveedor</b> {f.proveedor || 'sin proveedor'} ({f.compraTipo}) · <b>OC que llegan en los 4 primeros meses</b> {f.ocLlegan.map((x) => D(x)).join(' / ')}</p>
                            <div className="rounded border border-slate-800 p-2">
                              <Tip text="Líneas de órdenes de compra confirmadas en Odoo (purchase.order.line) con cantidad pendiente de recibir = pedida − recibida, en la unidad del producto. Llegada = fecha prevista de la línea de la OC; remito = la recepción abierta en Inventario y su fecha programada. Incluye las vencidas que todavía no llegaron.">
                                <b className="cursor-help text-slate-200">OC pendientes de recibir en Odoo</b>
                              </Tip>
                              {f.ocLista.length === 0 ? (
                                <p className="mt-1 text-slate-500">No hay OC con saldo pendiente.</p>
                              ) : (
                                <table className="mt-1 w-full text-left">
                                  <thead className="text-slate-500">
                                    <tr>
                                      <th className="px-2 py-1 font-medium">OC</th>
                                      <th className="px-2 py-1 font-medium">Proveedor</th>
                                      <th className="px-2 py-1 text-right font-medium">Pendiente</th>
                                      <th className="px-2 py-1 text-right font-medium">Pedido</th>
                                      <th className="px-2 py-1 font-medium">Llegada</th>
                                      <th className="px-2 py-1 font-medium">Remito</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {f.ocLista.map((o, k) => (
                                      <tr key={`${o.orden}-${k}`} className="border-t border-slate-800">
                                        <td className="whitespace-nowrap px-2 py-1 font-medium text-slate-200">{o.orden}</td>
                                        <td className="px-2 py-1">{o.proveedor}</td>
                                        <td className="whitespace-nowrap px-2 py-1 text-right">{D(o.pendiente)} {f.unidad}</td>
                                        <td className="whitespace-nowrap px-2 py-1 text-right text-slate-400">{D(o.pedida)}</td>
                                        <td className={`whitespace-nowrap px-2 py-1 ${o.llegada && o.llegada < hoyIso ? 'text-accent-rose' : ''}`}>{o.llegada ? o.llegada.split('-').reverse().join('/') : '—'}{o.llegada && o.llegada < hoyIso ? ' (vencida)' : ''}</td>
                                        <td className="whitespace-nowrap px-2 py-1 text-slate-400">{o.remito ? `${o.remito}${o.remitoFecha ? ` · ${o.remitoFecha.split('-').reverse().join('/')}` : ''}` : '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                            <div className="grid gap-1 rounded border border-slate-800 p-2 sm:grid-cols-2">
                              <b className="sm:col-span-2 text-slate-200">De dónde sale cada dato de su política <span className="font-normal text-slate-500">(color: <span className={COLOR_FUENTE.Excepción}>excepción</span> · <span className={COLOR_FUENTE.Odoo}>Odoo</span> · <span className={COLOR_FUENTE.Planilla}>planilla</span> · <span className={COLOR_FUENTE.Política}>política</span> · <span className={COLOR_FUENTE.Calculado}>calculado</span>)</span></b>
                              {([
                                ['Lead time', `${N(f.leadTimeDias)} días${f.leadTimeReal ? ` · real: mediana ${f.leadTimeReal.mediana}, 8 de 10 en ≤ ${f.leadTimeReal.p80}` : ''}`, f.fuentes.leadTime],
                                ['Clase', f.clase, f.fuentes.clase],
                                ['Seguridad', `${D(f.seguridadSemanas)} sem = ${D(f.seguridadU)} u`, f.fuentes.seguridad],
                                ['Se compra de a', f.multiplo > 0 ? D(f.multiplo) : 'sin múltiplo', f.fuentes.multiplo],
                                ['Mínimo por compra', f.minimoCompra > 0 ? D(f.minimoCompra) : 'sin mínimo', f.fuentes.minimoCompra],
                                ['Coeficiente', f.coeficiente.toLocaleString('es-AR', { maximumFractionDigits: 6 }), f.fuentes.coeficiente],
                                ['Mín / Máx para Odoo', `${D(f.minimo)} / ${D(f.maximo)}`, f.fuentes.minMax],
                                ['Regla en Odoo hoy', f.reglaOdoo ? `${D(f.reglaOdoo.min)} / ${D(f.reglaOdoo.max)} · múlt. ${D(f.reglaOdoo.multiplo)}` : 'no tiene', { de: 'Odoo', detalle: f.reglaOdoo ? `Regla de reabastecimiento ${f.reglaOdoo.ubicacion}, disparo ${f.reglaOdoo.trigger}. Última modificación: ${f.reglaOdoo.modificadoPor} el ${f.reglaOdoo.modificadoEn}.` : 'El producto no tiene regla de reabastecimiento en Odoo.' }],
                              ] as const).map(([l, v, fu]) => (
                                <p key={l}><span className="text-slate-500">{l}:</span> <ConFuente f={fu}><span className={COLOR_FUENTE[fu.de]}>{v}</span></ConFuente> <span className="text-slate-600">({fu.de})</span></p>
                              ))}
                              {!f.exportable && <p className="sm:col-span-2 text-slate-500">No se propone para Odoo: {f.motivoNoExportable}</p>}
                              {data.puedeEditar && data.politicaOrigen.tablaDisponible && (
                                <p className="sm:col-span-2"><button type="button" className="text-sky-400 hover:underline" onClick={(e) => { e.stopPropagation(); setExcepcionDe(excepcionDe === f.productId ? null : f.productId); }}>{f.excepcion ? 'Editar excepción' : 'Cargar excepción (no sigue la regla general)'}</button></p>
                              )}
                            </div>
                            {excepcionDe === f.productId && <ExcepcionForm key={f.productId} fila={f} onCerrar={() => setExcepcionDe(null)} onGuardado={() => { setExcepcionDe(null); recalcular(); }} />}
                            <div className="overflow-x-auto"><table className="text-xs"><thead><tr><th className="pr-3 text-left font-medium text-slate-500">Mes</th>{meses.map((m) => <th key={m.mes} className="px-2 text-right font-medium text-slate-500">{m.etiqueta}</th>)}</tr></thead>
                              <tbody>
                                {([['Consumo (u)', f.consumo], ['Compra al llegar (u)', f.compra], ['OC a emitir (u)', f.ocEmitir], ['Stock al cierre (u)', f.stockCierre]] as const).map(([l, v]) => (
                                  <tr key={l}><td className="pr-3 text-slate-500">{l}</td>{v.map((c, i) => <td key={i} className="px-2 text-right">{c > 0 ? D(c) : '—'}</td>)}</tr>
                                ))}
                              </tbody></table></div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {filasDetalle.length > limite && (
          <button type="button" onClick={() => setLimite((l) => l + 300)} className="mt-2 rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Mostrar más ({N(filasDetalle.length - limite)} restantes)</button>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Mismo motor que la planilla Presupuesto_MP_Escenarios: coeficiente por driver, clase ABC, seguridad, compra mes a mes y OC a emitir un lead time antes. Lo que carga Compras a mano (método, driver, múltiplos, origen) viene de esa planilla; el plan, el stock, el costo, las OC y el consumo son de Odoo de hoy. ● = insumo que la planilla no tiene. El pago en $ usa los plazos y anticipos de la hoja Proveedores y la condición real de las OC en camino; el arancel es un porcentaje que completás en «Comercio exterior».
        </p>
      </section>

      <details className="group rounded-lg border border-slate-800">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-900/60">
          <span className="inline-block transition-transform group-open:rotate-90">▸</span>
          <Tip text={TIP.plan} className="cursor-help border-b border-dotted border-slate-600">4. Plan consensuado (Equipo de gestión · Odoo) y política de inventario</Tip>
          <span className="text-xs font-normal text-slate-500">de dónde salen los números: plan de Comercial, política, excepciones</span>
        </summary>
        <div className="space-y-6 border-t border-slate-800 p-3">
          <section>
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-800 bg-slate-900/60"><Th className="text-left">Concepto</Th>{meses.map((m) => <Th key={m.mes} className="text-right">{m.etiqueta}{m.factor < 1 ? ' *' : ''}</Th>)}<Th className="text-right">Total</Th></tr></thead>
                <tbody className="tabular-nums">
                  {([['Producción de colchones (u)', 'produccionColchones'], ['Producción de sillones (u. equivalentes)', 'produccionSillones'], ['Ventas de colchones (u)', 'ventasColchones']] as const).map(([l, k]) => (
                    <tr key={k} className="border-b border-slate-800/60">
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-300">{l}</td>
                      {meses.map((m) => <td key={m.mes} className={`px-2 py-1.5 text-right ${m.conPlan ? 'text-slate-200' : 'text-slate-600'}`}>{N(m[k])}</td>)}
                      <td className="px-2 py-1.5 text-right font-medium text-slate-100">{N(sum(meses, (m) => m[k]))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-slate-500">* {hoy.etiqueta} cuenta solo la parte que falta del mes (días hábiles restantes). Historia para el coeficiente: {data.historia.meses.join(', ')}.</p>
          </section>
          <PlanComprasPolitica data={data} onGuardado={recalcular} />
        </div>
      </details>
    </div>
  );
}

export default function PlanComprasMpApp() {
  return (
    <QueryProvider>
      <Contenido />
    </QueryProvider>
  );
}
