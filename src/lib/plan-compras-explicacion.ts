// Explica, con los números reales de cada insumo, la cuenta detrás de cada celda de «Presupuesto de compras» (hover).
// Reconstruye la cuenta del motor (plan-compras-motor.ts) a partir de lo que ya trae la fila: no recalcula nada, solo muestra
// cada paso con sus valores. Funciones puras, sin Odoo ni React.

import type { FilaInsumo, PlanMes } from '@/lib/plan-compras-mp-tipos';
import { esUnidadDiscreta } from '@/lib/minmax-odoo';

export type SerieExplicable = 'ocEmitirU' | 'ocEmitirP' | 'compraU' | 'compraP' | 'ocLleganU' | 'ocLleganP' | 'consumoU' | 'consumoP' | 'stockCierreU' | 'pagoP' | 'presupuestoU' | 'presupuestoP';

export interface ContextoExplicacion {
  meses: PlanMes[];
  /** Pesos por dólar de Odoo. */
  tipoCambioUsd: number;
  /** Meses cerrados (AAAA-MM) con los que se calcula el coeficiente. */
  historia?: { meses: string[]; colchonesPorMes?: number[]; sillonesPorMes?: number[] };
  /** Pestaña del presupuesto (+ con factura / − sin factura). Con ella, «Presupuesto ($)» explica solo esa parte. */
  parte?: 'mas' | 'menos';
}

const SEMANAS_POR_MES = 52 / 12;
const IVA = 0.21;

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const etiquetaMes = (m: string) => `${MES[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(2, 4)}`;
const fn = (x: number, dec = 2) => (Number.isFinite(x) ? (Math.round(x * 10 ** dec) / 10 ** dec).toLocaleString('es-AR', { maximumFractionDigits: dec }) : '—');
const u = (x: number) => fn(x, Math.abs(x) >= 100 ? 0 : 2);
const p = (x: number) => `$${Math.round(x).toLocaleString('es-AR')}`;
const p2 = (x: number) => `$${fn(x, Math.abs(x) >= 100 ? 0 : 4)}`;
const redondear = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const unidad = (f: FilaInsumo) => (f.unidad === 'Unidades' ? 'u' : f.unidad === 'Unidad de Mil' ? 'mil u' : f.unidad === 'Par' ? 'pares' : f.unidad);

function stockPrevio(f: FilaInsumo, k: number): number {
  return k === 0 ? f.stock : (f.stockCierre[k - 1] ?? 0);
}

/** De dónde sale el coeficiente: consumo de los últimos meses cerrados, mes por mes, ÷ divisor del driver (también mes por mes). */
function cuentaCoeficiente(f: FilaInsumo, ctx: ContextoExplicacion): string[] {
  const h = ctx.historia;
  const meses = h?.meses ?? [];
  const porMes = f.consumoHistoricoMeses ?? [];
  const origen = f.fuentes.coeficiente.de;
  const l = ['\nDe dónde sale el coeficiente:'];
  if (!meses.length || porMes.length !== meses.length) {
    l.push(`Consumo de los últimos meses cerrados en Odoo: ${u(f.consumoHistorico)} ${unidad(f)}.`);
  } else {
    const driver = f.driver;
    const divisorMes = (j: number): number | null =>
      driver === 'Prod Colchones' ? (h?.colchonesPorMes?.[j] ?? null)
      : driver === 'Prod Sillones' ? (h?.sillonesPorMes?.[j] ?? null)
      : driver === 'Prod Total' ? (h?.colchonesPorMes && h?.sillonesPorMes ? (h.colchonesPorMes[j] ?? 0) + (h.sillonesPorMes[j] ?? 0) : null)
      : driver === 'Mes' ? 1
      : null;
    const nombreDiv = driver === 'Mes' ? 'mes' : driver === 'Prod Colchones' ? 'colchones producidos' : driver === 'Prod Sillones' ? 'sillones equivalentes producidos' : driver === 'Prod Total' ? 'colchones + sillones producidos' : '';
    l.push(`Mes por mes (${meses.length} meses cerrados), consumo en Odoo${nombreDiv ? ` y ${nombreDiv}` : ''}:`);
    meses.forEach((m, j) => {
      const d = divisorMes(j);
      l.push(`• ${etiquetaMes(m)}: consumió ${u(porMes[j] ?? 0)} ${unidad(f)}${d !== null && driver !== 'Mes' ? ` · ${nombreDiv}: ${u(d)}` : ''}`);
    });
    l.push(`Total: ${u(f.consumoHistorico)} ${unidad(f)}${driver && driver !== 'Mes' && divisorMes(0) !== null ? ` · ${nombreDiv}: ${u(meses.reduce((a, _, j) => a + (divisorMes(j) ?? 0), 0))}` : ''}.`);
  }
  if (origen === 'Calculado' && f.coeficiente > 0) {
    const divisor = f.consumoHistorico / f.coeficiente;
    const que = f.driver === 'Mes' ? 'meses' : /^Prod/.test(f.driver) ? `unidades producidas (${f.driver})` : `consumo de todo el grupo (${f.driver})`;
    l.push(`Coeficiente = ${u(f.consumoHistorico)} ÷ ${fn(divisor, 2)} ${que} = ${fn(f.coeficiente, 6)}.`);
  } else {
    l.push(`El coeficiente ${fn(f.coeficiente, 6)} no se calcula con esa historia: ${f.fuentes.coeficiente.detalle}`);
  }
  return l;
}

