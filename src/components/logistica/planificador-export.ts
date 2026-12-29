import type ExcelJS from 'exceljs';
import { economia, m3De, separarPorDisponibilidad, type Camion, type DiferenciaLinea, type Faltante } from '@/lib/planificador-cargas';
import type { PlanificadorData } from '@/lib/odoo/logistica-planificador';

/** Excel del Planificador de cargas: la propuesta que se ve en pantalla, con todas las filas y cantidades numéricas. */

type Celda = string | number | null;
const r2 = (v: number | null) => (v === null ? null : Number(v.toFixed(2)));
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : null);

function hoja(wb: ExcelJS.Workbook, nombre: string, cabecera: string[], filas: Celda[][]) {
  const ws = wb.addWorksheet(nombre);
  const h = ws.addRow(cabecera);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  });
  for (const f of filas) ws.addRow(f);
  ws.columns.forEach((c, i) => {
    c.width = Math.min(48, Math.max(12, cabecera[i]!.length + 2, ...filas.slice(0, 200).map((f) => String(f[i] ?? '').length + 1)));
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

export interface ExportPlan {
  datos: PlanificadorData;
  escenario: string;
  parametros: [string, string | number][];
  camiones: Camion[];
  comparacion: DiferenciaLinea[];
  faltantes: Faltante[];
  motivos: Record<string, string>;
}

export async function exportarPlan({ datos: d, escenario, parametros, camiones, comparacion, faltantes, motivos }: ExportPlan) {
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook();
  hoja(wb, 'Parámetros', ['Concepto', 'Valor'], [
    ['Escenario', escenario],
    ['Datos de Odoo del', new Date(d.generado).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })],
    ...parametros,
    ['Tarifa ideal LOG 03 (Benetti, $/km)', d.tarifaIdeal],
    ['Nota', 'Simulación. No es una carga confirmada ni una reserva en Odoo. Importes sin IVA.'],
  ]);
  hoja(wb, 'Camiones', ['Camión', 'Día', 'Zona', 'm³', 'm³ en stock', 'm³ sujetos a OP', 'Unidades', 'Mercadería nueva sin IVA', 'Recargo nuevo sin IVA', 'Total sin IVA', 'Ya facturado (mercadería)', 'Km ideales LOG 03', 'Costo ideal LOG 03'],
    camiones.map((c) => {
      const e = economia(c.items, d.tarifaIdeal);
      const s = separarPorDisponibilidad(c.items);
      return [c.id, fecha(c.dia), c.zona, r2(c.m3), r2(m3De(s.listo)), r2(m3De(s.condicionado)), c.items.reduce((a, i) => a + i.cantidad, 0), r2(e.mercaderia), r2(e.recargo), r2(e.total), r2(e.valorYaFacturado), r2(e.kmIdeal), r2(e.costoIdeal)];
    }));
  hoja(wb, 'Detalle', ['Camión', 'Día', 'Zona', 'Cliente', 'Localidad', 'Región', 'Pedido', 'Fecha del pedido', 'Remito Odoo', 'Producto', 'Cantidad', 'En stock', 'Sujeto a OP', 'OP', 'm³', 'Ya facturadas', 'Mercadería unit.', 'Recargo unit.', 'Mercadería nueva', 'Recargo nuevo', 'Costo ideal LOG 03'],
    camiones.flatMap((c) => c.items.map((i): Celda[] => {
      const e = economia([i], d.tarifaIdeal);
      const op = i.partes.filter((p) => p.op);
      const futuro = op.reduce((a, p) => a + p.cantidad, 0);
      return [c.id, fecha(c.dia), c.zona, i.linea.cliente, i.linea.ciudad, i.linea.region, i.linea.pedido, fecha(i.linea.fecha), i.linea.remitos.join(', '), i.linea.producto, i.cantidad, i.cantidad - futuro, futuro, op.map((p) => `${p.op} (${fecha(p.fecha)})`).join(', '), r2(i.cantidad * i.linea.vol), i.yaFacturadas, r2(i.linea.precio), r2(i.linea.recargo), r2(e.mercaderia), r2(e.recargo), r2(e.costoIdeal)];
    })));
  hoja(wb, 'FIFO vs consolidado', ['Efecto del consolidado', 'Pedido', 'Fecha del pedido', 'Cliente', 'Zona', 'Producto', 'Unidades', ...d.dias.map((x) => `FIFO ${fecha(x)}`), ...d.dias.map((x) => `Consolidado ${fecha(x)}`)],
    comparacion.map((x) => [x.efecto === 'adelanta' ? 'Adelanta' : 'Posterga', x.linea.pedido, fecha(x.linea.fecha), x.linea.cliente, x.linea.zona, x.linea.producto, x.unidades, ...x.a, ...x.b]));
  hoja(wb, 'Faltantes', ['Producto', 'Unidades', 'm³', 'Pedidos', 'Zonas', 'OP abiertas fuera del horizonte'],
    faltantes.map((f) => [f.producto, f.unidades, r2(f.m3), f.pedidos, f.zonas.map((z) => `${z.zona} ${z.m3.toFixed(1)}`).join(', '), f.ops.map((o) => `${o.nombre} · ${o.cantidad} u. · ${fecha(o.fecha) ?? 'sin planificar'}`).join(', ')]));
  hoja(wb, 'Afuera de la propuesta', ['Motivo', 'Pedido', 'Remito', 'Carga', 'Cliente', 'Localidad', 'Región', 'Producto', 'Cantidad', 'm³'],
    d.excluidas.map((x) => [motivos[x.motivo] ?? x.motivo, x.pedido, x.remito, x.carga ?? null, x.cliente, x.ciudad, x.region, x.producto, x.cantidad, r2(x.m3)]));

  const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `planificador-cargas-${d.hoy}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
