# Plan de acción: rediseño visual "industrial" del Dashboard Frontera Living

> Documento para pasarle a Claude Code (el que tiene acceso al repo). Es un **cambio solo visual**: no se toca la lógica de datos, las consultas a Odoo, el auth de Supabase ni las rutas.

**Fecha:** 03/12/2026
**Diseño de referencia:** canvas "Rediseño home Dashboard Frontera Living", artboards **Versión E — industrial** (home) y **Versión E — Gerencia General / Ventas** (vista interna).
**Stack:** Astro SSR + islas de React + TypeScript. Deploy en Vercel (`oficina-branch` → Preview, `main` → Production).

---

## 0. Reglas para Claude Code

1. Trabajar en una rama nueva salida de `oficina-branch` (ej. `feat/estilo-industrial`) y revisar el resultado en el Preview de Vercel antes de mergear a `main`.
2. **No modificar** fetchers de Odoo (JSON-RPC), `.env`, lógica de cálculo de KPIs, auth/permisos de Supabase ni la estructura de rutas (`/gerencia-general/ventas`, etc.).
3. Mantener el modo claro/oscuro que ya existe (botón de la luna). Se cambian solo los colores de cada tema.
4. Mantener el orden y el contenido de las 15 cards del home. **No** reorganizar en secciones.
5. Primero relevar cómo están hechos los estilos hoy (Tailwind, CSS global, CSS modules) y adaptar el plan a eso. No meter una librería de UI nueva.
6. Hacerlo por fases y commitear al final de cada una.

---

## 1. Concepto

Una estética de fábrica, brutalista y seria:
- Esquinas **rectas** (border-radius 0), bordes **gruesos** (2px) y sombras **duras desplazadas**, sin difuminado.
- Títulos en **mayúsculas condensadas** (estilo cartel industrial) y etiquetas, códigos y números en **letra monoespaciada**.
- Paleta de hormigón, tinta y blanco hueso. El color de cada área aparece **solo** como acento: el cuadradito de la card, las rayas de seguridad del hover y el ícono del encabezado de cada área.

---

## 2. Tokens de diseño

### 2.1 Tipografías (Google Fonts)

```
Barlow (400, 500, 600) → texto común
Barlow Condensed (600, 700, 800) → títulos, números grandes
IBM Plex Mono (500, 600) → etiquetas, códigos, botones, porcentajes
```

URL: `https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@600;700;800&family=IBM+Plex+Mono:wght@500;600&display=swap`

### 2.2 Colores (variables CSS por tema)

| Variable | Claro | Oscuro | Uso |
|---|---|---|---|
| `--bg` | `#E3E1DB` | `#0C0C0C` | Fondo de página |
| `--card` | `#F4F3EF` | `#161616` | Fondo de cards y paneles |
| `--bd` | `#161616` | `#5A5A5A` | Bordes gruesos |
| `--bd2` | `#9C988F` | `#3E3E3E` | Separadores punteados |
| `--t` | `#121212` | `#F0EEE8` | Texto principal |
| `--d` | `#3D3B37` | `#B9B6AE` | Descripciones |
| `--sec` | `#55524C` | `#9A978F` | Etiquetas secundarias |
| `--red` | `#B42318` | `#FF7B6B` | Texto negativo |
| `--sh` | `6px 6px 0 #161616` | `6px 6px 0 #2E2E2E` | Sombra dura |
| `--shh` | `10px 10px 0 #161616` | `10px 10px 0 #3A3A3A` | Sombra en hover |
| `--io` | `.16` | `.22` | Opacidad del ícono de fondo |

Rojo de barras y chips negativos: `#C8322B` (relleno) y `#B42318` (fondo del chip con texto blanco).

### 2.3 Color de acento por área (`--c` en cada card)

| Área | Color | Área | Color |
|---|---|---|---|
| Tablero central | `#6366F1` | Almacén | `#0891B2` |
| Compras | `#0284C7` | Herramientas de producción | `#CA8A04` |
| RRHH | `#8B5CF6` | Comercial | `#DB2777` |
| Gerencia General | `#D97706` | Logística | `#2563EB` |
| Gestión de Calidad | `#16A34A` | Fichaje | `#0D9488` |
| Producción | `#EA580C` | Planta | `#0F766E` |
| Finanzas | `#65A30D` | Test | `#A855F7` |
| Compartidos | `#4D7C0F` | | |

