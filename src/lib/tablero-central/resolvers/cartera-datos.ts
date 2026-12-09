import { withTtlCache } from '@/lib/cache';
import { getCarteraClientes } from '@/lib/odoo/cartera-clientes';
import { groupByClient, minMaxDate } from '@/components/comercial/cartera-clientes-calc';

/**
 * Pedidos de todos los clientes agrupados por cliente, los mismos datos de Comercial > Salud de la Cartera con su fuente por defecto
 * (pedidos confirmados, todas las compañías). Se guardan 10 minutos en el servidor porque dos indicadores usan lo mismo y es la
 * consulta más pesada del tablero.
 */
export function datosCartera() {
  return withTtlCache('tablero-central:cartera', 600_000, async () => {
    const data = await getCarteraClientes('pedidos');
    return { byClient: groupByClient(data.records), ...minMaxDate(data.records), clientes: data.clients.length };
  });
}
