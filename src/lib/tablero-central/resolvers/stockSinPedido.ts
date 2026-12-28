import { getRotacionMes } from '@/lib/odoo/logistica-rotacion';
import { enriquecerConPolitica } from '@/lib/odoo/logistica-rotacion-politica';
import { filasSinPedido } from '@/lib/stock-sin-pedido';
import { objetivoSinPedido } from '@/lib/stock-sin-pedido-objetivo';
import type { Resolver } from './tipos';

/** El mismo número que la tarjeta "Plata inmovilizada sin pedido" de Comercial > Stock sin pedido. Es una foto de stock al cierre del mes. */
export const stockSinPedido: Resolver = async ({ mes }) => {
  // serieAcumulada: en trimestre y acumulado vale el último mes, no la suma.
  const base = { objetivo: objetivoSinPedido(mes) / 1_000_000, serieAcumulada: true };
  const r = await getRotacionMes(mes);
  if (r.futuro) return { ...base, valor: null, detalle: 'El mes todavía no ocurrió' };
  if (!r.productos.length) return { ...base, valor: null, detalle: 'No hay stock valorizado de producto final al corte del mes' };
  const politica = new Map((await enriquecerConPolitica(r.productos)).map((p) => [p.id, p]));
  const filas = filasSinPedido(r.productos, politica);
  return {
    ...base,
    valor: filas.reduce((a, f) => a + f.valor, 0) / 1_000_000,
    detalle: `${filas.length} productos No Kanban sin pedido. Corte: ${r.corte.split('-').reverse().join('/')}.`,
  };
};
