// Lo que se les debe a los proveedores de materia prima: facturas de proveedor ya publicadas en Odoo con saldo sin pagar
// (pedido de Compras 31/12/2026). Frontera Living (empresa 1) va en «más»; Presupuesto (empresa 2) en «menos».
// Cada vencimiento (línea a pagar de la factura) se reparte entre los insumos según el peso de cada línea de producto en la factura.
// Solo lectura (search_read). Lo que no es materia prima (servicios, consumibles, reventa) queda afuera.
import { searchReadAll, searchReadPorLotes } from './client';

const EMPRESA_FL = 1;
const EMPRESA_PRESUPUESTO = 2;

export interface DeudaFactura {
  /** Número de la factura en Odoo (o su referencia si no tiene nombre). */
  factura: string;
  proveedor: string;
  /** '+' Frontera Living, '−' Presupuesto. */
  parte: '+' | '−';
  /** Vencimiento de la cuota (AAAA-MM-DD); vacío si la factura no tiene. */
  vence: string;
  /** Índice del mes de pago en los meses del plan (lo vencido cae en el primero). */
  mes: number;
  /** Lo que falta pagar de esa cuota que le toca a este insumo, en pesos. */
  importe: number;
}

export interface DeudaInsumo {
  mas: number[];
  menos: number[];
  facturas: DeudaFactura[];
}

type Linea = { id: number; move_id: [number, string] | false; partner_id: [number, string] | false; company_id: [number, string] | false; date_maturity: string | false; amount_residual: number };
type LineaProducto = { move_id: [number, string] | false; product_id: [number, string] | false; balance: number };

/**
 * @param insumos productId → categoría (solo se cuentan los de «Materia Prima»).
 * @param meses meses del plan, AAAA-MM; lo vencido o sin fecha va al primero y lo posterior al último.
 */
export async function leerDeudaProveedoresMp(insumos: Map<number, string>, meses: string[]): Promise<Map<number, DeudaInsumo>> {
  const ctx = { allowed_company_ids: [EMPRESA_FL, EMPRESA_PRESUPUESTO], active_test: false };
  const aPagar = await searchReadAll<Linea>({
    model: 'account.move.line',
    domain: [
      ['move_id.move_type', 'in', ['in_invoice', 'in_refund']],
      ['parent_state', '=', 'posted'],
      ['account_id.account_type', '=', 'liability_payable'],
      ['amount_residual', '!=', 0],
      ['company_id', 'in', [EMPRESA_FL, EMPRESA_PRESUPUESTO]],
    ],
    fields: ['move_id', 'partner_id', 'company_id', 'date_maturity', 'amount_residual'],
    context: ctx,
  });
  const out = new Map<number, DeudaInsumo>();
  if (!aPagar.length || !meses.length) return out;
  const ids = [...new Set(aPagar.map((l) => (l.move_id ? l.move_id[0] : 0)).filter(Boolean))];
  const productos = await searchReadPorLotes<LineaProducto>(
    { model: 'account.move.line', domain: [['display_type', '=', 'product']], fields: ['move_id', 'product_id', 'balance'], context: ctx },
    'move_id',
    ids,
  );
  const porFactura = new Map<number, LineaProducto[]>();
  for (const l of productos) {
    if (!l.move_id) continue;
    const arr = porFactura.get(l.move_id[0]) ?? [];
    arr.push(l);
    porFactura.set(l.move_id[0], arr);
  }
  const nMes = meses.length;
  const mesDe = (fecha: string) => {
    const i = meses.indexOf(fecha.slice(0, 7));
    if (i >= 0) return i;
    return fecha.slice(0, 7) > meses[nMes - 1]! ? nMes - 1 : 0;
  };
  const esMp = (productId: number) => /^materia prima/i.test(insumos.get(productId) ?? '');

  for (const p of aPagar) {
    if (!p.move_id || !p.company_id) continue;
    const lineas = porFactura.get(p.move_id[0]) ?? [];
    const total = lineas.reduce((s, l) => s + l.balance, 0);
    if (Math.abs(total) < 0.005) continue;
    const parte: '+' | '−' = p.company_id[0] === EMPRESA_PRESUPUESTO ? '−' : '+';
    const vence = p.date_maturity || '';
    const mes = vence ? mesDe(vence) : 0;
    // amount_residual de la línea a pagar es negativo (es deuda); en una nota de crédito, positivo (resta).
    const debe = -p.amount_residual;
    // Se juntan las líneas del mismo producto antes de repartir.
    const porProducto = new Map<number, number>();
    for (const l of lineas) if (l.product_id && esMp(l.product_id[0])) porProducto.set(l.product_id[0], (porProducto.get(l.product_id[0]) ?? 0) + l.balance);
    for (const [productId, balance] of porProducto) {
      const importe = (debe * balance) / total;
      if (Math.abs(importe) < 0.005) continue;
      const d = out.get(productId) ?? { mas: Array.from({ length: nMes }, () => 0), menos: Array.from({ length: nMes }, () => 0), facturas: [] };
      (parte === '−' ? d.menos : d.mas)[mes]! += importe;
      d.facturas.push({ factura: p.move_id[1], proveedor: p.partner_id ? p.partner_id[1] : '', parte, vence, mes, importe });
      out.set(productId, d);
    }
  }
  for (const d of out.values()) d.facturas.sort((a, b) => (a.vence || '0').localeCompare(b.vence || '0') || a.factura.localeCompare(b.factura));
  return out;
}