> Conviene centralizar esto en un solo archivo de configuración de áreas (ej. `src/config/areas.ts` con `{ slug, nombre, descripcion, color, icono, codigo }`), si no existe ya, y que lo usen tanto el home como el encabezado de cada área.

---

## 3. Componentes a crear o modificar

### 3.1 Encabezado global
- Logo + "FRONTERA LIVING" en Barlow Condensed 800, 34px, mayúsculas.
- Subtítulo en mono 12px mayúsculas: `// Elegí un área para ver sus indicadores`.
- Línea inferior de 3px color `--bd`.
- Botones dev / Admin / Cerrar sesión / tema: cuadrados, borde 2px, mono 12px mayúsculas.

### 3.2 Card de área (home)
Estructura de cada card (el contenido es el mismo de hoy):

```
┌──────────────────────────────┐
│ ÁREA 01                    ■ │ ← código mono + cuadradito 14px color --c
│──────────────────────────────│ ← línea 2px
│                              │
│ TABLERO CENTRAL          ╱◠╲ │ ← título condensado 27px mayúsculas
│ Todos los indicadores...  ◠  │ ← descripción Barlow 14px; ícono gigante de fondo
│ INGRESAR →                   │ ← aparece solo en hover
└──────────────────────────────┘■ ← sombra dura 6px
```

Especificación:
- Card: `background: var(--card)`, `border: 2px solid var(--bd)`, `box-shadow: var(--sh)`, radio 0, `min-height: 220px`, padding `18px 20px 20px`, `overflow: hidden`.
- **Ícono de fondo:** el mismo ícono que ya usa cada área, a 200×200px, posición `right: -28px; bottom: -34px`, trazo 2.4 con `stroke-linecap: square`, color `var(--t)`, `opacity: var(--io)` y máscara de degradé `mask-image: linear-gradient(160deg, transparent 25%, #000 85%)`, que lo desvanece hacia el texto.
- Código "ÁREA 01" a "ÁREA 15" según el orden actual de las cards.
- **Hover:** `transform: translate(-3px,-3px)` y `box-shadow: var(--shh)`. Abajo entra una franja de 8px de rayas diagonales con `repeating-linear-gradient(-45deg, var(--c) 0 10px, transparent 10px 20px)`, que sube desde `translateY(8px)`. El ícono suma `+0.1` de opacidad y aparece "INGRESAR →".
- Foco con teclado: `outline: 3px solid var(--c); outline-offset: 3px`.
- Grilla: 4 columnas con gap 20px; 2 columnas por debajo de 980px y 1 por debajo de 600px.

### 3.3 Encabezado de área (vistas internas)
- Ruta (breadcrumb) en mono 12px mayúsculas: `HOME / GERENCIA GENERAL / VENTAS`.
- Cuadradito del color del área + "ÁREA 04" en mono.
- Nombre del área en Barlow Condensed 800, 52px, mayúsculas.
- Ícono del área gigante (220px) de fondo a la derecha, opacidad .08, con máscara de degradé.
- **Pestañas:** Barlow Condensed 700 20px mayúsculas. La activa va con fondo `--t` y texto `--card`, como un bloque sólido. Línea inferior de 3px.

### 3.4 Controles (chips)
Aplica a meses, períodos, medida, año, "Forzar sincronización" y botones del encabezado.
- Mono 12px mayúsculas, borde 2px `--bd`, radio 0, alto mínimo 34px.
- Seleccionado: fondo `--t` y texto `--card` (reemplaza el azul actual).
- Las etiquetas (AÑO, MES, PERÍODO, MEDIDA) van en mono 11px, `--sec`, con letter-spacing .1em.

### 3.5 Panel (`box`)
Es el contenedor de los filtros, del avance del mes y de los gráficos: `background: var(--card)`, borde 2px `--bd`, `box-shadow: var(--sh)`, radio 0. El encabezado interno lleva una línea de 2px abajo.

### 3.6 Barra de avance del mes
- Texto `DÍA 3 DE 21 HÁBILES` en mono, barra con borde 2px y alto 16px, relleno `--t`, y porcentaje en condensada 26px.

