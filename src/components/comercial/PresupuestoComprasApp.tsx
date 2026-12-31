import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import Tip from '@/components/shared/Tip';
import { descargarCsv } from '@/components/finanzas-test/ui';
import type { DeudaFacturaFila, FilaInsumo, PlanComprasMp, PlanMes, PrecioCompra } from '@/lib/plan-compras-mp-tipos';
import { COLOR_ESTADO, Th } from './PlanComprasMpApp';
import PlanComprasPolitica, { ConFuente } from './PlanComprasPolitica';
import type { ExportPresupuesto } from './presupuesto-compras-export';
import OcIgnoradasPlegable from './OcIgnoradasPlegable';
import TbodyTip from './TbodyTip';
import { explicarCeldaSerie, explicarPolitica, explicarTotalFila } from '@/lib/plan-compras-explicacion';
import { tieneDeudaEnParte } from '@/lib/deuda-proveedores-excel';

// Presupuesto de compras: la hoja ABC de la planilla Presupuesto_MP_Compras, dinámica. Una fila por insumo con su identificación,
// la política y una serie mensual a elección (OC a emitir, compra, consumo, stock, pago), con filtros por clase, categoría y origen.
// Abajo, el plan de producción del horizonte, editable: al cambiarlo se recalcula todo como escenario (no se guarda en Odoo).

