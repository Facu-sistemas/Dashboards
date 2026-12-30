type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;
/** Usuarios de Compras que editan (además del rol dev). Jacqueline sumada el 30/12/2026, con los mismos permisos que Marly. */
const EDITORES_COMPRAS = ['marly', 'jacqueline'];
const esEditora = (u: NonNullable<UsuarioMin>) => EDITORES_COMPRAS.includes(u.username.trim().toLowerCase());

/** Quién edita datos de Compras (equivalencias, discontinuados): los usuarios de Compras (marly, jacqueline) con el área Compras, y el rol dev. */
export const editarCompras = (u: UsuarioMin) => !!u && u.areasPermitidas.includes('compras') && (u.rol === 'dev' || esEditora(u));

/**
 * Quién edita la política del plan de compras MP, los precios, las condiciones de pago y manda mín/máx a Odoo:
 * los usuarios de Compras (marly, jacqueline) y el rol dev (sin importar áreas).
 */
export const editarPlanCompras = (u: UsuarioMin) => !!u && (u.rol === 'dev' || esEditora(u));
