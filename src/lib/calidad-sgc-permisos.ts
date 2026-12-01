/**
 * Quién puede EDITAR el tablero SGC ISO 9001 (matrices, no conformidades, plan de acción, procedimientos y
 * cierres mensuales). El resto de las cuentas con acceso a Gestión de Calidad lo ve en modo lectura.
 * Pedido del 01/12/2026: solo la cuenta de Laura (responsable de calidad) y el dev.
 */
export const EDITORES_SGC = ['laura'];

export function puedeEditarSgc(usuario: { username: string; rol: string } | undefined | null): boolean {
  if (!usuario) return false;
  return usuario.rol === 'dev' || EDITORES_SGC.includes(usuario.username.toLowerCase());
}
