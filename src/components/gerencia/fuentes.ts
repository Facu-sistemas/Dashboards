/**
 * Textos de los hover «de dónde sale cada dato» de Gerencia General (Ventas,
 * Producción y Facturación). Se eligen por pestaña + etiqueta del indicador
 * (la misma que se ve en la tarjeta), así las tarjetas, las barras de
 * cumplimiento y el evolutivo explican exactamente lo mismo.
 */
import { EQ_COL_PROD } from './equivalencias';

export type TabGerencia = 'ventas' | 'produccion' | 'facturacion';

const PLANILLA = 'tablero «Reunión de equipo de gestión» de Odoo (hoja del año elegido: «2026», «2027»…)';

const PRORRATEO =
  'Se prorratea a los días hábiles transcurridos del mes (calendario laboral de la compañía en Odoo, feriados incluidos): objetivo × días transcurridos ÷ días hábiles del mes. En meses cerrados es el objetivo completo.';

const MISMA_MEDIDA = 'El objetivo es un solo número por producto: se usa igual en UE y en cantidad, sin convertir.';

function obj(seccion: string, fila: string | null): string {
  if (!fila) return `Objetivo: no hay objetivo cargado para este indicador en el ${PLANILLA}.`;
  return `Objetivo: ${PLANILLA}, sección ${seccion}, fila «${fila}».\n${MISMA_MEDIDA}\n${PRORRATEO}`;
}

const TICKET_OBJ = 'Ticket objetivo de sillón = consensuado $ de sillones ÷ unidades del plan de venta (UE), de la planilla. Es fijo: no cambia con el precio real del período.';

const UE_VENTAS = 'En UE = cantidad × unidad equivalente de producción del producto (campo x_studio_equivalente_produccion).';

interface Fuente {
  real: string;
  objetivo: string;
}

function esUE(label: string): boolean {
  return /\bue\b/i.test(label);
}

function ventas(l: string): Fuente | null {
  if (l.startsWith('sillones'))
    return {
      real: `Real: pedidos de venta confirmados en Odoo (sale.order en estado «venta»), líneas de las categorías Lean, Tradicional y Deliveries, por fecha del pedido.\n${esUE(l) ? UE_VENTAS : 'En unidades: cantidad pedida sin ponderar.'}`,
      objetivo: obj('VENTAS CONSENSUADO', 'Consensuado Sillones Equivalente'),
    };
  if (l.startsWith('colchones'))
    return {
      real: `Real: pedidos de venta confirmados en Odoo (sale.order en estado «venta»), líneas de la categoría Colchones (con todas sus subcategorías, Espuma incluida), por fecha del pedido.\n${esUE(l) ? UE_VENTAS : 'En unidades: cantidad pedida sin ponderar.'}`,
      objetivo: obj('VENTAS CONSENSUADO', 'Consensuado Colchones unidad'),
    };
  if (l.startsWith('block'))
    return {
      real: 'Real: pedidos de venta confirmados en Odoo, líneas de la categoría PI / Block Espuma, en kg, por fecha del pedido.',
      objetivo: obj('VENTAS CONSENSUADO', 'Plande venta Block'),
    };
  if (l.startsWith('reventa'))
    return {
      real: 'Real: $ vendido sin IVA (pedidos confirmados) de la categoría Reventa y todos sus subrubros (Almohadas, Masajeador, Mesas, Poltronas, Sillones), por fecha del pedido. Igual que el resto de Ventas: un pedido confirmado hoy suma hoy, aunque se facture después.',
      objetivo: OBJ_PESOS.replace('{X}', 'Reventa'),
    };
  if (l.startsWith('total eq'))
    return {
      real: 'Real: unidades vendidas (sillones en UE, colchones y reventa en unidades, block en kg) convertidas con la misma fórmula de la fila «Plan de venta equivalente Unidades» de la planilla. La reventa suma recién desde 2027. No cambia con la medida elegida.',
      objetivo: `Objetivo: ${PLANILLA}, sección VENTAS CONSENSUADO, fila «Plan de venta equivalente Unidades».\n${PRORRATEO}`,
    };
  return null;
}

