/**
 * Puente entre la web (Almacén > Control de Recepción) y la hoja CONTROL DE RECEPCION.
 * Va en un proyecto de Apps Script NUEVO e independiente: no reemplaza ni modifica el del formulario original.
 *
 * Propiedades del script (Configuración del proyecto > Propiedades del script):
 *   HOJA_ID = ID de la hoja (lo que está entre /d/ y /edit en su link)
 *   CLAVE   = clave larga al azar, la misma que RECEPCION_SCRIPT_CLAVE en la web
 */
const COLUMNAS = 46; // A..AT

function doPost(e) {
  try {
    const props = PropertiesService.getScriptProperties();
    const clave = props.getProperty('CLAVE');
    const p = JSON.parse(e.postData.contents);
    if (!clave || p.clave !== clave) return responder_({ ok: false, error: 'La clave de la web no coincide con la del script.' });

    const libro = SpreadsheetApp.openById(props.getProperty('HOJA_ID'));
    if (p.accion === 'maestros') return responder_({ ok: true, data: maestros_(libro) });
    if (p.accion === 'guardar') return responder_({ ok: true, data: guardar_(libro, p) });
    return responder_({ ok: false, error: 'Acción desconocida.' });
  } catch (err) {
    return responder_({ ok: false, error: 'Error en la hoja: ' + err.message });
  }
}

function responder_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function leer_(libro, nombre, columna, ancho) {
  const h = libro.getSheetByName(nombre);
  if (!h) throw new Error('no existe la pestaña ' + nombre);
  return h.getLastRow() < 2 ? [] : h.getRange(2, columna, h.getLastRow() - 1, ancho).getValues();
}

function unicos_(filas) {
  return Array.from(new Set(filas.map(f => String(f[0] || '').trim()).filter(Boolean)));
}

function maestros_(libro) {
  return {
    proveedores: unicos_(leer_(libro, 'PROVEEDORES', 1, 1)),
    productos: leer_(libro, 'INSUMOS', 2, 4) // B = Insumo, E = Especificación
      .map(f => ({ nombre: String(f[0] || '').trim(), specUrl: String(f[3] || '').trim() }))
      .filter(x => x.nombre),
    responsables: unicos_(leer_(libro, 'INGRESOS', 3, 1)).sort(),
    hojaUrl: libro.getUrl()
  };
}

function guardar_(libro, p) {
  if (!p.id || !Array.isArray(p.fila) || p.fila.length !== COLUMNAS) throw new Error('la fila llegó incompleta');
  const candado = LockService.getScriptLock();
  candado.waitLock(20000);
  try {
    // Reintento del mismo envío: devuelve la fila ya escrita en vez de duplicarla.
    const cache = CacheService.getScriptCache();
    const previa = cache.get('id-' + p.id);
    if (previa) return { fila: Number(previa) };

    const h = libro.getSheetByName('INGRESOS');
    if (!h) throw new Error('no existe la pestaña INGRESOS');
    const titulos = h.getRange(1, 1, 1, COLUMNAS).getValues()[0].map(t => String(t).trim());
    const distinta = titulos.findIndex((t, i) => t !== p.encabezados[i]);
    if (distinta >= 0) throw new Error('cambiaron las columnas de INGRESOS (columna ' + (distinta + 1) + '). No se guardó nada.');

    // Un texto que empieza con = o + no tiene que convertirse en fórmula.
    const fila = p.fila.map(v => (typeof v === 'string' && /^[=+]/.test(v) ? "'" + v : v));
    const n = h.getLastRow() + 1;
    if (n > h.getMaxRows()) h.insertRowAfter(h.getMaxRows());
    h.getRange(n, 4).setNumberFormat('@'); // Remito como texto: conserva los ceros de adelante
    h.getRange(n, 1, 1, COLUMNAS).setValues([fila]);
    SpreadsheetApp.flush();
    cache.put('id-' + p.id, String(n), 21600);
    return { fila: n };
  } finally {
    candado.releaseLock();
  }
}
