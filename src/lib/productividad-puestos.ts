import { searchReadAll } from './odoo/client';
import { getFronteraCompany } from './odoo/reference';
import { getArgentinaTodayIso } from './odoo/oee';
import { withTtlCache, cacheKey } from './cache';
import { HS_UNIDAD_SOSPECHOSA } from './productividad-constantes';
import { horasEnVentana } from './ventana-horaria';
import { aHoraArgentina } from './rrhh-horas-extras-reglas';
import { getFeriadosConNombre } from './odoo/business-calendar';
import { aplicarPrestamos, resumenVacio, type ResumenPrestamos } from './productividad-prestamos';
import { leerPrestamos, registrarFotoPrestamos } from './supabase/productividad-prestamos';

/**
 * Productividad = tiempo de producción ÷ tiempo fichado. SOLO LECTURA, todo sale de Odoo.
 *
 *  - Tiempo de producción: `mrp.production.estimated_time` (hs, sale de la lista de materiales × cantidad) de las
 *    órdenes terminadas cada día.
 *  - Tiempo fichado: `hr.attendance.worked_hours`.
 *  - Quiénes: el puesto de la ficha del empleado («Colaborador nivel 1» a «5» y «Responsable operativo»), agrupados por
 *    el departamento de la ficha. Las órdenes no tienen empleado, así que el cruce es por sector, no por persona.
 */

export type Sector = 'living' | 'colchones' | 'apoyo';

export { HS_UNIDAD_SOSPECHOSA };

export interface ProduccionDia {
  dia: string;
  sector: Sector;
  producto: string;
  ordenes: number;
  cantidad: number;
  horas: number;
  /** Órdenes sin tiempo cargado en la lista de materiales (suman 0). */
  sinTiempo: number;
  sospechoso: boolean;
}

export interface PersonaProductividad {
  id: number;
  nombre: string;
  puesto: string;
  sector: Sector;
  departamento: string;
  lider: boolean;
  /** Día → horas fichadas. */
  horas: Record<string, number>;
  /** Días con entrada sin salida: no suman horas. */
  sinSalida: string[];
  /** Fila con las horas de los días en que la persona estuvo PRESTADA a este sector: sector de su departamento de Odoo. */
  prestadoDe?: Sector;
}

export interface ProductividadPuestos {
  mes: string;
  hoy: string;
  produccion: ProduccionDia[];
  personas: PersonaProductividad[];
  /** Gerente del departamento según el organigrama de Odoo. */
  responsables: Record<Sector, string[]>;
  /** Órdenes terminadas cuya categoría no es de Living ni de Colchones. */
  ordenesSinSector: number;
  /** Horas de personas prestadas entre sectores, según la foto diaria de «Líneas y dotación». */
  prestamos: ResumenPrestamos;
}

const TTL_MS = 60_000;
const OFFSET_AR_H = 3;

function diaArgentina(odooUtc: string): string {
  const d = new Date(`${odooUtc.replace(' ', 'T')}Z`);
  return new Date(d.getTime() - OFFSET_AR_H * 3600_000).toISOString().slice(0, 10);
}

function sectorDeDepartamento(nombre: string): Sector | null {
  const n = nombre.toUpperCase();
  if (!n.includes('PRODUCCION')) return null;
  if (n.includes('LIVING')) return 'living';
  if (n.includes('COLCHONES') || n.includes('ESPUMADO')) return 'colchones';
  return 'apoyo';
}

/**
 * Bloques de poliéster (espumado). Son semielaborados, pero el tiempo del espumado está cargado en el bloque y NO en el
 * colchón terminado, así que tienen que sumar a Colchones y Espumado.
 */
export const CATEGORIA_BLOQUE_POLIESTER = 'PI / Block Espuma';

function esBloquePoliester(categ: string): boolean {
  return categ.toLowerCase() === CATEGORIA_BLOQUE_POLIESTER.toLowerCase();
}

/**
 * «PI» a secas son los semielaborados de sillón (TAP, PIP, PIC); «PI / …» los de colchones y bases.
 * El bloque de poliéster no cuenta como semielaborado acá: ver `CATEGORIA_BLOQUE_POLIESTER`.
 */
