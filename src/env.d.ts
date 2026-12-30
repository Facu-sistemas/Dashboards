/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly ODOO_URL: string;
  readonly ODOO_DB: string;
  readonly ODOO_USER_EMAIL: string;
  readonly ODOO_API_KEY: string;
  /** API key del usuario "Recursos Humanos" de Odoo: con ella escribe la bandeja de Novedades (ver getOdooRrhhConfig). */
  readonly ODOO_API_KEY_RRHH?: string;
  readonly ODOO_USER_EMAIL_RRHH?: string;
  readonly ODOO_UID?: string;
  readonly ODOO_CACHE_TTL_MS?: string;
  /** '1' = modo demo (datos inventados, sin Odoo ni Supabase). Solo en `astro dev`. Ver src/lib/demo/flag.ts. */
  readonly PUBLIC_DEMO_MODE?: string;
  /** App web de Apps Script que escribe la hoja de Control de Recepción y su clave (ver lib/recepcion-sheet.ts). */
  readonly RECEPCION_SCRIPT_URL?: string;
  readonly RECEPCION_SCRIPT_CLAVE?: string;
  readonly PUBLIC_SUPABASE_URL: string;
  readonly PUBLIC_SUPABASE_ANON_KEY: string;
  readonly SUPABASE_SERVICE_ROLE_KEY: string;
  // Vercel's own System Environment Variables — present automatically on
  // every deployment (build + runtime), absent in local `astro dev`.
  readonly VERCEL_GIT_COMMIT_SHA?: string;
  readonly VERCEL_GIT_COMMIT_MESSAGE?: string;
  readonly VERCEL_GIT_COMMIT_REF?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Usuario {
  id: string;
  username: string;
  rol: 'dev' | 'usuario';
  /** Cuenta marcada como "Líder" en /admin/usuarios: puede dar el segundo check de las solicitudes de retiro. */
  esLider: boolean;
  /** area_slug values from areas.config.ts this user can see — every slug when rol is 'dev'. */
  areasPermitidas: string[];
}

declare namespace App {
  interface Locals {
    /** Set by src/middleware.ts for every request that reaches a page — absent only on /login, /404, and the auth API routes. */
    usuario?: Usuario;
    /** Un dev está mirando la web como otra cuenta (`usuario` es esa cuenta, en solo lectura): nombre del dev real. */
    verComo?: string;
  }
}
