/**
 * Estado de Resultados (Gerencia General): reglas puras, sin Odoo. Replica el ER de la web de Anto (margin-radar-tool,
 * función `er_resumen`, documentada en el .md que generó su agente el 22/12/2026) pero con el DATO FIEL de Odoo: nada de
 * previstos ni del Simulador (decisión del 23/12/2026).
 *
 *  Ventas, materia prima, unidades y m³: líneas de factura (las de «Facturación productos (test)»).
 *  Costo fijo, MOD, MOI y logística: líneas analíticas de Odoo (cuenta + sector), cruzadas por CÓDIGO de cuenta (no por
 *  texto, así un cambio de nombre en Odoo no hace desaparecer la cuenta).
 */

export type Un = 'colchones' | 'living' | 'block' | 'reventa' | 'otros';
export const UNS: Un[] = ['colchones', 'living', 'block', 'reventa', 'otros'];
/** Las cuatro unidades que llevan costos (Otros = Scrap, Servicio y Materia Prima: solo ventas). */
export const UNS4 = ['colchones', 'living', 'block', 'reventa'] as const;
export type Un4 = (typeof UNS4)[number];
export const NOMBRE_UN: Record<Un, string> = { colchones: 'Colchones', living: 'Living', block: 'Block', reventa: 'Reventa', otros: 'Otros' };

/**
 * Meses vencidos del año (0 a 12). El mes en curso no cuenta: tiene las ventas cargadas pero faltan gastos, así que
 * infla la rentabilidad. `hoyIso` = fecha de Argentina (AAAA-MM-DD).
 */
export function mesesCerrados(anio: number, hoyIso: string): number {
  const y = Number(hoyIso.slice(0, 4));
  return anio < y ? 12 : anio > y ? 0 : Number(hoyIso.slice(5, 7)) - 1;
}

export type PorUn = Record<Un, number>;
export const ceroUn = (): PorUn => ({ colchones: 0, living: 0, block: 0, reventa: 0, otros: 0 });

/** Categoría de Odoo («Colchones / Espuma», «Sillon / Lean», «PI / Block Espuma»…) → unidad de negocio. null = no entra. */
export function unDeCategoria(categoria: string): Un | null {
  const raiz = categoria.split('/')[0]!.trim().toLowerCase();
  if (raiz === 'colchones') return 'colchones';
  if (raiz === 'sillon' || raiz === 'sillón' || raiz === 'living') return 'living';
  if (raiz === 'pi') return 'block';
  if (raiz === 'reventa') return 'reventa';
  if (raiz === 'scrap' || raiz === 'servicio' || raiz === 'materia prima') return 'otros';
  return null;
}

/** Productos de flete facturados como producto: van a «Ventas de flete» de Otros, no a ventas netas. */
export const esProductoFlete = (producto: string) => /^(FLETE CLIENTES|NOTA DE CREDITO FLETE)\b/i.test(producto.trim());

// ---------------------------------------------------------------------------------------------------------------------
// Cuentas (líneas analíticas)
// ---------------------------------------------------------------------------------------------------------------------

/** Cuentas de mano de obra (`er_cuentas_mo_directa` de Anto): directa si el sector es de una línea, indirecta si no. */
export const CUENTAS_MO = [
  '4.2.0.10.009', // trabajos de terceros
  '4.2.0.10.014',
  '4.2.0.10.032', // cargas sociales producción
  '4.2.0.10.044',
  '4.2.0.90.001', // sueldos y jornales
  '4.2.0.90.003',
  '4.2.0.90.004',
  '4.2.0.90.005',
  '4.2.0.90.006', // vacaciones
  '4.2.0.90.008',
];