function produccion(l: string): Fuente | null {
  if (l.startsWith('sillones'))
    return {
      real: `Real: órdenes de fabricación terminadas en Odoo (mrp.production en estado «hecho») de las categorías de Living, por fecha de fin.\n${esUE(l) ? 'En UE: columna «Unidades equivalentes» de la orden (x_studio_unidades_eq).' : 'En unidades: cantidad producida sin ponderar.'}`,
      objetivo: obj('PRODUCCION CONSENSUADO', 'Consensuado Sillones Equivalente'),
    };
  if (l.startsWith('colchones'))
    return {
      real: `Real: órdenes de fabricación terminadas en Odoo (mrp.production en estado «hecho») de las categorías de Colchones, por fecha de fin.\n${esUE(l) ? 'En UE: cantidad producida × unidad equivalente de producción del producto.' : 'En unidades: cantidad producida sin ponderar.'}`,
      objetivo: obj('PRODUCCION CONSENSUADO', 'Consensuado Colchones unidad'),
    };
  if (l.startsWith('total eq'))
    return {
      real: `Real: la fórmula de la fila «Consensuado equivalente Unidades» aplicada a lo producido; si esa fila está cargada a mano, sillones en UE + colchones en unidades ÷ ${EQ_COL_PROD}. No cambia con la medida elegida.`,
      objetivo: `Objetivo: ${PLANILLA}, sección PRODUCCION CONSENSUADO, fila «Consensuado equivalente Unidades».\n${PRORRATEO}`,
    };
  return null;
}

const SIN_OBJ_FACT = 'Objetivo: el flete no tiene objetivo cargado; por eso solo se muestra el real.';
const OBJ_PESOS = `Objetivo: ${PLANILLA}, categoría en pesos de la hoja del año, fila «Consensuado {X} $».\n${PRORRATEO}`;
const FACT_BASE = 'facturas de cliente posteadas en Odoo (ambas compañías), por fecha de factura. Las notas de crédito restan, salvo las que no son una devolución real (acuerdo comercial, descuento, publicidad).';

function facturacion(l: string): Fuente | null {
  if (l.includes('$') && !l.startsWith('total'))
    return {
      real: `Real: $ facturado sin IVA (price_subtotal) de ${l.startsWith('flete') ? 'los productos «FLETE CLIENTES» y «NOTA DE CREDITO FLETE»' : `la categoría ${l.startsWith('sillones') ? 'Sillones' : l.startsWith('colchones') ? 'Colchones' : l.startsWith('block') ? 'PI / Block Espuma' : 'Reventa'}`}, ${FACT_BASE}`,
      objetivo: l.startsWith('flete')
        ? SIN_OBJ_FACT
        : OBJ_PESOS.replace('{X}', l.startsWith('sillones') ? 'Sillones' : l.startsWith('colchones') ? 'Colchones' : l.startsWith('block') ? 'Block' : 'Reventa'),
    };
  if (l.startsWith('sillones'))
    return {
      real: `Real: ${FACT_BASE}\nCategorías Lean, Tradicional y Deliveries. ${esUE(l) ? 'En UE = cantidad facturada × unidad equivalente de producción.' : 'En unidades: cantidad facturada sin ponderar.'}`,
      objetivo: obj('FACTURACION CONSENSUADO', 'Consensuado Sillones Equivalente'),
    };
  if (l.startsWith('colchones'))
    return {
      real: `Real: ${FACT_BASE}\nCategoría Colchones (con subcategorías). ${esUE(l) ? 'En UE = cantidad facturada × unidad equivalente de producción.' : 'En unidades: cantidad facturada sin ponderar.'}`,
      objetivo: obj('FACTURACION CONSENSUADO', 'Consensuado Colchones unidad'),
    };
  if (l.startsWith('block'))
    return {
      real: `Real: ${FACT_BASE}\nCategoría PI / Block Espuma, en kg.`,
      objetivo: obj('FACTURACION CONSENSUADO', 'Consensuado Block Equivalente'),
    };
  if (l.startsWith('total eq'))
    return {
      real: `Real: fórmula de la fila «Facturación equivalente Unidades» aplicada a las unidades facturadas. Si la fila no está cargada: facturado $ de cada categoría (sin IVA ni recargo de flete, criterio de Administración) ÷ ticket objetivo de un sillón, sumadas sillones, colchones y block, más reventa desde 2027. No cambia con la medida elegida.\n${TICKET_OBJ}`,
      objetivo: `Objetivo: fila «Facturación equivalente Unidades» del ${PLANILLA}. Si no está cargada, el consensuado $ de cada categoría ÷ el ticket objetivo de sillón.\n${PRORRATEO}`,
    };
  if (l.startsWith('total facturado'))
    return {
      real: `Real: $ facturado sin IVA de todas las categorías, ${FACT_BASE}`,
      objetivo: `${OBJ_PESOS.replace('Consensuado {X} $', 'OBJETIVO $ CONSENSUADO')}\nEs la suma de los objetivos de Sillones, Colchones, Block y Reventa. Antes se usaba «Concensuado en $» de la hoja Gerencia General, que no coincidía con esa suma.`,
    };
  return null;
}

