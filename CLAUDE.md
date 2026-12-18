# Reglas para esta rama (gaston)

Esta rama es solo para **cambios visuales** (aspecto, estilos, maquetación, textos, colores, tipografía, espaciados, íconos, responsive).

## Qué sí se puede tocar
- Estilos: `src/styles/`, clases de Tailwind, variables CSS del tema.
- Marcado y presentación en componentes `.astro` / `.tsx` (`src/components/`, `src/layouts/`).
- Textos visibles, títulos, etiquetas, orden de elementos en pantalla.

## Qué NO se toca (sin excepción)
- Nada de lógica de datos: `src/lib/` (cálculos, consultas, SSR), `src/pages/api/`, `src/middleware.ts`. Única excepción: `src/lib/demo/odoo-fake.ts` (datos de ejemplo del modo demo).
- Nada de Odoo, Supabase, autenticación, permisos, roles ni `areas.config.ts`.
- Nada de `.env`, claves, secretos ni configuración de despliegue (`vercel.json`, `astro.config.*`, `package.json`, dependencias).
- Nada de SQL ni migraciones.
- No agregar llamadas a APIs externas ni operaciones de escritura.
- No cambiar qué números se muestran ni cómo se calculan. Si un cambio visual obliga a tocar un dato, frenar y avisar.

## Modo demo (cómo se ve el proyecto en local)
- Se prende copiando `.env.demo` a `.env` (`PUBLIC_DEMO_MODE=1`). Entra sin login y con datos inventados; no usa Odoo ni Supabase. Solo anda en `npm run dev` (puerto 4321), nunca en producción.
- Los datos inventados salen de `src/lib/demo/odoo-fake.ts`. Si una pantalla queda vacía por eso, se puede mejorar ahí (es el único código de datos que se puede tocar).
- Algunas pestañas que leen tableros/planillas de Odoo muestran error en el demo: es esperado.
- Para ver lo real, Facundo mira la preview de Vercel.

## Secretos
- No hay claves de producción en esta PC y **no hay que pedirlas ni crearlas**.
- Nunca pegar claves, URLs de base de datos ni tokens en el código, commits o mensajes.

## Flujo de trabajo
- Trabajar siempre en la rama `gaston`. **Nunca** hacer push a `main`, ni merge, ni rebase sobre main sin avisar.
- Commits chicos y descriptivos, en español, sobre un solo tema visual cada uno.
- Subir con `git push origin gaston`. Facundo revisa y aprueba vía Pull Request antes de que llegue a main.
- Antes de empezar: `git pull origin gaston`. Si main avanzó: `git pull origin main` dentro de la rama.
- Probar con `npm run dev` (puerto 4321) lo que se pueda sin datos, y mirar el resto en la preview de Vercel.

## Estilo del proyecto
- Tema claro/oscuro con paleta de Tailwind manejada por variables CSS; usar `useChartTheme()` en gráficos. No poner variantes `dark:` suelta por componente.
