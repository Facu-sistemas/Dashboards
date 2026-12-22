import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';
import type { Accion } from '@/lib/supabase/tablero-central-acciones';
import { COLUMNAS, filasAcciones } from '@/lib/tablero-central/acciones-export';

const MARGEN = 36;
const LOGO_W = 90;
const LOGO_H = LOGO_W / (389 / 116); // proporción real del PNG embebido

const generado = () =>
  new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());

/** Plan de acción de todos los indicadores del Tablero central, A4 apaisado. */
export function generarPdfAcciones(acciones: Accion[]): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  doc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', MARGEN, MARGEN, LOGO_W, LOGO_H);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Plan de acción — Tablero central', MARGEN, MARGEN + LOGO_H + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const filas = filasAcciones(acciones);
  doc.text(`${filas.length} ${filas.length === 1 ? 'acción' : 'acciones'}  ·  Generado: ${generado()}`, MARGEN, MARGEN + LOGO_H + 40);

  autoTable(doc, {
    startY: MARGEN + LOGO_H + 54,
    margin: { left: MARGEN, right: MARGEN, bottom: 36 },
    head: [[...COLUMNAS]],
    body: filas.length ? filas : [['', '', '', 'Todavía no hay acciones cargadas.', '', '', '', '', '']],
    styles: { fontSize: 8, cellPadding: 4, valign: 'top' },
    headStyles: { fillColor: [30, 41, 59] },
    // Código, estado y fechas angostos; la acción y el indicador se llevan el ancho.
    columnStyles: { 0: { cellWidth: 44 }, 1: { cellWidth: 130 }, 2: { cellWidth: 70 }, 3: { cellWidth: 'auto' }, 4: { cellWidth: 70 }, 5: { cellWidth: 52 }, 6: { cellWidth: 66 }, 7: { cellWidth: 56 }, 8: { cellWidth: 58 } },
    didDrawPage: () => {
      const n = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Página ${doc.getCurrentPageInfo().pageNumber} de ${n}`, doc.internal.pageSize.getWidth() - MARGEN, doc.internal.pageSize.getHeight() - 16, { align: 'right' });
    },
  });
  return doc;
}