function consumo(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const c = f.consumo[k] ?? 0;
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  if (f.metodo === 'Continuidad') return `Consumo ${mes}: ${u(c)} ${unidad(f)}.\nEl método de este insumo es «Continuidad»: no se proyecta consumo (coeficiente 0).`;
  const coef = f.coeficiente;
  const driver = coef > 0 ? c / coef : 0;
  const lineas = [`Consumo de ${mes} = coeficiente × driver del mes`];
  lineas.push(`Coeficiente: ${fn(coef, 6)} ${unidad(f)} por unidad del driver «${f.driver || 'sin driver'}» (${f.fuentes.coeficiente.de}).`);
  if (coef > 0) lineas.push(`Driver del mes (${f.driver}): ${fn(driver, 2)}${k === 0 ? ' — solo lo que falta del mes en curso' : ''}.`);
  lineas.push(`${fn(coef, 6)} × ${fn(driver, 2)} = ${u(c)} ${unidad(f)}.`);
  if (f.metodo === 'Agotar stock') lineas.push('Método «Agotar stock»: nunca más de lo que alcanza con el stock más las OC que llegan.');
  lineas.push(...cuentaCoeficiente(f, ctx));
  return lineas.join('\n');
}

function consumoPesos(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const c = f.consumo[k] ?? 0;
  return `${consumo(f, k, ctx)}\n\nEn $ = consumo × costo vigente:\n${u(c)} ${unidad(f)} × ${p2(f.costo)} = ${p(c * f.costo)}.\nEl costo es el de Odoo (o el fijado en la política); sin IVA.`;
}

function compraUnidades(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const prev = stockPrevio(f, k);
  const oc = f.ocLlegan[k] ?? 0;
  const cons = f.consumo[k] ?? 0;
  const consSig = f.consumo[k + 1] ?? f.consumo[k] ?? 0;
  const seg = f.seguridadSemanas;
  const necesidad = (seg * consSig) / SEMANAS_POR_MES;
  const posicion = prev + oc - cons;
  const compra = f.compra[k] ?? 0;
  const l = [`Compra que tiene que llegar en ${mes}`];
  l.push(`Stock ${k === 0 ? 'de hoy' : 'al cierre del mes anterior'}: ${u(prev)} + OC que llegan: ${u(oc)} − consumo del mes: ${u(cons)} = ${u(posicion)}.`);
  l.push(`Seguridad que se quiere tener al cierre: ${fn(seg, 1)} sem × consumo del mes siguiente ${u(consSig)} ÷ ${fn(SEMANAS_POR_MES, 2)} sem por mes = ${u(necesidad)}.`);
  if (seg === 0) {
    l.push('Este insumo no tiene seguridad (sin consumo o «no se compra»): no se programa compra.');
  } else if (compra <= 0) {
    if (posicion >= necesidad) l.push(`${u(posicion)} ≥ ${u(necesidad)}: alcanza, no hace falta comprar.`);
    else l.push(`${u(posicion)} < ${u(necesidad)}, pero una compra nueva todavía no llega a tiempo en este mes (lead time ${fn(f.leadTimeDias, 0)} días): se cubre con lo ya pedido o con el respaldo.`);
  } else {
    const falta = Math.max(0, cons + necesidad - (prev + oc));
    l.push(`${u(posicion)} < ${u(necesidad)}: hay que comprar. Falta = consumo ${u(cons)} + seguridad ${u(necesidad)} − (stock ${u(prev)} + OC ${u(oc)}) = ${u(falta)}.`);
    if (f.multiplo > 0) l.push(`Redondeado para arriba al múltiplo de ${u(f.multiplo)} (${f.fuentes.multiplo.de}).`);
    if (f.minimoCompra > 0) l.push(`Mínimo por compra: ${u(f.minimoCompra)} (${f.fuentes.minimoCompra.de}).`);
    l.push(`Compra = ${u(compra)} ${unidad(f)}.`);
  }
  return l.join('\n');
}

