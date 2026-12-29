import { searchRead } from './client';

const normalizar = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Solo lectura: código de barras del producto de Odoo que se llama igual que el insumo de la hoja (sin mirar mayúsculas ni espacios de más).
 * null = no hay producto con ese nombre, no tiene código, o hay varios con códigos distintos.
 */
export async function codigoBarrasPorNombre(nombre: string): Promise<string | null> {
  const buscado = normalizar(nombre);
  const productos = await searchRead<{ id: number; name: string; barcode: string | false }>({
    model: 'product.product',
    domain: [['name', '=ilike', buscado.replace(/ /g, '%')]],
    fields: ['name', 'barcode'],
  });
  const codigos = new Set(productos.filter((p) => normalizar(p.name) === buscado && p.barcode).map((p) => p.barcode as string));
  return codigos.size === 1 ? [...codigos][0]! : null;
}
