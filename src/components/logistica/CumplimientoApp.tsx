import { useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import DemoraDespachoSection from '@/components/logistica/DemoraDespachoSection';
import PeriodPicker, { periodoActual } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';

/**
 * Logística > Cumplimiento de entrega: LOG 05 · demora logística de despacho, desde que la unidad tiene stock apto y demanda
 * confirmada hasta su despacho. El tiempo de pedido a remito y el plazo de producción están en Producción > Entrega producción.
 */
function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;

  return (
    <div className="mb-8 flex flex-col gap-6">
      <PeriodPicker nMeses={nMeses} periodo={per} onChange={setPer} anio={year} onAnioChange={setYear} />
      <DemoraDespachoSection year={year} periodo={per} nMeses={nMeses} />
    </div>
  );
}

export default function CumplimientoApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
