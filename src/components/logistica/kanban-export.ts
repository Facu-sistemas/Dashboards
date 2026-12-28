import type ExcelJS from 'exceljs';
import { ETIQUETA_CLASE } from '@/lib/kanban-cobertura';
import type { PropuestaKanbanData } from '@/lib/odoo/logistica-kanban-propuesta';

/** Excel de la propuesta de Kanban. Se arma en el navegador con TODAS las filas (sin paginar), con cantidades numéricas. */

const banda = (row: ExcelJS.Row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  });
};

function hoja(wb: ExcelJS.Workbook, nombre: string, cabecera: string[], filas: (string | number | null)[][]) {
  const ws = wb.addWorksheet(nombre);
  banda(ws.addRow(cabecera));
  for (const f of filas) ws.addRow(f);
  ws.columns.forEach((c, i) => {
    c.width = Math.min(48, Math.max(12, cabecera[i]!.length + 2, ...filas.slice(0, 200).map((f) => String(f[i] ?? '').length + 1)));
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return ws;
}

export async function exportarPropuestaKanban(d: PropuestaKanbanData) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const r = d.resumen;
  const p = d.parametros;

  hoja(wb, 'Parámetros', ['Concepto', 'Valor'], [
    ['Corte', d.corte],
    ['Ventana de demanda (días corridos, incluye el corte)', p.ventanaDias],
    ['Percentil de punto de pedido y máximo', p.percentil],
    ['Reposición L por defecto (días, supuesto de piloto)', p.leadDefectoDias],
    ...p.leadPorModelo.map((l) => [`Reposición L · ${l.patron} (días, supuesto de piloto)`, l.dias] as [string, number]),
    ['Objetivo de cobertura de demanda elegible (%)', p.objetivoCoberturaPct],
    ['Cupo Kanban (unidades)', p.cupo],
    ['SKU propuestos', r.nPropuestos],
    ['Suma de máximos propuestos', r.sumaMaximos],
    ['Uso del cupo (%)', r.usoCupoPct == null ? null : Number(r.usoCupoPct.toFixed(2))],
    ['Plazas libres', r.plazasLibres],
    ['Cobertura de demanda elegible (%)', r.coberturaElegiblePct == null ? null : Number(r.coberturaElegiblePct.toFixed(2))],
    ['Cobertura de demanda total (%)', r.coberturaTotalPct == null ? null : Number(r.coberturaTotalPct.toFixed(2))],
    ['Altas a evaluar', r.altas],
    ['Bajas a evaluar', r.bajas],
    ['Nota', 'Niveles propuestos, no aprobados. Solo propone: no modifica MTO, rutas ni fichas de Odoo.'],
  ]);

  const cab = ['Producto', 'Subcategoría', 'Política actual', 'Política recomendada', 'Acción', 'Demanda 90 d', 'Media diaria (un/día)', 'Clientes 12 m', 'Clasificación', 'L reposición (d)', 'Fuente de L', 'Stock físico', 'Posición', 'Seguridad', 'Punto de pedido', 'Máximo', 'Motivo'];
  const fila = (f: PropuestaKanbanData['filas'][number]) => [
    f.nombre,
    f.categoria,
    f.kanban ? 'Kanban' : 'No Kanban',
    f.propuesto ? 'Kanban' : 'No Kanban',
    f.accion ?? '',
    Math.round(f.demanda90),
    Number(f.mediaDiaria.toFixed(4)),
    f.nClientes12m,
    ETIQUETA_CLASE[f.clase],
    f.leadDias,
    f.leadOrigen,
    f.stock,
    f.posicion,
    f.niveles.conNivel ? f.niveles.seguridad : null,
    f.niveles.conNivel ? f.niveles.puntoPedido : null,
    f.niveles.conNivel ? f.niveles.maximo : null,
    f.motivo,
  ];
  const propuestos = d.filas.filter((f) => f.propuesto);
  hoja(wb, 'Kanban propuesto', cab, propuestos.map(fila));
  hoja(wb, 'Altas y bajas', cab, d.filas.filter((f) => f.accion && f.accion !== 'Mantener').map(fila));
  hoja(
    wb,
    'Exclusivos',
    ['Producto', 'Política actual', 'Clasificación', 'Origen', 'Cliente / grupo principal', 'Demanda 90 d', 'Media diaria (un/día)', 'Clientes 12 m', 'Concentración (%)', 'Motivo'],
    d.exclusivos.map((e) => [e.nombre, e.kanban ? 'Kanban' : 'No Kanban', ETIQUETA_CLASE[e.clase], e.origen === 'manual' ? 'Manual' : 'Inferido', e.clientePrincipal ?? '', Math.round(e.demanda90), Number(e.flujoDiario.toFixed(4)), e.nClientes12m, e.concentracion == null ? null : Number(e.concentracion.toFixed(1)), e.motivo])
  );

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `kanban-propuesta-${d.corte}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
