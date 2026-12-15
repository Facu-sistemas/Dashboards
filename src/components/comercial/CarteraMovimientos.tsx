import { useState } from 'react';
import { detalleMovimiento, detalleNeto, type CarteraRecord, type MovimientoMes, type TipoMov } from './cartera-clientes-calc';
import { BotonNumero, Detalle, Encabezado, Panel, colorNeto, conSigno, type Columna, type DetalleInfo } from './CarteraPiezas';

interface Props {
  movs: MovimientoMes[];
  byClient: Map<number, CarteraRecord[]>;
  clients: string[];
  vendors: string[];
  anio: number;
  /** Meses del período elegido, para resaltarlos. */
  meses: number[];
  fuente: string;
  periodoActivo: number;
  umbralDormido: number;
}

const ORDEN: TipoMov[] = ['altas', 'react', 'bdorm', 'bperd'];

export default function CarteraMovimientos({ movs, byClient, clients, vendors, anio, meses, fuente, periodoActivo, umbralDormido }: Props) {
  const [sel, setSel] = useState<{ key: string; tipo: TipoMov | 'neto' } | null>(null);
  const selMov = sel ? movs.find((m) => m.key === sel.key) : undefined;

  const montoCierre = { monto: `Monto ${periodoActivo} días`, montoTip: `Compras de los ${periodoActivo} días anteriores al cierre.` };
  const tipos: Record<TipoMov, { nombre: string; color: string; signo: string; sub: string; monto: string; montoTip: string }> = {
    altas: { nombre: 'Altas', color: 'text-status-green', signo: '+', sub: 'Primera vez que cumplen la regla de cliente activo.', ...montoCierre },
    react: { nombre: 'Reactivados', color: 'text-status-green', signo: '+', sub: 'Ya habían sido activos y volvieron.', ...montoCierre },
    bdorm: {
      nombre: 'Dejan de ser activos',
      color: 'text-status-yellow',
      signo: '−',
      sub: 'Eran activos al inicio del mes y ya no cumplen la regla.',
      monto: `Monto ${periodoActivo} días al inicio`,
      montoTip: `Compras de los ${periodoActivo} días anteriores al inicio del mes, cuando todavía era activo.`,
    },
    bperd: {
      nombre: 'Pasan a perdido',
      color: 'text-status-red',
      signo: '',
      sub: `Superaron los ${umbralDormido} días sin comprar.`,
      monto: 'Monto histórico',
      montoTip: 'Todas sus compras hasta el cierre.',
    },
  };

  const cols: Columna[] = [
    { label: 'Mes', tip: 'Mes calendario; el mes en curso cierra en la fecha de corte.' },
    { label: 'Activos al inicio', tip: 'Clientes activos al cierre del mes anterior.' },
    {
      label: '+ Altas',
      color: 'text-status-green',
      tip: 'Entraron y es la primera vez que cumplen la regla de activo. Se miran los cierres de mes desde que Odoo tiene un período completo de compras.',
    },
    { label: '+ Reactivados', color: 'text-status-green', tip: 'Entraron y ya habían sido activos en algún cierre anterior.' },
    {
      label: '− Dejan de ser activos',
      color: 'text-status-yellow',
      tip: `Activos al inicio que ya no cumplen la regla: pasaron ${periodoActivo} días sin comprar o quedaron bajo el monto mínimo.`,
    },
    {
      label: 'Pasan a perdido',
      color: 'text-status-red',
      tip: `Superaron los ${umbralDormido} días sin comprar durante el mes. No restan: ya habían salido de activos.`,
    },
    { label: 'Activos al cierre', tip: 'Inicio + altas + reactivados − los que dejan de ser activos.' },
    { label: 'Neto', tip: 'Activos al cierre menos activos al inicio. Tocalo para verlo por vendedor.' },
  ];

  let info: DetalleInfo | null = null;
  if (sel && selMov) {
    if (sel.tipo === 'neto') {
      const { altas, react, bdorm } = selMov.ids;
      info = {
        titulo: `Neto por vendedor · ${selMov.label} · ${conSigno(selMov.neto)}`,
        sub: `Entran ${altas.length + react.length} (${altas.length} altas y ${react.length} reactivados) y salen ${bdorm.length}. Tocá un vendedor para ver sus clientes.`,
        monto: `Monto ${periodoActivo} días`,
        montoTip: `Compras de ${periodoActivo} días: al cierre para los que entran, al inicio del mes para los que salen.`,
        filas: detalleNeto(selMov, byClient),
        porVendedor: true,
      };
    } else {
      const t = tipos[sel.tipo];
      const filas = detalleMovimiento(selMov, sel.tipo, byClient);
      info = { titulo: `${t.nombre} · ${selMov.label} · ${filas.length} clientes`, sub: t.sub, monto: t.monto, montoTip: t.montoTip, filas };
    }
  }

  const boton = (m: MovimientoMes, tipo: TipoMov | 'neto', texto: string, color: string, nombre: string) => {
    const activo = sel?.key === m.key && sel.tipo === tipo;
    return <BotonNumero texto={texto} color={color} activo={activo} etiqueta={`${nombre} · ${m.label}`} onClick={() => setSel(activo ? null : { key: m.key, tipo })} />;
  };

  return (
    <Panel
      titulo="Matriz de movimientos de clientes activos"
      fuente={fuente}
      periodo={`cada mes de ${anio}`}
      logica={`cierre = inicio + altas + reactivados − los que dejan de ser activos. Perdido: más de ${umbralDormido} días sin comprar; no resta porque ya había salido.`}
    >
      {movs.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">Todavía no hay movimientos en {anio}.</p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <Encabezado cols={cols} />
              <tbody>
                {movs.map((m) => (
                  <tr key={m.key} className="border-b border-slate-800/70">
                    <th scope="row" className={`p-2 text-left ${meses.includes(m.mes) ? 'font-bold text-brand-400' : 'font-medium text-slate-200'}`}>
                      {m.label}
                    </th>
                    <td className="p-2 text-right tabular-nums text-slate-300">{m.inicio}</td>
                    {ORDEN.map((tipo) => (
                      <td key={tipo} className="p-1.5 text-right">
                        {boton(m, tipo, `${m.ids[tipo].length ? tipos[tipo].signo : ''}${m.ids[tipo].length}`, tipos[tipo].color, tipos[tipo].nombre)}
                      </td>
                    ))}
                    <td className="p-2 text-right font-semibold tabular-nums text-slate-100">{m.cierre}</td>
                    <td className="p-1.5 text-right">{boton(m, 'neto', conSigno(m.neto), colorNeto(m.neto), 'Neto')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {info ? (
            <Detalle info={info} clients={clients} vendors={vendors} onClose={() => setSel(null)} />
          ) : (
            <p className="mt-4 text-sm text-slate-400">Tocá cualquier número de la matriz para ver el detalle de los clientes.</p>
          )}
        </>
      )}
    </Panel>
  );
}
