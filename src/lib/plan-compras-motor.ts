// Motor de la planilla Presupuesto_MP_Escenarios_v8 (hojas Datos y ABC), como función pura: mismas reglas, mismas columnas.
//   consumo[mes]  = coeficiente × driver[mes]  (o, con método «Agotar stock», lo que alcanza con stock + OC en camino)
//   clase ABC     = por consumo valorizado del horizonte (A hasta 80 %, B hasta 95 %)
//   seguridad     = semanas según abastecimiento (origen) y clase; punto de pedido = (lead time + seguridad) × consumo semanal
//   compra[mes]   = lo que llega en el mes para que la posición no quede bajo la seguridad del mes siguiente (múltiplo y mínimo por compra)
//   OC a emitir   = la compra corrida un lead time hacia atrás (lo que llega en el mes m + lead se pide en m; lo que no llega a tiempo, hoy)
// No toca Odoo: recibe los datos ya leídos (ver plan-compras-mp.ts) y la política cargada por Compras (src/data/plan-compras-politica.json).

import { pagoPresupuesto, presupuestoUnidades } from './plan-compras-presupuesto';

export type Abastecimiento = 'Local' | 'Brasil' | 'China' | 'China c/ respaldo local';
export type ClaseAbc = 'A' | 'B' | 'C' | 'Sin consumo' | 'Nuevo';

/** Una fila de la hoja Datos (columnas que carga Compras a mano) + múltiplo, mínimo y % por respaldo de la hoja ABC. */
export interface PoliticaInsumo {
  n: string; // SKU = nombre en pantalla
  c?: string; // categoría
  un?: string;
  o?: string; // origen: Local | China | Brasil
  r?: string; // respaldo (solo China): Local | Brasil
  h?: string; // «Se compra»: Sí | No
  lt?: number; // lead time propio (días)
  m?: string; // método: Coeficiente, Promedio, Agotar stock, Continuidad, Discontinuado, Consignado, Nuevo…
  d?: string; // driver: Prod Colchones, Prod Sillones, Prod Total, Mes, Sommier, Pocket x18, EPS, Tela Living, Sin proyección
  cm?: number; // coeficiente manual
  ca?: number; // costo manual
  ant?: string; // código anterior (suma su historial)
  mu?: number; // múltiplo de compra
  mi?: number; // mínimo por compra
  pr?: number; // % por respaldo
  p?: string; // proveedor (para el plazo de pago y si la compra es en +, − o importación)
  sg?: number; // semanas de seguridad fijas (excepción cargada por Compras en la web)
  cf?: 'A' | 'B' | 'C'; // clase ABC fija (excepción cargada por Compras en la web)
}

/** Fila de la hoja Proveedores: tipo de compra, plazo de pago y % que se paga al emitir (los dos últimos vacíos = el del origen). */
export interface ProveedorPago {
  t?: string;
  dias?: number | null;
  pe?: number | null;
}

/** Cómo se paga lo que ya está en camino de un insumo (Datos AC, AD, AE): parte ya pagada, días de pago promedio y parte con IVA. */
export interface PagoOcEnCamino {
  pagada: number;
  dias: number;
  iva: number;
  /** Para el presupuesto: días de pago según la ficha del proveedor de cada OC (no el término de la OC). En más, el de Frontera Living; en menos, el de Presupuesto. */
  diasPresu?: number;
  diasPresuMenos?: number;
  /** Lo mismo por mes de llegada (4 meses): cada mes con la condición de los proveedores de las OC que llegan ese mes. Manda sobre diasPresu. */
  diasPresuMes?: (number | undefined)[];
  diasPresuMenosMes?: (number | undefined)[];
}

