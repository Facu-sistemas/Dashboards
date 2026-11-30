---
description: Carga el caso de esta conversación como ticket en la base "Tickets" de Notion
argument-hint: "[aclaraciones opcionales: persona, estado, título...]"
---

Cargá el caso de esta conversación en Notion.

Aclaraciones del usuario (pueden estar vacías; si están, tienen prioridad sobre lo que deduzcas): $ARGUMENTS

Destino: base "Tickets" (data source `collection://ee9d04c4-c3b1-4de6-8b61-65ce6adc19b2`, página https://app.notion.com/p/af9ba0b817c24f459e8eb2876a435e37).

1. Antes de crear, buscá en Tickets si ya existe un ticket del mismo tema
   (por título o palabras clave). Si existe, actualizalo agregando lo nuevo;
   no dupliques.

2. Propiedades:
   - Problema: título corto y concreto de qué se resolvió.
   - Categoría: Bug / Refactor / Feature / Investigación / Soporte / Otro.
   - Estado: Resuelto si quedó cerrado; Pendiente si quedan tareas abiertas
     de otra persona; Testing si está aplicado pero falta verificarlo en uso real.
   - Persona: quién pidió o reportó el caso, solo con opciones que ya existen
     en la base. Si fui yo o no queda claro, "Me".
   - Fecha: hoy, o el rango desde que arrancó el caso hasta hoy si llevó varios días.

3. Cuerpo, con el estilo de los tickets anteriores (por ejemplo, el 158
   "Rollback: cambios al Congelar fecha" y el 172 "Cambios de RRHH"):
   oraciones cortas, tablas cuando hay varios cambios, nombres técnicos en `código`.
   - Una línea de contexto: dónde (instancia de Odoo / repo / Supabase / Vercel)
     y qué modelo o archivo.
   - ## Qué pasaba: el síntoma y la causa encontrada, con datos concretos
     (cantidades, ejemplos, fechas).
   - ## Qué se cambió: cada cambio con IDs (regla, server action, cron, commit,
     tabla), el antes y el después, y quién o qué lo hizo.
   - ## Cómo volver atrás: pasos en Odoo o por API, y dónde quedó el respaldo si lo hubo.
   - ## Pendiente: qué falta y de quién. Si no falta nada, omitir la sección.

4. Reglas:
   - Nunca pegar API keys, contraseñas ni contenido del .env.
   - Si algo no se hizo o no se verificó, decirlo tal cual; no darlo por hecho.
   - Al terminar, pasame el link del ticket.
