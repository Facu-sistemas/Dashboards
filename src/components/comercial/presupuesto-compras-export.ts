import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';

/** Lo que se exporta: la tabla tal como se ve (filtros y serie elegidos en «Ver por mes»). */
export interface ExportPresupuesto {
  titulo: string;
  serie: string;
  enPesos: boolean;
  filtros: string;
  escenario: boolean;
  meses: string[];
  /** Columnas de identificación y política (las mismas del CSV). */
  encabezado: string[];
  filas: { datos: (string | number)[]; serie: number[]; final: (string | number)[] }[];
  /** Columnas que van después del Total (motivo del inmovilizado, falta para la seguridad). */
  encabezadoFinal: string[];
  /** Índices (dentro de encabezado) de columnas en $. */
  colsPesos: number[];
  plan: { concepto: string; valores: number[] }[];
}

const hoyAr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const generado = () => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
const nombre = (ext: string) => `presupuesto-compras-${hoyAr()}.${ext}`;

/** Excel armado en el navegador (exceljs se carga recién al apretar el botón): hoja con la tabla y hoja con el plan usado. */
export async function descargarExcelPresupuesto(x: ExportPresupuesto) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Frontera Living';
  wb.created = new Date();

  const ws = wb.addWorksheet('Presupuesto', { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
  ws.addRow([x.titulo]).font = { bold: true, size: 14 };
  ws.addRow([`${x.escenario ? 'ESCENARIO con plan de producción editado · ' : ''}Ver por mes: ${x.serie} · Filtros: ${x.filtros} · Generado: ${generado()}`]).font = { italic: true, color: { argb: 'FF64748B' } };
  ws.addRow([]);
  const enc = [...x.encabezado, ...x.meses, 'Total', ...x.encabezadoFinal];
  const h = ws.addRow(enc);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  h.height = 32;
  h.eachCell((c, col) => {
    const enSerie = col > x.encabezado.length && col <= x.encabezado.length + x.meses.length + 1;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: enSerie ? 'FFC2620E' : col > x.encabezado.length ? 'FF64748B' : 'FF1E3A5F' } };
  });
  for (const f of x.filas) ws.addRow([...f.datos, ...f.serie.map((v) => (Math.abs(v) < 0.005 ? null : v)), f.serie.reduce((a, v) => a + v, 0) || null, ...f.final.map((v) => (v === 0 || v === '' ? null : v))]);
  const totales = x.meses.map((_, i) => x.filas.reduce((a, f) => a + (f.serie[i] ?? 0), 0));
  // En unidades no se suma: mezcla metros, kilos y unidades.
  if (x.enPesos) ws.addRow(['Total', ...x.encabezado.slice(1).map(() => null), ...totales, totales.reduce((a, v) => a + v, 0)]).font = { bold: true };
  const nSerie = x.encabezado.length + x.meses.length + 1;
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: enc.length } };

  const fmtSerie = x.enPesos ? '"$"#,##0' : '#,##0.##';
  ws.getColumn(1).width = 42;
  for (let c = 2; c <= enc.length; c++) {
    const col = ws.getColumn(c);
    const idx = c - 1;
    if (idx < x.encabezado.length) {
      col.width = [1, 6].includes(idx) ? 24 : 12;
      if (x.colsPesos.includes(idx)) col.numFmt = '"$"#,##0';
    } else if (c <= nSerie) {
      col.width = 13;
      col.numFmt = fmtSerie;
    } else {
      col.width = c === nSerie + 1 ? 36 : 16;
      if (c === nSerie + 2) col.numFmt = '"$"#,##0';
    }
  }

  const wp = wb.addWorksheet('Plan de producción');
  wp.addRow([x.escenario ? 'Plan de producción EDITADO (escenario, no es el de Odoo)' : 'Plan de producción (Equipo de gestión en Odoo)']).font = { bold: true };
  const hp = wp.addRow(['Concepto', ...x.meses, 'Total']);
  hp.font = { bold: true };
  for (const p of x.plan) wp.addRow([p.concepto, ...p.valores, p.valores.reduce((a, v) => a + v, 0)]);
  wp.getColumn(1).width = 40;
  for (let c = 2; c <= x.meses.length + 2; c++) { wp.getColumn(c).width = 11; wp.getColumn(c).numFmt = '#,##0'; }

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre('xlsx');
  a.click();
  URL.revokeObjectURL(url);
}

/** PDF A3 apaisado: identificación resumida + la serie mes a mes (no entran las 20 columnas de política; esas van en el Excel). */
export async function descargarPdfPresupuesto(x: ExportPresupuesto, colsPdf: number[]) {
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
  doc.text(`${x.escenario ? 'ESCENARIO con plan de producción editado (no es el de Odoo) · ' : ''}Filtros: ${x.filtros} · ${x.filas.length} insumos · Generado: ${generado()}`, MARGEN + logoW + 16, MARGEN + 28);

  const fmt = (v: number) => (Math.abs(v) < 0.005 ? '' : x.enPesos ? `$${Math.round(v).toLocaleString('es-AR')}` : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100).toLocaleString('es-AR'));
  const totales = x.meses.map((_, i) => x.filas.reduce((a, f) => a + (f.serie[i] ?? 0), 0));
  const head = [...colsPdf.map((i) => x.encabezado[i]!), ...x.meses, 'Total'];
  const body = x.filas.map((f) => [...colsPdf.map((i) => { const v = f.datos[i]; return typeof v === 'number' ? (x.colsPesos.includes(i) ? `$${Math.round(v).toLocaleString('es-AR')}` : v.toLocaleString('es-AR', { maximumFractionDigits: 2 })) : String(v ?? ''); }), ...f.serie.map(fmt), fmt(f.serie.reduce((a, v) => a + v, 0))]);
  const foot = x.enPesos ? [['Total', ...colsPdf.slice(1).map(() => ''), ...totales.map(fmt), fmt(totales.reduce((a, v) => a + v, 0))]] : undefined;
  const nId = colsPdf.length;
  autoTable(doc, {
    startY: MARGEN + 44,
    margin: { left: MARGEN, right: MARGEN },
    head: [head],
    body,
    foot,
    showFoot: 'lastPage',
    styles: { fontSize: 6.5, cellPadding: 2, textColor: [15, 23, 42], overflow: 'linebreak' },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], halign: 'center' },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: Object.fromEntries([[0, { cellWidth: 150 }], ...Array.from({ length: x.meses.length + 1 }, (_, k) => [nId + k, { halign: 'right' }])]),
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
