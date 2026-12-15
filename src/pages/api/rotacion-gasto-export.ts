import type { APIRoute } from 'astro';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { type Ambito, getGastoLineas, getOcPendientes, getRecepcionesSinFacturarDetalle, getStockDetalle } from '@/lib/odoo/rotacion-gasto-detalle';
import { getFinanzasMp, getTipoCambio } from '@/lib/odoo/finanzas-mp';
import { ApiValidationError, jsonResponse } from '@/lib/api-helpers';
import { OdooError } from '@/lib/odoo/types';
import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';
import { getBaseInsumos } from '@/lib/odoo/base-insumos';
import { getOcHistorico } from '@/lib/odoo/oc-historico';

export const prerender = false;

// reglas-agente-odoo.md #5: todo reporte exportado lleva el logo gris y la fecha/hora de generación, en todas las hojas.
const HEADER_ROWS = 3;
const HEADER_ROW = HEADER_ROWS + 2;
const LOGO_WIDTH_PX = 150;
const LOGO_HEIGHT_PX = LOGO_WIDTH_PX / (389 / 116);
const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
const NUM_FMT = '#,##0.00';

function generadoLabel(): string {
  const fmt = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Generado: ${fmt.format(new Date())}`;
}

function addReportHeader(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet) {
  for (let r = 1; r <= HEADER_ROWS; r++) sheet.getRow(r).height = LOGO_HEIGHT_PX / HEADER_ROWS + 6;
  const imageId = workbook.addImage({ base64: `data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, extension: 'png' });
  sheet.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: LOGO_WIDTH_PX, height: LOGO_HEIGHT_PX } });
  const cell = sheet.getCell(`D${HEADER_ROWS}`);
  cell.value = generadoLabel();
  cell.font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
}

function styleBand(row: ExcelJS.Row, colCount: number) {
  row.font = { bold: true };
  for (let c = 1; c <= colCount; c++) row.getCell(c).fill = HEADER_FILL;
}

/** Fila de totales con SUM de las columnas `cols` (1-based) sobre las filas `first`..`last`. */
function addTotalRow(sheet: ExcelJS.Worksheet, colCount: number, labelCol: number, cols: number[], first: number, last: number) {
  const row = sheet.addRow([]);
  row.getCell(labelCol).value = 'TOTAL';
  for (const c of cols) {
    const letter = sheet.getColumn(c).letter;
    row.getCell(c).value = { formula: `SUM(${letter}${first}:${letter}${last})` };
    row.getCell(c).numFmt = NUM_FMT;
  }
  styleBand(row, colCount);
}

async function gastoWorkbook(empresas?: number[], ambito: Ambito = 'mp'): Promise<ExcelJS.Workbook> {
  const lineas = await getGastoLineas(empresas, ambito);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(ambito === 'mp' ? 'Gasto real MP' : ambito === 'reventa' ? 'Gasto real Reventa' : 'Gasto real MP + Reventa');
  addReportHeader(wb, ws);
  const headers = ['Producto', 'ID producto', 'Nombre en pantalla', 'Ref. interna', 'Fecha contable', 'Cantidad', 'Importe ARS (con signo)', 'Proveedor', 'Comprobante', 'Categoría'];
  ws.getRow(HEADER_ROW).values = headers;
  styleBand(ws.getRow(HEADER_ROW), headers.length);
  ws.columns = [38, 12, 38, 14, 14, 14, 22, 34, 24, 34].map((width) => ({ width }));
  for (const l of lineas) ws.addRow([l.producto, l.productId, l.nombrePantalla, l.refInterna, l.fecha, l.cantidad, l.importe, l.proveedor, l.comprobante, l.categoria]);
  ws.getColumn(6).numFmt = NUM_FMT;
  ws.getColumn(7).numFmt = NUM_FMT;
  if (lineas.length > 0) addTotalRow(ws, headers.length, 1, [7], HEADER_ROW + 1, HEADER_ROW + lineas.length);
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
  return wb;
}

