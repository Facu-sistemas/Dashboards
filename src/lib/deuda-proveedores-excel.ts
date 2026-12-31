// Lo que se les debe a los proveedores, tomado TAL CUAL de los dos Excel «Pagos por mes» que pasó Compras el 31/12/2026
// (Frontera Living → pestaña +, Presupuesto → pestaña −). Datos fijos: no se leen de Odoo en vivo (pedido de Compras: «nada dinámico»).
// Cada factura se repartió una sola vez entre sus insumos según el peso de cada línea en la factura de Odoo (voucher_name = Número del Excel).
// productId 0 = lo que no es materia prima (va a la fila «Otros»). El mes es el «Mes de pago» del Excel.
// Para actualizar: regenerar este archivo con los Excel nuevos.

export interface FacturaDeudaExcel {
  /** Número de la factura (columna «Número»). */
  f: string;
  /** Proveedor. */
  p: string;
  /** '+' Frontera Living, '−' Presupuesto. */
  s: '+' | '−';
  /** Vencimiento real (AAAA-MM-DD). */
  v: string;
  /** Mes de pago del Excel (AAAA-MM). */
  m: string;
  /** [productId, importe]: la parte de «Importe a pagar» que le toca a cada insumo; 0 = no es materia prima. */
  l: [number, number][];
}

export const DEUDA_EXCEL_FECHA = '31/12/2026';