function precios(f: FilaInsumo, ctx: ContextoExplicacion): string[] {
  const l: string[] = [];
  const x = f.precioPrincipal;
  l.push(`Precio principal (${x.proveedor || '—'}): ${x.moneda === 'USD' ? `US$${fn(x.precio, 4)} × dólar Odoo ${fn(ctx.tipoCambioUsd, 0)} = ` : ''}${p2(x.precioArs)} (${x.de}).`);
  if (f.precioRespaldo) l.push(`Precio del respaldo local (${f.precioRespaldo.proveedor || '—'}): ${p2(f.precioRespaldo.precioArs)} (${f.precioRespaldo.de}).`);
  return l;
}

function valorizada(f: FilaInsumo, k: number, ctx: ContextoExplicacion, que: 'compra' | 'ocEmitir'): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const unid = que === 'compra' ? (f.compra[k] ?? 0) : (f.ocEmitir[k] ?? 0);
  const pesos = que === 'compra' ? (f.compraPesos[k] ?? 0) : (f.ocEmitirPesos[k] ?? 0);
  const resp = que === 'compra' ? (f.respaldo[k] ?? 0) : 0;
  const l = [`${que === 'compra' ? 'Compra al llegar' : 'OC a emitir'} de ${mes} en $ = unidades × precio de su proveedor`];
  l.push(...precios(f, ctx));
  if (que === 'compra' && f.precioRespaldo && resp > 0) {
    const principal = unid - resp;
    l.push(`Principal: ${u(principal)} ${unidad(f)} × ${p2(f.precioPrincipal.precioArs)} = ${p(principal * f.precioPrincipal.precioArs)}.`);
    l.push(`Respaldo: ${u(resp)} ${unidad(f)} × ${p2(f.precioRespaldo.precioArs)} = ${p(resp * f.precioRespaldo.precioArs)}.`);
  } else if (f.precioRespaldo && que === 'ocEmitir') {
    l.push(`Parte del principal a su precio y parte del respaldo al suyo: ${u(unid)} ${unidad(f)} en total.`);
  } else {
    l.push(`${u(unid)} ${unidad(f)} × ${p2(f.precioPrincipal.precioArs)} = ${p(unid * f.precioPrincipal.precioArs)}.`);
  }
  l.push(`Total del mes: ${p(pesos)}. Sin IVA ni arancel.`);
  return l.join('\n');
}

function ocEmitirUnidades(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const leadMeses = redondear(f.leadTimeDias / 30);
  const total = f.ocEmitir[k] ?? 0;
  const feeds: string[] = [];
  let origen = 0;
  for (let j = 0; j < f.compra.length; j++) {
    const entra = k === 0 ? j - leadMeses <= 0 : j - leadMeses === k;
    if (!entra) continue;
    const c = (f.compra[j] ?? 0) - (f.respaldo[j] ?? 0);
    origen += c;
    if (Math.abs(c) > 0.004) feeds.push(`${ctx.meses[j]?.etiqueta ?? `mes ${j + 1}`}: ${u(c)}`);
  }
  const l = [`OC a emitir en ${mes} = las compras que llegan ${fn(leadMeses, 0)} mes(es) después (lead time ${fn(f.leadTimeDias, 0)} días ÷ 30, redondeado)`];
  l.push(k === 0 ? 'En el primer mes se juntan también las compras que ya no llegan a tiempo: se piden hoy.' : `Lo que llega en ${ctx.meses[k + leadMeses]?.etiqueta ?? 'el mes que corresponde'} se pide en ${mes}.`);
  l.push(feeds.length ? `Compras que entran: ${feeds.join(' + ')} = ${u(origen)} ${unidad(f)}.` : 'Ninguna compra entra en este mes.');
  const dif = total - origen;
  if (Math.abs(dif) > 0.01) l.push(`+ parte pedida al respaldo local (su lead time es más corto): ${u(dif)}.`);
  l.push(`OC a emitir = ${u(total)} ${unidad(f)}.`);
  return l.join('\n');
}

function ocLlegan(f: FilaInsumo, k: number, ctx: ContextoExplicacion, pesos: boolean): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const x = f.ocLlegan[k] ?? 0;
  const l = [`OC ya emitidas en Odoo que se espera lleguen en ${mes}`];
  l.push('Se toma lo pendiente de recibir de cada línea de OC confirmada según su fecha prevista (mes en curso y los 3 siguientes; lo vencido o más lejano cae en el mes siguiente al actual).');
  const lista = f.ocLista.slice(0, 6).map((o) => `• ${o.orden} (${o.proveedor || '—'}): ${u(o.pendiente)} ${unidad(f)} prevista ${o.llegada}`);
  if (lista.length) l.push(`OC pendientes de este insumo (${f.ocLista.length}):\n${lista.join('\n')}${f.ocLista.length > 6 ? `\n… y ${f.ocLista.length - 6} más` : ''}`);
  l.push(`Este mes: ${u(x)} ${unidad(f)}.`);
  if (pesos) {
    const v = f.ocLleganPesos[k] ?? 0;
    l.push(`En $ = ${u(x)} × ${p2(f.costo)} (costo del producto en Odoo, no el precio de la OC) = ${p(v)}. Sin IVA.`);
  }
  return l.join('\n');
}

