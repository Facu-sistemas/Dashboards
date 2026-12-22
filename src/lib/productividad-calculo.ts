import type { ProductividadPuestos, Sector } from './productividad-puestos';

/** Vista de sector: Planta junta todos. Código sin acceso a Odoo: lo usan el navegador y el Tablero central. */
export type VistaSector = 'planta' | Sector;

export interface OpcionesCalculo {
  /** Sumar las horas fichadas de los «Líder» (por defecto no). */
  conLideres?: boolean;
  /** Incluir órdenes con tiempo sospechoso en la lista de materiales (por defecto no). */
  conSospechosos?: boolean;
}

/**
 * Productividad = hs de producción ÷ hs fichadas, sumando los días ya terminados del mes (hoy no entra).
 * Es la MISMA cuenta que muestran las tarjetas de Producción > Productividad.
 */
export function calcularProductividad(data: ProductividadPuestos, vista: VistaSector, op: OpcionesCalculo = {}) {
  const en = (s: Sector) => vista === 'planta' || vista === s;
  const gente = data.personas.filter((p) => en(p.sector) && (op.conLideres || !p.lider));
  const prod = data.produccion.filter((f) => en(f.sector) && f.dia < data.hoy && (op.conSospechosos || !f.sospechoso)).reduce((s, f) => s + f.horas, 0);
  const fich = gente.reduce((s, p) => s + Object.entries(p.horas).reduce((t, [d, h]) => (d < data.hoy ? t + h : t), 0), 0);
  // Una persona prestada puede tener dos filas (su sector y el de destino): se cuenta una vez.
  return { prod, fich, personas: new Set(gente.map((p) => p.id)).size, pct: fich > 0 ? (prod / fich) * 100 : null };
}

/** Un mes cuenta como «con reloj» si ficharon al menos tantas personas de Producción (noviembre 2026: más de 100). */
export const MIN_PERSONAS_RELOJ = 20;

export type Historicas = { mes: string; sector: Sector; horas: number }[];

export interface FilaMes {
  mes: string;
  prod: number;
  fich: number;
  personas: number;
  pct: number | null;
  /** Las horas fichadas salen del reporte de RRHH cargado a mano (no hay fichadas de Odoo ese mes). */
  historico: boolean;
}

/**
 * Mes por mes (de «desde» a «hasta», formato YYYY-MM), uniendo uno o más años de datos de Odoo. Un mes sin ninguna
 * fichada de Odoo usa las horas cargadas a mano del reporte de RRHH (si las hay) y queda marcado como histórico.
 */
export function calcularPorMes(datos: ProductividadPuestos[], vista: VistaSector, desde: string, hasta: string, op: OpcionesCalculo = {}, hist: Historicas = []): FilaMes[] {
  const en = (s: Sector) => vista === 'planta' || vista === s;
  const hoy = datos[0]?.hoy ?? '';
  const filas: FilaMes[] = [];
  for (let mes = desde; mes <= hasta; mes = siguienteMes(mes)) {
    let prod = 0;
    let fich = 0;
    const personas = new Set<number>();
    const todas = new Set<number>();
    for (const d of datos) {
      for (const f of d.produccion) if (f.dia.startsWith(mes) && f.dia < hoy && en(f.sector) && (op.conSospechosos || !f.sospechoso)) prod += f.horas;
      for (const p of d.personas) {
        if (Object.keys(p.horas).some((dia) => dia.startsWith(mes) && dia < hoy)) todas.add(p.id);
        if (!en(p.sector) || (p.lider && !op.conLideres)) continue;
        for (const [dia, h] of Object.entries(p.horas)) {
          if (dia.startsWith(mes) && dia < hoy) {
            fich += h;
            personas.add(p.id);
          }
        }
      }
    }
    // Agosto a octubre tienen fichadas sueltas de pruebas del reloj (2 a 14 personas en toda Producción): no son el mes real. Con pocas personas
    // se descartan y manda el reporte de RRHH cargado a mano; sin reporte el mes queda sin dato.
    if (todas.size < MIN_PERSONAS_RELOJ) fich = 0;
    let historico = false;
    if (fich <= 0) {
      const h = hist.filter((x) => x.mes === mes && en(x.sector)).reduce((s, x) => s + x.horas, 0);
      if (h > 0) {
        fich = h;
        historico = true;
      }
    }
    filas.push({ mes, prod, fich, personas: personas.size, pct: fich > 0 ? (prod / fich) * 100 : null, historico });
  }
  return filas;
}

export function siguienteMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return m === 12 ? `${y! + 1}-01` : `${y}-${String(m! + 1).padStart(2, '0')}`;
}
export function mesesAtras(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  const t = y! * 12 + (m! - 1) - n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