export const DEUDA_EXCEL: FacturaDeudaExcel[] = [
  {"f":"FC C 26017-04002799","p":"Foshan Win Star Furniture Accessory Co., Limited","s":"+","v":"2026-04-13","m":"2027-01","l":[[25502,342369],[25982,335040],[0,0]]},
  {"f":"FC A 0003-00010399","p":"IMPRENTA DORREGO SRL","s":"+","v":"2026-09-29","m":"2027-01","l":[[26818,468392]]},
  {"f":"FC A 0004-00018585","p":"PRECINCOR","s":"+","v":"2026-10-22","m":"2027-01","l":[[575,289269.16],[37190,50065.82]]},
  {"f":"FC A 0003-00010501","p":"IMPRENTA DORREGO SRL","s":"+","v":"2026-10-26","m":"2027-01","l":[[26818,468392]]},
  {"f":"FC A 0006-00001359","p":"NAMIR SRL","s":"+","v":"2026-11-14","m":"2027-01","l":[[606,27830],[607,27830]]},
  {"f":"FC A 0004-00016906","p":"TIBEX S.R.L.","s":"+","v":"2026-11-25","m":"2027-01","l":[[858,177394380]]},
  {"f":"FC A 1235-00000452","p":"KRAUSE AUGUSTO","s":"+","v":"2026-11-27","m":"2027-01","l":[[569,491349.54]]},
  {"f":"FC A 0005-00031857","p":"VERCESI ERNESTO OSCAR Y VERCESI VICTOR JUAN","s":"+","v":"2026-11-30","m":"2027-01","l":[[545,20701.29]]},
  {"f":"FC A 0004-00004056","p":"TEDESCO S.R.L.","s":"+","v":"2026-12-04","m":"2027-01","l":[[876,1147080]]},
  {"f":"FC A 0005-00222093","p":"ZETAMIX S.A","s":"+","v":"2026-12-05","m":"2027-01","l":[[757,843219.77],[760,731347.04]]},
  {"f":"FC A 0006-00018365","p":"NITARGEN S.A","s":"+","v":"2026-12-16","m":"2027-01","l":[[906,14765262.82]]},
  {"f":"FC A 0103-00029326","p":"VENADOS MANUFACTURA PLASTICA SA","s":"+","v":"2026-12-17","m":"2027-01","l":[[37616,293485.5]]},
  {"f":"FC A 0103-00029327","p":"VENADOS MANUFACTURA PLASTICA SA","s":"+","v":"2026-12-17","m":"2027-01","l":[[37616,26709732]]},
  {"f":"FC A 0008-00030172","p":"RIMOR S.R.L.","s":"+","v":"2026-12-18","m":"2027-01","l":[[32459,29249.93],[0,2999.59]]},
  {"f":"FC A 0003-00002412","p":"QUIMNOR S.R.L.","s":"+","v":"2026-12-21","m":"2027-01","l":[[0,2838369.6],[859,344940.75]]},
  {"f":"FC A 0004-00016814","p":"TIBEX S.R.L.","s":"+","v":"2026-12-21","m":"2027-01","l":[[43,126607619.92]]},
  {"f":"FC A 0006-00018403","p":"NITARGEN S.A","s":"+","v":"2026-12-26","m":"2027-01","l":[[906,9005065.27]]},
  {"f":"FC A 0004-00016911","p":"TIBEX S.R.L.","s":"+","v":"2026-12-26","m":"2027-01","l":[[43,127993833.83]]},
  {"f":"FC A 0007-00002137","p":"TROMPULL SA","s":"+","v":"2026-12-27","m":"2027-01","l":[[582,786500]]},
  {"f":"FC A 0006-00021601","p":"QUIMICA ANASTACIO ARGENTINA S.A.U.","s":"+","v":"2026-12-28","m":"2027-01","l":[[35,57144649.77]]},
  {"f":"FC A 0016-00045739","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2026-12-29","m":"2027-01","l":[[721,2636175.95],[722,2845236.93],[723,1808006.44],[725,679557.28],[720,233065.89]]},
  {"f":"FC A 0020-00023072","p":"CORRUCOR S.R.L.","s":"+","v":"2027-01-01","m":"2027-01","l":[[882,1691089.95]]},
  {"f":"FC A 0016-00045760","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-01-01","m":"2027-01","l":[[23411,113780.22]]},
  {"f":"FC A 0004-00004094","p":"TEDESCO S.R.L.","s":"+","v":"2027-01-01","m":"2027-01","l":[[876,1147080]]},
  {"f":"FC A 0004-00026632","p":"TORNILLO ALVEAR SRL","s":"+","v":"2027-01-01","m":"2027-01","l":[[566,617204.03]]},
  {"f":"FC A 0002-00001398","p":"PLASTICOS NR","s":"+","v":"2027-01-02","m":"2027-01","l":[[855,536630.16],[853,755040],[851,1113200],[854,1852906.88],[0,6457225.5],[23015,1461704.2]]},
  {"f":"FC A 0005-00221884","p":"ZETAMIX S.A","s":"+","v":"2027-01-03","m":"2027-01","l":[[25498,1172210.33]]},
  {"f":"FC A 0016-00045793","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-01-04","m":"2027-01","l":[[793,117775.07],[626,735773.9],[622,1030437.94],[36899,146888.92],[36691,185618.12],[36690,141901.11],[36698,164117.95],[36693,164476.29],[36692,348661.06],[37181,277604.55]]},
  {"f":"FC A 0004-00016853","p":"TIBEX S.R.L.","s":"+","v":"2027-01-04","m":"2027-01","l":[[43,129038029.68]]},
  {"f":"FC A 0012-00020272","p":"ESPUMA BRAGADO S.R.L.","s":"+","v":"2027-01-08","m":"2027-01","l":[[37268,269227.34]]},
  {"f":"FC A 0003-00002421","p":"PROFLEX EMBALAJES","s":"+","v":"2027-01-08","m":"2027-01","l":[[933,1003007.66]]},
  {"f":"FC A 0003-00000269","p":"SAN VICENTE TEXTILES S.R.L.","s":"+","v":"2027-01-09","m":"2027-01","l":[[983,531704.25],[984,531704.25],[985,597619],[805,574447.5],[806,435600]]},
  {"f":"FC A 0005-00222467","p":"ZETAMIX S.A","s":"+","v":"2027-01-09","m":"2027-01","l":[[757,876614.61],[760,784778.79]]},
  {"f":"FC A 0003-00013027","p":"CINTAS NATEX SRL","s":"+","v":"2027-01-14","m":"2027-01","l":[[977,1452000],[876,605000]]},
  {"f":"FC A 0003-00030682","p":"MAS TIN S.A.","s":"+","v":"2027-01-14","m":"2027-01","l":[[862,3079982.88],[861,513330.48]]},
  {"f":"FC A 0006-00021919","p":"QUIMICA ANASTACIO ARGENTINA S.A.U.","s":"+","v":"2027-01-14","m":"2027-01","l":[[35,59344602.15]]},
  {"f":"FC A 0016-00045877","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-01-15","m":"2027-01","l":[[621,822622.25],[36898,288682.14]]},
  {"f":"FC A 0006-00018462","p":"NITARGEN S.A","s":"+","v":"2027-01-15","m":"2027-01","l":[[906,15564656.03]]},
  {"f":"FC A 0006-00134414","p":"M. VAHE MERDINIAN S.A.","s":"+","v":"2027-01-16","m":"2027-01","l":[[16700,2711306.94],[16692,543161.62],[16701,100051.92]]},
  {"f":"FC A 0002-00001403","p":"PLASTICOS NR","s":"+","v":"2027-01-16","m":"2027-01","l":[[855,15783.24],[0,224878.5]]},
  {"f":"FC A 0007-00046479","p":"TEXTIL VALERIO SA","s":"+","v":"2027-01-16","m":"2027-01","l":[[607,1434308.4],[606,1434308.4]]},
  {"f":"FC A 0005-00223012","p":"ZETAMIX S.A","s":"+","v":"2027-01-16","m":"2027-01","l":[[761,266334.91]]},
  {"f":"FC A 0005-00222918","p":"ZETAMIX S.A","s":"+","v":"2027-01-16","m":"2027-01","l":[[758,621144.07]]},
  {"f":"FC A 0103-00029597","p":"VENADOS MANUFACTURA PLASTICA SA","s":"+","v":"2027-01-17","m":"2027-01","l":[[37616,32611697.3]]},
  {"f":"FC A 0103-00029596","p":"VENADOS MANUFACTURA PLASTICA SA","s":"+","v":"2027-01-17","m":"2027-01","l":[[41529,11559678.2]]},
  {"f":"FC A 0005-00223357","p":"ZETAMIX S.A","s":"+","v":"2027-01-18","m":"2027-01","l":[[25498,576272.74]]},
  {"f":"FC A 0003-00002481","p":"PROFLEX EMBALAJES","s":"+","v":"2027-01-21","m":"2027-01","l":[[933,1197900]]},
  {"f":"FC A 0006-00134601","p":"M. VAHE MERDINIAN S.A.","s":"+","v":"2027-01-22","m":"2027-01","l":[[16700,1084522.78],[16701,600311.49]]},
  {"f":"FC A 0016-00045987","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-01-23","m":"2027-01","l":[[36691,223857.37],[36899,280425.45],[620,124407.75],[655,105644]]},
  {"f":"FC A 0003-00002421","p":"PROFLEX EMBALAJES","s":"+","v":"2027-01-23","m":"2027-01","l":[[933,1003007.66]]},
  {"f":"FC A 0016-00046045","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-01-26","m":"2027-01","l":[[721,2396172.28],[722,2277284.31],[723,1705576.38],[720,267100.13]]},
  {"f":"FC A 0005-00223900","p":"ZETAMIX S.A","s":"+","v":"2027-01-26","m":"2027-01","l":[[25498,1254587.26]]},
  {"f":"FC A 0016-00046175","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-05","m":"2027-02","l":[[654,125413.78]]},
  {"f":"FC A 0016-00046173","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-05","m":"2027-02","l":[[41686,121041.56],[41688,144743.62]]},
  {"f":"FC A 0016-00046174","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-05","m":"2027-02","l":[[793,115874.02],[36692,438154.94],[36691,407367.7],[622,1089412.39],[623,2225716.15],[796,106065.79]]},
  {"f":"FC A 0016-00046176","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-05","m":"2027-02","l":[[724,121271.67],[725,125413.78]]},
  {"f":"FC A 0003-00002481","p":"PROFLEX EMBALAJES","s":"+","v":"2027-02-05","m":"2027-02","l":[[933,1197900]]},
  {"f":"FC A 0005-00225089","p":"ZETAMIX S.A","s":"+","v":"2027-02-07","m":"2027-02","l":[[25498,1107698.01]]},
  {"f":"FC A 0004-00016945","p":"TIBEX S.R.L.","s":"+","v":"2027-02-08","m":"2027-02","l":[[43,135019335.88]]},
  {"f":"FC A 0016-00046288","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-14","m":"2027-02","l":[[36699,160053],[36694,374335.73],[37181,422606.74],[802,116912.59],[36698,155910.45],[621,159263.37],[626,160194.73],[796,110506.42]]},
  {"f":"FC A 0005-00226033","p":"ZETAMIX S.A","s":"+","v":"2027-02-16","m":"2027-02","l":[[758,977974.31]]},
  {"f":"FC A 0016-00046350","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-19","m":"2027-02","l":[[36899,265206.11]]},
  {"f":"FC A 0016-00046352","p":"LA CASA DEL TAPICERO S.R.L.","s":"+","v":"2027-02-19","m":"2027-02","l":[[36701,117370.18]]},
  {"f":"FC A 0105-00001040","p":"ENPOLEX S. R. L.","s":"+","v":"2027-02-21","m":"2027-02","l":[[970,4851685.24]]},
  {"f":"FC A 0004-00005651","p":"ABEDUL SOCIEDAD ANONIMA","s":"+","v":"2027-03-10","m":"2027-03","l":[[1327,487679.13],[1345,590357.63],[1356,1080786.86],[1370,1245792.49],[1389,555518.95],[1396,613270.91],[1404,1372296.81],[1423,1669306.95],[1432,1850813.13],[1474,3684500.68],[18433,1704433.14],[1506,1403485.37],[1521,3414491.47],[37178,589395.1],[37179,569819.44],[37180,3651099.55],[25310,260896.4],[1533,1126450.92]]},
  {"f":"FC C 0000-00002271","p":"RASTUS S.A.","s":"−","v":"2026-11-02","m":"2027-01","l":[[37859,1300000]]},
  {"f":"FC C 0000-00002323","p":"RASTUS S.A.","s":"−","v":"2026-11-04","m":"2027-01","l":[[0,206900],[37859,1040]]},
  {"f":"FC C 0009-00021579","p":"LA CASA DEL TAPICERO S.R.L.","s":"−","v":"2026-12-05","m":"2027-01","l":[[793,95978.81],[626,599606.55],[622,839738.05],[36899,119704.65],[37181,226229.15],[36691,151266.36],[36690,115639.92],[36698,133745.16],[36693,134037.18],[799,284135.46]]},
  {"f":"FC C 0008-00000287","p":"ENPOLEX S. R. L.","s":"−","v":"2026-12-21","m":"2027-01","l":[[968,410665.08],[969,530361.3],[35717,432444.88],[972,2327403.54]]},
  {"f":"FC C 0009-00021624","p":"LA CASA DEL TAPICERO S.R.L.","s":"−","v":"2026-12-24","m":"2027-01","l":[[36691,182428.8],[36899,228528],[620,101384],[655,86092.8]]},
  {"f":"FC C 0099-00055373","p":"FIBERBALLS S.A","s":"−","v":"2027-01-03","m":"2027-01","l":[[0,2289998.7]]},
  {"f":"FC C 0009-00021697","p":"LA CASA DEL TAPICERO S.R.L.","s":"−","v":"2027-01-15","m":"2027-01","l":[[796,90055.35],[802,95275.95],[37181,344396.25],[621,129789],[626,130548],[36699,130432.5],[36694,305058.6],[36698,127056.6]]},
  {"f":"FC C 0009-00021711","p":"LA CASA DEL TAPICERO S.R.L.","s":"−","v":"2027-01-20","m":"2027-01","l":[[36899,216125.25]]},
];

