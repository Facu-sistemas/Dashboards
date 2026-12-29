import type ExcelJS from 'exceljs';
import { ETIQUETA_CLASE } from '@/lib/kanban-cobertura';
import type { EscenarioKanban } from '@/lib/kanban-propuesta';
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

export async function exportarPropuestaKanban(d: PropuestaKanbanData, escenario: EscenarioKanban) {
  const res = escenario === 'ampliado' ? d.ampliado : d;
  const nombre = (e: EscenarioKanban) => (e === 'ampliado' ? 'Propios y exclusivos' : 'Solo propios');
  const r2 = (v: number | null) => (v == null ? null : Number(v.toFixed(2)));
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const r = res.resumen;
  const p = d.parametros;

  hoja(wb, 'Parámetros', ['Concepto', 'Valor'], [
    ['Escenario elegido', nombre(escenario)],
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
    ['Plazas que faltan para el objetivo', r.brechaPlazas],
    ['Semanas mínimas con pedidos para dar de alta un exclusivo (de 13)', p.semanasMinExclusivo],
    ['Nota', 'Niveles propuestos, no aprobados. Solo propone: no modifica MTO, rutas ni fichas de Odoo.'],
  ]);

  hoja(wb, 'Escenarios', ['Escenario', 'SKU', 'Demanda cubierta 90 d', 'Demanda total 90 d', 'Cobertura total (%)', 'Demanda elegible del escenario', 'Cobertura elegible (%) · no comparable entre filas', 'Suma de máximos', 'Cupo', 'SKU mantenidos por decisión aparte', 'Plazas de los mantenidos aparte'], [
    ['Kanban actual', d.actual.nSku, d.actual.demandaCubierta, d.actual.demandaTotal, r2(d.actual.coberturaTotalPct), null, null, d.actual.sumaMaximos, p.cupo, null, null],
    ...(['propios', 'ampliado'] as const).map((e) => {
      const x = (e === 'ampliado' ? d.ampliado : d).resumen;
      return [nombre(e), x.nPropuestos, x.demandaCubierta, x.demandaTotal, r2(x.coberturaTotalPct), x.demandaElegible, r2(x.coberturaElegiblePct), x.sumaMaximos, x.cupo, x.mantenidosAparte, x.maximosAparte];
    }),
  ]);

  const cab = ['Producto', 'Subcategoría', 'Política actual', 'Política recomendada', 'Acción', 'Demanda 90 d', 'Media diaria (un/día)', 'Clientes 12 m', 'Clasificación', 'Cliente principal', 'Concentración (%)', 'Días con demanda (de 90)', 'Semanas con demanda (de 13)', 'L reposición (d)', 'Fuente de L', 'Stock físico', 'Posición', 'Seguridad', 'Punto de pedido', 'Máximo', 'Motivo'];
  const fila = (f: PropuestaKanbanData['filas'][number]) => [
    f.nombre,
    f.categoria,
    f.kanban ? 'Kanban' : 'No Kanban',
    f.propuesto || f.accion === 'Mantener (decisión)' ? 'Kanban' : 'No Kanban',
    f.accion ?? '',
    Math.round(f.demanda90),
    Number(f.mediaDiaria.toFixed(4)),
    f.nClientes12m,
    ETIQUETA_CLASE[f.clase],
    f.clientePrincipal ?? '',
    f.concentracion == null ? null : Number(f.concentracion.toFixed(1)),
    f.diasConDemanda,
    f.semanasConDemanda,
    f.leadDias,
    f.leadOrigen,
    f.stock,
    f.posicion,
    f.niveles.conNivel ? f.niveles.seguridad : null,
    f.niveles.conNivel ? f.niveles.puntoPedido : null,
    f.niveles.conNivel ? f.niveles.maximo : null,
    f.motivo,
  ];
  const propuestos = res.filas.filter((f) => f.propuesto);
  hoja(wb, 'Kanban propuesto', cab, propuestos.map(fila));
  hoja(wb, 'Altas y bajas', cab, res.filas.filter((f) => f.accion && f.accion !== 'Mantener').map(fila));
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
  a.download = `kanban-propuesta-${escenario}-${d.corte}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
