import type { OdooDomain, OdooReadGroupResult, ReadGroupParams, SearchReadParams } from '@/lib/odoo/types';

/**
 * Odoo de mentira para el modo demo: inventa filas a partir del NOMBRE de cada campo (fechas, importes, cantidades,
 * relaciones many2one...). Es determinista (mismos datos en cada recarga) pero no respeta filtros ni coherencia entre
 * modelos: sirve para que las pantallas muestren "algo" con forma de dato real, no para validar números.
 * Si una pantalla no se ve bien con estos datos, ajustar acá la heurística del campo que corresponda.
 */

function semilla(texto: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 100000) / 100000;
  };
}

const PRODUCTOS = ['Colchón Resorte 140x190', 'Colchón Espuma 190x80', 'Sommier 160x200', 'Sillón Chesterfield 3 cuerpos', 'Almohada Viscoelástica', 'Colchón Pillow Top 200x200', 'Base Sommier 100x190', 'Sillón Reclinable', 'Cubrecolchón Impermeable', 'Colchón Infantil 80x190'];
const CLIENTES = ['Hogar Sur S.A.', 'Mueblería del Plata', 'Casa Aurora', 'Distribuidora Norte', 'Descanso Total', 'Muebles Rivadavia', 'Colchonería Central', 'Blanquería Andina', 'Comercial Pampa', 'Dormir Bien S.R.L.'];
const PERSONAS = ['Lucía Fernández', 'Martín Gómez', 'Sofía Rodríguez', 'Diego Pérez', 'Camila Torres', 'Julián Díaz', 'Valentina López', 'Nicolás Romero'];
const SECTORES = ['Espumado', 'Corte', 'Costura', 'Armado', 'Embalaje', 'Carpintería', 'Tapicería', 'Logística'];
const ETAPAS = ['Nuevo', 'En proceso', 'Terminado', 'Pendiente'];

function nombresPara(campo: string, modelo: string): string[] {
  const c = `${campo} ${modelo}`.toLowerCase();
  if (/product|producto|template/.test(c)) return PRODUCTOS;
  if (/partner|customer|cliente|vendor|proveedor|commercial/.test(c)) return CLIENTES;
  if (/employee|empleado|user|responsable|technician|tecnico|create_uid|write_uid/.test(c)) return PERSONAS;
  if (/department|workcenter|sector|categ|stage|team|location|warehouse/.test(c)) return SECTORES;
  return ETAPAS;
}

const FECHA_HORA = /(^|_)(create_date|write_date|date_start|date_finished|date_planned\w*|date_deadline|planning_date|check_in|check_out|datetime|date_order|date_approve|scheduled_date|date_done|request_date|schedule_date|close_date)$|_datetime$/;
const FECHA = /(^|_)(date|fecha|deadline|day|month)(_|$)|_date$|^date/;
const MONEDA = /(amount|total|price|cost|costo|precio|subtotal|balance|residual|monto|importe|untaxed|tax|margin|revenue|debit|credit|value)/;
const CANTIDAD = /(qty|quantity|cantidad|count|units|uom|stock|reserved|demand|done|available|produced)/;
const MEDIDA = /(hours|horas|duration|days|dias|weight|peso|volume|volumen|minutes|time|delay|percent|pct|rate|ratio|score)/;
const ESTADO = /(^state$|^status$|_state$|^stage$)/;

