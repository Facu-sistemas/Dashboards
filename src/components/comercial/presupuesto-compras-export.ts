import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';

/** Lo que se exporta: los dos cuadros tal como se ven (filtros, búsqueda y serie elegida en «Ver por mes»). */
export interface ExportPresupuesto {
  titulo: string;
  serie: string;
  enPesos: boolean;
  filtros: string;
  escenario: boolean;
  meses: string[];
  /** Cuadro «Política y stock»: identificación, política, stock, motivo del inmovilizado y falta para la seguridad. */
  encabezado: string[];
  filas: { datos: (string | number)[] }[];
  /** Índices (dentro de encabezado) de columnas en $. */
  colsPesos: number[];
  /** Cuadro «Compras y OC por mes»: identificación corta + la serie mes a mes. */
  encabezadoSerie: string[];
  filasSerie: { datos: (string | number)[]; serie: number[] }[];
  plan: { concepto: string; valores: number[] }[];
}

const hoyAr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const generado = () => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
const nombre = (ext: string) => `presupuesto-compras-${hoyAr()}.${ext}`;
const AZUL = 'FF1E3A5F';
const NARANJA = 'FFC2620E';

/** Excel armado en el navegador (exceljs se carga recién al apretar el botón): una hoja por cuadro y otra con el plan usado. */
export async function descargarExcelPresupuesto(x: ExportPresupuesto) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  type Hoja = ReturnType<typeof wb.addWorksheet>;
  wb.creator = 'Frontera Living';
  wb.created = new Date();
  const subtitulo = (que: string) => `${x.escenario ? 'ESCENARIO con plan de producción editado · ' : ''}${que} · Filtros: ${x.filtros} · Generado: ${generado()}`;
  const cabecera = (ws: Hoja, titulo: string, sub: string, enc: string[], color: (col: number) => string) => {
    ws.addRow([titulo]).font = { bold: true, size: 14 };
    ws.addRow([sub]).font = { italic: true, color: { argb: 'FF64748B' } };
    ws.addRow([]);
    const h = ws.addRow(enc);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    h.height = 32;
    h.eachCell((c, col) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color(col) } }; });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: enc.length } };
    ws.getColumn(1).width = 42;
  };

  // Hoja 1: Política y stock
  const wp = wb.addWorksheet('Política y stock', { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
  cabecera(wp, `${x.titulo} · Política y stock`, subtitulo(`${x.filas.length} insumos`), x.encabezado, () => AZUL);
  for (const f of x.filas) wp.addRow(f.datos.map((v) => (v === '' ? null : v)));
  for (let c = 2; c <= x.encabezado.length; c++) {
    const idx = c - 1;
    const col = wp.getColumn(c);
    const titulo = x.encabezado[idx] ?? '';
    col.width = titulo === 'Proveedor' || titulo === 'Categoría' ? 24 : titulo.startsWith('Motivo') || titulo.startsWith('Estado') ? 30 : 12;
    if (x.colsPesos.includes(idx)) col.numFmt = '"$"#,##0';
  }

  // Hoja 2: la serie elegida
  const nId = x.encabezadoSerie.length;
  const ws = wb.addWorksheet(x.serie.replace(/[\\/?*[\]:]/g, '').slice(0, 31), { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
  cabecera(ws, `${x.titulo} · ${x.serie}`, subtitulo(`${x.filasSerie.length} insumos`), [...x.encabezadoSerie, ...x.meses, 'Total'], (col) => (col > nId ? NARANJA : AZUL));
  for (const f of x.filasSerie) ws.addRow([...f.datos, ...f.serie.map((v) => (Math.abs(v) < 0.005 ? null : v)), f.serie.reduce((a, v) => a + v, 0) || null]);
  const totales = x.meses.map((_, i) => x.filasSerie.reduce((a, f) => a + (f.serie[i] ?? 0), 0));
  // En unidades no se suma: mezcla metros, kilos y unidades.
  if (x.enPesos) ws.addRow(['Total', ...x.encabezadoSerie.slice(1).map(() => null), ...totales, totales.reduce((a, v) => a + v, 0)]).font = { bold: true };
  for (let c = 2; c <= nId + x.meses.length + 1; c++) {
    const col = ws.getColumn(c);
    if (c <= nId) col.width = /Proveedor|Local|Categoría/.test(x.encabezadoSerie[c - 1] ?? '') ? 24 : /Precio|Costo/.test(x.encabezadoSerie[c - 1] ?? '') ? 16 : 10;
    else { col.width = 13; col.numFmt = x.enPesos ? '"$"#,##0' : '#,##0.##'; }
  }

  // Hoja 3: plan usado
  const wpl = wb.addWorksheet('Plan de producción');
  wpl.addRow([x.escenario ? 'Plan de producción EDITADO (escenario, no es el de Odoo)' : 'Plan de producción (Equipo de gestión en Odoo)']).font = { bold: true };
  wpl.addRow(['Concepto', ...x.meses, 'Total']).font = { bold: true };
  for (const p of x.plan) wpl.addRow([p.concepto, ...p.valores, p.valores.reduce((a, v) => a + v, 0)]);
  wpl.getColumn(1).width = 40;
  for (let c = 2; c <= x.meses.length + 2; c++) { wpl.getColumn(c).width = 11; wpl.getColumn(c).numFmt = '#,##0'; }

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre('xlsx');
  a.click();
  URL.revokeObjectURL(url);
}

/** PDF A3 apaisado del cuadro «Compras y OC por mes» (la política completa va en el Excel). */
export async function descargarPdfPresupuesto(x: ExportPresupuesto) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ unit: 'pt', format: 'a3', orientation: 'landscape' });
  const MARGEN = 30;
  const logoW = 80;
  doc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', MARGEN, MARGEN, logoW, logoW / (389 / 116));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`${x.titulo} · ${x.serie}`, MARGEN + logoW + 16, MARGEN + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`${x.escenario ? 'ESCENARIO con plan de producción editado (no es el de Odoo) · ' : ''}Filtros: ${x.filtros} · ${x.filasSerie.length} insumos · Generado: ${generado()}`, MARGEN + logoW + 16, MARGEN + 28);

  const fmt = (v: number) => (Math.abs(v) < 0.005 ? '' : x.enPesos ? `$${Math.round(v).toLocaleString('es-AR')}` : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100).toLocaleString('es-AR'));
  const totales = x.meses.map((_, i) => x.filasSerie.reduce((a, f) => a + (f.serie[i] ?? 0), 0));
  const nId = x.encabezadoSerie.length;
  autoTable(doc, {
    startY: MARGEN + 44,
    margin: { left: MARGEN, right: MARGEN },
    head: [[...x.encabezadoSerie, ...x.meses, 'Total']],
    body: x.filasSerie.map((f) => [...f.datos.map((v) => String(v ?? '')), ...f.serie.map(fmt), fmt(f.serie.reduce((a, v) => a + v, 0))]),
    foot: x.enPesos ? [['Total', ...x.encabezadoSerie.slice(1).map(() => ''), ...totales.map(fmt), fmt(totales.reduce((a, v) => a + v, 0))]] : undefined,
    showFoot: 'lastPage',
    styles: { fontSize: 6.5, cellPadding: 2, textColor: [15, 23, 42], overflow: 'linebreak' },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], halign: 'center' },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: Object.fromEntries([[0, { cellWidth: 140 }], ...Array.from({ length: x.meses.length + 1 }, (_, k) => [nId + k, { halign: 'right' }])]),
    didParseCell: (d) => {
      if (d.section === 'head' && d.column.index >= nId) d.cell.styles.fillColor = [194, 98, 14];
    },
  });
  const paginas = doc.getNumberOfPages();
  const alto = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Compras › Presupuesto de compras · página ${p} de ${paginas}`, MARGEN, alto - 14);
  }
  doc.save(nombre('pdf'));
}
