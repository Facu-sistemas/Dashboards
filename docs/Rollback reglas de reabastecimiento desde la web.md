# Rollback · reglas de reabastecimiento mandadas desde la web

Pestaña **Compras › Mín/máx a Odoo** (solo Marly y dev). Escribe en Odoo con `src/lib/odoo/reabastecimiento-write.ts`, autorizado el 23/12/2026.

## Qué toca en Odoo
- Modelo `stock.warehouse.orderpoint` (Inventario › Operaciones › Reabastecimiento), solo reglas que **ya existen**.
- Solo 3 campos: `product_min_qty` (mínimo), `product_max_qty` (máximo) y `qty_multiple` (múltiplo).
- No crea reglas, no borra nada, no cambia ubicación, ruta ni disparo (manual/automático).
- Escribe con el usuario de la API general (`ODOO_USER_EMAIL`): en Odoo figura como última modificación de ese usuario.

## Respaldo
Cada envío guarda en Supabase, tabla `plan_compras_odoo_log`, una fila por regla con:
`lote` (el clic), `orderpoint_id`, `product_id`, `nombre`, `antes` `{min, max, multiplo}`, `despues`, `usuario`, `created_at`.

## Cómo volver atrás

### 1. Desde la web (lo normal)
Compras › Mín/máx a Odoo › **Últimos envíos** › **Deshacer** en el envío. Vuelve cada regla a su valor `antes`.
Las reglas que alguien cambió en Odoo después del envío **no se tocan** (aparecen en el aviso), para no pisar ese cambio.

### 2. A mano en Odoo (si la web no anda)
1. En Supabase › SQL Editor:
   ```sql
   select nombre, orderpoint_id, antes, despues, usuario, created_at
   from plan_compras_odoo_log
   where deshecho_en is null
   order by created_at desc;
   ```
2. En Odoo › Inventario › Operaciones › Reabastecimiento, buscar cada producto y volver a cargar el mínimo, el máximo y el múltiplo de `antes`.

### 3. Apagar la escritura
- Sacar la pestaña: en `src/lib/areas.config.ts` borrar `{ slug: 'reabastecimiento-odoo', … }`.
- O cortar el permiso: en `src/pages/api/plan-compras-reabastecimiento.ts` hacer que `POST` devuelva 403.
- Lo que ya se escribió queda en Odoo hasta que se deshaga (pasos 1 o 2).

## Política y excepciones
Las tablas `plan_compras_parametros` y `plan_compras_excepciones` no tocan Odoo: solo cambian el cálculo de la web.
Para volver a la política de la planilla: `delete from plan_compras_parametros;`. Para sacar una excepción, se borra desde la web (o `delete from plan_compras_excepciones where product_id = …;`).
SQL de creación y de baja: `docs/plan-compras-politica.sql`.
