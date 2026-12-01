import type { HorasExtrasResult } from '@/lib/odoo/rrhh-horas-extras';

const COLOR_ENCABEZADO = 'FFE8EEF6';
const EXCEPCION: Record<string, string> = { no_cobra: 'No cobra', solo_sabados: 'Solo sábados' };

/**
 * Excel de RRHH > Horas extras, armado en el navegador (exceljs se carga recién al apretar el botón):
 *  - hoja 1: la matriz persona × día en horas decimales con TOTAL, Base, Calculado y A pagar, como la hoja NOVIEMBRE 2026
 *    del Excel de RRHH, para compararlas mientras dure la transición;
 *  - hoja 2: el detalle día por día (entrada, salida, registros, si cuenta y por qué no).
 */
export async function descargarExcelHorasExtras(data: HorasExtrasResult) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Frontera Living';
  wb.created = new Date();
  const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

  const matriz = wb.addWorksheet('Matriz');
  const encabezado = ['Legajo', 'Nombre', 'Centro de costo', ...data.fechas.map(fechaCorta), 'TOTAL (días que cuentan)', 'Base', 'Excepción', 'Calculado', 'A pagar', 'Ajuste: motivo'];
  matriz.addRow(encabezado);
  for (const r of data.rows) {
    matriz.addRow([
      r.legajo ?? '',
      r.nombre,
      r.centroCosto,
      ...r.dias.map((d) => (d.segundos > 0 ? d.horas : '')),
      r.horasExactas,
      r.base,
      r.mensualizado ? 'Mensualizado' : r.excepcion ? EXCEPCION[r.excepcion.tipo] : '',
      r.calculado,
      r.aPagar,
      r.ajuste?.motivo ?? '',
    ]);
  }
  matriz.addRow([]);
  matriz.addRow(['', 'Total', '', ...data.fechas.map(() => ''), data.totales.horasExactas, '', '', data.totales.calculado, data.totales.aPagar]);

  const detalle = wb.addWorksheet('Detalle por día');
  detalle.addRow(['Legajo', 'Nombre', 'Fecha', 'Tipo de día', 'Entrada', 'Salida', 'Registros', 'Tiempo extra (hh:mm)', 'Tiempo extra (h)', 'Cuenta', 'Motivo', 'Llegó tarde (min)']);
  const tipoTexto = { habil: 'Hábil', sabado: 'Sábado', domingo: 'Domingo', feriado: 'Feriado' } as const;
  for (const r of data.rows) {
    for (const d of r.dias) {
      if (d.registros === 0) continue;
      const mm = Math.round(d.segundos / 60);
      detalle.addRow([
        r.legajo ?? '',
        r.nombre,
        `${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)}/${d.fecha.slice(0, 4)}`,
        tipoTexto[d.tipo],
        d.entrada ?? '',
        d.salida ?? '',
        d.registros,
        `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`,
        d.horas,
        d.cuenta ? 'SI' : 'NO',
        d.motivo ?? '',
        d.tardeMin || '',
      ]);
    }
  }

  for (const ws of [matriz, detalle]) {
    const fila = ws.getRow(1);
    fila.font = { bold: true };
    fila.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ENCABEZADO } };
    ws.views = [{ state: 'frozen', xSplit: ws === matriz ? 2 : 0, ySplit: 1 }];
    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 32 : i === 2 && ws === matriz ? 18 : ws === matriz && i > 2 ? 8 : 14;
    });
  }
  detalle.getColumn(11).width = 48;

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `horas-extras-${data.desde}_${data.hasta}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
