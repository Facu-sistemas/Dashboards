import { AREAS_TABLERO, INDICADORES } from './catalogo';
import type { Accion, EstadoAccion } from '@/lib/supabase/tablero-central-acciones';

const CODIGO_AREA = { gen: 'GEN', com: 'COM', log: 'LOG', prod: 'PRO', adm: 'ADM' } as const;
export const NOMBRE_ESTADO: Record<EstadoAccion, string> = { pendiente: 'Pendiente', en_curso: 'En curso', terminada: 'Terminada', cancelada: 'Cancelada' };

export const COLUMNAS = ['Código', 'Indicador', 'Área', 'Acción', 'Responsable', 'Estado', 'Fecha', 'Cargada por', 'Última actualización'] as const;

const fechaAr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const hoyIso = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Códigos igual que en el tablero: área + número de orden dentro del área (COM-01, LOG-05…). */
function codigos(): Map<string, string> {
  const n: Record<string, number> = {};
  const m = new Map<string, string>();
  for (const ind of INDICADORES) {
    n[ind.area] = (n[ind.area] ?? 0) + 1;
    m.set(ind.id, `${CODIGO_AREA[ind.area]}-${String(n[ind.area]).padStart(2, '0')}`);
  }
  return m;
}

/** Una fila por acción, en el orden del tablero (área, indicador) y dentro de cada indicador por última actualización. */
export function filasAcciones(acciones: Accion[]): string[][] {
  const cod = codigos();
  const orden = new Map(INDICADORES.map((i, k) => [i.id, k]));
  const porInd = new Map(INDICADORES.map((i) => [i.id, i]));
  const areaNombre = new Map(AREAS_TABLERO.map((a) => [a.id, a.nombre]));
  const hoy = hoyIso();
  return [...acciones]
    .filter((a) => porInd.has(a.indicadorId))
    .sort((a, b) => (orden.get(a.indicadorId)! - orden.get(b.indicadorId)!) || a.actualizadoEn.localeCompare(b.actualizadoEn))
    .map((a) => {
      const ind = porInd.get(a.indicadorId)!;
      const vencida = a.fecha && a.fecha < hoy && (a.estado === 'pendiente' || a.estado === 'en_curso');
      return [
        cod.get(a.indicadorId) ?? '',
        ind.nombre,
        areaNombre.get(ind.area) ?? '',
        a.texto,
        a.responsable ?? '',
        NOMBRE_ESTADO[a.estado],
        a.fecha ? fechaAr(a.fecha) + (vencida ? ' (vencida)' : '') : '',
        a.creadoPor ?? '',
        fechaAr(a.actualizadoEn.slice(0, 10)),
      ];
    });
}

/** CSV para Excel en español: separador «;», comillas en todo y BOM para que respete las tildes. */
export function accionesACsv(acciones: Accion[]): string {
  const celda = (v: string) => `"${v.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const lineas = [COLUMNAS as readonly string[], ...filasAcciones(acciones)].map((f) => f.map(celda).join(';'));
  return '\uFEFF' + lineas.join('\r\n');
}

export function nombreArchivo(ext: 'csv' | 'pdf'): string {
  return `Plan_de_accion_FronteraLiving_${hoyIso()}.${ext}`;
}

export function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 500);
}