export interface DeudaFactura {
  factura: string;
  proveedor: string;
  /** '+' Frontera Living, '−' Presupuesto. */
  parte: '+' | '−';
  /** Vencimiento real (AAAA-MM-DD). */
  vence: string;
  /** Mes de pago del Excel (AAAA-MM). */
  mesPago: string;
  /** Índice de ese mes en los meses del plan. */
  mes: number;
  /** Lo que le toca a este insumo (o a «Otros») de esa factura, en pesos. */
  importe: number;
}

export interface DeudaInsumo {
  mas: number[];
  menos: number[];
  facturas: DeudaFactura[];
}

/**
 * Reparte el Excel por insumo y mes del plan. Lo que no es materia prima, o un insumo que no está en el plan, va a «otros».
 * El mes es el «Mes de pago» del Excel; si es anterior al primer mes del plan va al primero y si es posterior, al último.
 */
export function deudaDesdeExcel(insumos: Set<number>, meses: string[], facturas: FacturaDeudaExcel[] = DEUDA_EXCEL): { porInsumo: Map<number, DeudaInsumo>; otros: DeudaInsumo } {
  const n = meses.length;
  const nuevo = (): DeudaInsumo => ({ mas: Array.from({ length: n }, () => 0), menos: Array.from({ length: n }, () => 0), facturas: [] });
  const porInsumo = new Map<number, DeudaInsumo>();
  const otros = nuevo();
  if (!n) return { porInsumo, otros };
  const mesDe = (m: string) => { const i = meses.indexOf(m); return i >= 0 ? i : m > meses[n - 1]! ? n - 1 : 0; };
  for (const f of facturas) {
    const mes = mesDe(f.m);
    // Se juntan las líneas que van al mismo destino.
    const por = new Map<number, number>();
    for (const [pid, imp] of f.l) { const k = pid && insumos.has(pid) ? pid : 0; por.set(k, (por.get(k) ?? 0) + imp); }
    for (const [pid, importe] of por) {
      if (Math.abs(importe) < 0.005) continue;
      let d = pid ? porInsumo.get(pid) : otros;
      if (!d) { d = nuevo(); porInsumo.set(pid, d); }
      (f.s === '−' ? d.menos : d.mas)[mes]! += importe;
      d.facturas.push({ factura: f.f, proveedor: f.p, parte: f.s, vence: f.v, mesPago: f.m, mes, importe });
    }
  }
  const orden = (a: DeudaFactura, b: DeudaFactura) => a.vence.localeCompare(b.vence) || a.factura.localeCompare(b.factura);
  for (const d of porInsumo.values()) d.facturas.sort(orden);
  otros.facturas.sort(orden);
  return { porInsumo, otros };
}