function stockCierre(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const prev = stockPrevio(f, k);
  const oc = f.ocLlegan[k] ?? 0;
  const cons = f.consumo[k] ?? 0;
  const compra = f.compra[k] ?? 0;
  return [
    `Stock al cierre de ${mes} = stock ${k === 0 ? 'de hoy' : 'al cierre del mes anterior'} + OC que llegan − consumo + compra al llegar`,
    `${u(prev)} + ${u(oc)} − ${u(cons)} + ${u(compra)} = ${u(f.stockCierre[k] ?? 0)} ${unidad(f)}.`,
    `Seguridad que se quiere mantener: ${fn(f.seguridadSemanas, 1)} sem de consumo.`,
  ].join('\n');
}

function presupuestoUnidades(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const prev = k === 0 ? f.stock : (f.presupuestoCierre[k - 1] ?? 0);
  const oc = f.ocLlegan[k] ?? 0;
  const cons = f.consumo[k] ?? 0;
  const seg = f.presupuestoSeguridad?.[k] ?? 0;
  const falta = cons + seg - (prev + oc);
  const total = f.presupuesto[k] ?? 0;
  const v = Math.max(0, total - oc);
  const l = [`Presupuesto de ${mes}: todo lo que tiene que llegar en el mes (OC ya emitidas + compra nueva)`];
  l.push(`OC ya emitidas que llegan en ${mes}: ${u(oc)} ${unidad(f)}${oc > 0 ? ' (entran al presupuesto y se pagan con la condición de la ficha del proveedor de cada OC)' : ''}.`);
  l.push(seg > 0
    ? `Stock de seguridad al cierre de ${mes}: ${fn(f.seguridadSemanas, 1)} sem × consumo semanal del mes siguiente (${u(f.consumo[k + 1] ?? 0)} ÷ ${fn(SEMANAS_POR_MES, 2)}) = ${u(seg)} ${unidad(f)}.`
    : 'Este insumo no lleva stock de seguridad (0 semanas en la política, sin consumo o «no se compra»).');
  l.push(`Compra nueva: consumo proyectado ${u(cons)} + seguridad ${u(seg)} − (stock ${k === 0 ? 'de hoy' : 'al cierre del mes anterior'} ${u(prev)} + OC que llegan ${u(oc)}) = ${falta > 0 ? `faltan ${u(falta)}` : `sobran ${u(-falta)}`}.`);
  if (v <= 0) {
    l.push(falta > 0 ? 'Este insumo no se compra (discontinuado, consignado o «no se compra»): no se presupuesta.' : 'Alcanza con lo que hay y lo que ya viene: no hace falta comprar.');
  } else {
    if (f.multiplo > 0) l.push(`Llevado al lote de compra: de a ${u(f.multiplo)} (${f.fuentes.multiplo.de}), redondeado para arriba.`);
    else if (esUnidadDiscreta(f.unidad ?? '')) l.push('Sin lote de compra cargado: redondeado para arriba a unidades enteras.');
    else l.push('Sin lote de compra cargado: va la cantidad exacta.');
    if (f.minimoCompra > 0) l.push(`Mínimo por compra: ${u(f.minimoCompra)} (${f.fuentes.minimoCompra.de}).`);
    l.push(`Compra nueva = ${u(v)} ${unidad(f)}. Lo que sobra por el lote queda en stock para el mes siguiente.`);
  }
  l.push(`Presupuesto = OC ${u(oc)} + compra nueva ${u(v)} = ${u(total)} ${unidad(f)}.`);
  l.push(`Stock al cierre con el presupuesto: ${u(prev)} + ${u(oc)} + ${u(v)} − ${u(cons)} = ${u(f.presupuestoCierre[k] ?? 0)}${seg > 0 ? ` (seguridad ${u(seg)})` : ''}.`);
  return l.join('\n');
}

