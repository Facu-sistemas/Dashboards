import { useEffect, useMemo, useState, type ReactNode } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import LastUpdated from '@/components/shared/LastUpdated';
import LogisticaSyncButton from '@/components/logistica/LogisticaSyncButton';
import type { MotivoExclusion, PlanificadorData, Vehiculo } from '@/lib/odoo/logistica-planificador';
import { compararPlanes, costoTransporte, economia, faltantes, m3De, planificar, proyeccionPorZona, separarPorDisponibilidad, type Camion, type Escenario, type ItemCamion, type RiesgoOp } from '@/lib/planificador-cargas';

type Resp = PlanificadorData & { historial: { disponible: boolean; fotos: number; ultima: string | null } };

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pesos = (v: number | null) => (v === null ? 'No calculable' : `${v < 0 ? '−' : ''}$${n0.format(Math.abs(v))}`);
const pct = (v: number | null) => (v === null ? '—' : `${n1.format(v)} %`);
const corta = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/');
const larga = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const nombreDia = (iso: string, hoy: string) => (iso === hoy ? `Hoy ${corta(iso)}` : `${DIA[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${corta(iso)}`);
const total = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);

const VERDE = 'rgb(var(--status-green))';
const AMARILLO = 'rgb(var(--status-yellow))';
const ROJO = 'rgb(var(--status-red))';
/** Lo que depende de Producción. No se usa el color de marca: en algunos temas es verde y se confundiría con lo que ya está en el depósito. */
const AZUL = 'rgb(var(--accent-indigo))';
const th = 'px-2 py-2 text-left font-semibold';
const thR = 'px-2 py-2 text-right font-semibold';
const td = 'px-2 py-1.5';
const tdR = 'px-2 py-1.5 text-right tabular-nums';
const caja = 'rounded-lg border border-slate-800 bg-slate-900 p-5';
const campo = 'rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200';
const chip = (activo: boolean) => `rounded border px-3 py-1.5 ${activo ? 'border-slate-100 bg-slate-100 text-slate-900' : 'border-slate-700 text-slate-300'}`;
const marco = (activa: boolean) => (activa ? { outline: '2px solid rgb(var(--brand-500))', outlineOffset: '-1px' } : undefined);

export const MOTIVO: Record<MotivoExclusion, { texto: string; ayuda: string }> = {
  'por-aprobar': { texto: 'Pedido por aprobar', ayuda: 'El pedido está en "Pendiente de aprobación" en Odoo: todavía no tiene remito y no compite por el stock.' },
  'en-carga': { texto: 'Ya está en una carga registrada', ayuda: 'El remito figura en PedidosPorCarga del Registro de Cargas y sigue abierto en Odoo. Su mercadería se descontó del stock.' },
  'sin-region': { texto: 'Cliente sin zona de entrega', ayuda: 'La dirección de entrega no tiene región en Odoo, o tiene la región PROVEEDOR.' },
  'zona-a-revisar': { texto: 'Zona que no coincide con la provincia', ayuda: 'La provincia es de la Patagonia sur, pero la región cargada no es una zona SUR. Corregir en Odoo o confirmar si va por redespacho.' },
  'sin-volumen': { texto: 'Producto sin m³', ayuda: 'El producto no tiene volumen cargado en Odoo: no se puede ubicar en un camión.' },
  'sin-saldo': { texto: 'Remito abierto sin saldo en el pedido', ayuda: 'El remito sigue abierto, pero la línea del pedido figura entregada por completo (por ejemplo, reenvíos de devoluciones).' },
  'fuera-de-alcance': { texto: 'No es producto terminado', ayuda: 'Categorías PI, Materia Prima, Servicio y Scrap.' },
};
const RIESGO: Record<RiesgoOp, { texto: string; color: string; ayuda: string }> = {
  'en-horizonte': { texto: 'En fecha', color: AZUL, ayuda: 'Entra dentro de los días que se muestran.' },
  posterior: { texto: 'Planificada después', color: AZUL, ayuda: 'Hay OP con fecha posterior a los días que se muestran.' },
  vencida: { texto: 'OP vencida', color: ROJO, ayuda: 'Hay OP con fecha planificada anterior a hoy y sin terminar. No se cuenta como disponible hasta que se replanifique.' },
  'sin-planificar': { texto: 'OP sin planificar', color: AMARILLO, ayuda: 'Hay OP abiertas sin fecha (en Odoo figuran con el año 2100).' },
  'sin-op': { texto: 'Sin OP', color: AMARILLO, ayuda: 'No hay ninguna orden de producción abierta de esta variante. En Reventa hay que mirar las compras.' },
};

function Kpi({ titulo, valor, sub, hint }: { titulo: string; valor: ReactNode; sub: ReactNode; hint: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4" title={hint}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{titulo}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-100">{valor}</p>
      <p className="mt-1 text-xs text-slate-400">{sub}</p>
    </div>
  );
}

