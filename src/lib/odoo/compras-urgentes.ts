import { searchReadAll } from './client';
import { addDaysIso } from '@/lib/date';
import { withTtlCache } from '@/lib/cache';

/**
 * Compras urgentes / imprevistas: órdenes de compra (purchase.order) con el campo de Studio "Urgencia" en Sí
 * (x_studio_urgencia = 'si'), con el motivo que cargó el comprador (x_studio_motivo). Solo lectura.
 * Se excluyen las canceladas y las que no tienen motivo cargado (no se consideran urgencias reales). El rango filtra por fecha de la orden (date_order).
 */
export interface CompraUrgente {
  id: number;
  orden: string;
  proveedor: string;
  comprador: string;
  fecha: string;
  entregaEsperada: string | null;
  motivo: string;
  estado: string;
  recepcion: string;
  facturacion: string;
  total: number;
  moneda: string;
}

export interface ComprasUrgentesData {
  desde: string;
  hasta: string;
  ordenes: CompraUrgente[];
}

interface Row extends Record<string, unknown> {
  id: number;
  name: string;
  partner_id: [number, string] | false;
  user_id: [number, string] | false;
  date_order: string | false;
  date_planned: string | false;
  x_studio_motivo: string | false;
  state: string;
  receipt_status: string | false;
  invoice_status: string | false;
  amount_total: number;
  currency_id: [number, string] | false;
}

export const CACHE_PREFIX_COMPRAS_URGENTES = 'compras-urgentes:';
const AR_OFFSET_MS = -3 * 3_600_000;
const dia = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) + AR_OFFSET_MS).toISOString().slice(0, 10);

const ESTADO: Record<string, string> = { draft: 'Solicitud', sent: 'Solicitud enviada', 'to approve': 'Por aprobar', purchase: 'Orden de compra', done: 'Bloqueada' };
const RECEPCION: Record<string, string> = { pending: 'No recibido', partial: 'Recibido parcial', full: 'Recibido' };
const FACTURACION: Record<string, string> = { no: 'Nada por facturar', 'to invoice': 'Por facturar', invoiced: 'Facturado' };

export function getComprasUrgentes(desde: string, hasta: string): Promise<ComprasUrgentesData> {
  return withTtlCache(`${CACHE_PREFIX_COMPRAS_URGENTES}v2:${desde}:${hasta}`, 10 * 60_000, async () => {
    const rows = await searchReadAll<Row>({
      model: 'purchase.order',
      domain: [
        ['x_studio_urgencia', '=', 'si'],
        ['x_studio_motivo', '!=', false],
        ['state', '!=', 'cancel'],
        ['date_order', '>=', `${desde} 03:00:00`],
        ['date_order', '<', `${addDaysIso(hasta, 1)} 03:00:00`],
      ],
      fields: ['name', 'partner_id', 'user_id', 'date_order', 'date_planned', 'x_studio_motivo', 'state', 'receipt_status', 'invoice_status', 'amount_total', 'currency_id'],
      order: 'date_order desc',
    });
    return {
      desde,
      hasta,
      ordenes: rows.filter((r) => String(r.x_studio_motivo || '').trim() !== '').map((r) => ({
        id: r.id,
        orden: r.name,
        proveedor: r.partner_id ? r.partner_id[1] : '—',
        comprador: r.user_id ? r.user_id[1] : '—',
        fecha: r.date_order ? dia(r.date_order) : '',
        entregaEsperada: r.date_planned ? dia(r.date_planned) : null,
        motivo: r.x_studio_motivo || '',
        estado: ESTADO[r.state] ?? r.state,
        recepcion: r.receipt_status ? (RECEPCION[r.receipt_status] ?? r.receipt_status) : '—',
        facturacion: r.invoice_status ? (FACTURACION[r.invoice_status] ?? r.invoice_status) : '—',
        total: r.amount_total,
        moneda: r.currency_id ? r.currency_id[1] : '',
      })),
    };
  });
}