function presupuestoPesos(fila: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  // En la pestaña − la compra nueva se paga con el término del proveedor en la empresa Presupuesto.
  const f: FilaInsumo = ctx.parte === 'menos'
    ? { ...fila, diasPago: fila.diasPagoMenos ?? fila.diasPago, pctEmitir: fila.pctEmitirMenos ?? fila.pctEmitir, condicionPago: fila.condicionPagoMenos ?? fila.condicionPago }
    : fila;
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const leadMeses = redondear(f.leadTimeDias / 30);
  const mesesPago = redondear(f.diasPago / 30);
  const n = 13;
  const columna = (x: number) => (x <= 0 ? 0 : x >= n ? n : x);
  const parte = ctx.parte;
  const pm = Math.min(1, Math.max(0, f.pctMenos ?? 0));
  // Igual que el motor: la compra nueva (proyección) va en menos con el % del proveedor principal, redondeado para arriba; en más, lo demás.
  // Las OC ya emitidas se reparten con el % de su propio proveedor (vienen calculadas en presupuestoOcUMas / presupuestoOcUMenos).
  const partirMenos = (t: number) => (pm <= 0 ? 0 : pm >= 1 ? t : Math.min(t, Math.ceil(t * pm - 1e-9)));
  const nuevaDe = (j: number) => {
    const oc = f.ocLlegan[j] ?? 0;
    const tot = f.presupuesto[j] ?? 0;
    const nueva = Math.max(0, tot - oc);
    if (!parte) return nueva;
    const menos = partirMenos(nueva);
    return parte === 'menos' ? menos : nueva - menos;
  };
  const aportes: string[] = [];
  let base = 0;
  for (let j = 0; j < Math.min(n, f.presupuesto.length); j++) {
    const nueva = nuevaDe(j);
    const valor = nueva * f.costo;
    if (Math.abs(valor) < 0.5) continue;
    const et = ctx.meses[j]?.etiqueta ?? `mes ${j + 1}`;
    if (f.pctEmitir > 0 && columna(j - leadMeses) === k) { base += f.pctEmitir * valor; aportes.push(`${fn(f.pctEmitir * 100, 0)} % al emitir la OC de la compra nueva de ${et} (${u(nueva)} × ${p2(f.costo)})`); }
    if (f.pctEmitir < 1 && columna(j + mesesPago) === k) { base += (1 - f.pctEmitir) * valor; aportes.push(`${fn((1 - f.pctEmitir) * 100, 0)} % de la compra nueva de ${et} (${u(nueva)} × ${p2(f.costo)})`); }
  }
  const factorIva = parte === 'mas' && f.compraTipo !== 'Importación' ? 1 + IVA : 1;
  const totalParte = parte === 'menos' ? (f.presupuestoPagoMenos[k] ?? 0) : parte === 'mas' ? (f.presupuestoPagoMas[k] ?? 0) : null;
  // OC de la parte: lo que queda del total de la pestaña después de la compra nueva (las OC se pagan con su propio precio y término).
  const pagoOc = totalParte !== null ? totalParte - base * factorIva : (f.presupuestoPagoOc?.[k] ?? 0);
  const l = [parte
    ? `Presupuesto ($) en ${parte === 'menos' ? 'menos (sin factura)' : 'más (con factura)'} de ${mes}: lo que se paga este mes por la parte en ${parte === 'menos' ? 'menos' : 'más'} de lo que llega`
    : `Presupuesto ($) de ${mes}: lo que se paga este mes por todo lo que llega (OC ya emitidas + compra nueva)`];
  if (parte) {
    const pctTxt = `${fn(pm * 100, 1)} %`;
    l.push(parte === 'menos'
      ? `Unidades en menos: las OC ya emitidas con el % en menos de SU proveedor (están confirmadas) y la compra nueva × ${pctTxt} del proveedor principal, redondeado para arriba (es proyección).`
      : `Unidades en más: lo que no va en menos (OC según el % de su proveedor, compra nueva según el ${pctTxt} del principal), así las dos pestañas suman el total.`);
  }
  if (k >= n) l.push('Última columna: lo que se paga después de los 13 meses del horizonte.');
  l.push(`Costo del producto en Odoo: ${p2(f.costo)} por ${unidad(f)}, sin IVA.`);
  const meses = (m: number) => `${m} ${Math.abs(m) === 1 ? 'mes' : 'meses'}`;
  const alEmitir = `al emitir la OC (lead time ${fn(f.leadTimeDias, 0)} días = ${meses(leadMeses)} antes de la llegada)`;
  const saldo = f.diasPago < 0 ? `${fn(-f.diasPago, 0)} días antes de la llegada (${meses(-mesesPago)} antes)` : f.diasPago === 0 ? 'al llegar' : `a ${fn(f.diasPago, 0)} días de la llegada (${meses(mesesPago)} después)`;
  const cond = f.pctEmitir >= 1 ? `todo ${alEmitir}` : f.pctEmitir <= 0 ? `todo ${saldo}` : `${fn(f.pctEmitir * 100, 0)} % ${alEmitir} y el resto ${saldo}`;
  l.push(`Condición del proveedor: ${cond}. Lo que ya tendría que estar pagado cae en el mes en curso.${f.condicionPago ? ` De dónde sale: ${f.condicionPago}` : ''}`);
  if (parte) {
    const iva = factorIva > 1 ? ` con IVA (${fn(IVA * 100, 0)} %)` : parte === 'menos' ? ' sin IVA (en menos no lleva)' : ' sin IVA (importación)';
    const uOc = (parte === 'menos' ? fila.presupuestoOcUMenos : fila.presupuestoOcUMas)?.[k];
    const empresaOc = parte === 'menos' ? 'empresa Presupuesto' : 'empresa Frontera Living';
    if (uOc != null && Math.abs(uOc) > 0.0005) {
      const sinIvaOc = uOc * f.costo;
      l.push(`OC ya emitidas que se pagan este mes (su parte en ${parte === 'menos' ? 'menos' : 'más'}): ${u(uOc)} ${unidad(f)} × ${p2(f.costo)} (costo del producto en Odoo, no el precio de la OC) = ${p(sinIvaOc)} sin IVA${factorIva > 1 ? ` × ${fn(factorIva, 2)} (IVA ${fn(IVA * 100, 0)} %) = ${p(sinIvaOc * factorIva)}` : parte === 'menos' ? ' (en menos no lleva IVA)' : ' (importación: no lleva IVA)'}. Se pagan en el mes en que llegan más los días de la condición de la ficha de su proveedor (${empresaOc}), no el término que quedó en la OC; lo ya pagado al emitirla se descuenta.`);
    } else if (Math.abs(pagoOc) >= 1) {
      l.push(`OC ya emitidas que se pagan este mes (su parte en ${parte === 'menos' ? 'menos' : 'más'}): ${p(pagoOc)}${factorIva > 1 ? ' con IVA' : ' sin IVA'} (sus unidades × el costo del producto en Odoo, ${p2(f.costo)}; condición de la ficha de su proveedor, ${empresaOc}).`);
    } else {
      l.push('Ninguna OC ya emitida se paga este mes.');
    }
    if (aportes.length) l.push(`Compra nueva que paga este mes (costo de Odoo): ${aportes.join(' + ')} = ${p(base)} sin IVA${factorIva > 1 ? ` × ${fn(factorIva, 2)} (IVA ${fn(IVA * 100, 0)} %) = ${p(base * factorIva)}` : parte === 'menos' ? ' (en menos no lleva IVA)' : ' (importación: no lleva IVA)'}.`);
    else l.push('Ninguna compra nueva paga este mes.');
    l.push(`Total en ${parte === 'menos' ? 'menos' : 'más'} = OC ${p(pagoOc)} + compra nueva ${p(base * factorIva)} = ${p(totalParte ?? 0)}${iva}.`);
  } else {
    l.push(`OC ya emitidas que se pagan este mes: ${p(pagoOc)} sin IVA (sus unidades × el costo del producto en Odoo, no el precio de la OC; en el mes en que llega más los días de la condición de la ficha de su proveedor; lo ya pagado al emitirla se descuenta).`);
    if (aportes.length) l.push(`Compra nueva que paga este mes (costo de Odoo): ${aportes.join(' + ')} = ${p(base)} sin IVA.`);
    else l.push('Ninguna compra nueva paga este mes.');
    l.push(`Total sin IVA = ${p(pagoOc)} + ${p(base)} = ${p(pagoOc + base)}. En + se suma el IVA (salvo importación); en − va sin IVA.`);
  }
  return l.join('\n');
}

