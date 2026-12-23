type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;
/** Quién edita datos de Compras (equivalencias, discontinuados): el perfil de Compras (marly) y el rol dev. */
export const editarCompras = (u: UsuarioMin) => !!u && u.areasPermitidas.includes('compras') && (u.rol === 'dev' || u.username.trim().toLowerCase() === 'marly');

/**
 * Quién edita la política del plan de compras MP y manda mín/máx a Odoo: solo Marly y el rol dev (sin importar áreas).
 */
export const editarPlanCompras = (u: UsuarioMin) => !!u && (u.rol === 'dev' || u.username.trim().toLowerCase() === 'marly');
