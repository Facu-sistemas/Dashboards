# Reglas para el agente — Integración con Odoo

Este documento reúne lecciones aprendidas trabajando con la API de Odoo desde la web (Astro + islas React). El agente debe tenerlas en cuenta siempre que programe algo que lea o escriba datos de Odoo.

---

## 1. Idioma (`lang`) — SIEMPRE explícito en el contexto

**Regla:** toda llamada a Odoo vía `/jsonrpc` (o cualquier endpoint RPC) debe fijar `lang: 'es_AR'` en el contexto de la petición.

**Por qué:**
- Cuando entrás a Odoo por el navegador, la sesión usa tu idioma (`es_AR`) automáticamente.
- El endpoint RPC genérico **no hace esto solo** — si no le pasás el contexto, devuelve los campos traducibles en el idioma base de la base de datos (`en_US`), que puede estar desactualizado.
- Un mismo producto puede tener traducciones distintas y desincronizadas entre idiomas (ej: nombre en inglés desactualizado vs. nombre en español correcto y vigente). Esto genera bugs silenciosos: no tira error, simplemente muestra el dato viejo.

**Cómo aplicarlo:**
- Centralizar el `lang: 'es_AR'` en el cliente de Odoo (ej. `client.ts`), no repetirlo llamada por llamada — así no depende de que cada desarrollador se acuerde.
- Cualquier módulo nuevo que muestre nombres de producto, categoría, o cualquier campo traducible, hereda automáticamente este fix si pasa por el cliente centralizado.

**Antes de dar por resuelto un bug de "dato viejo/incorrecto" que venga de Odoo:** verificar primero si el contexto de la llamada tiene el `lang` seteado. Es la primera sospecha, no la última.

---

## 2. Verificar contra Odoo real antes de pushear

No alcanza con que el código "tenga sentido" — antes de subir un fix que toca datos de Odoo, correr la consulta real (shell o llamada directa) y confirmar que el valor que trae coincide con lo que se ve en la interfaz de Odoo. Documentar esa verificación en el commit/resumen.

---

## 3. Pensar en el alcance real del bug, no solo en el caso puntual

Si un bug aparece en un módulo puntual (ej. reporte de Bandas) pero la causa es estructural (ej. falta de contexto de idioma en el cliente), el fix se aplica a nivel del cliente/capa compartida, no parcheando el módulo puntual. Cualquier otro lugar que use el mismo cliente para traer datos traducibles de Odoo podía tener el mismo problema de forma silenciosa.

---

## 4. Nunca exponer la API key del lado del cliente

Las llamadas a Odoo deben hacerse siempre desde el backend/servidor (o una función serverless), nunca directo desde JS que corre en el navegador del usuario. Exponer la key en el cliente la deja visible para cualquiera que abra las herramientas de desarrollador.

---

## 5. Reglas para salidas de reportes, sea el formato que sea

Necesito que todo documento que se importa de la web lleve el logo de la empresa en algun lado y ponga fecha y hora como informacion tambien. El logo se encuentra a disposicion en Public/. Se usa siempre el logo gris a menos que se haga un excepcion, en todas las hojas fecha y hora del momento en que se imprimio o genero.

---

## 6. Cuenta de la pagina para testear graficamente o corroborar datos

Dentro de .env vas a encontrar 2 variables llamadas user_page y pass_page, citando esas 2
variables vas poder iniciar sesion y hacer, consultar, lo que necesites.

---

## 7. Escritura de codigo

Me gusta usar rutas absolutas con el alias "@" en vez de la tipica "../../"

---

## 8. Servidor local y como se programa

Necesito que siempre levantes los cambios unicamente en localhost:4321 para ver los cambios que se van haciendo, hacer el commit y quedar a la espera de la confirmacion del push a la rama especificada. 