function pago(f: FilaInsumo, k: number, ctx: ContextoExplicacion): string {
  const mes = ctx.meses[k]?.etiqueta ?? `mes ${k + 1}`;
  const parte = ctx.parte;
  const pm = Math.min(1, Math.max(0, f.pctMenos ?? 0));
  // En las pestañas + y − se explica la parte de la pestaña: + con IVA salvo importación, − sin IVA, en la proporción del % en menos.
  const fr = parte === 'menos' ? pm : parte === 'mas' ? 1 - pm : 1;
  const total = (parte === 'menos' ? f.pagoMenos[k] : parte === 'mas' ? f.pagoMas[k] : f.pago[k]) ?? 0;
  const leadMeses = redondear(f.leadTimeDias / 30);
  const mesesPago = redondear(f.diasPago / 30);
  const pPrin = f.precioPrincipal.precioArs;
  const conIva = parte === 'menos' ? false : parte === 'mas' ? f.compraTipo !== 'Importación' : f.compraTipo === '+';
  const factorIva = conIva ? 1 + IVA : 1;
  let anticipo = 0;
  let saldo = 0;
  const cae = (x: number, j: number) => (j === 0 ? x <= 0 : x === j);
  const aportes: string[] = [];
  for (let j = 0; j < f.compra.length; j++) {
    const base = pPrin * ((f.compra[j] ?? 0) - (f.respaldo[j] ?? 0));
    if (Math.abs(base) < 0.5) continue;
    const et = ctx.meses[j]?.etiqueta ?? `mes ${j + 1}`;
    if (cae(j + mesesPago, k)) { saldo += (1 - f.pctEmitir) * base; aportes.push(`saldo de la compra de ${et} (${p(base)} × ${fn((1 - f.pctEmitir) * 100, 0)} %)`); }
    if (cae(j - leadMeses, k)) { anticipo += f.pctEmitir * base; aportes.push(`anticipo al emitir la OC de ${et} (${p(base)} × ${fn(f.pctEmitir * 100, 0)} %)`); }
  }
  const compras = fr * factorIva * (anticipo + saldo);
  const resto = total - compras;
  const l = [parte ? `Pago de ${mes}, parte en ${parte === 'menos' ? 'menos (sin factura)' : 'más (con factura)'}: cuándo sale la plata` : `Pago de ${mes}: cuándo sale la plata`];
  if (parte) l.push(`${parte === 'menos' ? `Parte en menos = ${fn(pm * 100, 1)} % de cada compra (campo «Porcentaje» del proveedor en Odoo), sin IVA.` : `Parte en más = ${fn((1 - pm) * 100, 1)} % de cada compra (lo que no va en menos), ${conIva ? `con ${fn(IVA * 100, 0)} % de IVA` : 'sin IVA por ser importación'}.`}`);
  const esUltima = k >= 13;
  if (esUltima) l.push('Última columna: lo que se paga después de los 13 meses del horizonte.');
  l.push(`Condición del proveedor: compra «${f.compraTipo}»${conIva ? ` (suma ${fn(IVA * 100, 0)} % de IVA)` : ' (sin IVA)'}, ${f.diasPago < 0 ? `saldo ${fn(-f.diasPago, 0)} días antes de la llegada (${-mesesPago} mes antes)` : `plazo ${fn(f.diasPago, 0)} días (${mesesPago} mes)`}, ${fn(f.pctEmitir * 100, 0)} % al emitir la OC, lead time ${fn(f.leadTimeDias, 0)} días (${leadMeses} mes).${f.condicionPago ? ` Condición: ${f.condicionPago}` : ''}`);
  if (aportes.length) l.push(`Compras nuevas que pagan este mes: ${aportes.join(' + ')}.`);
  else l.push('Ninguna compra nueva paga este mes.');
  if (compras > 0.5) l.push(`Compras${fr < 1 ? ` × ${fn(fr * 100, 1)} %` : ''}${conIva ? ` × ${fn(factorIva, 2)} (IVA)` : ''} = ${p(compras)}.`);
  if (Math.abs(resto) >= 1) l.push(`+ OC que ya están en camino (en el mes en que llegan más los días de su término de pago de Odoo; las de pago anticipado, en el mes en que llegan) (sus unidades × el costo del producto en Odoo, no el precio de la OC) y/o compras al respaldo local${parte === 'menos' ? ', sin IVA' : parte === 'mas' ? (conIva ? ', con IVA' : ', sin IVA por ser importación') : ''} = ${p(resto)}.`);
  l.push(`Pago del mes = ${p(total)}.`);
  return l.join('\n');
}