/** Desde enero 2027 el estudio contable registra los sueldos en cuentas por área y no en las generales 4.2.0.90.* (Anto, 29/12/2026). */
export const PLAN_SUELDOS_POR_AREA_DESDE = '2027-01';
/** Producción: la misma cuenta lleva la mano de obra directa y la indirecta; se separan por el sector (cuenta analítica). */
export const CUENTAS_SUELDOS_PRODUCCION = [
  '4.2.0.10.001', // sindicato
  '4.2.0.10.018', // seguro de vida
  '4.2.0.10.023', // sueldos
  '4.2.0.10.024', // SAC
  '4.2.0.10.025', // vacaciones
  '4.2.0.10.026', // incentivo
  '4.2.0.10.032', // cargas sociales
];
const CUENTAS_MO_2027 = [
  ...CUENTAS_SUELDOS_PRODUCCION,
  '4.2.0.90.002', // cargas sociales (general)
  // Administración: sueldos, SAC, cargas, vacaciones, sindicato, seguro de vida, incentivo
  '4.2.0.30.009',
  '4.2.0.30.010',
  '4.2.0.30.012',
  '4.2.0.30.014',
  '4.2.0.30.015',
  '4.2.0.30.016',
  '4.2.0.30.018',
  // Comercialización
  '4.2.0.40.009',
  '4.2.0.40.011',
  '4.2.0.40.012',
  '4.2.0.40.014',
  '4.2.0.40.017',
  '4.2.0.40.018',
  '4.2.0.40.020',
  // Logística (el sector de transporte ya va a logística antes de mirar la cuenta; esto cubre Depósito)
  '4.2.0.80.001',
  '4.2.0.80.002',
  '4.2.0.80.009',
  '4.2.0.80.011',
  '4.2.0.80.012',
  '4.2.0.80.013',
  '4.2.0.80.014',
];
export const esCuentaMo = (codigo: string, periodo: string) =>
  CUENTAS_MO.includes(codigo) || (periodo >= PLAN_SUELDOS_POR_AREA_DESDE && CUENTAS_MO_2027.includes(codigo));

/**
 * Cuentas 4.2 que no son costo fijo (en la web de Anto no tienen distribución, así que no entran): compras de materia prima
 * e importación. La materia prima ya está en el costo de cada producto vendido.
 */
export const CUENTAS_EXCLUIDAS: Record<string, string> = {
  '4.2.0.10.021': 'Gastos de importación',
  '4.2.0.10.022': 'Fletes y cargas de importación',
  '4.2.0.10.029': 'Compra de materia prima',
};

/** Intereses a clientes: desde abril 2026 se restan del costo fijo (bajan los intereses por descuento), por facturación. */
export const CUENTA_INTERESES_CLIENTES = '4.1.0.20.006';

export type Reparto = 'facturacion' | 'metros_cubicos' | 'masa_salarial' | 'colchones' | 'living';
export const NOMBRE_REPARTO: Record<Reparto, string> = {
  facturacion: 'por facturación',
  metros_cubicos: 'por m³ vendidos',
  masa_salarial: 'masa salarial (33% Colchones / 67% Living)',
  colchones: '100% Colchones',
  living: '100% Living',
};

/**
 * Reparto por cuenta del costo fijo: pantalla «Distribución» de la web de Anto (`er_distribucion_cuentas`, leída el 23/12/2026).
 * Ella cruza por texto y tiene el mismo código repetido con nombres del plan viejo; acá va por CÓDIGO, con la regla de la fila
 * cuyo nombre coincide con el plan actual de Odoo. Las cuentas que no están se reparten por facturación y se avisa (en su web
 * quedan afuera sin aviso).
 */