async function ocPendientesWorkbook(empresas?: number[], ambito: Ambito = 'mp'): Promise<ExcelJS.Workbook> {
  const lineas = await getOcPendientes(empresas, ambito);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('OC pendientes');
  addReportHeader(wb, ws);
  const headers = ['ID producto', 'Nombre en pantalla', 'Categoría', 'Orden', 'Proveedor', 'Fecha orden', 'Fecha prevista entrega', 'Cantidad pedida (u producto)', 'Cantidad recibida (u producto)', 'Cantidad pendiente (u producto)', 'Precio unitario', 'Moneda',
    // Columnas nuevas, al final para no mover las que el libro ya lee.
    'Condición de pago OC', 'Pagado s/ facturas de la OC', 'Pagos del proveedor sin imputar (misma moneda)', 'Última recepción', 'Recepción pendiente programada', 'Remito abierto',
    'Unidad de compra', 'Unidad del producto', 'Factor de conversión (1 u compra = X u producto)', 'Precio unitario (por u producto)'];
  ws.getRow(HEADER_ROW).values = headers;
  styleBand(ws.getRow(HEADER_ROW), headers.length);
  ws.columns = [12, 38, 30, 14, 34, 14, 20, 20, 20, 20, 16, 10, 28, 20, 24, 16, 20, 18, 16, 16, 24, 20].map((width) => ({ width }));
  for (const l of lineas) {
    ws.addRow([l.productId, l.nombrePantalla, l.categoria, l.orden, l.proveedor, l.fechaOrden, l.fechaPrevista, l.pedida, l.recibida, l.pendiente, l.precioUnitario, l.moneda,
      l.condicionPago, l.pagadoFacturas, l.pagosSinImputar || '', l.ultimaRecepcion, l.recepcionProgramada, l.remitoAbierto,
      l.unidadCompra, l.unidadProducto, l.factorUnidad, l.precioUnitarioProducto]);
  }
  for (const c of [8, 9, 10, 11, 14, 15, 21, 22]) ws.getColumn(c).numFmt = NUM_FMT;
  if (lineas.length > 0) addTotalRow(ws, headers.length, 1, [8, 9, 10], HEADER_ROW + 1, HEADER_ROW + lineas.length);
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
  return wb;
}

async function stockWorkbook(empresas?: number[], ambito: Ambito = 'mp'): Promise<ExcelJS.Workbook> {
  const { cortes, productos } = await getStockDetalle(empresas, ambito);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Stock fin de mes');
  addReportHeader(wb, ws);
  const fixed = ['Código', 'ID producto', 'Producto', 'Nombre en pantalla', 'Categoría', 'Unidad'];
  const headers = [...fixed, ...cortes.flatMap((c) => [`${c} - Cant.`, `${c} - Valor ($)`])];
  ws.getRow(HEADER_ROW).values = headers;
  styleBand(ws.getRow(HEADER_ROW), headers.length);
  ws.columns = [12, 12, 38, 38, 24, 10, ...cortes.flatMap(() => [14, 18])].map((width) => ({ width }));

  const porCategoria = new Map<string, number[]>();
  for (const p of productos) {
    ws.addRow([p.codigo, p.productId, p.producto, p.nombrePantalla, p.categoria, p.unidad, ...p.cortes.flatMap((c) => [c.cantidad, c.valor])]);
    const acc = porCategoria.get(p.categoria) ?? new Array<number>(cortes.length * 2).fill(0);
    p.cortes.forEach((c, i) => {
      acc[2 * i]! += c.cantidad;
      acc[2 * i + 1]! += c.valor;
    });
    porCategoria.set(p.categoria, acc);
  }
  const numCols = Array.from({ length: cortes.length * 2 }, (_, i) => fixed.length + 1 + i);
  for (const c of numCols) ws.getColumn(c).numFmt = NUM_FMT;
  if (productos.length > 0) addTotalRow(ws, headers.length, 1, numCols, HEADER_ROW + 1, HEADER_ROW + productos.length);
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW, xSplit: 4 }];

  const wt = wb.addWorksheet('Totales por categoría');
  addReportHeader(wb, wt);
  const headersCat = ['Categoría', ...cortes.flatMap((c) => [`${c} - Cant.`, `${c} - Valor`])];
  wt.getRow(HEADER_ROW).values = headersCat;
  styleBand(wt.getRow(HEADER_ROW), headersCat.length);
  wt.getColumn(1).width = 32;
  const cats = [...porCategoria.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  for (const [cat, vals] of cats) wt.addRow([cat, ...vals]);
  const catNumCols = Array.from({ length: cortes.length * 2 }, (_, i) => i + 2);
  for (const c of catNumCols) {
    wt.getColumn(c).width = 16;
    wt.getColumn(c).numFmt = NUM_FMT;
  }
  if (cats.length > 0) addTotalRow(wt, headersCat.length, 1, catNumCols, HEADER_ROW + 1, HEADER_ROW + cats.length);
  return wb;
}

