import { jsPDF } from 'jspdf';
import { LOGO_GRIS_PNG_BASE64 } from '@/lib/logos';
import { AREAS_DOTACION, type AreaDotacion, type AusenciaDotacion, type LineaDotacion, type PersonaDotacion, type PuestoDotacion } from '@/lib/dotacion';

/**
 * «Líneas y dotación» de un día en UNA hoja A4 apaisada, para imprimir y pegar: cada línea con quién trabaja en cada puesto.
 * La letra se agranda o se achica hasta que entra todo. Lo que falta va escrito (VACANTE, SIN CUBRIR), así se entiende en blanco y negro.
 */

export interface SlotPdf {
  linea: LineaDotacion;
  puesto: PuestoDotacion;
  titular: PersonaDotacion | null;
  ausencia: AusenciaDotacion | null;
  cubre: PersonaDotacion | null;
  st: 'ok' | 'cub' | 'falta' | 'vac';
}

export interface DatosDotacionPdf {
  /** Día que se imprime, AAAA-MM-DD. */
  dia: string;
  /** Todas las líneas, también las que no tienen puestos. */
  lineas: LineaDotacion[];
  slots: SlotPdf[];
  libres: PersonaDotacion[];
  /** Ausentes ese día que no son titulares de ningún puesto. */
  ausentesSinPuesto: { nombre: string; ausencia: AusenciaDotacion }[];
}

const MARGEN = 24;
const GAP = 8;
const COLUMNAS = 4;
const LOGO_W = 84;
const LOGO_H = LOGO_W / (389 / 116); // proporción real del PNG embebido
const COLOR: Record<AreaDotacion, [number, number, number]> = { Living: [224, 98, 28], Colchones: [47, 111, 224] };
const TINTA: [number, number, number] = [15, 23, 42];
const GRIS: [number, number, number] = [90, 100, 116];
const ROJO: [number, number, number] = [185, 28, 28];

const fecha = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-AR', { ...o, timeZone: 'UTC' });
const diaSiguiente = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const vuelve = (a: AusenciaDotacion) => {
  const d = diaSiguiente(a.hasta);
  return `vuelve ${d.slice(8, 10)}/${d.slice(5, 7)}`;
};
/** La hoja queda a la vista de todos: una licencia médica se imprime solo como «Licencia». */
const motivo = (a: AusenciaDotacion) => (a.tipo === 'Vacaciones' ? 'Vacaciones' : 'Licencia');

