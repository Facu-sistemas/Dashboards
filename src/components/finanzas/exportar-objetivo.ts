import type ExcelJS from 'exceljs';

/**
 * Descarga (Excel / PDF) de un objetivo de Finanzas: el resumen y las tablas que muestra la pantalla, armados en el navegador
 * con los mismos datos. Los números van sin redondear en el Excel; en el PDF, con el formato de la pantalla. Lleva logo y fecha.
 */

export type FormatoColumna = 'texto' | 'pesos' | 'pct' | 'dias' | 'num' | 'dec';

export interface ColumnaExport {
  titulo: string;
  formato?: FormatoColumna;
}

export interface TablaExport {
  nombre: string;
  columnas: ColumnaExport[];
  /** Un valor por columna. null = sin dato. Los porcentajes van ya en % (3,52 = 3,52%). */
  filas: (string | number | null)[][];
}

/** Gráfico del objetivo copiado de la pantalla (PNG en data URL). Lo arma el botón de descarga, no cada objetivo. */
export interface GraficoExport {
  titulo: string;
  nota?: string;
  png: string;
  ancho: number;
  alto: number;
}

export interface DocumentoExport {
  /** Nombre del archivo, sin extensión ni fecha. */
  archivo: string;
  titulo: string;
  subtitulo?: string;
  /** Pares etiqueta / valor del resumen (lo que muestra la caja de arriba del objetivo). */
  resumen: [string, string][];
  tablas: TablaExport[];
  graficos?: GraficoExport[];
}

const LOGO_ASPECT = 389 / 116;
const fechaHora = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const generado = () => `Generado: ${fechaHora.format(new Date())}`;
const hoyIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

const dec = (d: number) => new Intl.NumberFormat('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = dec(0);
const f1 = dec(1);
const f2 = dec(2);

/** Texto de una celda tal como se ve en pantalla (para el PDF). */
function texto(v: string | number | null, formato: FormatoColumna = 'texto'): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return v;
  switch (formato) {
    case 'pesos':
      return `$${f0.format(v)}`;
    case 'pct':
      return `${f2.format(v)}%`;
    case 'dias':
      return `${f1.format(v)} d`;
    case 'num':
      return f0.format(v);
    case 'dec':
      return f2.format(v);
    default:
      return String(v);
  }
}

const FORMATO_EXCEL: Record<FormatoColumna, string | undefined> = {
  texto: undefined,
  pesos: '"$"#,##0',
  pct: '0.00"%"',
  dias: '0.0" d"',
  num: '#,##0',
  dec: '0.00',
};

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

const nombreArchivo = (doc: DocumentoExport, ext: string) => `${doc.archivo}-${hoyIso()}.${ext}`;
const nombreHoja = (n: string) => n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

export async function exportarObjetivo(formato: 'xlsx' | 'pdf', doc: DocumentoExport) {
  if (formato === 'xlsx') await excel(doc);
  else await pdf(doc);
}

