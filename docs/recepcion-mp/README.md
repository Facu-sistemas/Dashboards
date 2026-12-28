# Control de Recepción: conectar la web con la hoja de Google

La web (Almacén > Control de Recepción) escribe en la pestaña INGRESOS a través de un Apps Script propio, `puente.gs`. Es un proyecto aparte: el formulario original y su script no se modifican y pueden seguir usándose.

## Puesta en marcha

1. Entrar a https://script.google.com con la cuenta dueña de la hoja y crear un **Proyecto nuevo** (nombre sugerido: `puente_web_recepcion`).
2. Borrar lo que trae `Código.gs`, pegar todo `puente.gs` y guardar.
3. **Configuración del proyecto > Propiedades del script**, agregar:
   - `HOJA_ID`: lo que está entre `/d/` y `/edit` en el link de la hoja.
   - `CLAVE`: una clave larga al azar (32 caracteres o más).
4. **Implementar > Nueva implementación > Aplicación web**:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona** (la web no inicia sesión en Google; lo que protege la hoja es la clave).
   - Aceptar los permisos y copiar la URL que termina en `/exec`.
5. Cargar en el `.env` local y en Vercel (Settings > Environment Variables), y reiniciar / volver a desplegar:
   - `RECEPCION_SCRIPT_URL`: la URL `/exec`.
   - `RECEPCION_SCRIPT_CLAVE`: la misma `CLAVE` del paso 3.

Si se cambia `puente.gs`, hay que publicar con **Implementar > Gestionar implementaciones > Editar > Nueva versión**, así la URL no cambia.

## Cambiar de hoja

Alcanza con cambiar `HOJA_ID` en las propiedades del script. La hoja nueva necesita las pestañas INGRESOS, PROVEEDORES e INSUMOS con las mismas columnas. Si las columnas de INGRESOS no coinciden, no se guarda nada y la web muestra el error.

## Volver atrás

- Cortar la conexión: en el proyecto puente, **Implementar > Gestionar implementaciones > Archivar**.
- Sacar una fila cargada de más: borrarla a mano en INGRESOS (la web informa el número de fila al guardar).