/** Texto completo (real + objetivo) del indicador `label` de la pestaña `tab`; undefined si no hay explicación. */
export function fuenteDe(tab: TabGerencia, label: string): string | undefined {
  const l = label.toLowerCase().trim();
  const f = (tab === 'ventas' ? ventas : tab === 'produccion' ? produccion : facturacion)(l);
  return f ? `${f.real}\n\n${f.objetivo}` : undefined;
}

export const TIP_DIAS_HABILES =
  'Días hábiles según el calendario laboral de la compañía en Odoo (feriados incluidos). «Transcurridos» cuenta hasta hoy inclusive; el objetivo del mes se prorratea con esa proporción (transcurridos ÷ días del mes).';

export const TIP_CONSENSUADO =
  'Consensuado: objetivo sin prorratear del período elegido (mes, trimestre o total del año), tal como está cargado en el tablero de gestión de Odoo.';

export const TIP_CUMPLIMIENTO =
  '% de cumplimiento = real ÷ objetivo prorrateado a días hábiles transcurridos × 100. Semáforo: verde desde 100%, amarillo desde 85%, rojo por debajo.';

export const TIPS_EVOLUTIVO = {
  mes: 'Mes del año elegido. El evolutivo muestra siempre todos los meses: no cambia con el selector de mes o período.',
  real: 'Real del mes, con el mismo origen que la tarjeta del indicador (pasá el mouse por el título para ver de dónde sale).',
  objetivo: 'Objetivo del mes completo, tal como está cargado en el tablero de gestión de Odoo (sin prorratear).',
  desvio: 'Desvío = real ÷ objetivo prorrateado a días hábiles transcurridos − 100%. En meses cerrados es contra el objetivo completo; en el mes en curso, contra lo que correspondía llevar hasta hoy.',
  estado: 'Semáforo según el % de cumplimiento: Cumple desde 100%, Alerta desde 85%, No cumple por debajo. «Pendiente» si el mes no empezó o no tiene objetivo.',
  total: 'Total del año: real y objetivo sumados de todos los meses. El desvío y el estado comparan el real acumulado contra el objetivo acumulado prorrateado a hoy; el faltante es lo que falta para el 100% del objetivo de todo el año.',
  faltante: 'Lo que faltó (o falta, si el mes está en curso) para llegar al 100% del objetivo del mes completo. «✓» si ya se alcanzó; «—» si el mes no empezó.',
} as const;