/** Texto con la cuenta de una celda del cuadro «Compras y OC por mes». k = índice del mes; k = -1 → total del año. */
export function explicarCeldaSerie(f: FilaInsumo, serie: SerieExplicable, k: number, ctx: ContextoExplicacion): string {
  switch (serie) {
    case 'consumoU': return consumo(f, k, ctx);
    case 'consumoP': return consumoPesos(f, k, ctx);
    case 'compraU': return compraUnidades(f, k, ctx);
    case 'compraP': return valorizada(f, k, ctx, 'compra');
    case 'ocEmitirU': return ocEmitirUnidades(f, k, ctx);
    case 'ocEmitirP': return valorizada(f, k, ctx, 'ocEmitir');
    case 'ocLleganU': return ocLlegan(f, k, ctx, false);
    case 'ocLleganP': return ocLlegan(f, k, ctx, true);
    case 'stockCierreU': return stockCierre(f, k, ctx);
    case 'pagoP': return pago(f, k, ctx);
    case 'presupuestoU': return presupuestoUnidades(f, k, ctx);
    case 'presupuestoP': return presupuestoPesos(f, k, ctx);
  }
}

/** Texto del total de un insumo: la suma de los meses mostrados, mes por mes. */
export function explicarTotalFila(f: FilaInsumo, valores: { etiqueta: string; valor: number }[], formato: (x: number) => string, etiquetaTotal: string): string {
  const con = valores.filter((v) => Math.abs(v.valor) >= 0.005);
  const lista = con.length ? con.map((v) => `${v.etiqueta}: ${formato(v.valor)}`).join('\n') : 'Ningún mes tiene valor.';
  return `${etiquetaTotal} de ${f.nombre} = suma de los meses mostrados:\n${lista}\nTotal = ${formato(valores.reduce((a, v) => a + v.valor, 0))}.`;
}

