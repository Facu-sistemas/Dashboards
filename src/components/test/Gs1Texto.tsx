import { useMemo, useState } from 'react';
import bwipjs from 'bwip-js/browser';

/** Nombres de los identificadores (AI) más comunes; los demás se muestran sin nombre pero igual se codifican. */
const AI_NOMBRES: Record<string, string> = {
  '00': 'SSCC',
  '01': 'GTIN',
  '02': 'GTIN de lo contenido',
  '10': 'Lote',
  '11': 'Fecha de producción (AAMMDD)',
  '13': 'Fecha de empaque (AAMMDD)',
  '15': 'Consumir preferentemente antes de (AAMMDD)',
  '17': 'Vencimiento (AAMMDD)',
  '20': 'Variante',
  '21': 'Número de serie',
  '30': 'Cantidad (unidades)',
  '37': 'Cantidad contenida',
  '240': 'Código interno del producto',
  '241': 'Código del cliente',
  '310': 'Peso neto (kg)',
  '311': 'Largo (m)',
  '314': 'Área (m²)',
  '315': 'Volumen (l)',
  '316': 'Volumen (m³)',
  '320': 'Peso neto (lb)',
  '400': 'Orden de compra del cliente',
  '410': 'Entregar a (GLN)',
  '420': 'Código postal de entrega',
};

function nombreAi(ai: string): string {
  if (AI_NOMBRES[ai]) return AI_NOMBRES[ai];
  // Los AIs 310x–369x llevan los decimales en el último dígito.
  const base = AI_NOMBRES[ai.slice(0, 3)];
  if (base && ai.length === 4) return `${base}, ${ai[3]} decimales`;
  return '';
}

/** Un GTIN suelto (8 a 14 dígitos, sin paréntesis) se interpreta como (01) GTIN-14. */
function interpretar(linea: string): string {
  const t = linea.trim();
  if (/^\d{8,14}$/.test(t)) return `(01)${t.padStart(14, '0')}`;
  return t;
}

function partes(texto: string): { ai: string; valor: string }[] {
  return [...texto.matchAll(/\((\d{2,4})\)([^(]*)/g)].map((m) => ({ ai: m[1]!, valor: m[2]! }));
}

function generar(texto: string, mostrarTexto: boolean): { svg: string; error: string } {
  if (!texto) return { svg: '', error: '' };
  try {
    const svg = bwipjs.toSVG({ bcid: 'gs1-128', text: texto, scale: 2, height: 16, includetext: mostrarTexto, textxalign: 'center', paddingwidth: 10, paddingheight: 10 });
    const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    return { svg: vb ? svg.replace('<svg ', `<svg width="${vb[1]}" height="${vb[2]}" `) : svg, error: '' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { svg: '', error: msg.replace(/^bwipp\.[^:]*:\s*/, '') };
  }
}

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Gs1Texto() {
  const [texto, setTexto] = useState('(01)07790001234568(3103)025500(10)L2406-A');
  const [mostrarTexto, setMostrarTexto] = useState(true);
  const [porLinea, setPorLinea] = useState(false);

  const valores = useMemo(() => {
    const lineas = porLinea ? texto.split('\n') : [texto.replace(/\s*\n\s*/g, '')];
    return lineas.map(interpretar).filter(Boolean);
  }, [texto, porLinea]);
  const resultados = useMemo(() => valores.map((v) => ({ valor: v, ...generar(v, mostrarTexto) })), [valores, mostrarTexto]);

  const nombreArchivo = (v: string) => `gs1-${v.replace(/[^\w-]+/g, '_').slice(0, 40) || 'codigo'}`;

  const descargarPng = (v: string) => {
    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, { bcid: 'gs1-128', text: v, scale: 3, height: 16, includetext: mostrarTexto, textxalign: 'center', paddingwidth: 10, paddingheight: 10, backgroundcolor: 'FFFFFF' });
      canvas.toBlob((b) => b && descargar(b, `${nombreArchivo(v)}.png`), 'image/png');
    } catch {
      /* el error ya se muestra en la vista previa */
    }
  };

  return (
    <div className="grid items-start gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <label className="text-sm font-medium text-slate-300" htmlFor="gs1-texto">
          Texto GS1-128
        </label>
        <textarea
          id="gs1-texto"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={5}
          spellCheck={false}
          className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-sm text-slate-100 focus:border-purple-500 focus:outline-none"
          placeholder="(01)07790001234568(3103)025500(10)L2406-A"
        />
        <p className="text-xs text-slate-500">
          Escribí cada dato con su identificador entre paréntesis, por ejemplo (01) GTIN, (10) lote, (17) vencimiento, (3103) peso en kg con 3 decimales. Si pegás solo un número de 8 a 14 dígitos, se toma como GTIN. No usa Odoo: todo se procesa en tu navegador.
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={porLinea} onChange={(e) => setPorLinea(e.target.checked)} />
          Generar un código por línea
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={mostrarTexto} onChange={(e) => setMostrarTexto(e.target.checked)} />
          Mostrar el texto debajo de las barras
        </label>
      </div>

      <div className="flex flex-col gap-5">
        {resultados.length === 0 && <p className="text-sm text-slate-400">Escribí algo para generar el código GS1-128.</p>}
        {resultados.map((r, i) => {
          const ps = partes(r.valor);
          return (
            <div key={`${i}-${r.valor}`} className="flex flex-col items-start gap-2">
              {r.error ? (
                <p className="text-sm text-red-400">No se pudo generar «{r.valor}»: {r.error}</p>
              ) : (
                <>
                  {/* Fondo blanco fijo: el código necesita contraste y margen claro para leerse, también en tema oscuro. */}
                  <div className="max-w-full overflow-x-auto rounded-lg bg-white p-2" role="img" aria-label={`Código GS1-128 ${r.valor}`} dangerouslySetInnerHTML={{ __html: r.svg }} />
                  {ps.length > 0 && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                      {ps.map((p, k) => (
                        <div key={k} className="contents">
                          <dt className="font-mono text-slate-500">({p.ai})</dt>
                          <dd className="text-slate-300">
                            <span className="font-mono">{p.valor}</span>
                            {nombreAi(p.ai) && <span className="ml-2 text-slate-500">{nombreAi(p.ai)}</span>}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => descargar(new Blob([r.svg], { type: 'image/svg+xml' }), `${nombreArchivo(r.valor)}.svg`)} className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800">
                      Descargar SVG
                    </button>
                    <button type="button" onClick={() => descargarPng(r.valor)} className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800">
                      Descargar PNG
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