const N = (x: number) => Math.round(x).toLocaleString('es-AR');
const D = (x: number) => (Math.abs(x) >= 100 ? N(x) : (Math.round(x * 100) / 100).toLocaleString('es-AR'));
const M = (x: number) => (x / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const SELECT = 'w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200';
const unidadCorta = (u: string) => (u === 'Unidades' ? 'u' : u === 'Unidad de Mil' ? 'mil u' : u === 'Par' ? 'pares' : u);
const sum = <T,>(xs: T[], fn: (x: T) => number) => xs.reduce((a, x) => a + fn(x), 0);

type Serie = 'ocEmitirU' | 'ocEmitirP' | 'compraU' | 'compraP' | 'ocLleganU' | 'ocLleganP' | 'consumoU' | 'consumoP' | 'stockCierreU' | 'pagoP' | 'presupuestoU' | 'presupuestoP';
const SERIES: { v: Serie; label: string; pesos: boolean; tip: string }[] = [
  { v: 'presupuestoU', label: 'Presupuesto (u)', pesos: false, tip: 'Todo lo que tiene que llegar cada mes para producir: las OC ya emitidas que llegan ese mes + la compra nueva que haga falta (consumo proyectado + stock de seguridad al cierre − stock al cierre del mes anterior − esas OC, redondeado para arriba al lote de compra y al mínimo del proveedor). La seguridad es la de la política (semanas × consumo semanal del mes siguiente), la misma de «Compra al llegar». Lo que sobra por el lote pasa al mes siguiente.' },
  { v: 'presupuestoP', label: 'Presupuesto ($)', pesos: true, tip: 'Lo que se paga cada mes por el presupuesto, todo al costo del producto en Odoo: las OC ya emitidas (con la condición de la ficha de su proveedor, no el precio ni el término de la OC) y la compra nueva, según la condición del proveedor: anticipado, a X días, o «Pago sobre la OC» (% al emitir y el saldo antes de llegar). En + con IVA salvo importación; en − sin IVA.' },
  { v: 'ocEmitirU', label: 'OC a emitir (u)', pesos: false, tip: 'Cantidad a pedir en cada mes: la compra corrida un lead time hacia atrás. Lo que llega en el mes m se pide en m − lead time; lo que ya no llega a tiempo se pide en el mes en curso.' },
  { v: 'ocEmitirP', label: 'OC a emitir ($)', pesos: true, tip: 'OC a emitir × precio de su proveedor: la parte del principal a su precio (el de la pestaña Compra de Odoo si cotiza en dólares, o el editado) y la del respaldo local a su precio. Sin IVA ni arancel.' },
  { v: 'compraU', label: 'Compra al llegar (u)', pesos: false, tip: 'Lo que tiene que llegar cada mes para no bajar de la seguridad: consumo hasta la próxima revisión + seguridad − lo que hay, redondeado al múltiplo y al mínimo por compra.' },
  { v: 'compraP', label: 'Compra al llegar ($)', pesos: true, tip: 'Compra al llegar × precio de su proveedor (principal y respaldo, cada uno a su precio). Sin IVA.' },
  { v: 'ocLleganU', label: 'OC por llegar (u)', pesos: false, tip: 'OC ya emitidas en Odoo que todavía no llegaron, por mes de llegada prevista (mes en curso y los 3 siguientes; lo vencido o más lejano cae en el mes siguiente al actual). El detalle de cada OC está en Plan de ventas y compras MP › Detalle por insumo.' },
  { v: 'ocLleganP', label: 'OC por llegar ($)', pesos: true, tip: 'OC por llegar × costo del producto en Odoo (no el precio de la OC). Sin IVA.' },
  { v: 'consumoU', label: 'Consumo proyectado (u)', pesos: false, tip: 'Coeficiente del insumo × driver del mes (producción de colchones, sillones, ventas de colchones, etc. según el plan de abajo). El mes en curso cuenta solo lo que falta.' },
  { v: 'consumoP', label: 'Consumo proyectado ($)', pesos: true, tip: 'Consumo proyectado (u) × costo vigente del insumo (el de Odoo o el fijado en la política). Sin IVA.' },
  { v: 'stockCierreU', label: 'Stock al cierre (u)', pesos: false, tip: 'Stock de hoy + OC en camino + compras − consumo, al cierre de cada mes.' },
  { v: 'pagoP', label: 'Pago ($)', pesos: true, tip: 'Cuándo sale la plata: anticipo al emitir (ej. 30 % China) y el resto a los días de la condición desde la llegada; compras en «+» con 21 % de IVA. Incluye las OC en camino.' },
];

/** Resumen de cada serie de «Ver por mes» y si se divide entre + y − (hover del «?» al lado del selector). */
const GUIA_SERIES = (parte: Parte) => [
  `Qué muestra cada serie (pestaña ${parte === 'mas' ? '+, con factura' : '−, sin factura'}):`,
  '',
  '• Presupuesto (u): todo lo que tiene que llegar cada mes = OC ya emitidas que llegan + compra nueva (consumo proyectado + stock de seguridad − stock al cierre del mes anterior − esas OC, al lote de compra para arriba —sin lote, a unidades enteras si se cuenta por unidad— y al mínimo). Se divide.',
  '• Presupuesto ($): lo que se paga cada mes por eso: las OC ya emitidas y la compra nueva, todo × costo del producto en Odoo y según la condición de la ficha del proveedor (anticipado, a X días o sobre la OC). Con el % exacto.',
  '• OC a emitir (u): cuánto pedir cada mes = la compra al llegar adelantada el lead time del proveedor. Lo que ya no llega a tiempo se pide en el mes en curso. Se divide.',
  '• OC a emitir ($): lo mismo × precio del proveedor, sin IVA. Se divide.',
  '• Compra al llegar (u): lo que tiene que entrar cada mes para no bajar de la seguridad = consumo + seguridad − stock − OC en camino, al múltiplo y mínimo de compra. Se divide.',
  '• Compra al llegar ($): lo mismo × precio, sin IVA. Se divide.',
  '• OC por llegar (u): OC ya emitidas en Odoo que todavía no entraron, por mes de llegada prevista (sin las OC vencidas ignoradas). Se divide.',
  '• OC por llegar ($): lo mismo × costo del producto en Odoo, sin IVA. Se divide.',
  '• Consumo proyectado (u / $): coeficiente del insumo × plan del mes. NO se divide: es físico.',
  '• Stock al cierre (u): stock + OC en camino + compras − consumo. NO se divide: es físico.',
  `• Pago ($): anticipo al emitir y el resto a los días de pago del proveedor, más lo que falta de las OC en camino (al costo del producto en Odoo). ${parte === 'mas' ? 'En +: con IVA (salvo importación).' : 'En −: sin IVA.'} Con el % exacto.`,
  '',
  'Se divide = parte en − (el % del proveedor en Odoo, redondeado para arriba a unidades enteras) y parte en + (el resto).',
].join('\n');

const TIP = {
  respaldo: 'Respaldo: proveedor alternativo (local) para los insumos de China con respaldo, mientras la compra de China no puede llegar.',
  plazoPago: 'Plazo de pago promedio (días) según el proveedor y la condición de pago de la hoja Proveedores.',
  costo: 'Costo vigente del producto en Odoo (o el costo fijado en la política). Sin IVA.',
  lead: 'Lead time: días desde que se emite la OC hasta que llega. Sale de la política por abastecimiento o de una excepción del insumo.',
  seg: 'Seguridad: semanas de consumo que se quieren tener siempre en stock, según la clase y el abastecimiento.',
  ppSem: 'Punto de pedido en semanas = lead time (sem) + seguridad (sem).',
  mult: 'Múltiplo de compra: se compra de a esta cantidad (ej. pallets, rollos). De Odoo, de una excepción o cargado por Compras.',
  min: 'Mínimo por compra del proveedor.',
  pctResp: '% por respaldo = compra por respaldo ÷ compra total del horizonte.',
  ppU: 'Punto de pedido (u) = consumo del lead time + seguridad. Cuando la posición (stock + OC en camino) lo toca, se emite la OC.',
  stockU: 'Cantidad disponible hoy en Odoo.',
  stockP: 'Stock hoy × costo.',
  estado: 'Estado del stock de hoy contra la política (seguridad, punto de pedido y máximo).',
  clase: 'Clase ABC: insumos ordenados por consumo valorizado del horizonte. A = el primer 80 %, B = hasta el 95 %, C = el resto.',
};

const CLAVE_LOCAL = 'presupuesto-compras-plan-editado';
type FilaPlan = 'produccionColchones' | 'produccionSillones' | 'ventasColchones';
const FILAS_PLAN: [FilaPlan, string][] = [
  ['produccionColchones', 'Producción de colchones (u)'],
  ['produccionSillones', 'Producción de sillones equivalentes (u)'],
  ['ventasColchones', 'Ventas de colchones (u)'],
];
type PlanEdit = Record<FilaPlan, (number | null)[]>;

/** Presupuesto en más (con factura) o en menos (sin factura): cada pestaña muestra su parte según el % del proveedor en Odoo. */
export type Parte = 'mas' | 'menos';
const SIGNO: Record<Parte, string> = { mas: '+', menos: '−' };
const NOMBRE_PARTE: Record<Parte, string> = { mas: 'más', menos: 'menos' };
/** Series que no se dividen: consumo y stock son físicos, no dependen de cómo se factura. */
const TIP_DEUDA = (parte: Parte) =>
  `Lo que ya se les debe a los proveedores, tal cual el Excel «Pagos por mes» de ${parte === 'menos' ? 'Presupuesto (pestaña −)' : 'Frontera Living (pestaña +)'} que pasó Compras (número fijo, no se actualiza solo desde Odoo). Cada factura se reparte entre sus insumos según el peso de cada línea; lo que no es materia prima (imprenta, precintos, servicios…) va a la fila «Otros», así el total da igual que el Excel. Con el tilde, en «Presupuesto ($)» y «Pago» cada celda abre una segunda línea: en rojo lo que se debe en ese mes (el «Mes de pago» del Excel) y entre paréntesis el total, el valor del mes más lo que se debe. Además aparece la columna «Se debe» con el total de cada insumo. No se pisa con el presupuesto: eso es lo que todavía no llegó; esto, lo que ya llegó y se facturó.`;

function explicarDeuda(f: { nombre: string; deudaFacturas?: DeudaFacturaFila[] }, parte: Parte, etiquetas: string[], primerVisible: number, nm: number, fecha = ''): string {
  const signo = parte === 'menos' ? '−' : '+';
  const fs = (f.deudaFacturas ?? []).filter((x) => x.parte === signo);
  const excel = `Excel «Pagos por mes - ${parte === 'menos' ? 'Presupuesto' : 'Frontera Living'}» de Compras${fecha ? ` (${fecha})` : ''}`;
  if (!fs.length) return `${f.nombre}: no hay facturas de este insumo en el ${excel}.`;
  const total = fs.reduce((a, x) => a + x.importe, 0);
  const l = [`Se debe de ${f.nombre} en ${parte === 'menos' ? 'Presupuesto (sin factura)' : 'Frontera Living (con factura)'}: $${N(total)}`, `Facturas del ${excel}, tal cual (la parte de cada factura que le toca${f.nombre.startsWith('Otros') ? ' a lo que no es materia prima' : ' a este insumo'}):`];
  for (const x of fs.slice(0, 25)) {
    const mes = etiquetas[Math.min(nm - 1, Math.max(x.mes, primerVisible))] ?? '';
    l.push(`• ${x.factura} · ${x.proveedor || '—'} · vence ${x.vence ? x.vence.split('-').reverse().join('/') : 'sin fecha'} → se paga en ${mes}: $${N(x.importe)}`);
  }
  if (fs.length > 25) l.push(`… y ${fs.length - 25} más.`);
  l.push('El mes es el «Mes de pago» del Excel. Número fijo: cambia cuando Compras pase un Excel nuevo.');
  return l.join('\n');
}

const SIN_DIVIDIR: Serie[] = ['consumoU', 'consumoP', 'stockCierreU'];
/** Series de pago en $ a las que el tilde «Sumar lo que se debe» les agrega las facturas sin pagar. */
const SERIES_CON_DEUDA: Serie[] = ['presupuestoP', 'pagoP'];
/** Parte de la compra de este insumo que le toca a la pestaña (0 a 1). */
const fraccion = (f: FilaInsumo, parte: Parte) => (parte === 'menos' ? f.pctMenos : 1 - f.pctMenos);
const pctTxt = (x: number) => `${(Math.round(x * 1000) / 10).toLocaleString('es-AR')} %`;
const tipParte = (parte: Parte) =>
  parte === 'menos'
    ? 'Solo la parte EN MENOS (sin factura): la compra de cada insumo × el % en menos de su proveedor (campo «Porcentaje» de la ficha del proveedor en Odoo), redondeada para arriba a unidades enteras. El pago va sin IVA.'
    : 'Solo la parte EN MÁS (con factura): la compra de cada insumo menos la parte en menos (el % en menos de su proveedor, campo «Porcentaje» de la ficha en Odoo, redondeado para arriba a unidades enteras), así las dos pestañas suman el total. Sin % cargado, todo va acá. El pago lleva IVA salvo importación.';

/** Unidades de la parte: la de menos se redondea para arriba a entero y la de más es el resto, así las dos suman el total. */
function partirU(total: number, f: FilaInsumo, parte: Parte): number {
  const p = f.pctMenos;
  if (p <= 0) return parte === 'mas' ? total : 0;
  if (p >= 1) return parte === 'menos' ? total : 0;
  const menos = Math.min(total, Math.ceil(total * p - 1e-9));
  return parte === 'menos' ? menos : total - menos;
}
/** Pesos de la parte, en la misma proporción que sus unidades redondeadas. */
const partirP = (pesos: number, u: number, f: FilaInsumo, parte: Parte) => (u > 0 ? (pesos * partirU(u, f, parte)) / u : pesos * fraccion(f, parte));

function serieDe(f: FilaInsumo, s: Serie, nm: number, parte: Parte): number[] {
  const xu = (v: number[]) => v.map((n) => partirU(n, f, parte));
  const xp = (pesos: number[], u: number[]) => pesos.map((n, i) => partirP(n, u[i] ?? 0, f, parte));
  const ocL = Array.from({ length: nm }, (_, i) => f.ocLlegan[i] ?? 0);
  // OC ya emitidas: cada una con el % de su proveedor; el presupuesto suma eso + la compra nueva con el % del proveedor principal (calculado en el motor).
  const ocLParte = f.ocLleganMenos ? ocL.map((u, i) => (parte === 'menos' ? (f.ocLleganMenos![i] ?? 0) : u - (f.ocLleganMenos![i] ?? 0))) : xu(ocL);
  const presuParte = (n: number) => {
    const t = f.presupuesto.slice(0, n);
    return f.presupuestoUMenos ? t.map((u, i) => (parte === 'menos' ? (f.presupuestoUMenos![i] ?? 0) : u - (f.presupuestoUMenos![i] ?? 0))) : xu(t);
  };
  switch (s) {
    case 'ocEmitirU': return xu(f.ocEmitir.slice(0, nm));
    case 'ocEmitirP': return xp(f.ocEmitirPesos.slice(0, nm), f.ocEmitir);
    case 'compraU': return xu(f.compra.slice(0, nm));
    case 'compraP': return xp(f.compraPesos.slice(0, nm), f.compra);
    case 'ocLleganU': return ocLParte;
    case 'ocLleganP': return ocLParte.map((u) => u * f.costo);
    case 'consumoU': return f.consumo.slice(0, nm);
    case 'consumoP': return f.consumo.slice(0, nm).map((c) => c * f.costo);
    case 'stockCierreU': return f.stockCierre.slice(0, nm);
    case 'pagoP': return (parte === 'menos' ? f.pagoMenos : f.pagoMas).slice(0, nm);
    case 'presupuestoU': return presuParte(nm);
    case 'presupuestoP': return (parte === 'menos' ? f.presupuestoPagoMenos : f.presupuestoPagoMas).slice(0, nm);
  }
}

const respaldoDe = (f: FilaInsumo) => (/respaldo/i.test(f.abastecimiento) ? 'Local' : '');
const pctRespaldo = (f: FilaInsumo, nm: number) => {
  const c = sum(f.compra.slice(0, nm), (x) => x);
  return c > 0 ? sum(f.respaldo.slice(0, nm), (x) => x) / c : 0;
};
const ORDEN_CLASE: Record<string, number> = { A: 0, B: 1, C: 2, 'Sin consumo': 3 };

function Contenido({ parte }: { parte: Parte }) {
  const q = useApiQuery<PlanComprasMp>(['plan-compras-mp'], '/api/plan-compras-mp');
  const forzarSync = async () => {
    setForzando(true);
    try {
      const r = await fetch('/api/plan-compras-mp?refresh=1', { headers: { Accept: 'application/json' } });
      const j = await r.json();
      if (r.ok) qc.setQueryData(['plan-compras-mp'], j?.data ?? j);
    } finally {
      setForzando(false);
    }
  };
  const qc = useQueryClient();
  const [categoria, setCategoria] = useState('');
  const [clase, setClase] = useState('');
  const [origen, setOrigen] = useState('');
  const [tipo, setTipo] = useState('todo');
  const [buscar, setBuscar] = useState('');
  const [serie, setSerie] = useState<Serie>('presupuestoP');
  const [soloConValor, setSoloConValor] = useState(false);
  const [verDeuda, setVerDeuda] = useState(false);
  const [limite, setLimite] = useState(200);
  const [limiteOc, setLimiteOc] = useState(200);
  const [edit, setEdit] = useState<PlanEdit | null>(() => {
    if (typeof window === 'undefined') return null;
    try { return JSON.parse(window.localStorage.getItem(CLAVE_LOCAL) ?? 'null') as PlanEdit | null; } catch { return null; }
  });
  const [escenario, setEscenario] = useState<PlanComprasMp | null>(null);
  const [recalculando, setRecalculando] = useState(false);
  const [errorEsc, setErrorEsc] = useState('');
  const [exportando, setExportando] = useState<'' | 'excel' | 'pdf'>('');
  const [forzando, setForzando] = useState(false);
  const [precioEdit, setPrecioEdit] = useState<{ productId: number; rol: 'principal' | 'respaldo'; precio: string; moneda: 'ARS' | 'USD'; motivo: string } | null>(null);
  const [guardandoPrecio, setGuardandoPrecio] = useState(false);
  const [errorPrecio, setErrorPrecio] = useState('');

  const base = q.data;
  const data = escenario ?? base;
  const meses: PlanMes[] = data?.meses ?? [];
  const nm = meses.length;
  const anioPlan = (() => {
    const c = new Map<string, number>();
    for (const m of meses) c.set(m.mes.slice(0, 4), (c.get(m.mes.slice(0, 4)) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';
  })();
  const idxAnio = meses.map((m, i) => (m.mes.startsWith(anioPlan) ? i : -1)).filter((i) => i >= 0);
  const planOdoo = base?.meses ?? [];
  // Lo que se debe a los proveedores (tal cual los Excel «Pagos por mes»: + Frontera Living, − Presupuesto) de esta pestaña, por mes de pago.
  // Lo vencido viene en el mes en curso; si ese mes no se muestra en la tabla del año, se pasa al primero que se muestra. Lo posterior, al último.
  const primerVisible = idxAnio[0] ?? 0;
  const deudaParteArr = (d: number[]): number[] => {
    const out = Array.from({ length: nm }, () => 0);
    d.forEach((x, i) => { const j = Math.min(nm - 1, Math.max(i, primerVisible)); out[j]! += x; });
    return out;
  };
  const deudaParte = (f: FilaInsumo): number[] => deudaParteArr((parte === 'menos' ? f.deudaMenos : f.deudaMas) ?? []);
  const deudaTotal = (f: FilaInsumo) => sum((parte === 'menos' ? f.deudaMenos : f.deudaMas) ?? [], (x) => x);
  // Fila «Otros»: lo del Excel que no es materia prima del plan.
  const otrosArr = deudaParteArr((parte === 'menos' ? data?.deudaOtros?.menos : data?.deudaOtros?.mas) ?? []);
  const otrosTotal = sum(otrosArr, (x) => x);
  // Con el tilde, en las series de pago en $ cada celda abre una segunda línea: lo que se debe que vence ese mes (en rojo) y el total (presupuesto + deuda).
  const sumaDeuda = (s: Serie) => verDeuda && SERIES_CON_DEUDA.includes(s);
  const serieV = (f: FilaInsumo, s: Serie = serie): number[] => serieDe(f, s, nm, parte);

  useEffect(() => {
    if (edit) window.localStorage.setItem(CLAVE_LOCAL, JSON.stringify(edit));
    else window.localStorage.removeItem(CLAVE_LOCAL);
  }, [edit]);

  const valorPlan = (k: FilaPlan, i: number) => edit?.[k]?.[i] ?? planOdoo[i]?.[k] ?? 0;
  const hayEdicion = !!edit && FILAS_PLAN.some(([k]) => (edit[k] ?? []).some((v, i) => v != null && v !== planOdoo[i]?.[k]));

  const recalcular = async (e: PlanEdit | null) => {
    setErrorEsc('');
    if (!e) { setEscenario(null); return; }
    setRecalculando(true);
    try {
      const plan = Object.fromEntries(FILAS_PLAN.map(([k]) => [k, planOdoo.map((m, i) => e[k]?.[i] ?? m[k])]));
      const r = await fetch('/api/plan-compras-mp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ plan }) });
      const j = (await r.json()) as { ok: boolean; data?: PlanComprasMp; error?: string };
      if (!r.ok || !j.ok || !j.data) throw new Error(j.error ?? 'No se pudo recalcular');
      setEscenario(j.data);
    } catch (err) {
      setErrorEsc(err instanceof Error ? err.message : String(err));
    } finally {
      setRecalculando(false);
    }
  };

  // Si quedó un plan editado de otra visita, recalcular el escenario apenas llega el plan de Odoo.
  useEffect(() => {
    if (base && edit && !escenario && !recalculando) void recalcular(edit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  const categorias = useMemo(() => [...new Set((data?.filas ?? []).filter((f) => tipo === 'todo' || f.tipo === tipo).map((f) => f.categoria))].sort((a, b) => a.localeCompare(b, 'es')), [data, tipo]);
  const filas = useMemo(() => {
    const t = buscar.trim().toLowerCase();
    return (data?.filas ?? [])
      // Con «Ver lo que se debe» también entran los insumos con deuda en esta pestaña aunque su proveedor principal no tenga % en ella.
      .filter((f) => fraccion(f, parte) > 0 || (verDeuda && tieneDeudaEnParte(f, parte)))
      .filter((f) => (tipo === 'todo' || f.tipo === tipo) && (!categoria || f.categoria === categoria) && (!clase || f.clase === clase) && (!origen || f.origen === origen) && (!t || f.nombre.toLowerCase().includes(t) || f.proveedor.toLowerCase().includes(t)))
      .sort((a, b) => a.categoria.localeCompare(b.categoria, 'es') || (ORDEN_CLASE[a.clase] ?? 9) - (ORDEN_CLASE[b.clase] ?? 9) || b.consumoHorizontePesos - a.consumoHorizontePesos);
  }, [data, tipo, categoria, clase, origen, buscar, parte, verDeuda]);
  /** Cuadro de OC: los mismos filtros y, si se pide, solo los que tienen valor en la serie elegida. */
  const filasOc = useMemo(() => (soloConValor ? filas.filter((f) => serieV(f).some((x) => Math.abs(x) > 0.004) || (verDeuda && tieneDeudaEnParte(f, parte))) : filas), [filas, soloConValor, serie, nm, parte, verDeuda]);

  const porId = useMemo(() => new Map((data?.filas ?? []).map((f) => [f.productId, f])), [data]);

  if (q.isLoading && !base) return <p className="text-sm text-slate-400">Leyendo el plan y los insumos de Odoo… puede tardar un minuto la primera vez.</p>;
  if (q.error && !base) return <p className="text-sm text-red-400">No se pudo leer: {String((q.error as Error).message)}</p>;
  if (!data) return null;

  const def0 = SERIES.find((s) => s.v === serie)!;
  const def = { ...def0, tip: SIN_DIVIDIR.includes(serie) ? `${def0.tip} Esta serie no se divide en más y menos: es el consumo o el stock físico completo del insumo.` : `${def0.tip} ${tipParte(parte)}` };
  const conPct = data.filas.filter((f) => f.pctMenos > 0).length;
  const fmtSerie = (x: number) => (Math.abs(x) < 0.005 ? '—' : def.pesos ? `$${N(x)}` : D(x));
  const totalesMes = meses.map((_, i) => sum(filasOc, (f) => serieV(f)[i] ?? 0));
  const visibles = filas.slice(0, limite);
  const deudaTab = sum(data.filas, (f) => deudaTotal(f)) + otrosTotal;
  const deudaVisible = sum(filasOc, (f) => deudaTotal(f)) + otrosTotal;
  const visiblesOc = filasOc.slice(0, limiteOc);

  const ENCABEZADO = ['Insumo', 'Categoría', 'Clase', 'Unidad', 'Origen', 'Respaldo', 'Proveedor', `% en ${SIGNO[parte]}`, 'Plazo de pago (días)', 'Costo ($)', 'Lead time (días)', 'Seguridad (sem)', 'Punto de pedido (sem)', 'Múltiplo de compra (u)', 'Mínimo por compra (u)', '% por respaldo', 'Punto de pedido (u)', 'Stock hoy (u)', 'Stock hoy ($)', 'Estado del stock'];
  const datosFila = (f: FilaInsumo): (string | number)[] => [f.nombre, f.categoria, f.clase, unidadCorta(f.unidad), f.origen, respaldoDe(f), f.proveedor, Math.round(fraccion(f, parte) * 1000) / 10, Math.round(f.diasPago), f.costo, f.leadTimeDias, f.seguridadSemanas, Math.round((f.leadTimeDias / 7 + f.seguridadSemanas) * 10) / 10, f.multiplo, f.minimoCompra, Math.round(pctRespaldo(f, nm) * 1000) / 10, Math.round(f.puntoPedidoU), f.stock, Math.round(f.stockPesos), f.estado];
  const exportar = () =>
    descargarCsv(
      `presupuesto_compras_en_${parte}_${serie}.csv`,
      [...ENCABEZADO, ...meses.map((m) => `${def.label} ${m.etiqueta}`), 'Total', 'Motivo del inmovilizado', 'Falta para la seguridad ($)'],
      filas.map((f) => {
        const v = serieV(f);
        return [...datosFila(f), ...v.map((x) => Math.round(x * 100) / 100), Math.round(sum(v, (x) => x) * 100) / 100, f.motivoInmovilizado, Math.round(f.faltaPesos)];
      }),
    );
  const paraExportar = (): ExportPresupuesto => ({
    titulo: `Presupuesto de compras en ${NOMBRE_PARTE[parte]}`,
    serie: def.label,
    enPesos: def.pesos,
    filtros: [
      tipo === 'todo' ? 'materia prima + reventa' : tipo === 'Materia Prima' ? 'solo materia prima' : 'solo reventa',
      categoria && `categoría ${categoria}`,
      clase && `clase ${clase}`,
      origen && `origen ${origen}`,
      buscar.trim() && `búsqueda «${buscar.trim()}»`,
      soloConValor && 'solo con valor en algún mes',
    ].filter(Boolean).join(' · '),
    escenario: !!escenario,
    meses: idxAnio.map((i) => meses[i]!.etiqueta),
    encabezado: [...ENCABEZADO, 'Motivo del inmovilizado', 'Falta para la seguridad ($)'],
    filas: filas.map((f) => ({ datos: [...datosFila(f), f.motivoInmovilizado, Math.round(f.faltaPesos)] })),
    encabezadoSerie: ['Insumo', 'Categoría'],
    filasSerie: filasOc.map((f) => {
      const v = serieV(f);
      return { datos: [f.nombre, f.categoria], serie: idxAnio.map((i) => Math.round((v[i] ?? 0) * 100) / 100) };
    }),
    colsPesos: [9, 18, 21],
    plan: FILAS_PLAN.map(([k, label]) => ({ concepto: label, valores: idxAnio.map((i) => meses[i]![k]) })),
  });
  const exportarArchivo = async (tipoArchivo: 'excel' | 'pdf') => {
    setExportando(tipoArchivo);
    try {
      const mod = await import('./presupuesto-compras-export');
      if (tipoArchivo === 'excel') await mod.descargarExcelPresupuesto(paraExportar());
      else await mod.descargarPdfPresupuesto(paraExportar());
    } finally {
      setExportando('');
    }
  };

  const cel = 'whitespace-nowrap px-2 py-1 text-right';
  // Al guardar política o excepciones: releer el plan de Odoo y, si hay escenario, recalcularlo con el plan editado.
  const alGuardarPolitica = () => {
    void qc.invalidateQueries({ queryKey: ['plan-compras-mp'] });
    if (escenario) void recalcular(edit);
  };
  const guardarPrecio = async (accion: 'guardar' | 'borrar') => {
    if (!precioEdit) return;
    setGuardandoPrecio(true);
    setErrorPrecio('');
    try {
      const r = await fetch('/api/plan-compras-precios', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ accion, productId: precioEdit.productId, rol: precioEdit.rol, precio: precioEdit.precio, moneda: precioEdit.moneda, motivo: precioEdit.motivo }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) throw new Error(j.error ?? 'No se pudo guardar');
      setPrecioEdit(null);
      alGuardarPolitica();
    } catch (err) {
      setErrorPrecio(err instanceof Error ? err.message : String(err));
    } finally {
      setGuardandoPrecio(false);
    }
  };
  const fmtPrecio = (x: PrecioCompra) => `${x.moneda === 'USD' ? 'US$' : '$'}${x.precio.toLocaleString('es-AR', { maximumFractionDigits: 6 })}`;
  const tipPrecio = (x: PrecioCompra, rol: string) =>
    [
      `${rol}: ${x.proveedor || '—'}`,
      `Precio usado: ${fmtPrecio(x)}${x.moneda === 'USD' ? ` = $${x.precioArs.toLocaleString('es-AR', { maximumFractionDigits: 2 })} (dólar Odoo ${N(data.tipoCambioUsd)})` : ''}`,
      x.editado ? `EDITADO en la web por ${x.editado.por ?? '—'}${x.editado.en ? ` el ${new Date(x.editado.en).toLocaleString('es-AR')}` : ''}${x.editado.motivo ? `: «${x.editado.motivo}»` : ''}` : '',
      `Odoo: ${x.odoo.moneda === 'USD' ? 'US$' : '$'}${x.odoo.precio.toLocaleString('es-AR', { maximumFractionDigits: 6 })} · ${x.odoo.detalle}`,
      data.puedeEditar ? 'Clic para editar.' : '',
    ].filter(Boolean).join('\n');
  const thPolitica = (
    <>
      <Th className="bg-slate-900 text-left">Categoría</Th>
      <Th tip={TIP.clase} className="bg-slate-900">Clase</Th>
      <Th className="bg-slate-900 text-left">Unidad</Th>
      <Th className="bg-slate-900 text-left">Origen</Th>
      <Th tip={TIP.respaldo} className="bg-slate-900 text-left">Respaldo</Th>
      <Th className="bg-slate-900 text-left">Proveedor</Th>
      <Th tip={`Qué parte de la compra de este insumo va en ${parte === 'mas' ? 'más (con factura)' : 'menos (sin factura)'}. Sale del campo «Porcentaje» de la ficha del proveedor en Odoo (pestaña Ventas y compras), que es el % en menos; sin dato, todo va en más. Pasá el mouse por cada celda para ver de qué proveedor salió.`} className="bg-slate-900">% en {SIGNO[parte]}</Th>
      <Th tip={TIP.plazoPago} className="bg-slate-900 text-right">Plazo pago (d)</Th>
      <Th tip={TIP.costo} className="bg-slate-900 text-right">Costo</Th>
      <Th tip={TIP.lead} className="bg-slate-900 text-right">Lead (d)</Th>
      <Th tip={TIP.seg} className="bg-slate-900 text-right">Seg. (sem)</Th>
      <Th tip={TIP.ppSem} className="bg-slate-900 text-right">P. pedido (sem)</Th>
      <Th tip={TIP.mult} className="bg-slate-900 text-right">Múltiplo</Th>
      <Th tip={TIP.min} className="bg-slate-900 text-right">Mín. compra</Th>
      <Th tip={TIP.pctResp} className="bg-slate-900 text-right">% respaldo</Th>
      <Th tip={TIP.ppU} className="bg-slate-900 text-right">P. pedido (u)</Th>
      <Th tip={TIP.stockU} className="bg-slate-900 text-right">Stock (u)</Th>
      <Th tip={TIP.stockP} className="bg-slate-900 text-right">Stock ($)</Th>
      <Th tip={TIP.estado} className="bg-slate-900 text-left">Estado</Th>
    </>
  );
  const tdsPolitica = (f: FilaInsumo) => (
    <>
      <td className="whitespace-nowrap px-2 py-1 text-slate-400">{f.categoria}</td>
      <td className="px-2 py-1 text-center"><ConFuente f={f.fuentes.clase}>{f.clase === 'Sin consumo' ? '—' : f.clase}</ConFuente></td>
      <td className="whitespace-nowrap px-2 py-1 text-slate-400">{unidadCorta(f.unidad)}</td>
      <td className="px-2 py-1 text-slate-400">{f.origen}</td>
      <td className="px-2 py-1 text-slate-400">{respaldoDe(f) || '—'}</td>
      <td className="max-w-48 truncate px-2 py-1 text-slate-400" title={f.proveedor}>{f.proveedor || '—'}</td>
      <td className="cursor-help whitespace-nowrap px-2 py-1 text-center text-slate-400" title={f.pctMenosDetalle}>{pctTxt(fraccion(f, parte))}</td>
      <td data-tip={`p|${f.productId}|plazoPago`} className={`${cel} cursor-help`}>{f.diasPago > 0 ? N(f.diasPago) : '—'}</td>
      <td data-tip={`p|${f.productId}|costo`} className={`${cel} cursor-help`}>${N(f.costo)}</td>
      <td className={cel}><ConFuente f={f.fuentes.leadTime}>{N(f.leadTimeDias)}</ConFuente></td>
      <td className={cel}><ConFuente f={f.fuentes.seguridad}>{D(f.seguridadSemanas)}</ConFuente></td>
      <td data-tip={`p|${f.productId}|ppSem`} className={`${cel} cursor-help`}>{D(Math.round((f.leadTimeDias / 7 + f.seguridadSemanas) * 10) / 10)}</td>
      <td className={cel}><ConFuente f={f.fuentes.multiplo}>{f.multiplo > 0 ? D(f.multiplo) : '—'}</ConFuente></td>
      <td className={cel}><ConFuente f={f.fuentes.minimoCompra}>{f.minimoCompra > 0 ? D(f.minimoCompra) : '—'}</ConFuente></td>
      <td data-tip={`p|${f.productId}|pctResp`} className={`${cel} cursor-help`}>{pctRespaldo(f, nm) > 0 ? `${Math.round(pctRespaldo(f, nm) * 100)}%` : '—'}</td>
      <td data-tip={`p|${f.productId}|ppU`} className={`${cel} cursor-help`}>{f.puntoPedidoU > 0 ? D(f.puntoPedidoU) : '—'}</td>
      <td data-tip={`p|${f.productId}|stock`} className={`${cel} cursor-help ${f.stock < 0 ? 'text-accent-rose' : ''}`}>{D(f.stock)}</td>
      <td data-tip={`p|${f.productId}|stockP`} className={`${cel} cursor-help`}>{f.stockPesos !== 0 ? `$${N(f.stockPesos)}` : '—'}</td>
      <td data-tip={`p|${f.productId}|estado`} className="cursor-help whitespace-nowrap px-2 py-1 text-slate-300"><span className={`mr-1.5 inline-block h-2 w-2 rounded-sm ${COLOR_ESTADO[f.estado]}`} />{f.estado}</td>
    </>
  );
  const TIP_MOTIVO = 'Por qué ese stock cuenta como capital inmovilizado: sin consumo, sin movimiento en 3 meses o stock físico por encima del máximo (las OC en camino no cuentan).';
  const TIP_FALTA = 'Falta para la seguridad ($): en los insumos bajo la seguridad, (seguridad − stock de hoy) × costo. No descuenta las OC en camino.';
  const thMeses = meses.map((m, i) => <Th key={m.mes} tip={i === 0 ? `${def.tip} ${m.etiqueta} es el mes en curso.` : def.tip} className="bg-slate-900 text-right">{m.etiqueta}</Th>);
  const tdsMeses = (f: FilaInsumo) => {
    const v = serieV(f);
    return (
      <>
        {v.map((x, i) => <td key={i} data-tip={`s|${f.productId}|${i}`} className={`${cel} cursor-help ${Math.abs(x) >= 0.005 ? 'text-slate-100' : 'text-slate-600'}`}>{fmtSerie(x)}</td>)}
        <td data-tip={`t|${f.productId}|todo`} className={`${cel} cursor-help font-medium text-slate-100`}>{fmtSerie(sum(v, (x) => x))}</td>
      </>
    );
  };
  const tdsTotalesMes = (
    <>
      {totalesMes.map((x, i) => <td key={i} className={`${cel} bg-slate-900`}>{def.pesos ? `$${M(x)}M` : <span className="text-slate-500" title="Suma de unidades distintas: solo de referencia">{D(x)}</span>}</td>)}
      <td className={`${cel} bg-slate-900`}>{def.pesos ? `$${M(sum(totalesMes, (x) => x))}M` : <span className="text-slate-500">{D(sum(totalesMes, (x) => x))}</span>}</td>
    </>
  );
  const tipAnio = `${def.tip} Se muestran los 12 meses de ${anioPlan}; el Total es la suma de esos 12 meses.${def.pesos ? ' En pesos, desde $100.000 se muestra en millones (pasá el mouse para ver el número exacto; el Excel trae los valores completos).' : ''}`;
  const celAnio = 'whitespace-nowrap px-1.5 py-1 text-right';
  const totalesAnio = idxAnio.map((i) => totalesMes[i] ?? 0);
  // En pesos, desde $100.000 se muestra en millones para que el cuadro entre en pantalla; el valor exacto va en el hover.
  const fmtAnio = (x: number) => (Math.abs(x) < 0.005 ? '—' : def.pesos ? (Math.abs(x) >= 100_000 ? `$${M(x)}M` : `$${N(x)}`) : D(x));
  const exactoAnio = (x: number) => (def.pesos && Math.abs(x) >= 100_000 ? `$${N(x)}` : undefined);
  // Segunda línea de la celda con el tilde «Ver lo que se debe»: +deuda en rojo y, entre paréntesis, el total (presupuesto + deuda).
  const fmtPlata = (x: number, enM: boolean) => (enM || Math.abs(x) >= 100_000 ? `$${M(x)}M` : `$${N(x)}`);
  const lineaDeuda = (valor: number, deuda: number, enM = false) => {
    if (!sumaDeuda(serie) || Math.abs(deuda) < 0.5) return null;
    const total = valor + deuda;
    return (
      <div className="text-[10px] leading-tight">
        <div className="text-accent-rose">+{fmtPlata(deuda, enM)}</div>
        <div className="font-medium text-slate-300">({fmtPlata(total, enM)})</div>
      </div>
    );
  };
  const deudaMesTot = idxAnio.map((i) => (sumaDeuda(serie) ? sum(filasOc, (f) => deudaParte(f)[i] ?? 0) + (otrosArr[i] ?? 0) : 0));
  const ctxExp = { meses, tipoCambioUsd: data.tipoCambioUsd, historia: data.historia, parte };
  const fmtVal = (x: number) => (def.pesos ? `$${N(x)}` : D(x));
  /** Cuenta detrás de cada celda de los cuadros de abajo. Clave: «s|id|mes» (serie), «t|id|año» (total), «p|id|columna» (política). */
  const explicar = (clave: string): string | null => {
    const [tipoC, id, resto] = clave.split('|');
    const f = porId.get(Number(id));
    if (tipoC === 'd' && id === '0') return explicarDeuda({ nombre: 'Otros (no materia prima)', deudaFacturas: data.deudaOtros?.facturas }, parte, meses.map((m) => m.etiqueta), primerVisible, nm, data.deudaFecha);
    if (!f) return null;
    if (tipoC === 'p') return explicarPolitica(f, resto ?? '', nm);
    if (tipoC === 'd') return explicarDeuda(f, parte, meses.map((m) => m.etiqueta), primerVisible, nm, data.deudaFecha);
    if (tipoC === 's') {
      const k = Number(resto);
      const exacto = def.pesos ? `Valor exacto: $${N(serieV(f)[k] ?? 0)}\n\n` : '';
      const fr = fraccion(f, parte);
      const ocTxt = f.ocLista.length
        ? ` OC en camino: ${f.ocLista.slice(0, 5).map((o) => `${o.orden} (${o.proveedor || '—'}, ${pctTxt(o.pctMenos ?? 0)} en menos)`).join('; ')}${f.ocLista.length > 5 ? '…' : ''}.`
        : '';
      const ocMk = f.ocLleganMenos?.[k] ?? 0;
      const ocTk = f.ocLlegan[k] ?? 0;
      const ocParteK = parte === 'menos' ? ocMk : ocTk - ocMk;
      const nota = SIN_DIVIDIR.includes(serie)
        ? ''
        : serie === 'presupuestoU' && f.presupuestoUMenos
          ? (() => {
              const tot = f.presupuesto[k] ?? 0;
              const nueva = Math.max(0, tot - ocTk);
              const nuevaM = Math.max(0, (f.presupuestoUMenos[k] ?? 0) - ocMk);
              const nuevaParte = parte === 'menos' ? nuevaM : nueva - nuevaM;
              return `Parte en ${NOMBRE_PARTE[parte]}: OC ya emitidas ${N(ocParteK)} de ${N(ocTk)} (confirmadas: cada OC con el % en menos de SU proveedor) + compra nueva ${N(nuevaParte)} de ${N(nueva)} (proyección: ${pctTxt(f.pctMenos)} en menos del proveedor principal, redondeado para arriba${parte === 'mas' ? '; en más, el resto' : ''}) = ${N(ocParteK + nuevaParte)}.${ocTxt} ${f.pctMenosDetalle}\n\n`;
            })()
          : (serie === 'ocLleganU' || serie === 'ocLleganP') && f.ocLleganMenos
            ? `Parte en ${NOMBRE_PARTE[parte]}: ${N(ocParteK)} de ${N(ocTk)}: cada OC con el % en menos de SU proveedor (no el del proveedor principal), redondeado para arriba.${ocTxt}\n\n`
        : serie === 'presupuestoP'
          ? `Parte en ${NOMBRE_PARTE[parte]}: las mismas unidades que «Presupuesto (u)» de esta pestaña (las OC ya emitidas con el % en menos de su proveedor y la compra nueva con el ${pctTxt(f.pctMenos)} del proveedor principal, redondeado para arriba; en más, el resto) × costo${parte === 'menos' ? ', sin IVA' : ', con IVA salvo importación'}. Se pagan según la condición del proveedor, así que la plata puede caer en otro mes que las unidades. ${f.pctMenosDetalle}\n\n`
          : serie === 'pagoP'
          ? `Parte en ${NOMBRE_PARTE[parte]}: ${pctTxt(fr)} de las compras y OC del insumo${parte === 'menos' ? ', sin IVA' : ', con IVA salvo importación'}. ${f.pctMenosDetalle}\n\n`
          : `Parte en ${NOMBRE_PARTE[parte]}: ${pctTxt(fr)} del total de abajo (en menos redondeado para arriba a unidades enteras; en más, el resto). ${f.pctMenosDetalle}\n\n`;
      const dk = sumaDeuda(serie) ? (deudaParte(f)[k] ?? 0) : 0;
      const notaDeuda = Math.abs(dk) >= 0.5
        ? (() => { const vk = serieV(f)[k] ?? 0; return `Línea roja: lo que se debe que vence este mes, $${N(dk)} (facturas sin pagar de Odoo; el detalle, en la columna «Se debe»).\nEntre paréntesis, el total: $${N(vk)} + $${N(dk)} = $${N(vk + dk)}.\n\n`; })()
        : '';
      return exacto + notaDeuda + nota + explicarCeldaSerie(f, serie, k, ctxExp);
    }
    if (tipoC === 't') {
      const v = serieV(f);
      const idx = resto === 'anio' ? idxAnio : meses.map((_, i) => i);
      return explicarTotalFila(f, idx.map((i) => ({ etiqueta: meses[i]!.etiqueta, valor: v[i] ?? 0 })), fmtVal, resto === 'anio' ? `Total ${anioPlan}` : 'Total');
    }
    return null;
  };
  const editado = precioEdit ? (data.filas.find((f) => f.productId === precioEdit.productId) ?? null) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
        <Tip text={tipParte(parte)} className="cursor-help border-b border-dotted border-slate-600">
          <b>Presupuesto en {NOMBRE_PARTE[parte]}</b> ({parte === 'mas' ? 'con factura' : 'sin factura'})
        </Tip>
        {' · '}
        {conPct === 0
          ? 'Todavía ningún proveedor tiene cargado el % en menos en Odoo (campo «Porcentaje» de la ficha, pestaña Ventas y compras): todo va en más.'
          : `${N(conPct)} insumos con proveedor que tiene % en menos en Odoo; el resto va todo en más.`}
        {' '}Consumo y stock al cierre no se dividen.
      </div>
      {escenario && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent-amber/50 bg-accent-amber/10 px-3 py-2 text-sm text-slate-200">
          <span><b>Escenario:</b> estás viendo los números con el plan de producción editado abajo, no con el de Equipo de gestión en Odoo.</span>
          <button type="button" onClick={() => { setEdit(null); setEscenario(null); }} className="ml-auto rounded border border-slate-600 px-3 py-1 text-xs hover:bg-slate-800">Volver al plan de Odoo</button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <select className={SELECT} value={tipo} onChange={(e) => { setTipo(e.target.value); setCategoria(''); }}>
          <option value="todo">Materia prima + reventa</option>
          <option value="Materia Prima">Solo materia prima</option>
          <option value="Reventa">Solo reventa</option>
        </select>
        <select className={SELECT} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={SELECT} value={clase} onChange={(e) => setClase(e.target.value)}>
          <option value="">Toda clase</option>
          {['A', 'B', 'C', 'Sin consumo'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={SELECT} value={origen} onChange={(e) => setOrigen(e.target.value)}>
          <option value="">Todo origen</option>
          {['Local', 'Brasil', 'China'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className={SELECT} placeholder="Buscar insumo o proveedor…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
        <Tip text="Excel con los dos cuadros en hojas separadas (Política y stock, y la serie elegida en «Ver por mes»), con los filtros de arriba; trae también una hoja con el plan de producción usado.">
          <button type="button" disabled={!!exportando} onClick={() => void exportarArchivo('excel')} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">{exportando === 'excel' ? 'Armando…' : 'Descargar Excel'}</button>
        </Tip>
        <Tip text="PDF A3 apaisado del cuadro de compras y OC: insumo, categoría, clase, unidad, origen y proveedor, más la serie elegida mes a mes. La política completa va en el Excel.">
          <button type="button" disabled={!!exportando} onClick={() => void exportarArchivo('pdf')} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">{exportando === 'pdf' ? 'Armando…' : 'Descargar PDF'}</button>
        </Tip>
        <button type="button" onClick={exportar} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-400 hover:bg-slate-800">CSV</button>
        <Tip text="Las lecturas de Odoo (stock, OC, costos, dólar, consumo) se guardan un rato para que la página cargue rápido. Este botón las descarta y vuelve a leer todo de Odoo ahora. Tarda unos segundos.">
          <button type="button" disabled={forzando} onClick={() => void forzarSync()} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">{forzando ? 'Sincronizando…' : 'Forzar sincronización'}</button>
        </Tip>
        <span>{N(filas.length)} insumos</span>
        <span className="ml-auto"><LastUpdated dataUpdatedAt={q.dataUpdatedAt} /></span>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-slate-200">Compras y OC por mes</h3>
          <Tip text={def.tip} className="block w-64">
            <select className={`${SELECT} border-accent-amber/60`} value={serie} onChange={(e) => setSerie(e.target.value as Serie)}>
              {SERIES.map((s) => <option key={s.v} value={s.v} title={SIN_DIVIDIR.includes(s.v) ? `${s.tip} No se divide en + y −.` : `${s.tip} ${tipParte(parte)}`}>Ver por mes: {s.label}</option>)}
            </select>
          </Tip>
          <Tip text={GUIA_SERIES(parte)} className="inline-block">
            <span aria-label="Qué muestra cada serie" className="inline-flex h-6 w-6 cursor-help items-center justify-center rounded-full border border-slate-600 text-xs text-slate-300">?</span>
          </Tip>
          <label className="flex items-center gap-1.5 text-xs text-slate-400"><input type="checkbox" checked={soloConValor} onChange={(e) => setSoloConValor(e.target.checked)} />Solo insumos con «{def.label}» en algún mes</label>
          <Tip text={TIP_DEUDA(parte)} className="inline-block">
            <label className="flex cursor-help items-center gap-1.5 text-xs text-slate-400"><input type="checkbox" checked={verDeuda} onChange={(e) => setVerDeuda(e.target.checked)} />Ver lo que se debe <span className="text-slate-500">(facturas sin pagar · ${M(deudaTab)}M)</span></label>
          </Tip>
          <span className="ml-auto text-xs text-slate-500">{N(filasOc.length)} insumos · dólar Odoo ${N(data.tipoCambioUsd)}</span>
        </div>
        {precioEdit && editado && (
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-accent-amber/50 bg-accent-amber/10 p-3 text-xs text-slate-200">
            <div className="min-w-64">
              <div className="font-semibold">{editado.nombre}</div>
              <div className="text-slate-400">{precioEdit.rol === 'principal' ? 'Proveedor principal' : 'Local / respaldo'} · Odoo dice {(() => { const x = precioEdit.rol === 'principal' ? editado.precioPrincipal : editado.precioRespaldo; return x ? `${x.odoo.moneda === 'USD' ? 'US$' : '$'}${x.odoo.precio.toLocaleString('es-AR', { maximumFractionDigits: 6 })}` : '—'; })()}</div>
            </div>
            <label className="flex flex-col gap-1">Precio por {unidadCorta(editado.unidad) || 'unidad'}
              <input autoFocus inputMode="decimal" value={precioEdit.precio} onChange={(e) => setPrecioEdit({ ...precioEdit, precio: e.target.value })} className="w-32 rounded border border-slate-600 bg-slate-900 px-2 py-1 text-right" placeholder="0,0239" />
            </label>
            <label className="flex flex-col gap-1">Moneda
              <select value={precioEdit.moneda} onChange={(e) => setPrecioEdit({ ...precioEdit, moneda: e.target.value === 'USD' ? 'USD' : 'ARS' })} className="rounded border border-slate-600 bg-slate-900 px-2 py-1">
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
            </label>
            <label className="flex flex-1 flex-col gap-1">Motivo (opcional)
              <input value={precioEdit.motivo} onChange={(e) => setPrecioEdit({ ...precioEdit, motivo: e.target.value })} className="min-w-48 rounded border border-slate-600 bg-slate-900 px-2 py-1" placeholder="ej. precio real de la última OC con 4 decimales" />
            </label>
            <button type="button" disabled={guardandoPrecio} onClick={() => void guardarPrecio('guardar')} className="rounded border border-accent-amber/70 px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50">{guardandoPrecio ? 'Guardando…' : 'Guardar'}</button>
            {(precioEdit.rol === 'principal' ? editado.precioPrincipal.editado : editado.precioRespaldo?.editado) && (
              <button type="button" disabled={guardandoPrecio} onClick={() => void guardarPrecio('borrar')} className="rounded border border-slate-600 px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50">Volver al de Odoo</button>
            )}
            <button type="button" onClick={() => { setPrecioEdit(null); setErrorPrecio(''); }} className="rounded border border-slate-700 px-3 py-1.5 text-slate-400 hover:bg-slate-800">Cancelar</button>
            {errorPrecio && <span className="w-full text-accent-rose">{errorPrecio}</span>}
            <span className="w-full text-slate-500">Se guarda en la web (no cambia Odoo) y se usa para valorizar compras, OC a emitir y pago. Queda marcado con un punto ámbar.</span>
          </div>
        )}
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-slate-800">
          <table className="w-full table-fixed text-[11px]">
            <colgroup>
              <col className="w-60" />
              {idxAnio.map((i) => <col key={i} />)}
              <col className="w-24" />
              {verDeuda && <col className="w-24" />}
            </colgroup>
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-slate-800 bg-slate-900">
                <Th tip="Clic en el insumo para ver o editar el costo con el que se valoriza (punto ámbar = costo editado en la web)." className="sticky left-0 z-30 bg-slate-900 text-left">Insumo</Th>
                {idxAnio.map((i) => <Th key={i} tip={tipAnio} className="bg-slate-900 text-right">{meses[i]!.etiqueta}</Th>)}
                <Th tip={`Total ${anioPlan}: suma de los 12 meses.`} className="bg-slate-900 text-right">Total {anioPlan}</Th>
                {verDeuda && <Th tip={TIP_DEUDA(parte)} className="bg-slate-900 text-right text-accent-amber">Se debe</Th>}
              </tr>
              <tr className="border-b border-slate-700 bg-slate-900 font-medium text-slate-100">
                <td className="sticky left-0 z-30 bg-slate-900 px-2 py-1">Total ({N(filasOc.length)})</td>
                {totalesAnio.map((x, k) => <td key={k} title={exactoAnio(x)} className={`${celAnio} bg-slate-900`}>{def.pesos ? `$${M(x)}M` : <span className="text-slate-500" title="Suma de unidades distintas: solo de referencia">{D(x)}</span>}{lineaDeuda(x, deudaMesTot[k] ?? 0, true)}</td>)}
                <td className={`${celAnio} bg-slate-900`}>{def.pesos ? `$${M(sum(totalesAnio, (x) => x))}M` : <span className="text-slate-500">{D(sum(totalesAnio, (x) => x))}</span>}{lineaDeuda(sum(totalesAnio, (x) => x), sum(deudaMesTot, (x) => x), true)}</td>
                {verDeuda && <td title={`$${N(deudaVisible)}`} className={`${celAnio} bg-slate-900 text-accent-amber`}>${M(deudaVisible)}M</td>}
              </tr>
            </thead>
            <TbodyTip explicar={explicar} className="tabular-nums">
              {visiblesOc.map((f) => {
                const v = serieV(f);
                const va = idxAnio.map((i) => v[i] ?? 0);
                const dv = sumaDeuda(serie) ? (() => { const d = deudaParte(f); return idxAnio.map((i) => d[i] ?? 0); })() : null;
                const x = f.precioPrincipal;
                const abrir = () => data.puedeEditar && data.preciosEditablesDisponible && setPrecioEdit({ productId: f.productId, rol: 'principal', precio: String(x.precio), moneda: x.moneda, motivo: x.editado?.motivo ?? '' });
                return (
                  <tr key={f.productId} className="border-b border-slate-800/60">
                    <td className="sticky left-0 z-10 bg-slate-900 px-2 py-1 text-slate-200">
                      <Tip text={`${f.nombre} (${unidadCorta(f.unidad) || 'u'})\n${tipPrecio(x, 'Proveedor principal')}`} className="block">
                        <button type="button" onClick={abrir} className={`flex w-full items-center gap-1.5 text-left ${data.puedeEditar ? 'cursor-pointer hover:underline' : 'cursor-help'}`}>
                          {x.editado && <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-accent-amber" />}
                          <span className="truncate">{f.nombre}</span>
                        </button>
                      </Tip>
                    </td>
                    {va.map((y, k) => <td key={k} data-tip={`s|${f.productId}|${idxAnio[k]}`} className={`${celAnio} cursor-help ${Math.abs(y) >= 0.005 ? 'text-slate-100' : 'text-slate-600'}`}>{fmtAnio(y)}{dv && lineaDeuda(y, dv[k] ?? 0)}</td>)}
                    <td data-tip={`t|${f.productId}|anio`} className={`${celAnio} cursor-help font-medium text-slate-100`}>{fmtAnio(sum(va, (y) => y))}{dv && lineaDeuda(sum(va, (y) => y), sum(dv, (y) => y))}</td>
                    {verDeuda && (() => { const dt = deudaTotal(f); return <td data-tip={`d|${f.productId}|`} className={`${celAnio} cursor-help ${Math.abs(dt) >= 0.5 ? 'text-accent-amber' : 'text-slate-600'}`}>{Math.abs(dt) >= 0.5 ? (Math.abs(dt) >= 100_000 ? `$${M(dt)}M` : `$${N(dt)}`) : '—'}</td>; })()}
                  </tr>
                );
              })}
              {verDeuda && Math.abs(otrosTotal) >= 0.5 && (() => {
                const dv = idxAnio.map((i) => otrosArr[i] ?? 0);
                return (
                  <tr className="border-b border-slate-800/60">
                    <td className="sticky left-0 z-10 bg-slate-900 px-2 py-1 italic text-slate-400"><Tip text="Lo del Excel «Pagos por mes» que no es materia prima del plan (imprenta, precintos, servicios…). Está para que el total de lo que se debe dé igual que el Excel." className="block cursor-help">Otros (no materia prima)</Tip></td>
                    {dv.map((y, k) => <td key={k} data-tip={`d|0|`} className={`${celAnio} cursor-help text-slate-600`}>—{sumaDeuda(serie) && lineaDeuda(0, y)}</td>)}
                    <td data-tip={`d|0|`} className={`${celAnio} cursor-help text-slate-600`}>—{sumaDeuda(serie) && lineaDeuda(0, sum(dv, (y) => y))}</td>
                    <td data-tip={`d|0|`} className={`${celAnio} cursor-help text-accent-amber`}>{Math.abs(otrosTotal) >= 100_000 ? `$${M(otrosTotal)}M` : `$${N(otrosTotal)}`}</td>
                  </tr>
                );
              })()}
            </TbodyTip>
          </table>
        </div>
        {filasOc.length > limiteOc && (
          <button type="button" onClick={() => setLimiteOc((l) => l + 300)} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Mostrar más ({N(filasOc.length - limiteOc)} restantes)</button>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-200">Política y stock <span className="ml-1 text-xs font-normal text-slate-500">{N(filas.length)} insumos · identificación, política de inventario, stock de hoy, inmovilizado y faltante</span></h3>
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-slate-800 bg-slate-900">
                <Th className="sticky left-0 z-30 min-w-56 bg-slate-900 text-left">Insumo</Th>
                {thPolitica}
                <Th tip={TIP_MOTIVO} className="bg-slate-900 text-left">Motivo del inmovilizado</Th>
                <Th tip={TIP_FALTA} className="bg-slate-900 text-right">Falta seguridad ($)</Th>
              </tr>
              <tr className="border-b border-slate-700 bg-slate-900 font-medium text-slate-100">
                <td className="sticky left-0 z-30 bg-slate-900 px-2 py-1">Total ({N(filas.length)})</td>
                <td colSpan={17} className="bg-slate-900" />
                <td className={`${cel} bg-slate-900`}>${M(sum(filas, (f) => f.stockPesos))}M</td>
                <td colSpan={2} className="bg-slate-900" />
                <td className={`${cel} bg-slate-900`}>${M(sum(filas, (f) => f.faltaPesos))}M</td>
              </tr>
            </thead>
            <TbodyTip explicar={explicar} className="tabular-nums">
              {visibles.map((f) => (
                <tr key={f.productId} className="border-b border-slate-800/60">
                  <td className="sticky left-0 z-10 max-w-72 truncate bg-slate-900 px-2 py-1 text-slate-200" title={f.nombre}>{f.nombre}</td>
                  {tdsPolitica(f)}
                  <td data-tip={`p|${f.productId}|inmovilizado`} className="max-w-64 cursor-help truncate px-2 py-1 text-slate-400">{f.motivoInmovilizado || '—'}</td>
                  <td data-tip={`p|${f.productId}|falta`} className={`${cel} cursor-help ${f.faltaPesos > 0 ? 'text-accent-rose' : 'text-slate-600'}`}>{f.faltaPesos > 0 ? `$${N(f.faltaPesos)}` : '—'}</td>
                </tr>
              ))}
            </TbodyTip>
          </table>
        </div>
        {filas.length > limite && (
          <button type="button" onClick={() => setLimite((l) => l + 300)} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Mostrar más ({N(filas.length - limite)} restantes)</button>
        )}
      </section>

      <OcIgnoradasPlegable datos={data.ocIgnoradas} />


      <details className="group rounded-lg border border-slate-800">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-200">
          <span className="text-slate-500 transition-transform group-open:rotate-90">▸</span>
          <Tip text="Los dos cuadros de arriba juntos en una sola tabla, una fila por insumo: identificación, política, stock, la serie elegida en «Ver por mes» y el inmovilizado y faltante. Usa los mismos filtros." className="cursor-help border-b border-dotted border-slate-600">Tabla completa (como la hoja ABC)</Tip>
          <span className="text-xs font-normal text-slate-500">{N(filasOc.length)} insumos · {def.label}</span>
        </summary>
        <div className="border-t border-slate-800 p-3">
          <div className="max-h-[75vh] overflow-auto rounded-lg border border-slate-800">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-20">
                <tr className="border-b border-slate-800 bg-slate-900">
                  <Th className="sticky left-0 z-30 min-w-56 bg-slate-900 text-left">Insumo</Th>
                  {thPolitica}
                  {thMeses}
                  <Th className="bg-slate-900 text-right">Total</Th>
                  <Th tip={TIP_MOTIVO} className="bg-slate-900 text-left">Motivo del inmovilizado</Th>
                  <Th tip={TIP_FALTA} className="bg-slate-900 text-right">Falta seguridad ($)</Th>
                </tr>
                <tr className="border-b border-slate-700 bg-slate-900 font-medium text-slate-100">
                  <td className="sticky left-0 z-30 bg-slate-900 px-2 py-1">Total ({N(filasOc.length)})</td>
                  <td colSpan={17} className="bg-slate-900" />
                  <td className={`${cel} bg-slate-900`}>${M(sum(filasOc, (f) => f.stockPesos))}M</td>
                  <td className="bg-slate-900" />
                  {tdsTotalesMes}
                  <td className="bg-slate-900" />
                  <td className={`${cel} bg-slate-900`}>${M(sum(filasOc, (f) => f.faltaPesos))}M</td>
                </tr>
              </thead>
              <TbodyTip explicar={explicar} className="tabular-nums">
                {visiblesOc.map((f) => (
                  <tr key={f.productId} className="border-b border-slate-800/60">
                    <td className="sticky left-0 z-10 max-w-72 truncate bg-slate-900 px-2 py-1 text-slate-200" title={f.nombre}>{f.nombre}</td>
                    {tdsPolitica(f)}
                    {tdsMeses(f)}
                    <td data-tip={`p|${f.productId}|inmovilizado`} className="max-w-64 cursor-help truncate px-2 py-1 text-slate-400">{f.motivoInmovilizado || '—'}</td>
                    <td data-tip={`p|${f.productId}|falta`} className={`${cel} cursor-help ${f.faltaPesos > 0 ? 'text-accent-rose' : 'text-slate-600'}`}>{f.faltaPesos > 0 ? `$${N(f.faltaPesos)}` : '—'}</td>
                  </tr>
                ))}
              </TbodyTip>
            </table>
          </div>
        </div>
      </details>

      <details className="group rounded-lg border border-slate-800" open={hayEdicion || undefined}>
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-200">
          <span className="text-slate-500 transition-transform group-open:rotate-90">▸</span>
          <Tip text="Plan consensuado de producción y ventas de la hoja del año de Equipo de gestión en Odoo, en unidades por mes completo: podés cambiar cualquier número para ver un escenario (se recalcula toda la tabla de arriba; no se guarda en Odoo, queda solo en este navegador). Debajo, la política de inventario y las excepciones vigentes, las mismas del Plan de ventas y compras MP: lead time y seguridad por origen, cortes ABC, meses de historia y excepciones por insumo. Solo quien tiene permiso puede editarlas; eso sí se guarda (en la web, no en Odoo) y cambia los números de todos." className="cursor-help border-b border-dotted border-slate-600">1. Plan de producción y política de inventario</Tip>
          <span className="text-xs font-normal text-slate-500">plan editable para escenarios, política y excepciones</span>
        </summary>
        <div className="space-y-3 border-t border-slate-800 p-3">
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/60">
                  <Th className="text-left">Concepto</Th>
                  {planOdoo.map((m) => <Th key={m.mes} className="text-right">{m.etiqueta}</Th>)}
                  <Th className="text-right">Total</Th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {FILAS_PLAN.map(([k, label]) => (
                  <tr key={k} className="border-b border-slate-800/60">
                    <td className="whitespace-nowrap px-2 py-1.5 text-slate-300">{label}</td>
                    {planOdoo.map((m, i) => {
                      const v = edit?.[k]?.[i];
                      const cambiado = v != null && v !== m[k];
                      return (
                        <td key={m.mes} className="px-1 py-1">
                          <Tip text={`En Odoo: ${N(m[k])}${cambiado ? ` · editado: ${N(v)}` : ''}`} className="block">
                            <input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              value={valorPlan(k, i)}
                              onChange={(e) => {
                                const n = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
                                setEdit((prev) => {
                                  const nuevo: PlanEdit = prev ? { ...prev } : { produccionColchones: [], produccionSillones: [], ventasColchones: [] };
                                  const fila = [...(nuevo[k] ?? [])];
                                  fila[i] = n;
                                  nuevo[k] = fila;
                                  return nuevo;
                                });
                              }}
                              className={`w-20 rounded border bg-slate-900 px-1.5 py-1 text-right text-xs ${cambiado ? 'border-accent-amber text-accent-amber' : 'border-slate-700 text-slate-200'}`}
                            />
                          </Tip>
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right font-medium text-slate-100">{N(planOdoo.reduce((a, _, i) => a + valorPlan(k, i), 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!hayEdicion || recalculando} onClick={() => void recalcular(edit)} className="rounded border border-accent-amber/70 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-50">
              {recalculando ? 'Recalculando…' : 'Recalcular con este plan'}
            </button>
            <button type="button" disabled={!edit} onClick={() => { setEdit(null); setEscenario(null); }} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50">Volver al plan de Odoo</button>
            {errorEsc && <span className="text-xs text-accent-rose">{errorEsc}</span>}
            <span className="text-xs text-slate-500">{planOdoo[0]?.etiqueta} es el mes en curso: el cálculo toma solo la parte que falta del mes. Pocket, EPS, % de sommier y metros de tela por sillón se editan abajo, en la política de inventario.</span>
          </div>
          {base && <PlanComprasPolitica data={base} onGuardado={alGuardarPolitica} />}
        </div>
      </details>
      {(data.avisos ?? []).length > 0 && (
        <ul className="space-y-1 text-xs text-slate-500">{data.avisos.map((a, i) => <li key={i}>• {a}</li>)}</ul>
      )}
    </div>
  );
}

export default function PresupuestoComprasApp({ parte }: { parte: Parte }) {
  return (
    <QueryProvider>
      <Contenido parte={parte} />
    </QueryProvider>
  );
}
