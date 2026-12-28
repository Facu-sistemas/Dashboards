import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';
import type { FilaInsumo, PlanMes } from '@/lib/plan-compras-mp-tipos';

const GRIS_LOGO_ASPECT = 389 / 116;
const LOGO_WIDTH_PT = 90;
const LOGO_HEIGHT_PT = LOGO_WIDTH_PT / GRIS_LOGO_ASPECT;
const MARGEN = 40;
const TEXTO: [number, number, number] = [15, 23, 42];
const SUAVE: [number, number, number] = [100, 116, 139];
const CABECERA: [number, number, number] = [30, 41, 59];

const num = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const cant = (x: number) => (Math.abs(x) >= 100 ? num.format(x) : dec.format(x));
const millones = (x: number) => `$${new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x / 1e6)}M`;
const unidadCorta = (u: string) => (u === 'Unidades' ? 'u' : u === 'Unidad de Mil' ? 'mil u' : u === 'Par' ? 'pares' : u);

const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesLargo = (mes: string) => `${NOMBRE_MES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;

function generadoLabel(): string {
  const fmt = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `Generado: ${fmt.format(new Date())}`;
}

export function nombreArchivoComprasProyectadas(): string {
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
  return `compras-proyectadas-mp-${hoy}.pdf`;
}

/**
 * Compras proyectadas para Finanzas: por cada mes, qué OC hay que emitir (insumo, cantidad, $ estimado a costo vigente),
 * más un resumen mes a mes con OC a emitir, compra al llegar y pago. Sale del mismo motor del tablero, con los filtros aplicados.
 */
export function generarPdfComprasProyectadas(meses: PlanMes[], filas: FilaInsumo[], filtros: string): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const ancho = doc.internal.pageSize.getWidth() - MARGEN * 2;
  const finY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const pageH = doc.internal.pageSize.getHeight();

  doc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', MARGEN, MARGEN, LOGO_WIDTH_PT, LOGO_HEIGHT_PT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...TEXTO);
  doc.text('Compras proyectadas de materia prima', MARGEN, MARGEN + LOGO_HEIGHT_PT + 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...SUAVE);
  const intro =
    `Qué hay que comprar cada mes, de ${mesLargo(meses[0]!.mes)} a ${mesLargo(meses[meses.length - 1]!.mes)}, según el plan consensuado de producción y ventas y la política de inventario. ` +
    'El mes es el de emisión de la OC (lo que tiene que llegar se pide un plazo de entrega antes; lo que ya no llega a tiempo se pide en el mes en curso). ' +
    'Los montos son estimados, sin IVA ni arancel: cantidad × precio del proveedor (el de la pestaña Compra de Odoo si cotiza en dólares, o el editado en la web) o, si no, el costo de Odoo. No incluye las OC ya emitidas que están en camino.';
  const introLineas = doc.splitTextToSize(intro, ancho) as string[];
  doc.text(introLineas, MARGEN, MARGEN + LOGO_HEIGHT_PT + 38);
  let y = MARGEN + LOGO_HEIGHT_PT + 38 + introLineas.length * 11 + 4;
  doc.text(`Filtros: ${filtros}`, MARGEN, y);
  doc.text(generadoLabel(), MARGEN, y + 12);
  y += 28;

  // Resumen mes a mes.
  const pesosMes = (campo: 'ocEmitir' | 'compra', i: number) => filas.reduce((s, f) => s + (f[campo === 'compra' ? 'compraPesos' : 'ocEmitirPesos'][i] ?? 0), 0);
  const insumosMes = (i: number) => filas.filter((f) => (f.ocEmitir[i] ?? 0) > 0).length;
  const pagoMes = (i: number) => filas.reduce((s, f) => s + (f.pago[i] ?? 0), 0);
  const resumen = meses.map((m, i) => [m.etiqueta + (i === 0 ? ' (en curso)' : ''), num.format(insumosMes(i)), millones(pesosMes('ocEmitir', i)), millones(pesosMes('compra', i)), millones(pagoMes(i))]);
  const tot = (fn: (i: number) => number) => meses.reduce((s, _, i) => s + fn(i), 0);
  resumen.push(['Total', '', millones(tot((i) => pesosMes('ocEmitir', i))), millones(tot((i) => pesosMes('compra', i))), millones(tot(pagoMes))]);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...TEXTO);
  doc.text('Resumen por mes', MARGEN, y);
  autoTable(doc, {
    startY: y + 6,
    margin: { left: MARGEN, right: MARGEN },
    head: [['Mes', 'Insumos a pedir', 'OC a emitir', 'Compra al llegar', 'Pago (con IVA y anticipos)']],
    body: resumen,
    styles: { fontSize: 8.5, cellPadding: 3, textColor: TEXTO },
    headStyles: { fillColor: CABECERA, textColor: [255, 255, 255] },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right', fontStyle: 'bold' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    didParseCell: (d) => {
      if (d.section === 'body' && d.row.index === resumen.length - 1) d.cell.styles.fontStyle = 'bold';
    },
  });
  y = finY() + 22;

  // Detalle por mes: insumo a insumo.
  meses.forEach((m, i) => {
    const aPedir = filas
      .filter((f) => (f.ocEmitir[i] ?? 0) > 0)
      .map((f) => ({ f, u: f.ocEmitir[i]!, pesos: f.ocEmitirPesos[i] ?? 0 }))
      .sort((a, b) => b.pesos - a.pesos);
    if (!aPedir.length) return;
    if (y > pageH - 120) {
      doc.addPage();
      y = MARGEN;
    }
    const total = aPedir.reduce((s, x) => s + x.pesos, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...TEXTO);
    doc.text(`${mesLargo(m.mes).replace(/^./, (c) => c.toUpperCase())}${i === 0 ? ' (mes en curso)' : ''}: ${aPedir.length} insumos · ${millones(total)}`, MARGEN, y);
    autoTable(doc, {
      startY: y + 6,
      margin: { left: MARGEN, right: MARGEN },
      head: [['Insumo', 'Proveedor', 'Origen', 'Cantidad', '$ estimado', 'Plazo']],
      body: aPedir.map(({ f, u, pesos }) => [f.nombre, f.proveedor || 'sin proveedor', f.origen, `${cant(['Unidades', 'Par', 'Unidad de Mil'].includes(f.unidad) ? Math.ceil(u - 1e-6) : u)} ${unidadCorta(f.unidad)}`.trim(), `$${num.format(pesos)}`, `${num.format(f.leadTimeDias)} d`]),
      styles: { fontSize: 7.5, cellPadding: 2.5, textColor: TEXTO, overflow: 'linebreak' },
      headStyles: { fillColor: CABECERA, textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 170 }, 1: { cellWidth: 120 }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    });
    y = finY() + 22;
  });

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SUAVE);
    doc.text(`Compras › Plan de ventas y compras MP · página ${p} de ${paginas}`, MARGEN, pageH - 20);
  }
  return doc;
}