export interface EntradaInsumo {
  pol: PoliticaInsumo;
  costo: number;
  stock: number;
  /** OC por llegar en los 4 primeros meses del horizonte (Datos L, M, N, O). */
  ocLlegan: [number, number, number, number];
  /** Consumo de los últimos meses cerrados (Datos AL), en unidades. */
  consumoHistorico: number;
  /** Lo mismo, mes por mes (en el orden de la historia): solo para mostrar la cuenta del coeficiente. */
  consumoHistoricoMeses?: number[];
  proveedor?: ProveedorPago;
  /** Condición de pago de la parte en menos (término del proveedor en la empresa Presupuesto de Odoo). Sin dato, la misma que «proveedor». */
  proveedorMenos?: ProveedorPago;
  ocPago?: PagoOcEnCamino;
  /** Precios en pesos por unidad para el pago (si no vienen, se usa el costo): origen principal, respaldo y OC ya emitidas. */
  precioPrincipal?: number;
  precioRespaldo?: number;
  precioOc?: number;
  /** Parte de la compra que va «en menos» (sin factura), de 0 a 1: % de la ficha del proveedor en Odoo. Sin dato = 0 (todo en más). */
  pctMenos?: number;
  /** Unidades de las OC ya emitidas que van en menos, por mes de llegada: cada OC con el % de SU proveedor (pedido de Compras 31/12).
   *  Sin dato, las OC se reparten con pctMenos como la compra nueva. */
  ocLleganMenos?: number[];
  /** true si el insumo se cuenta (unidades, pares…): sin lote, el presupuesto se redondea para arriba al entero. */
  unidadEntera?: boolean;
  /** Insumo nuevo (menos de 3 meses con movimiento y primera entrada de stock hace menos de 2 meses): sin clase ABC, no entra al ranking. */
  nuevo?: boolean;
}

export interface ParametrosMotor {
  /** Valor de cada driver por mes (14 columnas: mes en curso … ene del año siguiente al horizonte). */
  drivers: Record<string, number[]>;
  /** Producción real de los meses cerrados de la historia: divisor del coeficiente de los drivers de producción. */
  produccionHistorica: { colchones: number; sillones: number };
  mesesHistoria: number;
  /** Días que quedan del mes en curso (Datos D3). */
  diasQuedan: number;
  semanasPorMes: number;
  leadTimeDias: Record<Abastecimiento, number>;
  seguridadSemanas: Record<Abastecimiento, Record<'A' | 'B' | 'C', number>>;
  claseAHasta: number;
  claseBHasta: number;
  pago: { iva: number; ocPagadasAntes: boolean; defecto: Record<string, { dias: number; pctEmitir: number }> };
}

export interface SalidaInsumo {
  abastecimiento: Abastecimiento;
  leadDias: number;
  clase: ClaseAbc;
  seguridadSem: number;
  coeficiente: number;
  /** 17 meses (14 de plan + 3 repetidos): consumo proyectado. */
  consumo: number[];
  /** 16 meses: lo que tiene que llegar. */
  compra: number[];
  /** Parte de la compra que se cubre con el respaldo. */
  respaldo: number[];
  /** 16 meses: stock al cierre. */
  stockCierre: number[];
  /** 13 meses: OC a emitir en cada mes (origen principal + respaldo). */
  ocEmitir: number[];
  /** La misma OC a emitir separada: parte del origen principal y parte del respaldo. */
  ocEmitirPrincipal: number[];
  ocEmitirRespaldo: number[];
  consumoHorizontePesos: number;
  /** «+», «−» o «Importación». */
  compraTipo: string;
  diasPago: number;
  pctEmitir: number;
  /** Condición de la parte en menos (empresa Presupuesto): días de pago y % al emitir. */
  diasPagoMenos: number;
  pctEmitirMenos: number;
  /** 14 meses: pago ($) de cada mes (con IVA en las compras +, lo ya pagado de las OC en camino descontado). */
  pago: number[];
  /** El mismo pago separado por el % en menos del proveedor: la parte en más (con IVA salvo importación) y la parte en menos (sin IVA). */
  pagoMas: number[];
  pagoMenos: number[];
  /** 16 meses: presupuesto en unidades = OC ya emitidas que llegan + compra nueva (consumo + seguridad − stock al cierre del mes anterior − esas OC, al lote y mínimo de compra). */
  presupuesto: number[];
  /** 16 meses: stock al cierre con ese presupuesto. */
  presupuestoCierre: number[];
  /** 16 meses: stock de seguridad que el presupuesto deja al cierre de cada mes. */
  presupuestoSeguridad: number[];
  /** 14 meses: pago del presupuesto (OC ya emitidas a su precio y término, como en «Pago», + compra nueva × costo según la condición del proveedor); parte en más (con IVA salvo importación) y en menos (sin IVA). */
  presupuestoPagoMas: number[];
  presupuestoPagoMenos: number[];
  /** 14 meses: de eso, lo que es pago de OC ya emitidas (todo el insumo, sin IVA), para el hover. */
  presupuestoPagoOc: number[];
  /** 14 meses: pago del presupuesto en más + en menos, todo sin IVA, y de eso lo que es de OC ya emitidas (Compras > Cumplimiento presupuesto). */
  presupuestoPagoSinIva: number[];
  presupuestoPagoOcSinIva: number[];
  /** Unidades de OC ya emitidas que se pagan en cada mes (parte en más y en menos), para mostrar la cuenta en el hover. */
  presupuestoOcUMas: number[];
  presupuestoOcUMenos: number[];
  /** Unidades del presupuesto en menos por mes: OC con el % de su proveedor + compra nueva con el % del proveedor principal. En más, el resto. */
  presupuestoUMenos: number[];
  /** OC por llegar en menos por mes (con el % del proveedor de cada OC). */
  ocLleganMenos: number[];
  consumoSemanal: number;
  seguridadU: number;
  puntoPedidoU: number;
  stockMaximoU: number;
  estado: string;
  /** Meses (de 13) que el stock más lo ya pedido cubre sin compras nuevas. */
  mesesCubiertos: number;
  /** Alerta de quiebre proyectado ('' si no hay). El mes de quiebre es el índice `mesesCubiertos` del horizonte. */
  alertaQuiebre: string;
}

