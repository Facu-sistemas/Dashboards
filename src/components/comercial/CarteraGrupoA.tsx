import { useState } from 'react';
import { MESES_MIN_A, detalleNetoA, type GrupoAMes, type TipoA } from './cartera-clientes-calc';
import { BotonNumero, Detalle, Encabezado, Panel, TablaClientes, colorNeto, conSigno, fmtFecha, type Columna, type DetalleInfo } from './CarteraPiezas';

interface Props {
  grupoA: GrupoAMes[];
  clients: string[];
  vendors: string[];
  anio: number;
  meses: number[];
  fuente: string;
  /** Primera compra cargada en Odoo: antes de cumplir un año de historial, la ventana de 12 meses está incompleta. */
  minDate: string;
  periodoActivo: number;
  umbralDormido: number;
}

const MONTO = { monto: 'Ventas 12 meses', montoTip: 'Ventas de los 12 meses anteriores al cierre. Para los que salen del grupo, al inicio del mes.' };

export default function CarteraGrupoA({ grupoA, clients, vendors, anio, meses, fuente, minDate, periodoActivo, umbralDormido }: Props) {
  const [sel, setSel] = useState<{ key: string; tipo: TipoA | 'neto' } | null>(null);
  const selMes = sel ? grupoA.find((g) => g.key === sel.key) : undefined;
  const ultimo = grupoA.find((g) => g.mes === meses[meses.length - 1]) ?? grupoA[grupoA.length - 1];

  const tipos: Record<TipoA, { nombre: string; color: string; signo: string; sub: string }> = {
    entran: { nombre: 'Entran al grupo A', color: 'text-status-green', signo: '+', sub: `Quedan dentro del 80% de las ventas y compran en ${MESES_MIN_A} meses o más.` },
    dejaron: { nombre: 'Salen porque dejaron de comprar', color: 'text-status-red', signo: '−', sub: `Más de ${periodoActivo} días sin comprar.` },
    menos: {
      nombre: 'Salen porque pesan menos',
      color: 'text-status-yellow',
      signo: '−',
      sub: `Siguen comprando, pero otros los superaron o ya no llegan a ${MESES_MIN_A} meses con compra.`,
    },
    comprando: { nombre: 'Clientes A comprando', color: 'text-status-green', signo: '', sub: `Tienen una compra en los últimos ${periodoActivo} días.` },
    dormidos: { nombre: 'Clientes A dormidos', color: 'text-status-yellow', signo: '', sub: `Sin comprar hace ${periodoActivo + 1} a ${umbralDormido} días.` },
    perdidos: { nombre: 'Clientes A perdidos', color: 'text-status-red', signo: '', sub: `Sin comprar hace más de ${umbralDormido} días.` },
  };

  const colsMov: Columna[] = [
    { label: 'Mes', tip: 'Mes calendario; el mes en curso cierra en la fecha de corte.' },
    { label: 'A al inicio', tip: 'Clientes A al cierre del mes anterior.' },
    { label: '+ Entran', color: 'text-status-green', tip: 'Son A al cierre y no lo eran al inicio.' },
    { label: '− Dejaron de comprar', color: 'text-status-red', tip: `Eran A al inicio, ya no lo son y llevan más de ${periodoActivo} días sin comprar.` },
    { label: '− Pesan menos', color: 'text-status-yellow', tip: tipos.menos.sub },
    { label: 'A al cierre', tip: 'Inicio + entran − salen.' },
    { label: 'Neto', tip: 'A al cierre menos A al inicio. Tocalo para verlo por vendedor.' },
  ];
  const colsEstado: Columna[] = [
    { label: 'Cierre', tip: 'Cierre de cada mes; el mes en curso, a la fecha de corte.' },
    { label: 'Comprando', color: 'text-status-green', tip: tipos.comprando.sub },
    {
      label: `Sin comprar ${periodoActivo + 1} a ${umbralDormido} días`,
      color: 'text-status-yellow',
      tip: 'Clientes A dormidos: días desde su última compra hasta el cierre.',
    },
    { label: `Más de ${umbralDormido} días`, color: 'text-status-red', tip: 'Clientes A perdidos: siguen en el grupo por lo que compraron en los 12 meses.' },
    { label: 'Total A', tip: 'Clientes A al cierre.' },
    { label: '% comprando', tip: 'Comprando dividido total A. Es el número del objetivo de clientes A.' },
  ];

  let info: DetalleInfo | null = null;
  if (sel && selMes) {
    if (sel.tipo === 'neto') {
      info = {
        ...MONTO,
        titulo: `Neto por vendedor, grupo A · ${selMes.label} · ${conSigno(selMes.neto)}`,
        sub: `Entran ${selMes.filas.entran.length} y salen ${selMes.filas.dejaron.length + selMes.filas.menos.length}. Tocá un vendedor para ver sus clientes.`,
        filas: detalleNetoA(selMes),
        porVendedor: true,
      };
    } else {
      const filas = selMes.filas[sel.tipo];
      info = { ...MONTO, titulo: `${tipos[sel.tipo].nombre} · ${selMes.label} · ${filas.length} clientes`, sub: tipos[sel.tipo].sub, filas };
    }
  }

  const celda = (g: GrupoAMes, tipo: TipoA) => {
    const t = tipos[tipo];
    const activo = sel?.key === g.key && sel.tipo === tipo;
    return (
      <td key={tipo} className="p-1.5 text-right">
        <BotonNumero
          texto={`${g.filas[tipo].length ? t.signo : ''}${g.filas[tipo].length}`}
          color={t.color}
          activo={activo}
          etiqueta={`${t.nombre} · ${g.label}`}
          onClick={() => setSel(activo ? null : { key: g.key, tipo })}
        />
      </td>
    );
  };
  const mesTh = (g: GrupoAMes) => (
    <th scope="row" className={`p-2 text-left ${meses.includes(g.mes) ? 'font-bold text-brand-400' : 'font-medium text-slate-200'}`}>
      {g.label}
    </th>
  );

  const unAnio = `${Number(minDate.slice(0, 4)) + 1}${minDate.slice(4)}`;
  const incompleta = grupoA.some((g) => g.closeDs < unAnio);

  return (
    <Panel
      titulo="Matriz de clientes A"
      fuente={fuente}
      periodo="A según las ventas de 12 meses a cada cierre"
      logica={`A = dentro del 80% de las ventas de 12 meses y con compras en ${MESES_MIN_A} meses o más, contados en los 12 anteriores a su última compra. Cierre = inicio + entran − salen.`}
    >
      {incompleta && (
        <p className="mt-2 text-xs text-status-yellow">
          Odoo tiene compras desde el {fmtFecha(minDate)}: los cierres anteriores al {fmtFecha(unAnio)} se calculan con menos de 12 meses de ventas.
        </p>
      )}
      {!ultimo ? (
        <p className="mt-4 text-sm text-slate-400">Todavía no hay datos en {anio}.</p>
      ) : (
        <>
          <h4 className="mt-5 text-sm font-semibold text-slate-200">Altas y bajas del grupo A</h4>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <Encabezado cols={colsMov} />
              <tbody>
                {grupoA.map((g) => {
                  const activo = sel?.key === g.key && sel.tipo === 'neto';
                  return (
                    <tr key={g.key} className="border-b border-slate-800/70">
                      {mesTh(g)}
                      <td className="p-2 text-right tabular-nums text-slate-300">{g.inicio}</td>
                      {(['entran', 'dejaron', 'menos'] as const).map((t) => celda(g, t))}
                      <td className="p-2 text-right font-semibold tabular-nums text-slate-100">{g.cierre}</td>
                      <td className="p-1.5 text-right">
                        <BotonNumero
                          texto={conSigno(g.neto)}
                          color={colorNeto(g.neto)}
                          activo={activo}
                          etiqueta={`Neto del grupo A · ${g.label}`}
                          onClick={() => setSel(activo ? null : { key: g.key, tipo: 'neto' })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h4 className="mt-6 text-sm font-semibold text-slate-200">En qué estado está cada cliente A</h4>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <Encabezado cols={colsEstado} />
              <tbody>
                {grupoA.map((g) => (
                  <tr key={g.key} className="border-b border-slate-800/70">
                    {mesTh(g)}
                    {(['comprando', 'dormidos', 'perdidos'] as const).map((t) => celda(g, t))}
                    <td className="p-2 text-right font-semibold tabular-nums text-slate-100">{g.cierre}</td>
                    <td className="p-2 text-right tabular-nums text-slate-300">{g.pctComprando === null ? '—' : `${Math.round(g.pctComprando)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {info ? (
            <Detalle info={info} clients={clients} vendors={vendors} onClose={() => setSel(null)} />
          ) : (
            <p className="mt-4 text-sm text-slate-400">Tocá un número de estas dos tablas para ver los clientes.</p>
          )}

          <h4 className="mt-6 text-sm font-semibold text-slate-200">
            Compra puntual · {ultimo.label} · {ultimo.puntuales.length} clientes
          </h4>
          <p className="mt-1 text-xs text-slate-400">
            Están dentro del 80% de las ventas pero compraron en menos de {MESES_MIN_A} meses. No cuentan como A.
          </p>
          <TablaClientes filas={ultimo.puntuales} clients={clients} vendors={vendors} monto="Ventas 12 meses" montoTip="Ventas de los 12 meses anteriores al cierre." />
        </>
      )}
    </Panel>
  );
}
