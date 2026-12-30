import { MESES, n0, n1, n2 } from '@/components/finanzas/objetivos-ui';
import type { DocumentoExport } from '@/components/finanzas/exportar-objetivo';
import { NOMBRE_UN, UNS, type LineaEr } from '@/lib/estado-resultados-calc';
import type { EstadoResultados } from '@/lib/odoo/estado-resultados';

/** Textos del Estado de resultados que comparten la pantalla y los archivos que se descargan. */
export const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;

export function tituloDe(d: Pick<EstadoResultados, 'anio' | 'clave' | 'meses'>): string {
  if (d.clave.startsWith('M')) return `${MESES_LARGO[Number(d.clave.slice(1))]} ${d.anio}`;
  const corto = (x: string) => MESES[Number(x.slice(5, 7)) - 1];
  if (d.meses.length === 0) return `${d.clave === 'ACU' ? 'Acumulado' : d.clave} ${d.anio} (sin meses cerrados)`;
  const rango = d.meses.length > 1 ? `${corto(d.meses[0]!)} a ${corto(d.meses.at(-1)!)}` : corto(d.meses[0]!);
  return `${d.clave === 'ACU' ? 'Acumulado' : d.clave} ${d.anio} (${rango})`;
}

export const plataSigno = (v: number) => (Math.round(v) === 0 ? '—' : `${v < 0 ? '−' : ''}$${n0.format(Math.abs(v))}`);
export function valorCelda(l: LineaEr, v: number | null): string {
  if (v === null) return '';
  if (l.tipo === 'pct') return `${n1.format(v)}%`;
  if (l.tipo === 'unidades') return Math.round(v) === 0 ? '—' : n0.format(v);
  if (l.tipo === 'ticket') return Math.round(v) === 0 ? '—' : `$${n0.format(v)}`;
  return plataSigno(v);
}

export const cuando = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "Mes cerrado el…" / "Mes abierto…" / qué meses del período siguen abiertos. */
export function estadoCierre(d: EstadoResultados): string {
  const abiertos = d.meses.filter((m) => !d.cierres?.[m]);
  if (d.meses.length === 1) {
    const c = d.cierres?.[d.meses[0]!];
    return c ? `Mes cerrado el ${cuando(c.en)} por ${c.por}` : 'Mes abierto: los números pueden cambiar';
  }
  return abiertos.length ? `Meses abiertos, pueden cambiar: ${abiertos.map(nombreMes).join(', ')}` : 'Todos los meses del período están cerrados';
}

/** Una hoja con los renglones del cuadro, en el mismo orden que la pantalla, para cruzar contra otro tablero. */
export function documentoResumen(d: EstadoResultados): DocumentoExport {
  // La letra del PDF no tiene el signo menos tipográfico.
  const celda = (l: LineaEr, v: number | null) => valorCelda(l, v).replace(/−/g, '-');
  const colchones = (clave: string) => d.lineas.find((l) => l.clave === clave)?.valores.colchones ?? 0;
  const mp = colchones('mp');
  return {
    archivo: `estado-resultados-resumen-${d.anio}-${d.clave}`,
    titulo: `Estado de resultados · ${tituloDe(d)}`,
    subtitulo: 'Resumen por unidad de negocio · ambas empresas',
    resumen: [
      ['Estado', estadoCierre(d)],
      ['Origen de los números', d.meses.length && d.meses.every((m) => d.cierres?.[m]) ? 'Foto guardada al cerrar cada mes' : `Odoo, ${cuando(d.generado)}`],
      ['% de desperdicio usado', mp ? `${n2.format((colchones('desperdicio') / mp) * 100)}% de la materia prima (sin Reventa)` : '—'],
    ],
    tablas: [
      {
        nombre: 'Resumen',
        // «num» solo alinea a la derecha: las celdas ya van con el formato de la pantalla.
        columnas: [{ titulo: 'Concepto' }, ...UNS.map((u) => ({ titulo: NOMBRE_UN[u], formato: 'num' as const })), { titulo: 'Total', formato: 'num' as const }],
        filas: d.lineas.map((l) => [l.nombre, ...UNS.map((u) => celda(l, l.valores[u])), celda(l, l.valores.total)]),
      },
    ],
  };
}