function haceDias(rnd: () => number, max = 90): Date {
  const d = new Date();
  d.setDate(d.getDate() - Math.floor(rnd() * max));
  d.setHours(7 + Math.floor(rnd() * 10), Math.floor(rnd() * 60), 0, 0);
  return d;
}
const pad = (n: number) => String(n).padStart(2, '0');
const aFecha = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aFechaHora = (d: Date) => `${aFecha(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

function valorCampo(modelo: string, campo: string, i: number, rnd: () => number): unknown {
  if (campo === 'id') return i + 1;
  if (campo === 'active') return true;
  if (campo === 'display_name' || campo === 'name' || campo === 'complete_name' || campo === 'default_code' || campo === 'barcode') {
    if (campo === 'default_code') return `COD-${1000 + i}`;
    if (campo === 'barcode') return `${7790000000000 + i}`;
    const lista = nombresPara('name', modelo);
    return `${lista[i % lista.length]}${modelo.includes('order') || modelo.includes('picking') || modelo.includes('production') || modelo.includes('move') ? ` #${1000 + i}` : ''}`;
  }
  if (/_ids$/.test(campo)) return [];
  if (/_id$/.test(campo) || /^(partner|product|company|currency|user|employee|department|location|picking_type|categ|uom|workcenter|warehouse)\w*$/.test(campo)) {
    if (/currency/.test(campo)) return [19, 'ARS'];
    if (/company/.test(campo)) return [1, 'Frontera Living'];
    const lista = nombresPara(campo, modelo);
    const n = Math.floor(rnd() * lista.length);
    return [n + 1, lista[n]];
  }
  if (FECHA_HORA.test(campo)) return aFechaHora(haceDias(rnd));
  if (FECHA.test(campo)) return aFecha(haceDias(rnd));
  if (ESTADO.test(campo)) return ['done', 'posted', 'sale', 'confirmed', 'progress'][Math.floor(rnd() * 5)];
  if (/^(is_|has_|can_|use_)/.test(campo)) return rnd() > 0.5;
  if (MONEDA.test(campo)) return Math.round((20000 + rnd() * 480000) * 100) / 100;
  if (CANTIDAD.test(campo)) return Math.round(1 + rnd() * 49);
  if (MEDIDA.test(campo)) return Math.round(rnd() * 800) / 10;
  if (/(^|_)(priority|sequence|color)$/.test(campo)) return Math.floor(rnd() * 3);
  return false; // lo que Odoo devuelve para un campo vacío
}

const CAMPOS_BASE = ['id', 'name', 'display_name', 'create_date', 'write_date', 'state', 'partner_id', 'product_id', 'amount_total', 'product_qty', 'date'];

const FILAS_POR_MODELO = 60;

function limpiarCampo(f: string): string {
  // "alias:sum(campo)" | "campo:sum" | "campo:month" | "campo"
  const m = f.match(/^(\w+):\w+\((\w+)\)$/);
  if (m) return m[2] ?? f;
  return f.split(':')[0] ?? f;
}

export function fakeSearchRead<T extends Record<string, unknown>>(p: SearchReadParams): T[] {
  const campos = (p.fields && p.fields.length ? p.fields : CAMPOS_BASE).map(limpiarCampo);
  const total = Math.min(p.limit ?? FILAS_POR_MODELO, FILAS_POR_MODELO);
  const desde = p.offset ?? 0;
  if (desde > 0) return [];
  const filas: Record<string, unknown>[] = [];
  for (let i = 0; i < total; i++) {
    const fila: Record<string, unknown> = { id: i + 1 };
    for (const c of campos) fila[c] = valorCampo(p.model, c, i, semilla(`${p.model}|${c}|${i}`));
    filas.push(fila);
  }
  return filas as T[];
}

export function fakeSearchCount(_model: string, _domain?: OdooDomain): number {
  return 42;
}

const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];

export function fakeReadGroup(p: ReadGroupParams): OdooReadGroupResult[] {
  const grupo = p.groupBy[0] ?? 'id';
  const partes = grupo.split(':');
  const campoGrupo = partes[0] ?? 'id';
  const gran = partes[1];
  const esFecha = !!gran || FECHA.test(campoGrupo) || FECHA_HORA.test(campoGrupo);
  const cantidad = esFecha ? (gran === 'day' ? 30 : gran === 'week' ? 12 : gran === 'year' ? 3 : 12) : 8;
  const filas: OdooReadGroupResult[] = [];
  for (let i = 0; i < cantidad; i++) {
    const g: OdooReadGroupResult = { __count: 5 + Math.floor(semilla(`${p.model}|n|${i}`)() * 40) };
    if (esFecha) {
      const d = new Date();
      let desde: Date;
      let hasta: Date;
      let etiqueta: string;
      if (gran === 'day') {
        d.setDate(d.getDate() - (cantidad - 1 - i));
        desde = new Date(d);
        hasta = new Date(d);
        etiqueta = `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
      } else if (gran === 'year') {
        desde = new Date(d.getFullYear() - (cantidad - 1 - i), 0, 1);
        hasta = new Date(desde.getFullYear(), 11, 31);
        etiqueta = String(desde.getFullYear());
      } else if (gran === 'week') {
        d.setDate(d.getDate() - 7 * (cantidad - 1 - i));
        desde = new Date(d);
        hasta = new Date(d.getTime() + 6 * 86400000);
        etiqueta = `S${Math.ceil(d.getDate() / 7)} ${d.getFullYear()}`;
      } else {
        desde = new Date(d.getFullYear(), d.getMonth() - (cantidad - 1 - i), 1);
        hasta = new Date(desde.getFullYear(), desde.getMonth() + 1, 0);
        etiqueta = `${MESES[desde.getMonth()]} ${desde.getFullYear()}`;
      }
      g[grupo] = etiqueta;
      g.__range = { [grupo]: { from: aFecha(desde), to: aFecha(hasta) } };
    } else {
      const lista = nombresPara(campoGrupo, p.model);
      const n = i % lista.length;
      g[grupo] = /_id$/.test(campoGrupo) || !/state|status/.test(campoGrupo) ? [i + 1, lista[n]] : ['done', 'posted', 'sale', 'confirmed'][i % 4];
    }
    for (const f of p.fields) {
      const m = f.match(/^(\w+):\w+\((\w+)\)$/);
      const clave = (m ? m[1] : f.split(':')[0]) ?? f;
      const campo = (m ? m[2] : clave) ?? clave;
      if (clave === '__count' || clave === grupo || clave === campoGrupo) continue;
      g[clave] = valorCampo(p.model, campo, i, semilla(`${p.model}|${campo}|g${i}`));
    }
    filas.push(g);
  }
  return filas;
}