export function esSemielaborado(categ: string): boolean {
  if (esBloquePoliester(categ)) return false;
  return categ === 'PI' || /^PI \//i.test(categ);
}

/**
 * Solo el producto terminado entra en la productividad. Los semielaborados (TAP, PIP, PIC…) no: sus horas ya están
 * dentro del tiempo del producto final, y sumarlos duplicaba horas y inflaba el %.
 * Excepción: el bloque de poliéster, cuyo tiempo (el espumado) no está en ningún producto final.
 */
export function sectorDeCategoria(categ: string): Sector | null {
  if (/^sill[oó]n/i.test(categ)) return 'living';
  if (/^colchones/i.test(categ)) return 'colchones';
  if (esBloquePoliester(categ)) return 'colchones';
  return null;
}

type MoRow = {
  date_finished: string;
  estimated_time: number;
  product_qty: number;
  product_id: [number, string];
  x_studio_categoria_producto_r: [number, string] | false;
};
type EmpleadoRow = { id: number; name: string; job_id: [number, string] | false; department_id: [number, string] | false };
type DeptoRow = { id: number; complete_name: string; manager_id: [number, string] | false };
type AsistenciaRow = { employee_id: [number, string]; check_in: string; check_out: string | false; worked_hours: number };

/** `periodo` = «YYYY-MM» (un mes) o «YYYY» (el año entero: lo usan el evolutivo y los períodos Q1–Q4 y Acumulado). */
export async function getProductividadPuestos(periodo: string): Promise<ProductividadPuestos> {
  const mes = periodo;
  const hoy = getArgentinaTodayIso();
  // El año entero es pesado (~26 mil órdenes): se guarda más tiempo que un mes suelto.
  return withTtlCache(cacheKey('productividad-puestos', { mes, hoy }), mes.includes('-') ? TTL_MS : 5 * 60_000, async () => {
    const [y, m] = mes.split('-').map(Number);
    const inicio = m ? `${mes}-01 0${OFFSET_AR_H}:00:00` : `${y}-01-01 0${OFFSET_AR_H}:00:00`;
    const fin = `${m ? new Date(Date.UTC(y!, m, 1)).toISOString().slice(0, 10) : `${y! + 1}-01-01`} 0${OFFSET_AR_H}:00:00`;
    const { companyId } = await getFronteraCompany();
    // Foto del préstamo de hoy (no frena nada si falla) y lectura de las fotos del período.
    const fotoHoy = registrarFotoPrestamos();
    const diaDesde = inicio.slice(0, 10);
    const diaHasta = fin.slice(0, 10);

    const [ordenes, empleados, deptos, asistencias, foto] = await Promise.all([
      searchReadAll<MoRow>({
        model: 'mrp.production',
        domain: [
          ['state', '=', 'done'],
          ['company_id', '=', companyId],
          ['date_finished', '>=', inicio],
          ['date_finished', '<', fin],
          // Solo producto terminado de Living y Colchones: los semielaborados (PI…) no cuentan y son ~80% de las órdenes del año.
          // Más los bloques de poliéster, que llevan el tiempo del espumado.
          '|',
          '|',
          ['x_studio_categoria_producto_r.complete_name', '=ilike', 'sill%'],
          ['x_studio_categoria_producto_r.complete_name', '=ilike', 'colchones%'],
          ['x_studio_categoria_producto_r.complete_name', '=ilike', CATEGORIA_BLOQUE_POLIESTER],
        ],
        fields: ['date_finished', 'estimated_time', 'product_qty', 'product_id', 'x_studio_categoria_producto_r'],
      }),
      // Incluye dados de baja: sus horas de meses anteriores tienen que contar.
      searchReadAll<EmpleadoRow>({
        model: 'hr.employee',
        domain: [['active', 'in', [true, false]]],
        fields: ['name', 'job_id', 'department_id'],
      }),
      searchReadAll<DeptoRow>({ model: 'hr.department', domain: [], fields: ['complete_name', 'manager_id'] }),
      searchReadAll<AsistenciaRow>({
        model: 'hr.attendance',
        domain: [
          ['check_in', '>=', inicio],
          ['check_in', '<', fin],
        ],
        fields: ['employee_id', 'check_in', 'check_out', 'worked_hours'],
      }),
      leerPrestamos(diaDesde, diaHasta),
    ]);
    const feriados = new Set(Object.keys(await getFeriadosConNombre().catch(() => ({}) as Record<string, string>)));

    const produccion = new Map<string, ProduccionDia>();
    let ordenesSinSector = 0;
    for (const o of ordenes) {
      const categoria = o.x_studio_categoria_producto_r ? o.x_studio_categoria_producto_r[1] : '';
      if (esSemielaborado(categoria)) continue;
      const sector = sectorDeCategoria(categoria);
      if (!sector) {
        ordenesSinSector += 1;
        continue;
      }
      const dia = diaArgentina(o.date_finished);
      const sospechoso = o.estimated_time / (o.product_qty || 1) > HS_UNIDAD_SOSPECHOSA;
      const clave = `${dia}|${sector}|${o.product_id[0]}|${sospechoso}`;
      let f = produccion.get(clave);
      if (!f) produccion.set(clave, (f = { dia, sector, producto: o.product_id[1], ordenes: 0, cantidad: 0, horas: 0, sinTiempo: 0, sospechoso }));
      f.ordenes += 1;
      f.cantidad += o.product_qty;
      f.horas += o.estimated_time;
      if (!o.estimated_time) f.sinTiempo += 1;
    }

    const personas = new Map<number, PersonaProductividad>();
    for (const e of empleados) {
      if (!e.job_id || !e.department_id) continue;
      const puesto = e.job_id[1].trim();
      const lider = /^l[ií]der$/i.test(puesto);
      if (!lider && !/^(colaborador nivel [1-5]|responsable operativo)$/i.test(puesto)) continue;
      const sector = sectorDeDepartamento(e.department_id[1]);
      if (!sector) continue;
      const departamento = e.department_id[1].split(' / ').at(-1)!;
      personas.set(e.id, { id: e.id, nombre: e.name, puesto, sector, departamento, lider, horas: {}, sinSalida: [] });
    }
    for (const a of asistencias) {
      const p = personas.get(a.employee_id[0]);
      if (!p) continue;
      const dia = diaArgentina(a.check_in);
      if (!a.check_out) p.sinSalida.push(dia);
      else {
        // Solo cuenta lo fichado entre las 6:00 y las 18:00 (salvo sábados, domingos y feriados: todo es extra).
        const ent = aHoraArgentina(a.check_in);
        const sal = aHoraArgentina(a.check_out);
        const salidaSeg = sal.fecha === ent.fecha ? sal.seg : 86_400;
        p.horas[dia] = (p.horas[dia] ?? 0) + horasEnVentana(ent.fecha, ent.seg, salidaSeg, feriados);
      }
    }

    const responsables: Record<Sector, string[]> = { living: [], colchones: [], apoyo: [] };
    for (const d of deptos) {
      const sector = sectorDeDepartamento(d.complete_name);
      if (!sector || !d.manager_id) continue;
      const texto = `${d.manager_id[1]} (${d.complete_name.split(' / ').at(-1)})`;
      responsables[sector].push(texto);
    }

    await fotoHoy;
    const { personas: conPrestamos, resumen } = aplicarPrestamos([...personas.values()], foto.filas, foto.fotos);
    const prestamos: ResumenPrestamos = { ...resumenVacio(foto.disponible), ...resumen, primeraFoto: foto.primeraFoto, diasConFoto: foto.fotos.size };

    return {
      mes,
      hoy,
      produccion: [...produccion.values()],
      // Solo quienes fichan en el mes: las bajas viejas no aportan.
      personas: conPrestamos.filter((p) => Object.keys(p.horas).length > 0 || p.sinSalida.length > 0),
      responsables,
      ordenesSinSector,
      prestamos,
    };
  });
}