export function generarPdfDotacion({ dia, lineas, slots, libres, ausentesSinPuesto }: DatosDotacionPdf): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const ancho = doc.internal.pageSize.getWidth() - MARGEN * 2;
  const piso = doc.internal.pageSize.getHeight() - MARGEN;
  const cubierto = (s: SlotPdf) => s.st === 'ok' || s.st === 'cub';

  const letra = (tam: number, color = TINTA, negrita = false) => doc.setFont('helvetica', negrita ? 'bold' : 'normal').setFontSize(tam).setTextColor(...color);
  /** Recorta con «…» lo que no entra en `max`, con la letra ya elegida. */
  const recortar = (s: string, max: number) => {
    if (doc.getTextWidth(s) <= max) return s;
    let t = s;
    while (t.length > 1 && doc.getTextWidth(`${t}…`) > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };

  // Encabezado
  doc.addImage(`data:image/png;base64,${LOGO_GRIS_PNG_BASE64}`, 'PNG', MARGEN, MARGEN, LOGO_W, LOGO_H);
  letra(17, TINTA, true);
  const f = fecha(dia, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '');
  doc.text(`Líneas y dotación · ${f}`, MARGEN + LOGO_W + 14, MARGEN + 12);
  letra(10, GRIS);
  const faltan = slots.length - slots.filter(cubierto).length;
  doc.text(`${slots.length - faltan} de ${slots.length} puestos cubiertos  ·  ${faltan} sin cubrir  ·  ${libres.length} libres para cubrir`, MARGEN + LOGO_W + 14, MARGEN + 26);
  const impreso = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  letra(8, GRIS);
  doc.text(`Generado: ${impreso}`, MARGEN + ancho, MARGEN + 26, { align: 'right' });

  const y0 = MARGEN + LOGO_H + 14;
  const w = (ancho - GAP * (COLUMNAS - 1)) / COLUMNAS;

  /** Recorre la hoja a escala `k`; con `dibujar` en false solo mide. Devuelve hasta dónde llegó. */
  const armar = (k: number, dibujar: boolean): number => {
    const cab = 16 * k;
    const fila = 13 * k;
    const sub = 9 * k;
    const pad = 5 * k;
    let y = y0;
    for (const area of AREAS_DOTACION) {
      const delArea = slots.filter((s) => s.linea.area === area);
      const suyas = lineas.filter((l) => l.area === area);
      if (!suyas.length) continue;
      if (dibujar) {
        doc.setFillColor(...COLOR[area]).rect(MARGEN, y, 5, 13 * k, 'F');
        letra(12 * k, TINTA, true);
        doc.text(area, MARGEN + 10, y + 10.5 * k);
        const x = MARGEN + 16 + doc.getTextWidth(area);
        letra(8.5 * k, GRIS);
        doc.text(`${delArea.filter(cubierto).length} de ${delArea.length} puestos cubiertos`, x, y + 10.5 * k);
      }
      y += 18 * k;
      const cols = Array<number>(COLUMNAS).fill(y);
      for (const l of suyas) {
        const suyos = delArea.filter((s) => s.linea.id === l.id);
        const alto = cab + suyos.reduce((a, s) => a + fila + (s.ausencia ? sub : 0), 0) + 4 * k;
        const c = cols.indexOf(Math.min(...cols));
        const x = MARGEN + c * (w + GAP);
        let yy = cols[c]!;
        cols[c] = yy + alto + GAP * k;
        if (!dibujar) continue;
        doc.setFillColor(232, 236, 241).rect(x, yy, w, cab, 'F');
        doc.setDrawColor(150, 160, 174).setLineWidth(0.6).rect(x, yy, w, alto);
        const k1 = suyos.filter(cubierto).length;
        const completa = k1 === suyos.length;
        letra(9.5 * k, completa ? TINTA : ROJO, true);
        const cuenta = `${k1}/${suyos.length}`;
        doc.text(cuenta, x + w - pad, yy + cab * 0.7, { align: 'right' });
        const anchoCuenta = doc.getTextWidth(cuenta);
        letra(9.5 * k, TINTA, true);
        doc.text(recortar(l.nombre, w - pad * 3 - anchoCuenta), x + pad, yy + cab * 0.7);
        yy += cab;
        suyos.forEach((s, i) => {
          if (i > 0) doc.setDrawColor(215, 221, 229).setLineWidth(0.4).line(x, yy, x + w, yy);
          const presente = s.ausencia ? s.cubre : s.titular;
          const prestamo = presente && presente.area !== area ? ` · de ${presente.area}` : '';
          letra(7 * k, GRIS);
          const rol = `${s.puesto.rol}${prestamo}`;
          doc.text(rol, x + w - pad, yy + 9 * k, { align: 'right' });
          const libre = w - pad * 3 - doc.getTextWidth(rol);
          letra(9 * k, presente ? TINTA : ROJO, true);
          doc.text(recortar(presente?.nombre ?? (s.titular ? 'SIN CUBRIR' : 'VACANTE'), libre), x + pad, yy + 9 * k);
          yy += fila;
          if (s.ausencia && s.titular) {
            letra(7 * k, GRIS);
            // Lo que no se puede perder es el motivo y la vuelta: si no entra, se recorta el nombre.
            const cola = ` · ${motivo(s.ausencia)}, ${vuelve(s.ausencia)}`;
            const pre = s.cubre ? 'cubre a ' : 'falta ';
            doc.text(`${pre}${recortar(s.titular.nombre, w - pad * 2 - doc.getTextWidth(pre + cola))}${cola}`, x + pad, yy + 4.5 * k);
            yy += sub;
          }
        });
      }
      y = Math.max(...cols) + 4 * k;
    }
    const pie: [string, string[]][] = [
      ['Libres para cubrir', libres.map((p) => p.nombre)],
      ['Ausentes sin puesto fijo', ausentesSinPuesto.map((a) => `${a.nombre} (${motivo(a.ausencia)}, ${vuelve(a.ausencia)})`)],
    ];
    for (const [titulo, nombres] of pie) {
      if (!nombres.length) continue;
      letra(8 * k, TINTA, true);
      if (dibujar) doc.text(`${titulo} (${nombres.length})`, MARGEN, y + 8 * k);
      letra(8 * k, TINTA);
      const renglones = doc.splitTextToSize(nombres.join('  ·  '), ancho) as string[];
      if (dibujar) doc.text(renglones, MARGEN, y + 18 * k, { lineHeightFactor: 1.2 });
      y += (12 + renglones.length * 9.6 + 5) * k;
    }
    return y;
  };

  // La letra más grande con la que entra todo en una hoja.
  let k = 1.5;
  while (k > 0.4 && armar(k, false) > piso) k -= 0.02;
  armar(k, true);
  return doc;
}