const MASA: Reparto = 'masa_salarial';
const FACT: Reparto = 'facturacion';
export const REPARTO_CUENTA: Record<string, Reparto> = {
  '4.2.0.10.002': MASA, // indumentaria / elementos de seguridad
  '4.2.0.10.003': MASA, // capacitación
  '4.2.0.10.004': MASA, // asistencia médica / tasa de justicia
  '4.2.0.10.005': MASA, // limpieza / comestible / farmacia
  '4.2.0.10.006': MASA, // mantenimiento conservación edificio
  '4.2.0.10.007': MASA, // mantenimiento máquinas / equipos
  '4.2.0.10.008': MASA, // muebles, útiles y herramientas
  '4.2.0.10.010': FACT, // impuestos provinciales y nacionales
  '4.2.0.10.011': FACT, // impuestos municipales
  '4.2.0.10.013': MASA, // energía eléctrica
  '4.2.0.10.016': MASA, // alquiler inmuebles
  '4.2.0.10.017': MASA, // seguros incendio inmuebles
  '4.2.0.10.018': FACT, // seguro de vida producción
  '4.2.0.10.027': MASA, // materiales para producción
  '4.2.0.10.028': FACT, // gastos agente personal transitorio
  '4.2.0.10.033': MASA, // seguro maquinarias
  '4.2.0.10.036': MASA, // auditorías
  '4.2.0.10.037': 'living', // prototipos
  '4.2.0.30.001': MASA, // correspondencia
  '4.2.0.30.002': FACT, // papelería
  '4.2.0.30.003': MASA, // honorarios profesionales
  '4.2.0.30.004': FACT, // honorarios directores
  '4.2.0.30.005': MASA, // inscripciones / donaciones
  '4.2.0.30.006': FACT, // mantenimiento de equipo y sistema
  '4.2.0.30.007': FACT, // teléfono
  '4.2.0.40.001': FACT, // comisiones por venta
  '4.2.0.40.002': FACT, // publicidad
  '4.2.0.40.003': FACT, // movilidad / viáticos
  '4.2.0.40.004': FACT, // gastos sociales y representación
  '4.2.0.40.005': FACT, // seguros automotores
  '4.2.0.40.006': FACT, // mantenimiento automotor
  '4.2.0.50.001': FACT, // intereses por préstamos
  '4.2.0.50.002': FACT, // intereses por descuento
  '4.2.0.50.003': FACT, // intereses y recargo impositivo
  '4.2.0.50.004': FACT, // débitos y comisiones bancarias
  '4.2.0.50.007': FACT, // impuesto débitos y créditos
  '4.2.0.50.008': FACT, // imp. transacciones no recuperable
  '4.2.0.50.009': FACT, // diferencia de cambio
  '4.2.0.50.011': FACT, // descuentos concedidos
  '4.2.0.50.012': FACT, // intereses de proveedores
  '4.2.0.50.014': FACT, // descuentos por garantía
  '4.2.0.60.002': FACT, // bienes personales
  '4.2.0.80.006': FACT, // flete proveedores
  '4.2.0.80.007': 'living', // mantenimiento camiones (así está en su web)
  '4.2.0.90.007': MASA, // indemnizaciones
  // Indemnizaciones por área (plan 2027): misma regla que la general.
  '4.2.0.10.034': MASA,
  '4.2.0.30.013': MASA,
  '4.2.0.40.013': MASA,
  '4.2.0.80.010': MASA,
};

/**
 * % de desperdicio de materia prima por mes (`er_desperdicio` de la web de Anto, exportado el 23/12/2026). Se aplica a la
 * MP de Colchones, Living y Block (Reventa no lleva). Un mes que no está queda en 0 y se avisa en pantalla.
 * Para meses nuevos: agregarlos acá (o pasar a una tabla editable si Anto lo quiere cargar ella).
 */
export const PCT_DESPERDICIO: Record<string, number> = {
  '2026-01': 3.7585,
  '2026-02': 3.74,
  '2026-03': 3.13,
  '2026-04': 2.85,
  '2026-05': 3.1,
  '2026-06': 3.2,
  '2026-07': 2.9,
  '2026-08': 2.8,
  '2026-09': 2.8,
  '2026-10': 2.9,
  '2026-11': 2.9,
  '2026-12': 2.89,
};

export type Destino = 'mod' | 'moi' | 'logistica' | 'costo_fijo' | 'intereses' | 'excluida';

export interface LineaAnalitica {
  cuenta: string;
  sector: string;
  empresa: string;
  /** Como viene de Odoo: costos negativos. */
  amount: number;
}

