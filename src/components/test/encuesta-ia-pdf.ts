import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';
import {
  AHORROS,
  CAPACITACION,
  EXPLICACION_INDICE,
  FRECUENCIAS,
  HERRAMIENTAS,
  TIEMPOS,
  USOS,
  indiceUso,
  labelDe,
  nivelIndice,
  resumir,
  type EncuestaIa,
} from './encuesta-ia-types';

const LOGO_ASPECT = 389 / 116;
const LOGO_W = 90;
const LOGO_H = LOGO_W / LOGO_ASPECT;
const M = 40;
const AZUL: [number, number, number] = [79, 70, 229];
const TEXTO: [number, number, number] = [30, 41, 59];
const GRIS: [number, number, number] = [100, 116, 139];

const generado = () =>
  new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

const num = (n: number, dec = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: dec, minimumFractionDigits: dec });

interface Barra {
  label: string;
  valor: number;
  texto: string;
  color?: [number, number, number];
}

/** Informe general de la encuesta de IA: KPIs, ranking por persona, gráficos y detalle. A4 vertical. */
export function generarPdfEncuestaIa(encuestas: EncuestaIa[]): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const util = W - M * 2;
  const r = resumir(encuestas);
  let y = M;

  const nuevaPagina = () => {
    doc.addPage();
    y = M;
  };
  const asegurar = (alto: number) => {
    if (y + alto > H - M) nuevaPagina();
  };

  const titulo = (t: string, sub?: string) => {
    asegurar(50);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...TEXTO);
    doc.text(t, M, y + 12);
    y += 18;
    if (sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...GRIS);
      const lineas = doc.splitTextToSize(sub, util);
      doc.text(lineas, M, y + 8);
      y += lineas.length * 10;
    }
    y += 6;
  };

  /** Barras horizontales con la etiqueta a la izquierda y el valor a la derecha. */
  const barras = (items: Barra[], max: number, altoBarra = 12) => {
    const labelW = 150;
    const valorW = 60;
    const anchoBarras = util - labelW - valorW;
    for (const it of items) {
      asegurar(altoBarra + 4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...TEXTO);
      const label = doc.splitTextToSize(it.label, labelW - 8)[0] as string;
      doc.text(label, M, y + altoBarra - 3);
      doc.setFillColor(241, 245, 249);
      doc.rect(M + labelW, y, anchoBarras, altoBarra, 'F');
      const w = max > 0 ? (it.valor / max) * anchoBarras : 0;
      doc.setFillColor(...(it.color ?? AZUL));
      if (w > 0) doc.rect(M + labelW, y, Math.max(w, 1.5), altoBarra, 'F');
      doc.setFont('helvetica', 'bold');
      doc.text(it.texto, M + labelW + anchoBarras + 6, y + altoBarra - 3);
      y += altoBarra + 4;
    }
    y += 10;
  };

  // Encabezado
  doc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', M, y, LOGO_W, LOGO_H);
  y += LOGO_H + 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('Uso de inteligencia artificial en la oficina', M, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GRIS);
  doc.text(`Informe general de la encuesta  ·  ${r.total} personas encuestadas  ·  Generado: ${generado()}`, M, y);
  y += 22;

  // KPIs
  const kpis: [string, string][] = [
    ['Encuestados', num(r.total)],
    ['Usan IA', `${num(r.pctUsan)}%`],
    ['Índice promedio', `${num(r.indicePromedio)}/100`],
    ['Min. por día (prom.)', num(r.minutosPromedio)],
    ['Hs ahorradas / semana', num(r.horasAhorroTotal, 1)],
    ['Quieren capacitación', `${num(r.pctCapacitacion)}%`],
  ];
  const cols = 3;
  const gap = 8;
  const kw = (util - gap * (cols - 1)) / cols;
  const kh = 44;
  kpis.forEach(([label, valor], i) => {
    const x = M + (i % cols) * (kw + gap);
    const ky = y + Math.floor(i / cols) * (kh + gap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, ky, kw, kh, 4, 4, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text(label, x + 10, ky + 15);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...TEXTO);
    doc.text(valor, x + 10, ky + 35);
  });
  y += Math.ceil(kpis.length / cols) * (kh + gap) + 14;

  titulo('Ranking de uso por persona', `${EXPLICACION_INDICE} Verde: alto (60 o más), amarillo: medio (30 a 59), rojo: bajo.`);
  barras(
    r.ranking.map((p) => ({
      label: p.nombre,
      valor: p.indice,
      texto: `${p.indice}`,
      color: nivelIndice(p.indice).rgb,
    })),
    100,
    11
  );

  if (r.herramientas.length) {
    titulo('Qué IA usan', 'Cantidad de personas que marcaron cada herramienta (una persona puede usar varias).');
    const max = Math.max(...r.herramientas.map((h) => h.cantidad));
    barras(r.herramientas.map((h) => ({ label: h.label, valor: h.cantidad, texto: `${h.cantidad} (${num((h.cantidad / r.total) * 100)}%)` })), max);
  }

  titulo('Con qué frecuencia', 'Cantidad de personas por frecuencia de uso.');
  barras(
    r.frecuencias.map((f) => ({ label: f.label, valor: f.cantidad, texto: `${f.cantidad}` })),
    Math.max(1, ...r.frecuencias.map((f) => f.cantidad))
  );

  if (r.usos.length) {
    titulo('Para qué la usan', 'Cantidad de personas que marcaron cada uso.');
    barras(
      r.usos.map((u) => ({ label: u.label, valor: u.cantidad, texto: `${u.cantidad}` })),
      Math.max(...r.usos.map((u) => u.cantidad))
    );
  }

  titulo('Dominio autopercibido', 'Cómo calificó cada persona su manejo de la IA.');
  barras(
    r.dominios.map((d) => ({ label: d.label, valor: d.cantidad, texto: `${d.cantidad}` })),
    Math.max(1, ...r.dominios.map((d) => d.cantidad))
  );

  if (r.departamentos.length > 1) {
    titulo('Índice promedio por departamento', 'Departamento del empleado en Odoo (hr.employee). Entre paréntesis, cantidad de encuestados.');
    barras(
      r.departamentos.map((d) => ({ label: `${d.label} (${d.cantidad})`, valor: d.indice, texto: `${d.indice}`, color: nivelIndice(d.indice).rgb })),
      100
    );
  }

  // Detalle por persona
  nuevaPagina();
  titulo('Detalle por persona');
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    styles: { fontSize: 7.5, cellPadding: 3, valign: 'top' },
    headStyles: { fillColor: [30, 41, 59] },
    head: [['Persona', 'Índice', 'Qué IA', 'Frecuencia', 'Tiempo/día', 'Para qué', 'Ahorro/sem.', 'Capacit.']],
    body: [...encuestas]
      .sort((a, b) => indiceUso(b.respuestas) - indiceUso(a.respuestas))
      .map((e) => {
        const x = e.respuestas;
        const herramientas = x.herramientas.map((h) => (h === 'otra' && x.otraHerramienta ? x.otraHerramienta : labelDe(HERRAMIENTAS, h)));
        const usos = x.usos.map((u) => (u === 'otro' && x.otroUso ? x.otroUso : labelDe(USOS, u)));
        return [
          `${e.empleadoNombre}${e.departamento ? `\n${e.departamento}` : ''}`,
          String(indiceUso(x)),
          herramientas.join(', ') || '—',
          labelDe(FRECUENCIAS, x.frecuencia),
          labelDe(TIEMPOS, x.tiempo),
          usos.join(', ') || '—',
          labelDe(AHORROS, x.ahorro),
          labelDe(CAPACITACION, x.capacitacion),
        ];
      }),
    columnStyles: { 0: { cellWidth: 85 }, 1: { halign: 'right', cellWidth: 34 } },
  });

  const comentarios = encuestas.filter((e) => e.respuestas.comentarios.trim());
  if (comentarios.length) {
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
    titulo('Comentarios');
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [30, 41, 59] },
      head: [['Persona', 'Comentario']],
      body: comentarios.map((e) => [e.empleadoNombre, e.respuestas.comentarios.trim()]),
      columnStyles: { 0: { cellWidth: 110 } },
    });
  }

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GRIS);
    doc.text(`Encuesta de uso de IA  ·  Página ${p} de ${paginas}`, W - M, H - 20, { align: 'right' });
  }
  return doc;
}