/** Hoja genérica: encabezado de reporte, fila de títulos, filas de datos y columnas numéricas con formato. */
function addTableSheet(wb: ExcelJS.Workbook, name: string, headers: string[], widths: number[], rows: (string | number | null)[][], numCols: number[] = []) {
  const ws = wb.addWorksheet(name);
  addReportHeader(wb, ws);
  ws.getRow(HEADER_ROW).values = headers;
  styleBand(ws.getRow(HEADER_ROW), headers.length);
  ws.columns = widths.map((width) => ({ width }));
  for (const r of rows) ws.addRow(r);
  for (const c of numCols) ws.getColumn(c).numFmt = NUM_FMT;
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
}

async function sinFacturarWorkbook(empresas?: number[], ambito: Ambito = 'mp'): Promise<ExcelJS.Workbook> {
  const lineas = await getRecepcionesSinFacturarDetalle(empresas, ambito);
  const wb = new ExcelJS.Workbook();
  addTableSheet(
    wb,
    'Recepciones sin facturar',
    ['Orden', 'Proveedor', 'ID producto', 'Nombre en pantalla', 'Fecha orden', 'Cantidad recibida', 'Cantidad facturada', 'Diferencia', 'Última recepción', 'Precio unitario', 'Moneda', 'Unidad de compra', 'Importe pendiente', 'Condición de pago', 'Cantidad pedida', 'Revisar unidad'],
    [14, 34, 12, 38, 14, 18, 18, 14, 16, 16, 10, 16, 18, 28, 16, 14],
    lineas.map((l) => [l.orden, l.proveedor, l.productId, l.nombrePantalla, l.fechaOrden, l.recibida, l.facturada, l.diferencia, l.ultimaRecepcion, l.precioUnitario, l.moneda, l.unidadCompra, l.importePendiente, l.condicionPago, l.pedida, l.revisarUnidad ? 'Sí' : 'No']),
    [6, 7, 8, 10, 13, 15]
  );
  return wb;
}

