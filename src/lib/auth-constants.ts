/** Set by /api/auth/login, read by src/middleware.ts, cleared by /api/auth/logout. */
export const SESSION_STARTED_COOKIE = 'session_started_at';
/** "Ver como": id de la cuenta que está mirando un dev. Solo vale si la sesión real es dev (ver middleware.ts). */
export const VER_COMO_COOKIE = 'ver_como';