const N_COMPRA = 16;
const N_CONSUMO = 14;
const N_OC_EMITIR = 13;
const N_OC_LLEGAN = 4;
const N_PAGO = 14;

/** ROUND de Excel: half away from zero. */
const redondear = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

export function abastecimientoDe(p: PoliticaInsumo): Abastecimiento {
  const o = (p.o ?? 'Local') as string;
  if (o === 'China') return p.r === 'Local' ? 'China c/ respaldo local' : 'China';
  return o === 'Brasil' ? 'Brasil' : 'Local';
}

/** Coeficiente de cada insumo: consumo histórico ÷ divisor de su driver (o el manual). */
function coeficientes(entradas: EntradaInsumo[], prm: ParametrosMotor): number[] {
  // Los drivers sommier / pocket / EPS / tela living se reparten entre los insumos de su grupo: el divisor es lo que consumieron todos juntos.
  const sumaGrupo = new Map<string, number>();
  for (const e of entradas) {
    const d = e.pol.d;
    if (!d || !['Sommier', 'Pocket x18', 'EPS', 'Tela Living'].includes(d)) continue;
    if (e.pol.c !== (d === 'Tela Living' ? 'Tela Living' : 'Bases')) continue;
    sumaGrupo.set(d, (sumaGrupo.get(d) ?? 0) + e.consumoHistorico);
  }
  return entradas.map((e) => {
    const d = e.pol.d ?? '';
    const divisor =
      d === 'Prod Colchones' ? prm.produccionHistorica.colchones
      : d === 'Prod Sillones' ? prm.produccionHistorica.sillones
      : d === 'Prod Total' ? prm.produccionHistorica.colchones + prm.produccionHistorica.sillones
      : d === 'Mes' ? prm.mesesHistoria
      : sumaGrupo.get(d) ?? 0;
    const calculado = divisor > 0 ? e.consumoHistorico / divisor : 0;
    if (e.pol.m === 'Continuidad') return 0;
    return num(e.pol.cm) > 0 ? e.pol.cm! : calculado;
  });
}