### 3.7 Card de KPI
- Etiqueta en mono 11px (ej. `SILLONES · UE`).
- Número en Barlow Condensed 800 48px.
- Objetivo y consensuado en Barlow 13px `--d`.
- Variación: bloque rojo sólido `#B42318` con texto blanco mono y triángulo ▼ en SVG, en lugar del chip suave actual.
- "Faltan recuperar…" en mono rojo, separado por una línea punteada de 2px `--bd2`.
- **Total eq. sillones** (la card destacada): **invertida**, con fondo `--t` y texto `--card`, en lugar del borde azul.

### 3.8 Barras de % cumplimiento
- Pista: alto 16px (22px para Total equivalente), borde 2px, fondo de rayitas sutiles `repeating-linear-gradient(-45deg, transparent 0 6px, color-mix(in srgb, var(--t) 7%, transparent) 6px 8px)`.
- Relleno `#C8322B`, con ancho = `pct / 180 * 100%` (la escala sigue llegando a 180%).
- Marca de 100%: línea vertical de 3px color `--t` en `left: 55.6%` que sobresale 7px arriba y abajo.
- Porcentaje en mono rojo y "real / objetivo" en mono 12px `--sec`.
- La fila de Total equivalente va separada por una línea punteada y con el título en condensada mayúsculas.
- Por debajo de 760px se oculta la columna "real / objetivo".

---

## 4. Fases de trabajo

| Fase | Qué se hace | Cómo se verifica |
|---|---|---|
| **1. Relevamiento** | Ver cómo se definen hoy los estilos, el tema claro/oscuro, las cards del home y la vista de Gerencia. Listar los archivos a tocar y proponer el plan antes de editar. | Lista de archivos aprobada |
| **2. Tokens y fuentes** | Cargar las 3 fuentes y definir las variables de la sección 2 para ambos temas, en el mismo mecanismo que hoy cambia el tema. | El toggle claro/oscuro cambia toda la paleta |
| **3. Config de áreas** | Centralizar nombre, descripción, color, ícono y código de cada área (si no existe). | Home y encabezados leen de un solo lugar |
| **4. Home** | Encabezado global, card de área y grilla (secciones 3.1 y 3.2). | Las 15 cards en el mismo orden, con hover y foco funcionando, en claro y oscuro |
| **5. Componentes compartidos** | Encabezado de área, pestañas, chips, panel, barra de avance, card de KPI y barras de cumplimiento (secciones 3.3 a 3.8), como componentes reutilizables. | Se usan en Gerencia General / Ventas |
| **6. Gerencia General / Ventas** | Aplicar los componentes a esta vista como piloto. | Mismos datos y números que antes, nuevo estilo |
| **7. Resto de las áreas** | Aplicar los mismos componentes a Producción, Facturación y las demás áreas. | Recorrida de todas las rutas |
| **8. Control final** | Revisar en el Preview de Vercel: claro y oscuro, celular (390px), tablet y escritorio, navegación con teclado, contraste de textos. | Sin regresiones, recién ahí merge a `main` |

---

## 5. Criterios de aceptación

- [ ] Los datos, cálculos y consultas a Odoo dan exactamente los mismos resultados que antes.
- [ ] El home tiene las mismas 15 cards, en el mismo orden y con los mismos links.
- [ ] El modo claro/oscuro funciona en todas las pantallas.
- [ ] No queda ningún `border-radius` redondeado en cards, paneles ni botones del nuevo estilo.
- [ ] El color de cada área sale de una sola configuración.
- [ ] Se ve bien en celular: la grilla pasa a 1 columna, los filtros hacen wrap y las barras ocultan la columna secundaria.
- [ ] Contraste de texto AA (4.5:1) en ambos temas.
- [ ] Se puede navegar con teclado y el foco es visible.

---

## 6. Prompt sugerido para arrancar

> Te paso `plan-rediseno-industrial-dashboard.md`. Es un rediseño **solo visual** del dashboard (Astro SSR + React). Leelo completo y arrancá por la **Fase 1**: relevá cómo están hechos hoy los estilos, el tema claro/oscuro, las cards del home y la vista `/gerencia-general/ventas`. Pasame la lista de archivos que vas a tocar y cómo vas a adaptar el plan antes de editar nada. Trabajá en una rama nueva desde `oficina-branch`. No toques la lógica de datos, Odoo, Supabase ni las rutas.
