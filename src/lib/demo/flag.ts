/**
 * Modo demo: la app corre SIN Odoo ni Supabase, con un usuario de mentira y datos inventados.
 * Sirve para trabajar el aspecto visual en una PC que no tiene las claves de producción.
 *
 * Se prende con PUBLIC_DEMO_MODE=1 en el .env local (ver .env.demo). Solo funciona en `astro dev`:
 * en cualquier build de producción (Vercel) `import.meta.env.PROD` es true y el modo demo queda apagado
 * aunque alguien deje la variable puesta.
 */
export const DEMO_MODE: boolean = !import.meta.env.PROD && import.meta.env.PUBLIC_DEMO_MODE === '1';