export const codigoCuenta = (cuenta: string) => cuenta.trim().split(/\s+/)[0] ?? '';
const sectorDe = (s: string) => s.toUpperCase();
export const esSectorLogistica = (s: string) => sectorDe(s).includes('TRANSPORTE');
/** Unidad de la mano de obra directa según el sector; null = sector indirecto. */
export function unDeSector(s: string): 'colchones' | 'living' | null {
  const u = sectorDe(s);
  if (u.includes('COLCHON') || u.includes('ESPUMADO')) return 'colchones';
  if (u.includes('LIVING')) return 'living';
  return null;
}

export interface Clasificada {
  destino: Destino;
  /** Para MOD y costo fijo de sector de línea: a qué unidad va directo. */
  directo: 'colchones' | 'living' | null;
  reparto: Reparto | null;
  motivo: string;
}

/** A dónde va cada línea analítica, en el mismo orden de reglas que el ER de Anto. */
export function clasificar(l: Pick<LineaAnalitica, 'cuenta' | 'sector'>, periodo: string): Clasificada {
  const codigo = codigoCuenta(l.cuenta);
  if (codigo === CUENTA_INTERESES_CLIENTES) {
    return periodo >= '2026-04'
      ? { destino: 'intereses', directo: null, reparto: 'facturacion', motivo: 'Intereses a clientes: se restan del costo fijo (desde abril 2026)' }
      : { destino: 'excluida', directo: null, reparto: null, motivo: 'Intereses a clientes antes de abril 2026: no se restaban' };
  }
  if (!codigo.startsWith('4.2.')) return { destino: 'excluida', directo: null, reparto: null, motivo: 'No es cuenta de gasto (4.2): patrimonial o de ingresos' };
  if (esSectorLogistica(l.sector)) return { destino: 'logistica', directo: null, reparto: 'metros_cubicos', motivo: `Sector ${l.sector}: logística` };
  if (CUENTAS_EXCLUIDAS[codigo]) return { destino: 'excluida', directo: null, reparto: null, motivo: `${CUENTAS_EXCLUIDAS[codigo]}: no es costo fijo` };
  const linea = unDeSector(l.sector);
  if (esCuentaMo(codigo, periodo)) {
    return linea
      ? { destino: 'mod', directo: linea, reparto: null, motivo: `Mano de obra del sector ${l.sector}` }
      : { destino: 'moi', directo: null, reparto: 'facturacion', motivo: `Mano de obra de ${l.sector || 'sin sector'}: indirecta` };
  }
  // Como en la web de Anto, el costo fijo se reparte por la regla de la CUENTA, aunque el gasto tenga sector de línea.
  const regla = REPARTO_CUENTA[codigo];
  if (regla === 'colchones' || regla === 'living') return { destino: 'costo_fijo', directo: regla, reparto: regla, motivo: `Reparto de la cuenta: ${NOMBRE_REPARTO[regla]}` };
  return regla
    ? { destino: 'costo_fijo', directo: null, reparto: regla, motivo: `Reparto de la cuenta: ${NOMBRE_REPARTO[regla]}` }
    : { destino: 'costo_fijo', directo: null, reparto: 'facturacion', motivo: 'Cuenta sin reparto en la distribución de Anto: por facturación' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sumas del período y armado del ER
// ---------------------------------------------------------------------------------------------------------------------

/** Lo que se suma de cada mes. Todo en pesos positivos (costos en positivo). Se suman meses para el acumulado. */
export interface SumasEr {
  unidades: PorUn;
  ventas: PorUn;
  flete: PorUn;
  mp: PorUn;
  m3: PorUn;
  /** Desperdicio $ ya calculado (MP × % del mes): por mes porque el % cambia. */
  desperdicio: PorUn;
  mod: PorUn;
  /** Costo fijo con destino directo o con reparto por masa salarial (ya repartido). */
  cfDirecto: PorUn;
  /** Costo fijo a repartir por facturación / por m³ (se reparte con los % del mes). */
  cfFacturacionRepartido: PorUn;
  cfM3Repartido: PorUn;
  moiRepartido: PorUn;
  logisticaRepartido: PorUn;
  interesesRepartido: PorUn;
}

export function sumasVacias(): SumasEr {
  return {
    unidades: ceroUn(),
    ventas: ceroUn(),
    flete: ceroUn(),
    mp: ceroUn(),
    m3: ceroUn(),
    desperdicio: ceroUn(),
    mod: ceroUn(),
    cfDirecto: ceroUn(),
    cfFacturacionRepartido: ceroUn(),
    cfM3Repartido: ceroUn(),
    moiRepartido: ceroUn(),
    logisticaRepartido: ceroUn(),
    interesesRepartido: ceroUn(),
  };
}

export function sumarSumas(a: SumasEr, b: SumasEr): SumasEr {
  const out = sumasVacias();
  for (const k of Object.keys(out) as (keyof SumasEr)[]) for (const u of UNS) out[k][u] = a[k][u] + b[k][u];
  return out;
}

/** % de cada una de las 4 unidades sobre su total (Otros no entra). */
export function porcentajes4(v: PorUn): Record<Un4, number> {
  const tot = UNS4.reduce((s, u) => s + v[u], 0);
  return Object.fromEntries(UNS4.map((u) => [u, tot !== 0 ? v[u] / tot : 0])) as Record<Un4, number>;
}

/** Reparte un importe entre las 4 unidades con los % dados. */
export function repartir(importe: number, pct: Record<Un4, number>): PorUn {
  const out = ceroUn();
  for (const u of UNS4) out[u] = importe * pct[u];
  return out;
}

export const MASA_SALARIAL: Record<Un4, number> = { colchones: 0.33, living: 0.67, block: 0, reventa: 0 };

export type TipoLinea = 'monto' | 'pct' | 'unidades' | 'ticket';
export interface LineaEr {
  clave: string;
  nombre: string;
  tipo: TipoLinea;
  valores: PorUn & { total: number | null };
  /** Fila de resultado (Contribución, Ganancia): se resalta. */
  resultado?: boolean;
  /** Tiene detalle por cuenta / categoría para desplegar. */
  detalle?: 'ventas' | 'mod' | 'costo_fijo' | 'moi' | 'logistica';
  explica: string;
}

const suma4 = (v: PorUn) => UNS4.reduce((s, u) => s + v[u], 0);
const sumaTodas = (v: PorUn) => UNS.reduce((s, u) => s + v[u], 0);
const div = (a: number, b: number) => (b !== 0 ? a / b : 0);

/** Arma las líneas del ER a partir de las sumas (de un mes o de varios). Fórmulas de `er_resumen`. */
export function armarLineas(s: SumasEr): LineaEr[] {
  const ventasYFlete = ceroUn();
  const contrib = ceroUn();
  const costoFijo = ceroUn();
  const ganancia = ceroUn();
  for (const u of UNS) {
    ventasYFlete[u] = s.ventas[u] + s.flete[u];
    contrib[u] = u === 'otros' ? s.ventas.otros : s.ventas[u] - s.mp[u] - s.desperdicio[u] - s.mod[u];
    costoFijo[u] = s.cfDirecto[u] + s.cfFacturacionRepartido[u] + s.cfM3Repartido[u] - s.interesesRepartido[u];
    ganancia[u] = contrib[u] + s.flete[u] - costoFijo[u] - s.moiRepartido[u] - s.logisticaRepartido[u];
  }
  const ticket = ceroUn();
  for (const u of UNS4) ticket[u] = div(s.ventas[u], s.unidades[u]);
  const pctContrib = ceroUn();
  for (const u of UNS) pctContrib[u] = div(contrib[u], s.ventas[u]) * 100;
  const pctRent = ceroUn();
  for (const u of UNS) pctRent[u] = div(ganancia[u], u === 'block' ? s.ventas[u] : ventasYFlete[u]) * 100;

  const neg = (v: PorUn): PorUn => Object.fromEntries(UNS.map((u) => [u, -v[u]])) as PorUn;
  const linea = (clave: string, nombre: string, tipo: TipoLinea, v: PorUn, total: number | null, explica: string, extra: Partial<LineaEr> = {}): LineaEr => ({
    clave,
    nombre,
    tipo,
    valores: { ...v, total },
    explica,
    ...extra,
  });
  return [
    linea('unidades', 'Unidades', 'unidades', { ...s.unidades, otros: 0 }, suma4(s.unidades), 'Colchones, Block y Reventa: cantidad facturada. Living: unidades equivalentes (por eso su ticket no se compara con el de las otras). Otros no tiene unidades.'),
    linea('ticket', 'Ticket promedio', 'ticket', ticket, null, 'Ventas netas de la unidad ÷ sus unidades.'),
    linea('ventas', 'Ventas netas de IVA (sin flete)', 'monto', s.ventas, sumaTodas(s.ventas), 'Subtotal de las facturas y notas de crédito del mes (ambas empresas), menos el recargo por región (flete), por categoría del producto. Otros = Scrap, Servicio y Materia Prima, sin los productos de flete.', { detalle: 'ventas' }),
    linea('flete', 'Ventas de flete', 'monto', s.flete, sumaTodas(s.flete), 'Recargo por región incluido en el precio (Block no lleva). En Otros, además, los productos «FLETE CLIENTES» y «NOTA DE CREDITO FLETE».'),
    linea('mp', 'Materia prima', 'monto', neg(s.mp), -sumaTodas(s.mp), 'Costo de materia prima de cada producto vendido × cantidad: el de «Costos productos (test)», que sale de las listas de materiales de Odoo.'),
    linea('desperdicio', 'Desperdicio', 'monto', neg(s.desperdicio), -sumaTodas(s.desperdicio), 'Materia prima × % de desperdicio del mes (Reventa no lleva). El % es el que carga Anto por mes (no está en Odoo).'),
    linea('mod', 'Mano de obra directa', 'monto', neg(s.mod), -sumaTodas(s.mod), 'Sueldos, cargas, vacaciones y trabajos de terceros de los sectores Colchones y Espumado (→ Colchones) y Living (→ Living), según la línea analítica de Odoo.', { detalle: 'mod' }),
    linea('contrib', 'CONTRIBUCIÓN', 'monto', contrib, sumaTodas(contrib), 'Ventas netas − materia prima − desperdicio − mano de obra directa. No incluye el flete. Otros = sus ventas (no tiene costos).', { resultado: true }),
    linea('pct_contrib', '% Contribución', 'pct', pctContrib, div(suma4(contrib), suma4(s.ventas)) * 100, 'Contribución ÷ ventas netas. El total es el de las 4 unidades (sin Otros).'),
    linea('costo_fijo', 'Costo fijo', 'monto', neg(costoFijo), -sumaTodas(costoFijo), 'Gastos (cuentas 4.2) de las líneas analíticas que no son mano de obra ni logística. Cada cuenta se reparte con la regla de la pantalla «Distribución» de Anto: masa salarial (33% Colchones / 67% Living), facturación o 100% Living; las que no tiene, por facturación. Se restan los intereses a clientes (desde abril 2026).', { detalle: 'costo_fijo' }),
    linea('moi', 'Mano de obra indirecta', 'monto', neg(s.moiRepartido), -sumaTodas(s.moiRepartido), 'Sueldos, cargas y vacaciones de los sectores que no son de una línea (Mantenimiento, Gastos generales, Administración, Comercial…), repartidos por facturación.', { detalle: 'moi' }),
    linea('logistica', 'Logística', 'monto', neg(s.logisticaRepartido), -sumaTodas(s.logisticaRepartido), 'Todo lo de los sectores de transporte (propio y de terceros), repartido por m³ vendidos entre Colchones, Living y Reventa (Block no lleva).', { detalle: 'logistica' }),
    linea('ganancia', 'GANANCIA', 'monto', ganancia, sumaTodas(ganancia), 'Contribución + ventas de flete − costo fijo − mano de obra indirecta − logística.', { resultado: true }),
    linea('pct_rent', '% Rentabilidad', 'pct', pctRent, div(sumaTodas(ganancia), sumaTodas(ventasYFlete)) * 100, 'Ganancia ÷ (ventas netas + flete). Block, solo sobre ventas netas.'),
  ];
}