/**
 * Si la fila tiene algo que se debe en esa pestaña ('mas' = +, 'menos' = −). Sirve para que, con «Ver lo que se debe», un insumo con
 * deuda en − aparezca aunque su proveedor principal no tenga % en menos (las telas de La Casa del Tapicero, por ejemplo): si no, la
 * deuda quedaba solo en el total del tilde y no en la tabla ni en los totales del mes.
 */
export function tieneDeudaEnParte(f: { deudaMas?: number[]; deudaMenos?: number[] }, parte: 'mas' | 'menos'): boolean {
  return ((parte === 'menos' ? f.deudaMenos : f.deudaMas) ?? []).some((x) => Math.abs(x) >= 0.5);
}

/**
 * Redondea a pesos enteros cada insumo y deja que «Otros» absorba la diferencia del redondeo en cada mes y pestaña,
 * así la suma de la tabla (insumos + Otros) da justo el total del Excel redondeado (− $12.366.066, + $1.034.613.498).
 */
export function redondearDeuda(porInsumo: Map<number, DeudaInsumo>, otros: DeudaInsumo): { porInsumo: Map<number, DeudaInsumo>; otros: DeudaInsumo } {
  const red = (d: DeudaInsumo): DeudaInsumo => ({ mas: d.mas.map((v) => Math.round(v)), menos: d.menos.map((v) => Math.round(v)), facturas: d.facturas.map((x) => ({ ...x, importe: Math.round(x.importe) })) });
  const out = new Map<number, DeudaInsumo>();
  for (const [k, d] of porInsumo) out.set(k, red(d));
  const o = red(otros);
  for (const lado of ['mas', 'menos'] as const) {
    const n = otros[lado].length;
    let crudo = 0, redondo = 0;
    for (let i = 0; i < n; i++) {
      crudo += otros[lado][i]!;
      redondo += o[lado][i]!;
      for (const [k, d] of porInsumo) { crudo += d[lado][i]!; redondo += out.get(k)![lado][i]!; }
      const ajuste = Math.round(crudo) - redondo;
      if (ajuste) { o[lado][i]! += ajuste; redondo += ajuste; }
    }
  }
  return { porInsumo: out, otros: o };
}
