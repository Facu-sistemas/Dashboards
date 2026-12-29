import bwipjs from 'bwip-js/browser';
import { PREFIJO_LOTE, calcularIram15, sumarBultos, type Recepcion } from '@/lib/recepcion-mp';

/** Etiquetas de recepción de 10 × 10 cm para la Zebra ZD421, una por bulto: mismo diseño que generaba el Apps Script. */

const esc = (s: string | number) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const siNo = (b: boolean) => (b ? 'SÍ' : 'NO');

/** Code 128 en SVG, medido en mm: barras de 0,5 mm, o más finas si el código es largo y no entra. */
function barrasHtml(codigo: string): string {
  let svg: string;
  try {
    svg = bwipjs.toSVG({ bcid: 'code128', text: codigo, scale: 1, height: 10, includetext: false, paddingwidth: 0, paddingheight: 0 });
  } catch (e) {
    console.error('[recepcion-mp] código de barras', codigo, e);
    return '';
  }
  const modulos = Number(/viewBox="0 0 (\d+(?:\.\d+)?)/.exec(svg)?.[1] ?? 0);
  const ancho = Math.min(modulos * 0.5, 85);
  return `<div class="barras">${svg.replace('<svg ', `<svg preserveAspectRatio="none" style="width:${ancho}mm;height:15mm" `)}<span>${esc(codigo)}</span></div>`;
}

function etiquetaHtml(r: Recepcion, i: number, barras: string): string {
  const muestra = calcularIram15(sumarBultos(r.cantidadesPorBulto))?.m ?? '-';
  return `<div class="etiqueta">
    <div class="top"><div class="logo"><img src="/Frontera%20Living%20logo%20gris.png" alt="FRONTERA LIVING"></div><div class="bulto">${i + 1} / ${r.cantidadesPorBulto.length}</div></div>
    <div class="item"><div class="nombre">${esc(r.producto)}</div><div class="resp">RESPONSABLE : ${esc(r.responsable)}</div></div>
    <table>
      <colgroup><col style="width:36%"><col style="width:30%"><col style="width:34%"></colgroup>
      <tr><td><small>LOTE / LOT</small><b class="lote">${esc(PREFIJO_LOTE + r.lote)}</b></td><td colspan="2"><small>PROVEEDOR</small><b class="prov">${esc(r.proveedor)}</b></td></tr>
      <tr><td><small>CANTIDAD RECIBIDA</small><b>${esc(r.cantidadesPorBulto[i]!.toLocaleString('es-AR', { maximumFractionDigits: 6 }))}</b></td><td><small>FECHA INGRESO</small><b>${esc(r.fechaIngreso.split('-').reverse().join('/'))}</b></td><td><small>CONTROLES / CANT/CAL</small><b>${siNo(r.controlCantidad)}/${siNo(r.controlCalidad)} (${muestra})</b></td></tr>
    </table>
    ${barras}
  </div>`;
}

const CSS = `
  @page { size: 100mm 100mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
  body { width: 100mm; background: #fff; }
  .etiqueta { width: 100mm; height: 100mm; padding: 2.5mm; overflow: hidden; break-after: page; }
  .etiqueta:last-child { break-after: auto; }
  .etiqueta { display: flex; flex-direction: column; }
  .etiqueta > * { flex-shrink: 0; }
  .etiqueta > .barras { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .barras span { font-size: 9pt; font-weight: 700; margin-top: .8mm; letter-spacing: .05em; }
  .top { display: flex; height: 12mm; border: 1.5px solid #000; margin-bottom: 2mm; }
  .logo { width: 62%; padding: 1mm 2mm; border-right: 1.5px solid #000; display: flex; align-items: center; }
  .logo img { max-height: 9.5mm; max-width: 100%; object-fit: contain; filter: brightness(0); }
  .bulto { width: 38%; display: flex; align-items: center; justify-content: center; font-size: 12pt; font-weight: 900; }
  .item { border-bottom: 1.5px solid #000; padding-bottom: 1.8mm; margin-bottom: 2mm; }
  .nombre { font-size: 13.5pt; font-weight: 900; line-height: 1.08; text-transform: uppercase; max-height: 22mm; overflow: hidden; overflow-wrap: break-word; }
  .resp { font-size: 7.2pt; font-weight: 700; margin-top: 1.2mm; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  td { border: 1.5px solid #000; padding: 1.5mm 1.8mm; vertical-align: top; height: 13mm; overflow: hidden; }
  small { display: block; font-size: 6pt; font-weight: 800; margin-bottom: .8mm; white-space: nowrap; }
  b { display: block; font-size: 8.5pt; font-weight: 900; line-height: 1.12; }
  .lote { font-size: 9pt; word-break: break-all; }
  .prov { font-size: 8.8pt; max-height: 9mm; overflow: hidden; }
`;

export function etiquetasRecepcionHtml(r: Recepcion, codigoBarras?: string | null): string {
  const barras = codigoBarras ? barrasHtml(codigoBarras) : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas ${esc(r.lote)}</title><style>${CSS}</style></head><body>${r.cantidadesPorBulto.map((_, i) => etiquetaHtml(r, i, barras)).join('')}</body></html>`;
}

/** Imprime desde un iframe oculto: a diferencia de una ventana nueva, el navegador no lo bloquea después de esperar el guardado. */
export function imprimirEtiquetasRecepcion(r: Recepcion, codigoBarras?: string | null): void {
  document.getElementById('recepcion-print')?.remove();
  const f = document.createElement('iframe');
  f.id = 'recepcion-print';
  f.title = 'Impresión de etiquetas';
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;left:-9999px;width:100mm;height:100mm;border:0';
  f.srcdoc = etiquetasRecepcionHtml(r, codigoBarras);
  f.onload = () => f.contentWindow?.print();
  document.body.appendChild(f);
}