export function calcularMotor(entradas: EntradaInsumo[], prm: ParametrosMotor): SalidaInsumo[] {
  const coefs = coeficientes(entradas, prm);

  // 1) Consumo por mes (con «Agotar stock»: nunca más de lo que hay y viene en camino).
  const consumos = entradas.map((e, i) => {
    const driver = prm.drivers[e.pol.d ?? ''];
    const base = (m: number) => coefs[i]! * (driver?.[m] ?? 0);
    const c: number[] = [];
    if (e.pol.m === 'Agotar stock') {
      const oc = e.ocLlegan;
      let acum = 0;
      for (let m = 0; m < N_CONSUMO; m++) {
        const disponible = e.stock + oc.slice(0, Math.min(m + 1, N_OC_LLEGAN)).reduce((s, v) => s + v, 0) - acum;
        const v = Math.max(0, Math.min(base(m), disponible));
        c.push(v);
        acum += v;
      }
    } else {
      for (let m = 0; m < N_CONSUMO; m++) c.push(base(m));
    }
    // Feb–Abr del año siguiente repiten enero.
    c.push(c[N_CONSUMO - 1]!, c[N_CONSUMO - 1]!, c[N_CONSUMO - 1]!);
    return c;
  });

  // 2) Clase ABC por consumo valorizado del horizonte (13 meses).
  // Los insumos nuevos no tienen clase: no entran al ranking (su consumo todavía no es real).
  const horizontePesos = entradas.map((e, i) => consumos[i]!.slice(0, N_OC_EMITIR).reduce((s, v) => s + v, 0) * e.costo);
  const enRanking = horizontePesos.map((v, i) => (entradas[i]!.nuevo ? 0 : v));
  const total = enRanking.reduce((s, v) => s + v, 0);
  const clases: ClaseAbc[] = enRanking.map((v, i): ClaseAbc => {
    if (entradas[i]!.nuevo) return 'Nuevo';
    if (v <= 0) return 'Sin consumo';
    const acum = enRanking.reduce((s, w) => (w >= v ? s + w : s), 0) / total;
    return acum <= prm.claseAHasta ? 'A' : acum <= prm.claseBHasta ? 'B' : 'C';
  }).map((c, i) => (c !== 'Sin consumo' && c !== 'Nuevo' && entradas[i]!.pol.cf ? entradas[i]!.pol.cf! : c));

  return entradas.map((e, i): SalidaInsumo => {
    const pol = e.pol;
    const abast = abastecimientoDe(pol);
    const leadDias = num(pol.lt) > 0 ? pol.lt! : prm.leadTimeDias[abast];
    const clase = clases[i]!;
    // Nuevo: la seguridad de la clase C (la más baja), hasta que tenga historia.
    const seguridadSem = pol.h === 'No' || clase === 'Sin consumo' ? 0 : typeof pol.sg === 'number' && pol.sg >= 0 ? pol.sg : prm.seguridadSemanas[abast][clase === 'Nuevo' ? 'C' : clase];
    const cons = consumos[i]!;
    const D4 = prm.semanasPorMes;
    const dias = prm.diasQuedan;
    const mesesOrigen = 1 + Math.ceil(Math.max(0, leadDias - dias) / (365 / 12));
    const respaldo = pol.o === 'China' ? pol.r : undefined;
    const leadResp = respaldo ? prm.leadTimeDias[respaldo as Abastecimiento] : undefined;
    const mesesResp = leadResp == null ? mesesOrigen : Math.min(mesesOrigen, 1 + Math.ceil(Math.max(0, leadResp - dias) / (365 / 12)));
    const compra: number[] = [];
    const resp: number[] = [];
    const cierre: number[] = [];
    const mu = num(pol.mu);
    const mi = num(pol.mi);
    const pr = num(pol.pr);
    let prev = e.stock;
    for (let k = 0; k < N_COMPRA; k++) {
      const oc = k < N_OC_LLEGAN ? e.ocLlegan[k]! : 0;
      const necesidadSeg = (seguridadSem * cons[k + 1]!) / D4;
      let c = 0;
      if (seguridadSem !== 0 && k + 1 >= mesesResp && prev + oc - cons[k]! < necesidadSeg) {
        const falta = Math.max(0, cons[k]! + necesidadSeg - (prev + oc));
        c = Math.max(k + 1 >= mesesOrigen ? mi : 0, mu > 0 ? Math.ceil(falta / mu) * mu : falta);
      }
      compra.push(c);
      let r = 0;
      if (respaldo) {
        r = k + 1 >= mesesOrigen ? (mu > 0 ? Math.min(c, redondear((c * pr) / mu) * mu) : c * pr) : c;
      }
      resp.push(r);
      prev = prev + oc - cons[k]! + c;
      cierre.push(prev);
    }

    // 3) OC a emitir: la compra de cada mes corrida un lead time hacia atrás (lo que no llega a tiempo se pide hoy).
    const leadMeses = redondear(leadDias / 30);
    const leadMesesResp = leadResp == null ? 0 : redondear(leadResp / 30);
    const ocEmitir: number[] = [];
    const ocEmitirPrincipal: number[] = [];
    const ocEmitirRespaldo: number[] = [];
    for (let j = 0; j < N_OC_EMITIR; j++) {
      let sp = 0;
      let sr = 0;
      for (let k = 0; k < N_COMPRA; k++) {
        const origenQ = compra[k]! - resp[k]!;
        if (j === 0 ? k - leadMeses <= 0 : k - leadMeses === j) sp += origenQ;
        if (j === 0 ? k - leadMesesResp <= 0 : k - leadMesesResp === j) sr += resp[k]!;
      }
      ocEmitir.push(sp + sr);
      ocEmitirPrincipal.push(sp);
      ocEmitirRespaldo.push(sr);
    }

    // 4) Política y estado del stock (columnas L–U de la hoja ABC).
    const consumoSemanal = cons[1]! / D4;
    const seguridadU = seguridadSem * consumoSemanal;
    const puntoPedidoU = seguridadSem === 0 ? 0 : (leadDias / 7 + seguridadSem) * consumoSemanal;
    const stockMaximoU = puntoPedidoU + cons[1]!;
    const ocTotal = e.ocLlegan.reduce((s, v) => s + v, 0);
    const posicion = e.stock + ocTotal;
    const metodo = pol.m ?? '';
    let estado: string;
    if (metodo === 'Nuevo') estado = 'Nuevo · sin historia';
    else if (metodo === 'Discontinuado' || metodo === 'Consignado' || clase === 'Sin consumo') estado = e.stock > 0 ? 'Sin consumo' : 'Sin consumo ni stock';
    else if (pol.h === 'No') estado = 'Agotándose';
    else if (e.stock < seguridadU) estado = posicion >= seguridadU ? 'Bajo seguridad · cubierto con OC' : 'Bajo seguridad · hay que pedir';
    else if (posicion < puntoPedidoU) estado = 'Bajo punto de pedido';
    else if (posicion > stockMaximoU && e.stock > seguridadU) estado = 'Exceso';
    else estado = 'En rango';

    // Quiebre proyectado (hoja ABC, GZ y HA): meses que cubre el stock con lo ya pedido, sin compras nuevas.
    let mesesCubiertos = 0;
    let acum = e.stock;
    for (let m = 0; m < 13; m++) {
      if (m < N_OC_LLEGAN) acum += e.ocLlegan[m]!;
      acum -= cons[m]!;
      if (acum >= 0) mesesCubiertos++;
    }
    const mesesLead = redondear(leadDias / 30);
    const mesesLeadResp = respaldo && leadResp !== undefined ? redondear(leadResp / 30) : undefined;
    let alertaQuiebre = '';
    if (!(pol.h === 'No' || estado.startsWith('Sin') || estado.startsWith('Nuevo') || mesesCubiertos >= 13)) {
      if (mesesCubiertos < (mesesLeadResp !== undefined ? Math.min(mesesLead, mesesLeadResp) : mesesLead)) alertaQuiebre = 'No llega a tiempo ni con compra urgente';
      else if (mesesCubiertos < mesesLead) alertaQuiebre = 'Requiere compra urgente al respaldo';
    }

    // 5) Pago ($): lo que se paga al emitir la OC, lo que se paga después de la llegada (plazo del proveedor), lo que ya viene en camino y el respaldo.
    const prov = e.proveedor;
    const def = prm.pago.defecto[abast]!;
    const diasPago = typeof prov?.dias === 'number' ? prov.dias : def.dias;
    const pctEmitir = typeof prov?.pe === 'number' ? prov.pe : def.pctEmitir;
    const tipoProv = (prov?.t ?? '+').replace('-', '−');
    const compraTipo = pol.o === 'China' || pol.o === 'Brasil' ? 'Importación' : tipoProv === 'Importación' ? 'Importación' : tipoProv === '−' ? '−' : '+';
    const iva = prm.pago.iva;
    const mesesPago = redondear(diasPago / 30);
    const mesesPagoResp = respaldo ? redondear(prm.pago.defecto[respaldo]!.dias / 30) : 0;
    const oc = e.ocPago ?? { pagada: 0, dias: 0, iva: 0 };
    const faltaPagar = prm.pago.ocPagadasAntes ? 1 - oc.pagada : 1;
    const mesesPagoOc = redondear(oc.dias / 30);
    const factorIvaOc = 1 + iva * oc.iva;
    const cae = (x: number, j: number) => (j === 0 ? x <= 0 : x === j); // la primera columna junta todo lo que no llega a tiempo
    const pPrin = e.precioPrincipal ?? e.costo;
    const pResp = e.precioRespaldo ?? e.costo;
    // Las OC en camino se valorizan al costo del producto en Odoo, no al precio de la OC (pedido de Compras 31/12).
    const pOc = e.costo;
    // fr = parte de la compra que se cuenta (1 = todo); iv = qué IVA lleva: 'tipo' como siempre (según compraTipo), 'si' con IVA salvo importación, 'no' sin IVA.
    const calcPago = (fr: number, iv: 'tipo' | 'si' | 'no'): number[] => {
      const conIva = iv === 'tipo' ? compraTipo === '+' : iv === 'si' ? compraTipo !== 'Importación' : false;
      // En la pestaña + (iv 'si') manda la regla de Compras: importación sin IVA, el resto con IVA (también las OC en camino). En − nunca lleva IVA.
      const ivaOc = iv === 'no' ? 1 : iv === 'si' ? (compraTipo === 'Importación' ? 1 : 1 + iva) : factorIvaOc;
      const ivaResp = iv === 'no' ? 1 : respaldo === 'Local' ? 1 + iva : 1;
      const pago: number[] = [];
      for (let j = 0; j < N_PAGO - 1; j++) {
        let t12 = 0;
        for (let k = 0; k < N_COMPRA; k++) {
          const base = pPrin * (compra[k]! - resp[k]!);
          if (cae(k + mesesPago, j)) t12 += (1 - pctEmitir) * base;
          if (cae(k - leadMeses, j)) t12 += pctEmitir * base;
        }
        let t3 = 0;
        for (let i = 0; i < N_OC_LLEGAN; i++) if (cae(i + mesesPagoOc, j)) t3 += e.ocLlegan[i]!; // con pago antes de la llegada, lo vencido cae en el mes en curso
        let t4 = 0;
        for (let k = 0; k < N_COMPRA; k++) if (k + mesesPagoResp === j) t4 += resp[k]!;
        const factorIva = conIva ? 1 + iva : 1;
        pago.push(fr * (factorIva * t12 + faltaPagar * ivaOc * pOc * t3 + ivaResp * pResp * t4));
      }
      // Última columna, «Posterior»: lo que se paga después de los 13 meses (total de las compras del horizonte, las OC en camino y el respaldo, menos lo ya contado).
      {
        const factorIva = conIva ? 1 + iva : 1;
        const compraHorizonteU = compra.slice(0, N_OC_EMITIR).reduce((a, v) => a + v, 0);
        const respHorizonte = resp.slice(0, N_OC_EMITIR).reduce((a, v) => a + v, 0);
        const ocTotal = e.ocLlegan.reduce((a, v) => a + v, 0);
        let tardias = 0;
        for (let k = N_OC_EMITIR; k < N_COMPRA; k++) {
          const base = pPrin * (compra[k]! - resp[k]!);
          if (k - leadMeses <= N_OC_EMITIR - 1) tardias += pctEmitir * base;
          if (k + mesesPago <= N_OC_EMITIR - 1) tardias += (1 - pctEmitir) * base;
        }
        pago.push(
          fr * (factorIva * pPrin * (compraHorizonteU - respHorizonte) + faltaPagar * ivaOc * pOc * ocTotal + ivaResp * pResp * respHorizonte + factorIva * tardias)
            - pago.reduce((a, v) => a + v, 0),
        );
      }
      return pago;
    };
    const pago = calcPago(1, 'tipo');
    const pm = Math.min(1, Math.max(0, e.pctMenos ?? 0));
    const pagoMas = calcPago(1 - pm, 'si');
    const pagoMenos = calcPago(pm, 'no');

    // 6) Presupuesto (pedido de Compras 30/12): consumo + seguridad − stock al cierre anterior, al lote de compra; en pesos al costo y según la condición de pago.
    // La seguridad al cierre de cada mes (31/12) es la misma de «Compra al llegar»: semanas de seguridad × consumo semanal del mes siguiente.
    const presupuestoSeguridad = Array.from({ length: N_COMPRA }, (_, k) => (seguridadSem * (cons[k + 1] ?? 0)) / D4);
    const presu = presupuestoUnidades({
      stock: e.stock,
      ocLlegan: e.ocLlegan,
      consumo: cons,
      seguridad: presupuestoSeguridad,
      multiplo: mu > 0 ? mu : e.unidadEntera ? 1 : 0,
      minimo: mi,
      seCompra: pol.h !== 'No' && metodo !== 'Discontinuado' && metodo !== 'Consignado',
      meses: N_COMPRA,
    });
    const condPresu = { precio: e.costo, leadMeses, mesesPago, pctEmitir, mesesHorizonte: N_PAGO - 1 };
    // Las OC ya emitidas son parte de lo que llega. Se valorizan al costo del producto en Odoo, igual que la compra nueva (pedido de Compras 31/12),
    // no al precio de la OC; el IVA, como la compra nueva (+ con IVA salvo importación). Lo ya pagado al emitirla se descuenta.
    // Las OC del presupuesto se pagan con la condición de la ficha de su proveedor (pedido de Compras 31/12), no con el término que quedó en la OC.
    const mesesOcPresuMas = redondear((oc.diasPresu ?? oc.dias) / 30);
    const mesesOcPresuMenos = redondear((oc.diasPresuMenos ?? oc.diasPresu ?? oc.dias) / 30);
    const factorIvaPresu = compraTipo === 'Importación' ? 1 : 1 + iva;
    // Meses de pago de las OC de cada mes de llegada: la condición de los proveedores de las OC de ese mes (si viene), si no el promedio del insumo.
    const mesesOcMas = Array.from({ length: N_OC_LLEGAN }, (_, i) => (oc.diasPresuMes?.[i] != null ? redondear(oc.diasPresuMes[i]! / 30) : mesesOcPresuMas));
    const mesesOcMenos = Array.from({ length: N_OC_LLEGAN }, (_, i) => (oc.diasPresuMenosMes?.[i] != null ? redondear(oc.diasPresuMenosMes[i]! / 30) : mesesOcPresuMenos));
    const pagoOcPresu = (unidadesOc: number[], conIva: boolean, mesesPagoOcP: number | number[] = mesesOcMas): number[] => {
      const out = Array.from({ length: N_PAGO }, () => 0);
      for (let i = 0; i < N_OC_LLEGAN; i++) {
        const m = i + (Array.isArray(mesesPagoOcP) ? mesesPagoOcP[i]! : mesesPagoOcP);
        const col = m <= 0 ? 0 : m >= N_PAGO - 1 ? N_PAGO - 1 : m;
        out[col] = (out[col] ?? 0) + faltaPagar * (conIva ? factorIvaPresu : 1) * e.costo * (unidadesOc[i] ?? 0);
      }
      return out;
    };
    const ocUPorMes = (unidadesOc: number[], mesesPagoOcP: number[]): number[] => {
      const out = Array.from({ length: N_PAGO }, () => 0);
      for (let i = 0; i < N_OC_LLEGAN; i++) {
        const m = i + mesesPagoOcP[i]!;
        const col = m <= 0 ? 0 : m >= N_PAGO - 1 ? N_PAGO - 1 : m;
        out[col] = (out[col] ?? 0) + faltaPagar * (unidadesOc[i] ?? 0);
      }
      return out;
    };
    const sumar = (a: number[], b: number[]) => a.map((v, j) => v + (b[j] ?? 0));
    const presupuestoU = presu.unidades.map((u, k) => u + (k < N_OC_LLEGAN ? e.ocLlegan[k]! : 0));
    // Parte en menos en unidades (pedido de Compras 31/12): las OC ya emitidas con el % del proveedor de cada OC (ocLleganMenos, ya confirmadas);
    // la compra nueva, que es proyección, con el % del proveedor principal, redondeado para arriba. La de más es el resto.
    // Así los pesos de cada pestaña salen de las mismas unidades que muestra «Presupuesto (u)».
    const partirMenos = (total: number) => (pm <= 0 ? 0 : pm >= 1 ? total : Math.min(total, Math.ceil(total * pm - 1e-9)));
    const ocMenos = e.ocLlegan.slice(0, N_OC_LLEGAN).map((u, k) => Math.max(0, Math.min(u, e.ocLleganMenos?.[k] ?? partirMenos(u))));
    const nuevaMenos = presu.unidades.map((u) => partirMenos(u));
    const ocMas = e.ocLlegan.slice(0, N_OC_LLEGAN).map((u, k) => u - ocMenos[k]!);
    const nuevaMas = presu.unidades.map((u, k) => u - nuevaMenos[k]!);
    const presupuestoPagoMas = sumar(pagoPresupuesto(nuevaMas, { ...condPresu, factorIva: compraTipo === 'Importación' ? 1 : 1 + iva, fraccion: 1 }), pagoOcPresu(ocMas, true));
    // La parte en menos se paga con el término de la empresa Presupuesto (si el proveedor tiene uno ahí); la de más, con el de Frontera Living.
    const diasPagoMenos = typeof e.proveedorMenos?.dias === 'number' ? e.proveedorMenos.dias : diasPago;
    const pctEmitirMenos = typeof e.proveedorMenos?.pe === 'number' ? e.proveedorMenos.pe : pctEmitir;
    const condPresuMenos = { ...condPresu, mesesPago: redondear(diasPagoMenos / 30), pctEmitir: pctEmitirMenos };
    const presupuestoPagoMenos = sumar(pagoPresupuesto(nuevaMenos, { ...condPresuMenos, factorIva: 1, fraccion: 1 }), pagoOcPresu(ocMenos, false, mesesOcMenos));
    const presupuestoPagoOc = pagoOcPresu(e.ocLlegan, false);
    const presupuestoPagoOcSinIva = sumar(pagoOcPresu(ocMas, false), pagoOcPresu(ocMenos, false, mesesOcMenos));
    const presupuestoPagoSinIva = sumar(sumar(pagoPresupuesto(nuevaMas, { ...condPresu, factorIva: 1, fraccion: 1 }), pagoOcPresu(ocMas, false)), presupuestoPagoMenos);

    return {
      compraTipo, diasPago, pctEmitir, diasPagoMenos, pctEmitirMenos, pago, pagoMas, pagoMenos,
      presupuesto: presupuestoU, presupuestoCierre: presu.cierre, presupuestoSeguridad, presupuestoPagoMas, presupuestoPagoMenos, presupuestoPagoOc, presupuestoPagoSinIva, presupuestoPagoOcSinIva,
      presupuestoOcUMas: ocUPorMes(ocMas, mesesOcMas), presupuestoOcUMenos: ocUPorMes(ocMenos, mesesOcMenos),
      presupuestoUMenos: presu.unidades.map((u, k) => nuevaMenos[k]! + (k < N_OC_LLEGAN ? ocMenos[k]! : 0)), ocLleganMenos: ocMenos,
      abastecimiento: abast, leadDias, clase, seguridadSem, coeficiente: coefs[i]!, consumo: cons, compra, respaldo: resp, stockCierre: cierre, ocEmitir, ocEmitirPrincipal, ocEmitirRespaldo,
      consumoHorizontePesos: horizontePesos[i]!, consumoSemanal, seguridadU, puntoPedidoU, stockMaximoU, estado, mesesCubiertos, alertaQuiebre,
    };
  });
}