async function desembolsosWorkbook(): Promise<ExcelJS.Workbook> {
  const [fin, tc] = await Promise.all([getFinanzasMp(), getTipoCambio('USD')]);
  const wb = new ExcelJS.Workbook();
  addTableSheet(wb, 'Condiciones de pago', ['Proveedor', 'Condición de pago', 'Detalle'], [38, 34, 40],
    Object.entries(fin.condPago).map(([proveedor, c]) => [proveedor, c.cond, c.resumen]));
  addTableSheet(wb, 'Facturas abiertas', ['Proveedor', 'Número', 'Moneda', 'Total sin IVA', 'Total con IVA', 'Saldo pendiente', 'Vencimiento'], [34, 24, 10, 18, 18, 18, 14],
    fin.facturas.map((f) => [f.proveedor, f.numero, f.moneda, f.neto, f.total, f.saldo, f.vencimiento ?? '']), [4, 5, 6]);
  addTableSheet(wb, 'Pagos', ['Proveedor', 'Fecha', 'Moneda', 'Importe original', 'Importe ARS', 'Facturas que cancela'], [34, 14, 10, 18, 18, 50],
    fin.pagos.map((p) => [p.proveedor ?? '', p.fecha, p.moneda, p.importeOriginal, p.importeArs, p.facturas]), [4, 5]);
  addTableSheet(wb, 'Impuestos por factura', ['Proveedor', 'Número', 'Moneda', 'Neto', 'IVA', 'Percepciones', 'Total'], [34, 24, 10, 18, 18, 18, 18],
    fin.impuestos.map((i) => [i.proveedor, i.numero, i.moneda, i.neto, i.iva, i.percepciones, i.total]), [4, 5, 6, 7]);
  addTableSheet(wb, 'Gastos de importación', ['Fecha', 'Concepto', 'Importe ARS', 'Referencia de importación', 'Comprobante', 'Proveedor'], [14, 44, 18, 28, 26, 34],
    fin.gastos.map((g) => [g.fecha, g.tipo, g.importeArs, g.referenciaImportacion ?? '', g.comprobante ?? '', g.proveedor ?? '']), [3]);
  addTableSheet(wb, 'Tipo de cambio', ['Moneda', 'Fecha de cotización', 'Pesos por unidad', 'Fecha de exportación'], [10, 20, 18, 20],
    [['USD', tc?.fecha ?? '', tc?.pesos ?? null, new Date().toISOString().slice(0, 10)]], [3]);
  return wb;
}

/**
 * IN_Base: mismo formato que el export manual de Odoo, que el libro lee por posición y nombre de columna.
 * Hoja "Sheet1", encabezado en la fila 1 (sin logo ni fecha) y una fila extra por cada proveedor adicional, con todo vacío salvo Proveedores y País.
 */
async function baseInsumosWorkbook(ambito: Ambito = 'mp'): Promise<ExcelJS.Workbook> {
  const { insumos } = await getBaseInsumos(ambito);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  const headers = ['Nombre en pantalla', 'Cantidad disponible para uso', 'Entrante', 'Saliente', 'Cantidad pronosticada', 'Categoría del producto', 'Proveedores', 'Costo', 'Activo', 'Referencia interna', 'País proveedor'];
  ws.addRow(headers).font = { bold: true };
  ws.columns = [44, 18, 12, 12, 18, 36, 36, 12, 8, 18, 22].map((width) => ({ width }));
  for (const i of insumos) {
    const [primero, ...resto] = i.proveedores;
    ws.addRow([i.nombre, i.disponible, i.entrante, i.saliente, i.pronosticada, i.categoria, primero?.nombre ?? '', i.costo, i.activo ? 'Sí' : 'No', i.referencia, primero?.pais ?? '']);
    for (const p of resto) ws.addRow(['', '', '', '', '', '', p.nombre, '', '', '', p.pais]);
  }
  for (const c of [2, 3, 4, 5, 8]) ws.getColumn(c).numFmt = NUM_FMT;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return wb;
}

