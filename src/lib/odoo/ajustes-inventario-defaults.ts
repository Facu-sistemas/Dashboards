/**
 * Categorías de producto final con las que abre Planta > Ajustes de inventario, y con las que el Tablero central calcula
 * "Diferencias de inventario de producto final" (LOG-01): así el número del tablero es el mismo que se ve al entrar a la pestaña.
 * Son los nombres completos de categoría de Odoo (hay colchones, reventa y sillones; sin materia prima, scrap ni indumentaria).
 */
export const CATEGORIAS_PRODUCTO_FINAL_AJUSTES = [
  'Colchones / Bases',
  'Colchones / Eps',
  'Colchones / Espuma',
  'Colchones / Resorte',
  'Reventa / Almohadas',
  'Reventa / Mesas',
  'Reventa / Poltronas',
  'Sillon / Deliveries',
  'Sillon / Lean',
  'Sillon / Tradicional',
];
