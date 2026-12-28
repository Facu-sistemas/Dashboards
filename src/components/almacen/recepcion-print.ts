import { PREFIJO_LOTE, calcularIram15, sumarBultos, type Recepcion } from '@/lib/recepcion-mp';

/** Etiquetas de recepción de 10 × 10 cm para la Zebra ZD421, una por bulto: mismo diseño que generaba el Apps Script. */

const esc = (s: string | number) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const siNo = (b: boolean) => (b ? 'SÍ' : 'NO');

function etiquetaHtml(r: Recepcion, i: number): string {
  const muestra = calcularIram15(sumarBultos(r.cantidadesPorBulto))?.m ?? '-';
  return `<div class="etiqueta">
    <div class="top"><div class="logo"><img src="/Frontera%20Living%20logo%20gris.png" alt="FRONTERA LIVING"></div><div class="bulto">${i + 1} / ${r.cantidadesPorBulto.length}</div></div>
    <div class="item"><div class="nombre">${esc(r.producto)}</div><div class="resp">RESPONSABLE : ${esc(r.responsable)}</div></div>
    <table>
      <colgroup><col style="width:36%"><col style="width:30%"><col style="width:34%"></colgroup>
      <tr><td><small>LOTE / LOT</small><b class="lote">${esc(PREFIJO_LOTE + r.lote)}</b></td><td colspan="2"><small>PROVEEDOR</small><b class="prov">${esc(r.proveedor)}</b></td></tr>
      <tr><td><small>CANTIDAD RECIBIDA</small><b>${esc(r.cantidadesPorBulto[i]!.toLocaleString('es-AR', { maximumFractionDigits: 6 }))}</b></td><td><small>FECHA INGRESO</small><b>${esc(r.fechaIngreso.split('-').reverse().join('/'))}</b></td><td><small>CONTROLES / CANT/CAL</small><b>${siNo(r.controlCantidad)}/${siNo(r.controlCalidad)} (${muestra})</b></td></tr>
    </table>
  </div>`;
}

const CSS = `
  @page { size: 100mm 100mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
  body { width: 100mm; background: #fff; }
  .etiqueta { width: 100mm; height: 100mm; padding: 2.5mm; overflow: hidden; break-after: page; }
  .etiqueta:last-child { break-after: auto; }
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

export function etiquetasRecepcionHtml(r: Recepcion): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas ${esc(r.lote)}</title><style>${CSS}</style></head><body>${r.cantidadesPorBulto.map((_, i) => etiquetaHtml(r, i)).join('')}</body></html>`;
}

/** Imprime desde un iframe oculto: a diferencia de una ventana nueva, el navegador no lo bloquea después de esperar el guardado. */
export function imprimirEtiquetasRecepcion(r: Recepcion): void {
  document.getElementById('recepcion-print')?.remove();
  const f = document.createElement('iframe');
  f.id = 'recepcion-print';
  f.title = 'Impresión de etiquetas';
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;left:-9999px;width:100mm;height:100mm;border:0';
  f.srcdoc = etiquetasRecepcionHtml(r);
  f.onload = () => f.contentWindow?.print();
  document.body.appendChild(f);
}
