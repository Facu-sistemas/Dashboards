type UsuarioMin = { username: string; rol: string; areasPermitidas: string[] } | undefined;

/**
 * Comercial > Desarrollo de producto. El dev puede todo; el resto de Comercial lo ve en modo lectura.
 * Faltan definir las cuentas (29/12/2026): agregar acá los usuarios en minúscula.
 */
/** Cargan proyectos y mejoras. */
export const EDITORES_DESARROLLO: string[] = [];
/** Validan el ahorro de las mejoras (solo lo validado suma en el Tablero central). Conviene que no sean los mismos que cargan. */
export const VALIDADORES_DESARROLLO: string[] = [];

const esta = (u: UsuarioMin, lista: string[]) => !!u && u.areasPermitidas.includes('comercial') && (u.rol === 'dev' || lista.includes(u.username.trim().toLowerCase()));
export const puedeEditarDesarrollo = (u: UsuarioMin) => esta(u, EDITORES_DESARROLLO);
export const puedeValidarDesarrollo = (u: UsuarioMin) => esta(u, VALIDADORES_DESARROLLO);