async function excel(doc: DocumentoExport) {
  const ExcelJS = (await import('exceljs')).default;
  const { LOGO_GRIS_PNG_BASE64 } = await import('@/lib/logos');
  const wb = new ExcelJS.Workbook();
  const banda = (row: ExcelJS.Row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    });
  };
  const encabezado = (ws: ExcelJS.Worksheet, titulo: string) => {
    const id = wb.addImage({ base64: `data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, extension: 'png' });
    for (let r = 1; r <= 3; r++) ws.getRow(r).height = 18;
    ws.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: 54 * LOGO_ASPECT, height: 54 } });
    ws.getCell('A4').value = titulo;
    ws.getCell('A4').font = { bold: true, size: 14 };
    ws.getCell('A5').value = [doc.subtitulo, generado()].filter(Boolean).join(' · ');
    ws.getCell('A5').font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
    return 7;
  };

  const resumen = wb.addWorksheet('Resumen');
  encabezado(resumen, doc.titulo);
  for (const [etiqueta, valor] of doc.resumen) {
    const r = resumen.addRow([etiqueta, valor]);
    r.getCell(1).font = { bold: true };
  }
  resumen.getColumn(1).width = 38;
  resumen.getColumn(2).width = 70;
  // Los gráficos van debajo del resumen, uno atrás del otro (cada fila mide unos 20 px).
  let fila = resumen.rowCount + 2;
  for (const g of doc.graficos ?? []) {
    resumen.getCell(fila, 1).value = g.titulo;
    resumen.getCell(fila, 1).font = { bold: true };
    const ancho = Math.min(g.ancho, 760);
    const alto = (g.alto * ancho) / g.ancho;
    const id = wb.addImage({ base64: g.png, extension: 'png' });
    resumen.addImage(id, { tl: { col: 0, row: fila }, ext: { width: ancho, height: alto } });
    fila += Math.ceil(alto / 20) + 3;
  }

  const usados = new Set(['resumen']);
  for (const t of doc.tablas) {
    let nombre = nombreHoja(t.nombre);
    for (let i = 2; usados.has(nombre.toLowerCase()); i++) nombre = `${nombreHoja(t.nombre).slice(0, 28)} ${i}`;
    usados.add(nombre.toLowerCase());
    const ws = wb.addWorksheet(nombre);
    encabezado(ws, `${doc.titulo} · ${t.nombre}`);
    banda(ws.addRow(t.columnas.map((c) => c.titulo)));
    for (const fila of t.filas) ws.addRow(fila.map((v) => (v === undefined ? null : v)));
    t.columnas.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      const fmt = FORMATO_EXCEL[c.formato ?? 'texto'];
      if (fmt) col.numFmt = fmt;
      const largo = Math.max(c.titulo.length, ...t.filas.map((f) => texto(f[i] ?? null, c.formato).length));
      col.width = Math.min(60, Math.max(12, largo + 2));
    });
    // El encabezado (logo y título) comparte las columnas: los formatos no deben tocar las primeras filas.
    for (let r = 1; r <= 6; r++) ws.getRow(r).eachCell((c) => (c.numFmt = 'General'));
  }

  const buf = await wb.xlsx.writeBuffer();
  descargar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nombreArchivo(doc, 'xlsx'));
}

async function pdf(doc: DocumentoExport) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const { LOGO_GRIS_PNG_BASE64 } = await import('@/lib/logos');
  const MARGEN = 40;
  const pdfDoc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const finY = () => (pdfDoc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const logoAlto = 90 / LOGO_ASPECT;

  pdfDoc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', MARGEN, MARGEN, 90, logoAlto);
  pdfDoc.setFont('helvetica', 'bold');
  pdfDoc.setFontSize(16);
  pdfDoc.setTextColor(15, 23, 42);
  pdfDoc.text(doc.titulo, MARGEN, MARGEN + logoAlto + 24);
  pdfDoc.setFont('helvetica', 'normal');
  pdfDoc.setFontSize(9);
  pdfDoc.setTextColor(100, 116, 139);
  pdfDoc.text([doc.subtitulo, generado()].filter(Boolean).join(' · '), MARGEN, MARGEN + logoAlto + 40);

  const estilo = { margin: { left: MARGEN, right: MARGEN }, headStyles: { fillColor: [30, 41, 59] as [number, number, number] }, styles: { fontSize: 8.5 } };
  let y = MARGEN + logoAlto + 56;
  if (doc.resumen.length) {
    autoTable(pdfDoc, { ...estilo, startY: y, body: doc.resumen, theme: 'plain', columnStyles: { 0: { fontStyle: 'bold', cellWidth: 190 } } });
    y = finY() + 18;
  }
  const anchoUtil = pdfDoc.internal.pageSize.getWidth() - MARGEN * 2;
  const altoPagina = pdfDoc.internal.pageSize.getHeight();
  for (const g of doc.graficos ?? []) {
    // El gráfico se achica si no entra en lo que queda de la hoja (con un mínimo razonable); si no, pasa a la hoja siguiente.
    const maxAlto = altoPagina - MARGEN - 60;
    const escala = Math.min(anchoUtil / g.ancho, maxAlto / g.alto, 1.4);
    const w = g.ancho * escala;
    const h = g.alto * escala;
    if (y + h + 24 > altoPagina - MARGEN) {
      pdfDoc.addPage();
      y = MARGEN;
    }
    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(11);
    pdfDoc.setTextColor(15, 23, 42);
    pdfDoc.text(g.titulo, MARGEN, y);
    pdfDoc.addImage(g.png, 'PNG', MARGEN, y + 8, w, h);
    y += h + 30;
  }
  for (const t of doc.tablas) {
    if (y > pdfDoc.internal.pageSize.getHeight() - 90) {
      pdfDoc.addPage();
      y = MARGEN;
    }
    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(11);
    pdfDoc.setTextColor(15, 23, 42);
    pdfDoc.text(t.nombre, MARGEN, y);
    autoTable(pdfDoc, {
      ...estilo,
      startY: y + 6,
      head: [t.columnas.map((c) => c.titulo)],
      body: t.filas.map((f) => f.map((v, i) => texto(v ?? null, t.columnas[i]?.formato))),
      columnStyles: Object.fromEntries(t.columnas.map((c, i) => [i, { halign: (c.formato ?? 'texto') === 'texto' ? ('left' as const) : ('right' as const) }])),
    });
    y = finY() + 22;
  }
  const paginas = pdfDoc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    pdfDoc.setPage(i);
    pdfDoc.setFontSize(8);
    pdfDoc.setTextColor(100, 116, 139);
    pdfDoc.text(`Página ${i} de ${paginas}`, pdfDoc.internal.pageSize.getWidth() - MARGEN, pdfDoc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  descargar(pdfDoc.output('blob'), nombreArchivo(doc, 'pdf'));
}
