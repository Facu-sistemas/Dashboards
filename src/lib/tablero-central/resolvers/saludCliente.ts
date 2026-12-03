import { readGroup, searchReadAll } from '@/lib/odoo/client';
import { getClientesActivos } from '@/lib/odoo/clientes-activos';
import { getArgentinaTodayIso } from '@/lib/odoo/oee';
import type { Resolver } from './tipos';

/**
 * Salud de cliente (%): de los clientes activos (pedido confirmado en los últimos 90 días, igual que Clientes activos
 * y Salud de la cartera), cuántos no tienen cuotas/facturas vencidas con saldo pendiente ni tickets de soporte abiertos.
 * Es una foto de HOY (Odoo no guarda la deuda vencida mes a mes), así que solo responde para el mes en curso.
 */
export const saludCliente: Resolver = async ({ mes }) => {
  const hoy = getArgentinaTodayIso();
  if (mes !== hoy.slice(0, 7)) {
    return { valor: null, detalle: 'La deuda vencida y los reclamos abiertos solo se pueden medir hoy; no hay historia mensual en Odoo' };
  }

  const [activos, deuda, tickets] = await Promise.all([
    getClientesActivos('3m'),
    readGroup({
      model: 'account.move.line',
      domain: [
        ['account_id.account_type', '=', 'asset_receivable'],
        ['parent_state', '=', 'posted'],
        ['amount_residual', '>', 0],
        ['date_maturity', '<', hoy],
      ],
      fields: ['amount_residual'],
      groupBy: ['partner_id'],
      lazy: false,
    }),
    searchReadAll<{ id: number; partner_id: [number, string] | false }>({
      model: 'helpdesk.ticket',
      domain: [
        ['close_date', '=', false],
        ['stage_id.name', '!=', 'Canceled'],
        ['partner_id', '!=', false],
      ],
      fields: ['partner_id'],
    }),
  ]);

  const total = activos.rows.length;
  if (total === 0) return { valor: null, detalle: 'No hay clientes activos en los últimos 90 días' };

  const conDeuda = new Set<number>();
  for (const g of deuda) {
    const p = g.partner_id as [number, string] | false;
    if (p) conDeuda.add(p[0]);
  }
  const conReclamo = new Set<number>();
  for (const t of tickets) if (t.partner_id) conReclamo.add(t.partner_id[0]);

  let sanos = 0;
  let nDeuda = 0;
  let nReclamo = 0;
  for (const c of activos.rows) {
    const d = conDeuda.has(c.partnerId);
    const r = conReclamo.has(c.partnerId);
    if (d) nDeuda++;
    if (r) nReclamo++;
    if (!d && !r) sanos++;
  }
  return {
    valor: (sanos / total) * 100,
    detalle: `${sanos} de ${total} clientes activos (90 días) sin deuda vencida ni ticket abierto (${nDeuda} con deuda vencida, ${nReclamo} con ticket abierto)`,
  };
};