async function ocHistoricoWorkbook(empresas?: number[]): Promise<ExcelJS.Workbook> {
  const { ordenes, lineas, notasCredito } = await getOcHistorico(empresas);
  const wb = new ExcelJS.Workbook();
  addTableSheet(wb, 'OC histórico', ['Compañía', 'Orden', 'Proveedor', 'Fecha de orden', 'Condición de pago', 'Detalle de la condición', 'Total sin impuestos', 'Impuestos', 'Moneda', 'Origen'], [26, 14, 36, 14, 28, 30, 18, 14, 10, 20],
    ordenes.map((o) => [o.compania, o.orden, o.proveedor, o.fecha, o.condicionPago, o.detalleCondicion, o.totalSinImpuestos, o.impuestos, o.moneda, o.origen]), [7, 8]);
  addTableSheet(wb, 'Líneas de OC', ['Compañía', 'Orden', 'Proveedor', 'Fecha de orden', 'Producto', 'Impuestos de la línea', 'Cantidad', 'Precio unitario', 'Subtotal sin impuestos', 'Impuestos', 'Moneda', 'Origen'], [26, 14, 36, 14, 44, 28, 12, 14, 18, 14, 10, 20],
    lineas.map((l) => [l.compania, l.orden, l.proveedor, l.fecha, l.producto, l.impuestosLinea, l.cantidad, l.precioUnitario, l.subtotal, l.impuestos, l.moneda, l.origen]), [7, 8, 9, 10]);
  addTableSheet(wb, 'Notas de crédito', ['Compañía', 'Nota de crédito', 'Proveedor', 'Fecha', 'Condición de pago', 'Detalle de la condición', 'Total sin impuestos', 'Impuestos', 'Moneda', 'Origen'], [26, 22, 36, 14, 28, 30, 18, 14, 10, 20],
    notasCredito.map((o) => [o.compania, o.orden, o.proveedor, o.fecha, o.condicionPago, o.detalleCondicion, o.totalSinImpuestos, o.impuestos, o.moneda, o.origen]), [7, 8]);
  return wb;
}

const querySchema = z.object({
  tipo: z.enum(['gasto', 'stock', 'oc', 'sin-facturar', 'desembolsos', 'base-insumos', 'oc-historico']),
  empresas: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined)),
  // Materia Prima (default), Reventa o todo (MP + Reventa); solo aplica a las descargas por producto.
  ambito: z.enum(['mp', 'reventa', 'todo']).optional().default('mp'),
});

// GET /api/rotacion-gasto-export?tipo=gasto|stock|oc|sin-facturar|desembolsos|base-insumos&empresas=1,2 — Excel de detalle por producto, con ID y nombre en pantalla.
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.usuario?.areasPermitidas.includes('compras')) {
    return jsonResponse({ ok: false, error: 'No autorizado' }, { status: 403 });
  }
  try {
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) throw new ApiValidationError(parsed.error.issues.map((i) => i.message).join('; '));
    const { tipo, empresas, ambito } = parsed.data;
    const wb =
      tipo === 'gasto' ? await gastoWorkbook(empresas, ambito)
      : tipo === 'oc' ? await ocPendientesWorkbook(empresas, ambito)
      : tipo === 'sin-facturar' ? await sinFacturarWorkbook(empresas, ambito)
      : tipo === 'desembolsos' ? await desembolsosWorkbook()
      : tipo === 'base-insumos' ? await baseInsumosWorkbook(ambito)
      : tipo === 'oc-historico' ? await ocHistoricoWorkbook(empresas)
      : await stockWorkbook(empresas, ambito);
    const buffer = await wb.xlsx.writeBuffer();
    const sufijo = ambito === 'reventa' ? '_reventa' : ambito === 'todo' ? '_mp_reventa' : '';
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${{ gasto: 'gasto_real_mp', stock: 'stock_fin_de_mes', oc: 'oc_pendientes_mp', 'sin-facturar': 'recepciones_sin_facturar_mp', desembolsos: 'desembolsos_mp', 'base-insumos': 'IN_Base', 'oc-historico': 'oc_historico_12m' }[tipo]}${sufijo}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    if (err instanceof ApiValidationError) return jsonResponse({ ok: false, error: err.message }, { status: 400 });
    if (err instanceof OdooError) return jsonResponse({ ok: false, error: 'Upstream Odoo request failed' }, { status: 502 });
    console.error('[api] rotacion-gasto-export error', err);
    return jsonResponse({ ok: false, error: 'No se pudo generar el Excel' }, { status: 500 });
  }
};
