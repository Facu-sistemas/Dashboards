import { useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import PedidoRemitoSection from '@/components/logistica/PedidoRemitoSection';
import ProduccionPlazoSection from '@/components/logistica/ProduccionPlazoSection';
import DemoraDespachoSection from '@/components/logistica/DemoraDespachoSection';
import { idxsForPeriodo, periodoActual } from '@/components/gerencia/PeriodPicker';
import { usePeriodoGerenciaDeUrl } from '@/lib/mes-desde-url';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Logística > Cumplimiento de entrega: dos relojes independientes.
 *  - Arriba, tiempo total de pedido a remito (experiencia del cliente; no es responsabilidad exclusiva de Logística) y entregas de producción fuera de plazo.
 *  - Abajo, LOG 05 · demora logística de despacho: desde que la unidad tiene stock apto y demanda confirmada hasta su despacho.
 * El bloque anterior de "Producción a remito" (fin de fabricación a remito) se reemplazó por LOG 05.
 */
function Inner() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [per, setPer] = useState(periodoActual);
  usePeriodoGerenciaDeUrl(setYear, setPer);
  const nMeses = year === thisYear ? new Date().getMonth() + 1 : 12;
  const idxs = idxsForPeriodo(per, nMeses);
  const desde = idxs.length ? Math.min(...idxs) : 0;
  const hasta = idxs.length ? Math.max(...idxs) : 0;
  const etiqueta = (i: number) => `${MESES[i]} ${String(year).slice(2)}`;
  const periodoTxt = desde === hasta ? etiqueta(desde) : `${etiqueta(desde)} a ${etiqueta(hasta)}`;

  return (
    <div className="mb-8 flex flex-col gap-6">
      <PedidoRemitoSection year={year} onYearChange={setYear} periodo={per} onPeriodoChange={setPer} nMeses={nMeses} />
      <ProduccionPlazoSection year={year} desde={desde} hasta={hasta} periodoTxt={periodoTxt} />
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