/** Texto de una celda de la política y stock (columnas fijas de la fila). */
export function explicarPolitica(f: FilaInsumo, col: string, nm: number): string | null {
  switch (col) {
    case 'plazoPago': return `Plazo de pago de ${f.proveedor || 'el proveedor'}: ${fn(f.diasPago, 0)} días desde la llegada (hoja Proveedores; si no hay, el del origen).\nDesde la OC son ${fn(f.leadTimeDias, 0)} días de lead time + ${fn(f.diasPago, 0)} = ${fn(f.leadTimeDias + f.diasPago, 0)} días.`;
    case 'costo': return `Costo vigente de ${f.nombre}: ${p2(f.costo)} por ${unidad(f)} (el estándar de Odoo o el fijado en la política). Sin IVA.`;
    case 'ppSem': return `Punto de pedido en semanas = lead time + seguridad\n${fn(f.leadTimeDias, 0)} días ÷ 7 = ${fn(f.leadTimeDias / 7, 1)} sem + ${fn(f.seguridadSemanas, 1)} sem de seguridad = ${fn(f.leadTimeDias / 7 + f.seguridadSemanas, 1)} sem.`;
    case 'pctResp': {
      const c = f.compra.slice(0, nm).reduce((a, x) => a + x, 0);
      const r = f.respaldo.slice(0, nm).reduce((a, x) => a + x, 0);
      return `% por respaldo = compra por respaldo ÷ compra total del horizonte\n${u(r)} ÷ ${u(c)} ${unidad(f)}${c > 0 ? ` = ${fn((r / c) * 100, 0)} %` : ': no hay compras'}.`;
    }
    case 'ppU': {
      const sem = (f.consumo[1] ?? 0) / SEMANAS_POR_MES;
      return `Punto de pedido (u) = (lead time ÷ 7 + seguridad) × consumo semanal\n(${fn(f.leadTimeDias, 0)} ÷ 7 + ${fn(f.seguridadSemanas, 1)}) sem × ${u(sem)} ${unidad(f)}/sem (consumo del mes siguiente ${u(f.consumo[1] ?? 0)} ÷ ${fn(SEMANAS_POR_MES, 2)}) = ${u(f.puntoPedidoU)} ${unidad(f)}.\nCuando stock + OC en camino lo toca, se emite la OC.`;
    }
    case 'stock': return `Stock disponible hoy en Odoo (free_qty: lo que hay menos lo reservado): ${u(f.stock)} ${unidad(f)}.${f.ocEnCamino > 0 ? `\nAdemás hay ${u(f.ocEnCamino)} en OC en camino, que no están sumadas acá.` : ''}`;
    case 'stockP': return `Stock en $ = stock × costo\n${u(f.stock)} ${unidad(f)} × ${p2(f.costo)} = ${p(f.stockPesos)}.`;
    case 'estado': return `Estado: ${f.estado}\nStock ${u(f.stock)} · OC en camino ${u(f.ocEnCamino)} · seguridad ${u(f.seguridadU)} · punto de pedido ${u(f.puntoPedidoU)} · máximo ${u(f.maximo)} ${unidad(f)}.\nSe compara el stock con la seguridad y la posición (stock + OC en camino) con el punto de pedido y el máximo (punto de pedido + 1 mes de consumo).`;
    case 'falta': return f.faltaPesos > 0
      ? `Falta para la seguridad = (seguridad − stock de hoy) × costo\n(${u(f.seguridadU)} − ${u(f.stock)}) × ${p2(f.costo)} = ${p(f.faltaPesos)}.\nNo descuenta las OC en camino.`
      : 'No está bajo la seguridad: no falta nada.';
    case 'inmovilizado': return f.motivoInmovilizado ? `Capital inmovilizado: ${f.motivoInmovilizado}\nSobra ${p(f.sobraPesos)} (stock que sobre el máximo o sin consumo × costo ${p2(f.costo)}).` : null;
    default: return null;
  }
}
