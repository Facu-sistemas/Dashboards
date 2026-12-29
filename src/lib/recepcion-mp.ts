import { z } from 'zod';

/**
 * Control de recepción de materia prima (Almacén > Control de Recepción): port del Apps Script «v00_control_de_recepcion».
 * Las reglas (IRAM 15, orden de las columnas de INGRESOS) son las mismas del formulario original. Lo usan el navegador y el servidor.
 */

export const PREFIJO_LOTE = 'WH/IN/';
export const MAX_RECHAZOS = 11;
export const MAX_BULTOS = 200;
export const SPEC_URL_GENERAL = 'https://drive.google.com/drive/folders/1Phk2znhncqFNc6706VKQ9SYpxc9f3nZJ?usp=sharing';

export interface Iram15 {
  /** Tamaño de muestra (m). */
  m: number;
  /** Número de rechazo (Re): cuántos bloques de rechazo se muestran. */
  re: number;
}

/** [hasta esta cantidad, m, Re] */
const TABLA_IRAM15: [number, number, number][] = [
  [1, 1, 1],
  [15, 2, 1],
  [25, 3, 1],
  [90, 5, 1],
  [150, 8, 1],
  [280, 13, 2],
  [500, 20, 2],
  [1200, 32, 3],
  [3200, 50, 4],
  [10000, 80, 6],
  [35000, 125, 8],
  [Infinity, 200, 11],
];

export function calcularIram15(cantidad: number): Iram15 | null {
  if (!Number.isFinite(cantidad) || cantidad <= 0) return null;
  // El original compara «=== 1» para la primera fila: 0,5 cae en la segunda (m = 2).
  const fila = cantidad === 1 ? TABLA_IRAM15[0]! : TABLA_IRAM15.slice(1).find(([hasta]) => cantidad <= hasta)!;
  return { m: fila[1], re: fila[2] };
}

/** Suma sin la basura del punto flotante (0,1 + 0,2). */
export const sumarBultos = (cantidades: number[]): number => Math.round(cantidades.reduce((a, n) => a + n, 0) * 1e6) / 1e6;

/** «wh/in/03547» o «03547» → «03547» */
export const sufijoLote = (t: string): string => t.trim().replace(/^WH\/IN\//i, '').trim();

/** «1.234,5», «1234.5» y «12,5» → número; vacío o texto → null. «1.500» es ambiguo (¿1500 o 1,5?): también null, para que lo aclaren. */
export function leerCantidad(t: string): number | null {
  const s = t.trim();
  if (!/^\d[\d.]*(,\d+)?$|^,\d+$/.test(s) || /^\d{1,3}(\.\d{3})+$/.test(s)) return null;
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
}

const texto = (nombre: string, max = 200) => z.string().trim().min(1, `Falta ${nombre}`).max(max, `${nombre}: demasiado largo`);
const esFecha = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};
const fechaOpcional = z.string().refine((s) => s === '' || esFecha(s), 'Fecha de control inválida');

export const recepcionSchema = z.object({
  /** Identifica el envío: si se reintenta el mismo, el script no agrega otra fila. */
  id: z.string().uuid(),
  fechaIngreso: z.string().refine(esFecha, 'Falta la fecha de ingreso'),
  lote: z.string().transform(sufijoLote).pipe(texto('el N° de lote', 40)),
  responsable: texto('el responsable'),
  remito: texto('el N° de remito', 60),
  proveedor: texto('el proveedor'),
  producto: texto('el producto', 300),
  cantidadesPorBulto: z
    .array(z.number().positive('Cada bulto tiene que tener una cantidad mayor a 0').finite())
    .min(1, 'Falta la cantidad de bultos')
    .max(MAX_BULTOS, `Máximo ${MAX_BULTOS} bultos`),
  controlCantidad: z.boolean(),
  fechaControlCantidad: fechaOpcional,
  controlCalidad: z.boolean(),
  fechaControlCalidad: fechaOpcional,
  rechazos: z.array(z.object({ posible: z.boolean(), problema: z.string().trim().max(2000), apruebaOT: z.boolean() })).max(MAX_RECHAZOS),
});

export type Recepcion = z.infer<typeof recepcionSchema>;

/** Fila 1 de INGRESOS: 13 campos fijos + 11 bloques de rechazo de 3 columnas (A..AT). */
export const ENCABEZADOS: string[] = [
  'Fecha de ingreso',
  'N° de Lote',
  'Responsable de control de recepción',
  'N° de Remito',
  'Proveedor',
  'Producto',
  'Cantidad de bultos recibidos',
  'Cantidad recibida',
  'Control de cantidad',
  'Fecha de Control de cantidad',
  'Control de calidad',
  'Fecha de control de calidad',
  'Tamaño de muestra',
  ...Array.from({ length: MAX_RECHAZOS }, (_, i) => [`Rechazo Nº${i + 1}`, `Descripcion Rechazo Nº${i + 1}`, `OT Aprueba Rechazo Nº${i + 1}`]).flat(),
];

const siNo = (b: boolean) => (b ? 'SÍ' : 'NO');

/** Arma la fila tal como la escribía el formulario original. Los bloques que no aplican por IRAM 15 quedan vacíos. */
export function armarFila(r: Recepcion): (string | number)[] {
  const total = sumarBultos(r.cantidadesPorBulto);
  const iram = calcularIram15(total)!;
  const fila: (string | number)[] = [
    r.fechaIngreso,
    PREFIJO_LOTE + r.lote,
    r.responsable,
    r.remito,
    r.proveedor,
    r.producto,
    r.cantidadesPorBulto.length,
    total,
    siNo(r.controlCantidad),
    r.fechaControlCantidad,
    siNo(r.controlCalidad),
    r.fechaControlCalidad,
    iram.m,
  ];
  for (let n = 0; n < MAX_RECHAZOS; n++) {
    if (n >= iram.re) {
      fila.push('', '', '');
      continue;
    }
    const x = r.rechazos[n];
    fila.push(siNo(x?.posible ?? false), x?.problema ?? '', siNo(x?.apruebaOT ?? false));
  }
  return fila;
}

export interface RecepcionMaestros {
  /** false = falta conectar la hoja (variables RECEPCION_SCRIPT_*). */
  configurado: boolean;
  proveedores: string[];
  productos: { nombre: string; specUrl: string }[];
  /** Responsables que ya figuran en INGRESOS, para sugerirlos. */
  responsables: string[];
  hojaUrl: string;
}

export interface RecepcionGuardada {
  fila: number;
  lote: string;
  /** Código de barras del producto en Odoo. null = no tiene; sin definir = no se pudo consultar. */
  codigoBarras?: string | null;
}
