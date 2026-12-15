type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;
/** Quién edita datos de Compras (equivalencias, discontinuados): el perfil de Compras (marly) y el rol dev. */
export const editarCompras = (u: UsuarioMin) => !!u && u.areasPermitidas.includes('compras') && (u.rol === 'dev' || u.username.trim().toLowerCase() === 'marly');
