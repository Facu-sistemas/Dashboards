# Ajustes de inventario — cambios (Gerencia General)

Fecha: 2026-11-16. Pantalla: `/gerencia-general/ajustes-inventario`.
Archivos: `src/components/gerencia/AjustesInventarioApp.tsx`, `src/lib/odoo/ajustes-inventario.ts`.
Solo lectura de Odoo (no se agregó ninguna escritura).

## 1. Detalle por categoría al elegir un trimestre (commit `ec4ce19`)

- Con **T1, T2, T3 o T4** seleccionado, la tabla mes a mes se reemplaza por una tabla **por categoría**:
  Unid. (+), $ (+), Unid. (−), $ (−), Unid. netas, $ neto, % s/ MP, % s/ fact., más una fila **Total**.
- Al tocar una categoría se despliegan sus meses del trimestre (la suma de los meses da el neto de la categoría).
- Con un mes o "Acumulado" se ve la tabla mensual de siempre.
- Las etiquetas de período dicen `T3 2026` en vez de `Jul–Sep 2026`.
- Servidor: `AjusteCategoria.meses` (ingresos y egresos por categoría y mes).

## 2. Tarjetas de desvío: Total y Filtro (commit `8a36bd9`)

- Número grande = **Total**: $ neto de todo el inventario (sin filtro) ÷ base. El semáforo contra el objetivo va sobre el Total.
- Si hay filtro de categoría/producto aparece al lado el número **Filtro**.
- Servidor: `netoValorSinFiltro` (neto mensual de todo el inventario). Los gráficos de evolución siguen el filtro, por eso no sirven para el Total.

## 3. Base del % con filtro (commit `f8aba7c`)

| Tarjeta | Total | Filtro |
|---|---|---|
| s/ materia prima | neto total ÷ MP consumida total | neto filtrado ÷ MP consumida **solo de lo filtrado** |
| s/ facturación | neto total ÷ facturación total | neto filtrado ÷ facturación total (no se abre por producto) |

- MP consumida = valor de capas de Valoración (`stock.valuation.layer`) de movimientos de consumo de órdenes de fabricación
  (`raw_material_production_id`) de productos de Materia Prima, por mes y por producto.
- Servidor: `cargarMpPorProducto` (read_group por mes y producto) → `materiaPrimaFiltrada` (12 meses). Caché `ajustes-inventario:v6`.
- Si lo filtrado no es materia prima o no se consumió en el período: no hay base y se muestra "—".
- El % del filtro puede superar el 100% si el ajuste del material fue mayor a lo consumido.
  Ejemplo visto: MDF 15MM, nov-2026: neto −$4.253.732 sobre ~$2,84 M consumidos = −149,55%.
  **Pendiente de validar en Odoo** (Valoración, MDF 15MM, noviembre, consumos de OF) que esa base esté completa.
- Los hovers de ambas tarjetas explican el cálculo.

## Rollback

- Todo lo de este documento: `git revert f8aba7c 8a36bd9 ec4ce19` (en ese orden, o los que se necesiten).
- Solo la base del filtro (volver a dividir por MP total): `git revert f8aba7c`.
- Solo las tarjetas Total/Filtro: `git revert 8a36bd9` (junto con f8aba7c, que depende de él).
- Solo el trimestre por categoría: `git revert ec4ce19`.

## 4. Vistas «Materia prima e intermedios» y «Producto terminado» (2026-12-15)

Diseño: `docs/Ajustes de inventario Almacén y Logística.html` (dos tableros, sin versionar). En la app se llaman por **qué se mide**, con el responsable
debajo, porque «Logística» en la app es envíos/despachos y acá son los ajustes de producto terminado:

| Selector | Alcance | Responsable | Objetivo |
|---|---|---|---|
| Materia prima e intermedios (diseño: Almacén) | Categorías Materia Prima, PI e Indumentaria (sin Scrap) | Jefe de Almacén | % s/ materia prima consumida; fila «Materia Prima» de la hoja del año del tablero de gestión |
| Producto terminado (diseño: Logística) | Las 10 categorías de `CATEGORIAS_PRODUCTO_FINAL_AJUSTES` | Jefe de Logística | $ de diferencia neta por mes; fila «Producto Terminado» de la hoja del año (2026: $ 600.000), se suman los meses del período |

- Tercera opción «Detalle completo»: la pantalla anterior, intacta (filtros, tarjetas Total/Filtro, trimestre por categoría).
- Cada vista: tarjetas (objetivo con cumplimiento, diferencia neta, diferencia absoluta con sobrante/faltante), evolutivo vs objetivo, detalle mensual
  (click en un mes = top 10 productos), cantidades por UdM y torta/tabla por sub rubro (click filtra todo el tablero).
- Cumplimiento = objetivo ÷ diferencia real, tope 100%: verde 100%, amarillo 90–99%, rojo < 90%.
- Diferencia absoluta = sobrante + |faltante| con cada producto compensado dentro del mes (neto por producto y mes; el signo del neto lo manda a sobrante o faltante).
- Servidor: `AjustesInventarioResult.vistas` (`armarVista`): filas por sub rubro × mes × UdM y productos (hasta 300 por mes), sin filtro de la pantalla.
- Archivos: `src/components/gerencia/AjustesVistas.tsx` (nuevo), `AjustesInventarioApp.tsx` (selector), `src/lib/odoo/ajustes-inventario.ts`.
- Objetivos: bloque «OBJETIVOS INVENTARIO» de la hoja del año del tablero de gestión de Odoo, con filas «Total», «Materia Prima» (%) y «Producto Terminado» ($). Antes solo se leía «Total». `AjustesBase.objetivoMateriaPrima` y `objetivoProductoTerminado`.
- Conciliación (nov-2026, Odoo real): neto sin filtro −$ 42.983.211 = las dos vistas (−$ 43.828.241) + Scrap (+$ 845.030). «Colchones» sin subcategoría ($ 224.265 en el año) no entra en ninguna vista, igual que el diseño; sí está en Detalle completo.
- **Pendiente:** el catálogo del Tablero central (LOG-01) sigue con objetivo 0,5 % s/ facturación; la hoja usa $ de diferencia neta. Confirmar cuál manda.
- **Sin probar en navegador al subir** (el chequeo de tipos pasa en todo el proyecto).
- Rollback: `git revert` del commit de esta sección. La pantalla anterior sigue como «Detalle completo», no se borró nada.
