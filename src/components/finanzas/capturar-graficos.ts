import type { GraficoExport } from './exportar-objetivo';

/**
 * Copia los gráficos (recharts) de un objetivo de Finanzas como imágenes, para el PDF y el Excel. Parte del SVG que ya está
 * dibujado en pantalla, le agrega el fondo del tema y la leyenda (que recharts dibuja aparte, fuera del SVG) y lo pasa a PNG.
 */

const ESCALA = 2;

const luminancia = (rgb: string): number => {
  const m = rgb.match(/\d+(\.\d+)?/g)?.map(Number);
  if (!m || m.length < 3) return 1;
  return (0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!) / 255;
};

function colorDe(el: Element | null): string {
  if (!el) return '#64748b';
  const stroke = el.getAttribute('stroke');
  const fill = el.getAttribute('fill');
  if (stroke && stroke !== 'none') return stroke;
  if (fill && fill !== 'none') return fill;
  return '#64748b';
}

async function aPng(svg: SVGSVGElement, fondo: string, leyenda: { texto: string; color: string }[]): Promise<{ png: string; ancho: number; alto: number }> {
  const { width, height } = svg.getBoundingClientRect();
  const clon = svg.cloneNode(true) as SVGSVGElement;
  clon.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clon.setAttribute('width', String(width));
  clon.setAttribute('height', String(height));
  clon.setAttribute('viewBox', `0 0 ${width} ${height}`);
  clon.style.fontFamily = 'Helvetica, Arial, sans-serif';
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clon)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const altoLeyenda = leyenda.length ? 36 : 0;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * ESCALA);
    canvas.height = Math.round((height + altoLeyenda) * ESCALA);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fondo;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, Math.round(height * ESCALA));
    if (leyenda.length) {
      ctx.scale(ESCALA, ESCALA);
      ctx.font = '14px Helvetica, Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = luminancia(fondo) < 0.5 ? '#e2e8f0' : '#334155';
      const ancho = leyenda.reduce((a, l) => a + 12 + 6 + ctx.measureText(l.texto).width + 22, -22);
      let x = Math.max(8, (width - ancho) / 2);
      const y = height + altoLeyenda / 2 - 2;
      for (const l of leyenda) {
        ctx.fillStyle = l.color;
        ctx.fillRect(x, y - 6, 12, 12);
        x += 18;
        ctx.fillStyle = luminancia(fondo) < 0.5 ? '#e2e8f0' : '#334155';
        ctx.fillText(l.texto, x, y);
        x += ctx.measureText(l.texto).width + 22;
      }
    }
    return { png: canvas.toDataURL('image/png'), ancho: width, alto: height + altoLeyenda };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function capturarGraficos(seccion: Element): Promise<GraficoExport[]> {
  const salida: GraficoExport[] = [];
  for (const wrapper of seccion.querySelectorAll('.recharts-wrapper')) {
    const svg = wrapper.querySelector(':scope > svg.recharts-surface') as SVGSVGElement | null;
    if (!svg || svg.getBoundingClientRect().width < 100) continue;
    const tarjeta = wrapper.closest('div.rounded-lg') ?? wrapper;
    let fondo = getComputedStyle(tarjeta).backgroundColor;
    if (!fondo || fondo === 'transparent' || /rgba\(.*,\s*0\)$/.test(fondo)) fondo = '#ffffff';
    const leyenda = [...wrapper.querySelectorAll('.recharts-legend-item')].map((li) => ({
      texto: li.textContent?.trim() ?? '',
      color: colorDe(li.querySelector('svg path, svg line, svg rect')),
    }));
    try {
      const img = await aPng(svg, fondo, leyenda.filter((l) => l.texto));
      salida.push({ titulo: tarjeta.querySelector('h4')?.textContent?.trim() ?? 'Gráfico', nota: tarjeta.querySelector('p')?.textContent?.trim(), ...img });
    } catch {
      // Un gráfico que no se pudo copiar no debe frenar la descarga de los datos.
    }
  }
  return salida;
}