function Importe({ titulo, valor, sub, hint, color }: { titulo: string; valor: string; sub?: ReactNode; hint: string; color?: string }) {
  return (
    <div className="rounded-md border border-slate-800 p-3" title={hint}>
      <p className="text-xs text-slate-400">{titulo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-slate-100" style={color ? { color } : undefined}>{valor}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

interface Cotizacion { patente: string; km: string; tarifa: string; adicionales: string }
const VACIA: Cotizacion = { patente: '', km: '', tarifa: '', adicionales: '' };
const num = (s: string) => {
  const v = Number(s.trim().replace(/\./g, '').replace(',', '.'));
  return s.trim() && Number.isFinite(v) && v >= 0 ? v : null;
};
const claveZona = (z: string) => z.toUpperCase().replace(/\s+/g, '');

function Transporte({ camion, d, cot, cambiar }: { camion: Camion; d: Resp; cot: Cotizacion; cambiar: (c: Cotizacion) => void }) {
  const e = economia(camion.items, d.tarifaIdeal);
  const veh = d.vehiculos.find((v) => v.patente === cot.patente);
  const km = num(cot.km);
  const tarifa = num(cot.tarifa) ?? veh?.tarifa ?? null;
  const t = costoTransporte(e, km, tarifa, num(cot.adicionales) ?? 0);
  const ref = d.kmZona[claveZona(camion.zona)];
  // Un renglón por proveedor con tarifa vigente, con el camión más grande que tiene.
  const proveedores = [...d.vehiculos.reduce((m, v) => (v.tarifa && v.proveedor && (m.get(v.proveedor)?.capacidad ?? -1) < (v.capacidad ?? 0) ? m.set(v.proveedor, v) : m), new Map<string, Vehiculo>()).values()].sort((a, b) => a.tarifa! - b.tarifa!);
  return (
    <section className="mt-5 border-t border-slate-800 pt-4">
      <h4 className="text-sm font-semibold text-slate-200" title="Simulación: lo que escribas acá no se guarda ni cambia la planilla ni Odoo.">Comparar transporte</h4>
      <div className="mt-3 flex flex-wrap items-end gap-3 text-xs text-slate-400">
        <label title="Camiones de la pestaña CAMIONES del Registro de Cargas, con la tarifa vigente hoy de su proveedor.">Camión<br />
          <select className={`${campo} mt-1 max-w-56`} value={cot.patente} onChange={(ev) => cambiar({ ...cot, patente: ev.target.value, tarifa: '' })}>
            <option value="">Elegir…</option>
            {d.vehiculos.map((v) => <option key={v.patente} value={v.patente}>{v.proveedor} · {v.patente}{v.capacidad ? ` · ${n1.format(v.capacidad)} m³` : ''}</option>)}
          </select>
        </label>
        <label title="Kilómetros de la vuelta completa, saliendo y volviendo a San Francisco.">Km de la ruta<br /><input className={`${campo} mt-1 w-24`} inputMode="decimal" value={cot.km} onChange={(ev) => cambiar({ ...cot, km: ev.target.value })} /></label>
        <label title="$/km. Si lo dejás vacío se usa la tarifa vigente del proveedor elegido (pestaña PROVEEDOR).">Tarifa $/km<br /><input className={`${campo} mt-1 w-24`} inputMode="decimal" placeholder={veh?.tarifa ? n2.format(veh.tarifa) : ''} value={cot.tarifa} onChange={(ev) => cambiar({ ...cot, tarifa: ev.target.value })} /></label>
        <label title="Otros cargos del viaje, sin IVA.">Adicionales $<br /><input className={`${campo} mt-1 w-28`} inputMode="decimal" value={cot.adicionales} onChange={(ev) => cambiar({ ...cot, adicionales: ev.target.value })} /></label>
        {ref && (
          <button type="button" className="rounded border border-slate-700 px-2 py-1 text-slate-300" title={`Promedio de los km cargados en el Registro para ${ref.cargas} cargas de esta zona en los últimos 180 días. Es una referencia, no la distancia de esta ruta.`} onClick={() => cambiar({ ...cot, km: String(Math.round(ref.km)) })}>
            Usar promedio de la zona: {n0.format(ref.km)} km
          </button>
        )}
      </div>
      {veh?.capacidad && camion.m3 > veh.capacidad + 1e-6 && (
        <p className="mt-2 text-xs" style={{ color: ROJO }}>No entra: el camión admite {n1.format(veh.capacidad)} m³ y la carga tiene {n1.format(camion.m3)}. Bajá el máximo por camión para rearmar la propuesta.</p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Importe titulo="Costo estimado" valor={t ? pesos(t.real) : '—'} sub={t ? `${pesos(t.real / camion.m3)} por m³ · ${pct(t.pctFlete)} de la mercadería` : 'Falta km o tarifa'} hint="Km de la ruta × tarifa por km + adicionales." />
        <Importe titulo="Diferencia contra el ideal" valor={t ? pesos(t.diferencia) : '—'} sub={t ? `Índice ideal / estimado ${pct(t.indice)}` : undefined} color={t?.diferencia == null ? undefined : t.diferencia < 0 ? ROJO : VERDE} hint="Costo ideal LOG 03 − costo estimado. Negativo: el viaje sale más caro que el ideal." />
        <Importe titulo="Flete que absorbe la empresa" valor={t ? pesos(t.absorbido) : '—'} color={t ? (t.absorbido > 0 ? ROJO : VERDE) : undefined} hint="Costo estimado − recargo de flete de todas las unidades del camión, incluidas las ya facturadas. Negativo: el recargo cubre más que el costo. No es la ganancia de la venta." />
        <Importe titulo="Absorbido / mercadería" valor={t ? pct(t.pctAbsorbido) : '—'} hint="Flete absorbido ÷ valor de la mercadería que se despacha, sin recargo ni IVA." />
      </div>
      {km && proveedores.length > 0 && (
        <details className="mt-3 text-xs text-slate-300">
          <summary className="cursor-pointer text-slate-400">Comparar los {proveedores.length} proveedores con tarifa vigente para {n0.format(km)} km</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full">
              <thead><tr className="border-b border-slate-800 text-slate-400">
                <th className={th}>Proveedor</th><th className={thR} title="El camión más grande del proveedor en la pestaña CAMIONES.">Capacidad máx. m³</th><th className={thR}>$/km</th><th className={th} title="Desde cuándo rige la tarifa en la pestaña PROVEEDOR. Si es vieja, puede no estar actualizada.">Rige desde</th><th className={thR} title="Km × tarifa + los adicionales que cargaste arriba.">Costo</th><th className={thR} title="Ideal LOG 03 − costo.">Contra el ideal</th><th className={thR} title="Costo − recargo de flete cobrado.">Absorbido</th><th className={th} title="Si la carga entra en su camión más grande.">Entra</th>
              </tr></thead>
              <tbody>{proveedores.map((v) => {
                const c = costoTransporte(e, km, v.tarifa, num(cot.adicionales) ?? 0)!;
                return <tr key={v.proveedor} className="border-b border-slate-800/60"><td className={td}>{v.proveedor}</td><td className={tdR}>{v.capacidad ? n1.format(v.capacidad) : '—'}</td><td className={tdR}>{n2.format(v.tarifa!)}</td><td className={td}>{v.tarifaDesde ? larga(v.tarifaDesde) : '—'}</td><td className={tdR}>{pesos(c.real)}</td><td className={tdR}>{pesos(c.diferencia)}</td><td className={tdR}>{pesos(c.absorbido)}</td><td className={td}>{!v.capacidad ? 'Sin capacidad cargada' : v.capacidad + 1e-6 >= camion.m3 ? 'Sí' : 'No'}</td></tr>;
              })}</tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function DetalleCamion({ camion, d, cot, cambiar }: { camion: Camion; d: Resp; cot: Cotizacion; cambiar: (c: Cotizacion) => void }) {
  const e = economia(camion.items, d.tarifaIdeal);
  const s = separarPorDisponibilidad(camion.items);
  const eL = economia(s.listo, d.tarifaIdeal);
  const eC = economia(s.condicionado, d.tarifaIdeal);
  const opsDe = new Map(d.ops.map((o) => [o.nombre, o]));
  const clientes = new Map<number, ItemCamion[]>();
  for (const i of camion.items) clientes.set(i.linea.clienteId, [...(clientes.get(i.linea.clienteId) ?? []), i]);
  const lista = [...clientes.values()].sort((a, b) => m3De(b) - m3De(a));
  const localidades = new Set(camion.items.map((i) => i.linea.ciudad)).size;
  return (
    <div className={caja}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-100">{camion.zona} · {nombreDia(camion.dia, d.hoy)} <span className="text-sm font-normal text-slate-400">({camion.id})</span></h3>
        <p className="text-sm tabular-nums text-slate-300">{n2.format(camion.m3)} m³</p>
      </div>
      <p className="mt-1 text-xs text-slate-400">{lista.length} clientes · {localidades} localidades · {new Set(camion.items.map((i) => i.linea.pedido)).size} pedidos · {n0.format(total(camion.items, (i) => i.cantidad))} unidades. Propuesta: falta validar la ruta y la recepción de los clientes.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Importe titulo="Mercadería sin IVA" valor={pesos(e.mercaderia)} sub={e.unidadesSinPrecio ? <span style={{ color: AMARILLO }}>{n0.format(e.unidadesSinPrecio)} unidades sin precio, no sumadas</span> : 'Sin recargo de flete'} hint="Unidades del camión todavía no facturadas × Precio Unitario con Descuento de la línea de venta en Odoo." />
        <Importe titulo="Recargo de flete sin IVA" valor={pesos(e.recargo)} sub="Lo que paga el cliente" hint="Unidades todavía no facturadas × Recargo unitario de la línea de venta. No es el costo del transportista." />
        <Importe titulo="Total a facturar sin IVA" valor={pesos(e.total)} sub={e.valorYaFacturado ? `Aparte, ya facturado: ${pesos(e.valorYaFacturado)}` : 'Mercadería + recargo'} hint="Mercadería + recargo de las unidades no facturadas. Es facturación potencial, no ganancia ni cobranza." />
        <Importe titulo="Costo ideal LOG 03" valor={pesos(e.costoIdeal)} sub={e.m3SinBanda ? <span style={{ color: AMARILLO }}>{n1.format(e.m3SinBanda)} m³ sin banda, no incluidos</span> : `${n0.format(e.kmIdeal)} km ideales`} hint={`Por línea: m³ ÷ 95 × km de la banda de la región × 2 × tarifa Benetti vigente (${d.tarifaIdeal ? `$${n2.format(d.tarifaIdeal)}/km` : 'sin tarifa'}). Misma fórmula de Costos logísticos.`} />
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs text-slate-300">
          <thead><tr className="border-b border-slate-800 text-slate-400"><th className={th} title="Las dos filas son partes del mismo camión y suman su total.">Disponibilidad</th><th className={thR}>Unidades</th><th className={thR}>m³</th><th className={thR}>Mercadería</th><th className={thR}>Recargo</th><th className={thR}>Total sin IVA</th></tr></thead>
          <tbody>
            {([['En el depósito', s.listo, eL, VERDE], ['Sujeto a Producción', s.condicionado, eC, AZUL]] as const).map(([t, it, x, color]) => (
              <tr key={t} className="border-b border-slate-800/60"><td className={td}><span style={{ color }}>●</span> {t}</td><td className={tdR}>{n0.format(total(it, (i) => i.cantidad))}</td><td className={tdR}>{n2.format(m3De(it))}</td><td className={tdR}>{pesos(x.mercaderia)}</td><td className={tdR}>{pesos(x.recargo)}</td><td className={tdR}>{pesos(x.total)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <Transporte camion={camion} d={d} cot={cot} cambiar={cambiar} />

      <section className="mt-5 border-t border-slate-800 pt-4">
        <h4 className="text-sm font-semibold text-slate-200">Clientes y productos</h4>
        <p className="mt-1 text-xs text-slate-400">Ordenados por volumen, no por orden de entrega. Tocá un cliente para ver sus pedidos.</p>
        <div className="mt-2 divide-y divide-slate-800">
          {lista.map((its) => {
            const x = economia(its, d.tarifaIdeal);
            const futuro = total(separarPorDisponibilidad(its).condicionado, (i) => i.cantidad);
            return (
              <details key={its[0]!.linea.clienteId}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 py-2 text-sm text-slate-200">
                  <span className="min-w-0 flex-1">{its[0]!.linea.cliente} <span className="text-xs text-slate-400">{its[0]!.linea.ciudad}</span></span>
                  {futuro > 0 && <span className="text-xs" style={{ color: AZUL }}>{n0.format(futuro)} u. sujetas a OP</span>}
                  <span className="text-xs tabular-nums text-slate-400">{pesos(x.total)}</span>
                  <span className="w-20 text-right tabular-nums">{n2.format(m3De(its))} m³</span>
                </summary>
                <div className="mb-3 overflow-x-auto">
                  <table className="w-full text-xs text-slate-300">
                    <thead><tr className="border-b border-slate-800 text-slate-400">
                      <th className={th} title="Pedido de venta en Odoo y fecha de confirmación.">Pedido</th><th className={th}>Producto</th><th className={thR} title="Unidades en este camión / unidades pendientes de la línea.">Cant.</th><th className={th} title="En stock: está en el depósito. Si no, la OP que la tiene que producir y su fecha.">Disponibilidad</th><th className={thR}>m³</th><th className={thR} title="Precio Unitario con Descuento, sin recargo ni IVA.">Merc. unit.</th><th className={thR} title="Recargo de flete por unidad, sin IVA.">Recargo unit.</th><th className={thR} title="Total sin IVA de las unidades no facturadas.">A facturar</th><th className={thR} title="Costo ideal de esta línea según LOG 03.">Ideal</th>
                    </tr></thead>
                    <tbody>{its.map((i) => {
                      const y = economia([i], d.tarifaIdeal);
                      return (
                        <tr key={i.linea.id} className="border-b border-slate-800/60 align-top">
                          <td className={td} title={i.linea.remitos.join(', ')}>{i.linea.pedido}<br /><span className="text-slate-400">{larga(i.linea.fecha)}{i.linea.pactada ? ` · pactada ${corta(i.linea.pactada)}` : ''}</span></td>
                          <td className={`${td} min-w-48`}>{i.linea.producto}</td>
                          <td className={tdR}>{n0.format(i.cantidad)}{i.cantidad < i.linea.pendiente ? ` / ${n0.format(i.linea.pendiente)}` : ''}</td>
                          <td className={`${td} min-w-40`}>{i.partes.map((p) => (
                            <span key={p.op ?? 'stock'} className="block" style={{ color: p.op ? AZUL : VERDE }}>{p.op ? `${n0.format(p.cantidad)} · ${p.op} ${corta(p.fecha!)}${opsDe.get(p.op)?.componentes ? '' : ' (verificar componentes)'}` : `${n0.format(p.cantidad)} en stock`}</span>
                          ))}</td>
                          <td className={tdR}>{n2.format(i.cantidad * i.linea.vol)}</td>
                          <td className={tdR}>{i.linea.precio === null ? 'Sin precio' : pesos(i.linea.precio)}</td>
                          <td className={tdR}>{pesos(i.linea.recargo)}</td>
                          <td className={tdR}>{i.linea.precio === null ? '—' : pesos(y.total)}{i.yaFacturadas > 0 && <span className="block text-slate-400">{n0.format(i.yaFacturadas)} ya facturadas</span>}</td>
                          <td className={tdR}>{pesos(y.costoIdeal)}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Inner() {
  const q = useApiQuery<Resp>(['logistica-planificador'], '/api/logistica-planificador?v=2');
  const d = q.data;
  const [escenario, setEscenario] = useState<Escenario>('fifo');
  const [objetivo, setObjetivo] = useState(90);
  const [maximo, setMaximo] = useState(96);
  const [porDia, setPorDia] = useState(4);
  const [usarOp, setUsarOp] = useState(true);
  const [prioridad, setPrioridad] = useState('');
  const [elegido, setElegido] = useState('');
  const [cots, setCots] = useState<Record<string, Cotizacion>>({});
  const [verTodos, setVerTodos] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorExport, setErrorExport] = useState('');

  const { refetch } = q;
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refetch();
    }, 120_000);
    return () => clearInterval(t);
  }, [refetch]);

  const c = useMemo(() => {
    if (!d) return null;
    const cupos = d.dias.map((_, i) => (i === 0 ? (d.hoyHabil ? Math.max(0, porDia - d.cargasHoy) : 0) : porDia));
    const p = { objetivo, maximo: Math.max(maximo, 1), cupos, prioridad: prioridad || undefined };
    const fifo = planificar(d, { ...p, escenario: 'fifo', usarOp });
    const consolidado = planificar(d, { ...p, escenario: 'consolidado', usarOp });
    return {
      cupos, fifo, consolidado,
      sinOp: planificar(d, { ...p, escenario, usarOp: false }),
      zonas: proyeccionPorZona(d, usarOp),
      faltan: faltantes(d),
      dif: compararPlanes(d, fifo, consolidado),
    };
  }, [d, objetivo, maximo, porDia, usarOp, prioridad, escenario]);

  if (!d || !c) return <p className="text-sm text-slate-400">{q.error ? `No se pudieron leer los datos: ${(q.error as Error).message}` : 'Leyendo pedidos, stock y producción de Odoo…'}</p>;

  const plan = c[escenario];
  const camion = plan.camiones.find((x) => x.id === elegido) ?? plan.camiones[0];
  const m3Pend = total(d.lineas, (l) => l.pendiente * l.vol);
  const acumulado = (i: number) => total(c.zonas, (z) => z.acumulado[i]!);
  const cuantos = (p: typeof plan, dia: string) => p.camiones.filter((x) => x.dia === dia).length;
  const menos = usarOp ? d.dias.map((dia) => ({ dia, con: cuantos(plan, dia), sin: cuantos(c.sinOp, dia) })).filter((x) => x.sin < x.con) : [];
  const porMotivo = (Object.keys(MOTIVO) as MotivoExclusion[]).map((m) => ({ m, filas: d.excluidas.filter((x) => x.motivo === m) })).filter((x) => x.filas.length);
  const minutos = (Date.now() - Date.parse(d.generado)) / 60_000;
  const resumen = (p: typeof plan) => {
    const e = p.camiones.map((x) => economia(x.items, d.tarifaIdeal));
    return { n: p.camiones.length, m3: total(p.camiones, (x) => x.m3), listo: total(p.camiones, (x) => m3De(separarPorDisponibilidad(x.items).listo)), merc: total(e, (x) => x.mercaderia), rec: total(e, (x) => x.recargo), ideal: e.some((x) => x.costoIdeal === null) ? null : total(e, (x) => x.costoIdeal!) };
  };
  const rF = resumen(c.fifo);
  const rC = resumen(c.consolidado);
  const entero = (v: string, min: number, max: number, set: (n: number) => void) => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= min && n <= max) set(n);
  };

  async function exportar() {
    setExportando(true);
    setErrorExport('');
    try {
      const { exportarPlan } = await import('./planificador-export');
      await exportarPlan({
        datos: d!, escenario: escenario === 'fifo' ? 'FIFO estricto' : 'Consolidado por zona', camiones: plan.camiones, comparacion: c!.dif, faltantes: c!.faltan,
        parametros: [['Objetivo por camión (m³)', objetivo], ['Máximo por camión (m³)', maximo], ['Camiones por día', porDia], ['Cuenta OP futuras', usarOp ? 'Sí' : 'No'], ...(prioridad ? [['Zona priorizada (consolidado)', prioridad] as [string, string]] : [])],
        motivos: Object.fromEntries(Object.entries(MOTIVO).map(([k, v]) => [k, v.texto])),
      });
    } catch (err) {
      setErrorExport(err instanceof Error ? err.message : 'No se pudo armar el Excel.');
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
        <div className="flex" role="group" aria-label="Escenario">
          <button type="button" className={chip(escenario === 'fifo')} aria-pressed={escenario === 'fifo'} onClick={() => setEscenario('fifo')} title="Cada producto va al pedido más antiguo. Con lo asignado se arman camiones por zona, empezando por la zona con el pedido más viejo.">FIFO estricto</button>
          <button type="button" className={chip(escenario === 'consolidado')} aria-pressed={escenario === 'consolidado'} onClick={() => setEscenario('consolidado')} title="Misma mercadería y mismos pedidos, pero elige para cada camión la zona que más lo llena. Puede postergar pedidos viejos: mirá la comparación de abajo.">Consolidado por zona</button>
        </div>
        <label title="m³ mínimos para proponer un camión.">Objetivo <input type="number" className={`${campo} w-16`} value={objetivo} min={1} max={maximo} onChange={(e) => entero(e.target.value, 1, maximo, setObjetivo)} /> m³</label>
        <label title="m³ que un camión no puede superar. Los camiones de Benetti van de 81 a 96 m³: si vas a usar uno más chico, bajalo.">Máximo <input type="number" className={`${campo} w-16`} value={maximo} min={objetivo} max={120} onChange={(e) => entero(e.target.value, objetivo, 120, setMaximo)} /> m³</label>
        <label title="Tope de camiones por día. Los de hoy descuentan las cargas que ya están en el Registro con fecha de hoy.">Camiones por día <input type="number" className={`${campo} w-14`} value={porDia} min={1} max={12} onChange={(e) => entero(e.target.value, 1, 12, setPorDia)} /></label>
        <label className="flex items-center gap-1.5" title="Suma las OP planificadas desde hoy, disponibles al cierre de su día. Destildado: solo lo que está en el depósito."><input type="checkbox" checked={usarOp} onChange={(e) => setUsarOp(e.target.checked)} /> Contar producción planificada</label>
        {escenario === 'consolidado' && (
          <label title="El consolidado arma primero los camiones de esta zona. Solo cambia la simulación.">Priorizar <select className={campo} value={prioridad} onChange={(e) => setPrioridad(e.target.value)}><option value="">Ninguna</option>{c.zonas.map((z) => <option key={z.zona}>{z.zona}</option>)}</select></label>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <LastUpdated dataUpdatedAt={Date.parse(d.generado)} />
          <button type="button" className="rounded border border-slate-700 px-3 py-1.5" disabled={exportando} onClick={exportar} title="Baja la propuesta que estás viendo, con el detalle por línea, la comparación, los faltantes y lo que quedó afuera.">{exportando ? 'Armando…' : 'Exportar Excel'}</button>
          <LogisticaSyncButton />
        </span>
      </div>
      {errorExport && <p className="text-xs" style={{ color: ROJO }}>{errorExport}</p>}
      {(q.error || minutos > 15) && <p className="text-xs" style={{ color: AMARILLO }}>Estás viendo datos de hace {n0.format(minutos)} minutos{q.error ? `: no se pudo actualizar (${(q.error as Error).message})` : '; se están actualizando'}.</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi titulo="Demanda pendiente" valor={`${n0.format(m3Pend)} m³`} sub={`${n0.format(new Set(d.lineas.map((l) => l.pedido)).size)} pedidos · ${n0.format(total(d.lineas, (l) => l.pendiente))} unidades`} hint="Remitos abiertos hacia clientes en Odoo: lo pedido menos lo entregado, por el volumen del producto. No incluye lo que figura abajo como «afuera de la propuesta»." />
        {d.dias.map((dia, i) => (
          <Kpi key={dia} titulo={nombreDia(dia, d.hoy)} valor={`${n0.format(acumulado(i))} m³`} sub={<>{cuantos(plan, dia)} de {c.cupos[i]} camiones{i === 0 && d.cargasHoy > 0 ? ` · ${d.cargasHoy} ya registrada${d.cargasHoy > 1 ? 's' : ''}` : ''}</>} hint={i === 0 ? 'm³ de pedidos que se cubren con el stock físico apto del depósito, por orden de antigüedad y sin mirar las reservas de Odoo.' : 'm³ que se podrían cubrir al cierre de ese día si Producción cumple el plan. Es acumulado y no descuenta los camiones de días anteriores: no es lo que se carga ese día.'} />
        ))}
      </div>

      {menos.length > 0 && (
        <p className={`${caja} text-sm`} style={{ color: AMARILLO }} title="Se vuelve a armar la propuesta contando solo el stock físico y se compara la cantidad de camiones.">
          Riesgo de producción: si no entra nada de lo planificado, {menos.map((x) => `el ${nombreDia(x.dia, d.hoy)} salen ${x.sin} camiones en lugar de ${x.con}`).join('; ')}.
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[20rem_minmax(0,1fr)]">
        <div className={`${caja} self-start`}>
          <h3 className="text-base font-semibold text-slate-100">Camiones propuestos</h3>
          {plan.camiones.length === 0 && <p className="mt-2 text-sm text-slate-400">Ninguna zona llega a {objetivo} m³ con lo disponible.</p>}
          {d.dias.map((dia) => {
            const del = plan.camiones.filter((x) => x.dia === dia);
            if (!del.length) return null;
            return (
              <div key={dia} className="mt-4">
                <p className="flex justify-between text-xs text-slate-400"><span className="font-semibold">{nombreDia(dia, d.hoy)}</span><span className="tabular-nums">{n1.format(total(del, (x) => x.m3))} m³</span></p>
                <div className="mt-2 space-y-2">
                  {del.map((x) => {
                    const e = economia(x.items, d.tarifaIdeal);
                    const futuro = m3De(separarPorDisponibilidad(x.items).condicionado);
                    return (
                      <button key={x.id} type="button" onClick={() => setElegido(x.id)} aria-pressed={x === camion} style={marco(x === camion)} className="block w-full rounded-md border border-slate-800 p-3 text-left hover:border-slate-500">
                        <span className="flex justify-between gap-2 text-sm font-semibold text-slate-100"><span>{x.zona}</span><span className="tabular-nums">{n1.format(x.m3)} m³</span></span>
                        <span className="mt-1 block text-xs" style={{ color: futuro > 0 ? AZUL : VERDE }}>{futuro > 0 ? `${n1.format(futuro)} m³ sujetos a Producción` : 'Todo en el depósito'}</span>
                        <span className="mt-1 block text-xs tabular-nums text-slate-400">A facturar {pesos(e.total)} · ideal {pesos(e.costoIdeal)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {camion && <DetalleCamion key={camion.id} camion={camion} d={d} cot={cots[camion.id] ?? VACIA} cambiar={(x) => setCots((p) => ({ ...p, [camion.id]: x }))} />}
      </div>

      <section className={caja}>
        <h3 className="text-base font-semibold text-slate-100">Disponibilidad por zona</h3>
        <p className="mt-1 text-xs text-slate-400">m³ que se pueden cubrir al cierre de cada día, repartidos por antigüedad del pedido. Es acumulado: no descuenta los camiones que salgan antes.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm text-slate-300">
            <thead><tr className="border-b border-slate-800 text-xs text-slate-400">
              <th className={th} title="Región de la dirección de entrega en Odoo, sin el porcentaje de flete.">Zona</th><th className={thR} title="Todo lo pendiente de la zona.">Pendiente m³</th>
              {d.dias.map((dia, i) => <th key={dia} className={thR} title={i === 0 ? 'Con stock físico.' : 'Stock físico + OP planificadas hasta ese día.'}>{nombreDia(dia, d.hoy)}</th>)}
              <th className={thR} title="Pendiente − cubierto al último día. No tiene stock ni OP en fecha.">Sin cobertura</th><th className={thR} title="Camiones propuestos en el escenario elegido, en todos los días.">Camiones</th><th className={thR} title="m³ cubiertos que no entraron en ningún camión propuesto, y cuánto falta para llegar al objetivo de otro.">Saldo para otro camión</th>
            </tr></thead>
            <tbody>{c.zonas.map((z) => {
              const suyos = plan.camiones.filter((x) => x.zona === z.zona);
              const fin = z.acumulado[z.acumulado.length - 1]!;
              const saldo = Math.max(0, fin - total(suyos, (x) => x.m3));
              return (
                <tr key={z.zona} className="border-b border-slate-800/60">
                  <td className={td}>{z.zona}</td><td className={tdR}>{n1.format(z.pendiente)}</td>
                  {z.acumulado.map((v, i) => <td key={d.dias[i]} className={tdR}>{n1.format(v)}{i > 0 && v - z.acumulado[i - 1]! > 0.05 && <span className="ml-1 text-xs" style={{ color: AZUL }}>+{n1.format(v - z.acumulado[i - 1]!)}</span>}</td>)}
                  <td className={tdR}>{n1.format(z.pendiente - fin)}</td><td className={tdR}>{suyos.length || '—'}</td>
                  <td className={tdR}>{n1.format(saldo)}{saldo < objetivo && <span className="ml-1 text-xs text-slate-400">faltan {n1.format(objetivo - saldo)}</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </section>

      <section className={caja}>
        <h3 className="text-base font-semibold text-slate-100">Productos que frenan cargas</h3>
        <p className="mt-1 text-xs text-slate-400">Lo que falta para cubrir los pedidos al {larga(d.dias[d.dias.length - 1]!)}, ordenado por el volumen que libera. Es una prioridad sugerida, no una orden de fabricación.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs text-slate-300">
            <thead><tr className="border-b border-slate-800 text-slate-400"><th className={th}>Producto</th><th className={thR} title="Unidades pedidas sin stock ni OP en fecha.">Faltan</th><th className={thR}>m³</th><th className={thR} title="Pedidos distintos que esperan este producto.">Pedidos</th><th className={th} title="m³ que faltan en cada zona.">Zonas</th><th className={th} title="Situación de las OP abiertas de la misma variante que no entran en los días mostrados.">Situación</th><th className={th} title="OP abiertas: unidades que quedan por producir y fecha planificada.">Órdenes de producción</th></tr></thead>
            <tbody>{(verTodos ? c.faltan : c.faltan.slice(0, 15)).map((f) => (
              <tr key={f.productoId} className="border-b border-slate-800/60 align-top">
                <td className={`${td} min-w-56`}>{f.producto}</td><td className={tdR}>{n0.format(f.unidades)}</td><td className={tdR}>{n1.format(f.m3)}</td><td className={tdR}>{f.pedidos}</td>
                <td className={`${td} min-w-40`}>{f.zonas.slice(0, 3).map((z) => `${z.zona} ${n1.format(z.m3)}`).join(' · ')}{f.zonas.length > 3 ? ` · y ${f.zonas.length - 3} más` : ''}</td>
                <td className={`${td} whitespace-nowrap`} style={{ color: RIESGO[f.riesgo].color }} title={RIESGO[f.riesgo].ayuda}>{RIESGO[f.riesgo].texto}</td>
                <td className={`${td} min-w-56`}>{f.ops.slice(0, 3).map((o) => <span key={o.nombre} className="block">{o.nombre} · {n0.format(o.cantidad)} u. · {o.fecha ? larga(o.fecha) : 'sin planificar'}</span>)}{f.ops.length > 3 && <span className="text-slate-400">y {f.ops.length - 3} más</span>}{!f.ops.length && '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {c.faltan.length > 15 && <button type="button" className="mt-3 text-xs text-brand-400" onClick={() => setVerTodos((v) => !v)}>{verTodos ? 'Ver solo los 15 primeros' : `Ver los ${c.faltan.length} productos`}</button>}
      </section>

      <section className={caja}>
        <h3 className="text-base font-semibold text-slate-100">FIFO contra consolidado</h3>
        <p className="mt-1 text-xs text-slate-400">Son alternativas sobre la misma mercadería: no se suman. El costo ideal no es un ahorro: para eso hacen falta los km y la tarifa de cada ruta.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm text-slate-300">
            <thead><tr className="border-b border-slate-800 text-xs text-slate-400"><th className={th}>Escenario</th><th className={thR}>Camiones</th><th className={thR}>m³</th><th className={thR} title="Parte de esos m³ que ya está en el depósito.">En el depósito</th><th className={thR}>Mercadería sin IVA</th><th className={thR}>Recargo sin IVA</th><th className={thR}>Costo ideal LOG 03</th></tr></thead>
            <tbody>{([['FIFO estricto', rF], ['Consolidado por zona', rC]] as const).map(([t, r]) => <tr key={t} className="border-b border-slate-800/60"><td className={td}>{t}</td><td className={tdR}>{r.n}</td><td className={tdR}>{n1.format(r.m3)}</td><td className={tdR}>{n1.format(r.listo)}</td><td className={tdR}>{pesos(r.merc)}</td><td className={tdR}>{pesos(r.rec)}</td><td className={tdR}>{pesos(r.ideal)}</td></tr>)}</tbody>
          </table>
        </div>
        <details className="mt-4 text-xs text-slate-300">
          <summary className="cursor-pointer text-sm text-slate-300">El consolidado posterga {c.dif.filter((x) => x.efecto === 'posterga').length} líneas de pedido y adelanta {c.dif.filter((x) => x.efecto === 'adelanta').length}</summary>
          <div className="mt-2 max-h-[28rem] overflow-auto">
            <table className="w-full">
              <thead className="sticky top-0 bg-slate-900"><tr className="border-b border-slate-800 text-slate-400"><th className={th} title="Comparado con el FIFO, según lo despachado acumulado a cada fecha.">Efecto</th><th className={th}>Pedido</th><th className={th}>Cliente</th><th className={th}>Zona</th><th className={th}>Producto</th><th className={thR}>Unidades</th><th className={th} title="Cuándo sale en el FIFO.">FIFO</th><th className={th} title="Cuándo sale en el consolidado.">Consolidado</th></tr></thead>
              <tbody>{c.dif.map((x) => {
                const cuando = (v: number[]) => v.map((n, i) => (n ? `${n0.format(n)} el ${corta(d.dias[i]!)}` : '')).filter(Boolean).join(', ') || 'No sale';
                return <tr key={x.linea.id} className="border-b border-slate-800/60"><td className={td} style={{ color: x.efecto === 'adelanta' ? VERDE : ROJO }}>{x.efecto === 'adelanta' ? 'Adelanta' : 'Posterga'}</td><td className={`${td} whitespace-nowrap`}>{x.linea.pedido} <span className="text-slate-400">{larga(x.linea.fecha)}</span></td><td className={td}>{x.linea.cliente}</td><td className={td}>{x.linea.zona}</td><td className={td}>{x.linea.producto}</td><td className={tdR}>{n0.format(x.unidades)}</td><td className={`${td} whitespace-nowrap`}>{cuando(x.a)}</td><td className={`${td} whitespace-nowrap`}>{cuando(x.b)}</td></tr>;
              })}</tbody>
            </table>
          </div>
        </details>
      </section>

      {porMotivo.length > 0 && (
        <section className={caja}>
          <h3 className="text-base font-semibold text-slate-100">Afuera de la propuesta</h3>
          <p className="mt-1 text-xs text-slate-400">Pendientes que no se cargan en ningún camión hasta que se resuelva el motivo.</p>
          <div className="mt-2 divide-y divide-slate-800">
            {porMotivo.map(({ m, filas }) => (
              <details key={m}>
                <summary className="flex cursor-pointer justify-between gap-3 py-2 text-sm text-slate-200" title={MOTIVO[m].ayuda}><span>{MOTIVO[m].texto}</span><span className="text-xs tabular-nums text-slate-400">{filas.length} líneas · {n1.format(total(filas, (x) => x.m3))} m³</span></summary>
                <p className="text-xs text-slate-400">{MOTIVO[m].ayuda}</p>
                <div className="mb-3 mt-2 overflow-x-auto">
                  <table className="w-full text-xs text-slate-300">
                    <thead><tr className="border-b border-slate-800 text-slate-400"><th className={th}>Pedido</th><th className={th}>Remito</th><th className={th}>Cliente</th><th className={th}>Localidad</th><th className={th}>Región</th><th className={th}>Producto</th><th className={thR}>Cant.</th><th className={thR}>m³</th></tr></thead>
                    <tbody>{filas.map((x, i) => <tr key={i} className="border-b border-slate-800/60"><td className={td}>{x.pedido}{x.carga ? ` · ${x.carga}` : ''}</td><td className={td}>{x.remito || '—'}</td><td className={td}>{x.cliente}</td><td className={td}>{x.ciudad}</td><td className={td}>{x.region || '—'}</td><td className={td}>{x.producto}</td><td className={tdR}>{n0.format(x.cantidad)}</td><td className={tdR}>{n2.format(x.m3)}</td></tr>)}</tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      <section className="text-xs text-slate-400">
        <p>Criterios de esta versión: se permiten entregas parciales por línea; los pedidos por aprobar no compiten por el stock; no hay tope de días para postergar un pedido; las OP vencidas o sin planificar no cuentan; una OP cuenta al cierre de su día planificado, y las de hoy recién para el día siguiente; las compras de Reventa no se proyectan.</p>
        <p className="mt-1">Historial del plan: {!d.historial.disponible ? 'todavía no se guarda (falta crear la tabla en Supabase).' : d.historial.ultima ? `${n0.format(d.historial.fotos)} fotos guardadas, la última el ${new Date(d.historial.ultima).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}.` : 'listo para guardar; la primera foto se toma a las 7 h o a las 23 h.'}</p>
      </section>
    </div>
  );
}

export default function PlanificadorCargasApp() {
  return (
    <QueryProvider>
      <Inner />
    </QueryProvider>
  );
}
