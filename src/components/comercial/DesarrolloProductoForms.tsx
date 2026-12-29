import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { btnCls, btnPrimCls, Campo, inputCls, Modal } from '@/components/calidad/sgc-ui';
import { ETAPAS, vencimientoEtapa, type Mejora, type ProductoMejora, type Proyecto } from '@/lib/desarrollo-producto';
import type { Enviar } from './DesarrolloProductoApp';

const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const dia = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}`;

/** Ventana con formulario: valida con el navegador, muestra el error del servidor y confirma antes de borrar. */
function Formulario({ titulo, editable, onClose, onGuardar, onBorrar, children }: { titulo: string; editable: boolean; onClose: () => void; onGuardar: () => Promise<string | null>; onBorrar?: () => Promise<string | null>; children: ReactNode }) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const correr = async (f: () => Promise<string | null>) => {
    setOcupado(true);
    setError(null);
    const e = await f();
    setOcupado(false);
    if (e) setError(e);
    else onClose();
  };
  return (
    <Modal
      title={titulo}
      onClose={onClose}
      footer={
        <>
          {editable && onBorrar ? (
            <button type="button" className={`${btnCls} !text-status-red`} disabled={ocupado} onClick={() => window.confirm('¿Borrar? No se puede deshacer.') && correr(onBorrar)}>Borrar</button>
          ) : <span />}
          <span className="flex gap-2">
            <button type="button" className={btnCls} onClick={onClose}>{editable ? 'Cancelar' : 'Cerrar'}</button>
            {editable && <button type="submit" form={id} className={btnPrimCls} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>}
          </span>
        </>
      }
    >
      <form id={id} aria-label={titulo} onSubmit={(e: FormEvent) => { e.preventDefault(); void correr(onGuardar); }}>
        <fieldset disabled={!editable} className="flex flex-col gap-4">
          <legend className="sr-only">{titulo}</legend>
          {children}
        </fieldset>
        {error && <p role="alert" className="mt-4 rounded border border-status-red/40 bg-status-red/10 px-3 py-2 text-sm text-status-red">{error}</p>}
      </form>
    </Modal>
  );
}

interface Props<T> {
  inicial: T | null;
  hoy: string;
  editable: boolean;
  enviar: Enviar;
  onClose: () => void;
}

export function FormProyecto({ inicial, hoy, editable, enviar, onClose }: Props<Proyecto>) {
  const [p, setP] = useState<Proyecto>(() => inicial ?? { id: crypto.randomUUID(), nombre: '', responsable: '', inicio: hoy, objetivo: '', etapas: {}, cancelado: null, notas: '' });
  const pon = (x: Partial<Proyecto>) => setP((v) => ({ ...v, ...x }));
  const conPlazo = !!p.inicio && !!p.objetivo && p.objetivo > p.inicio;
  const siguienteDia = p.inicio ? new Date(Date.parse(p.inicio) + 86_400_000).toISOString().slice(0, 10) : undefined;
  return (
    <Formulario
      titulo={inicial ? 'Proyecto' : 'Nuevo proyecto'}
      editable={editable}
      onClose={onClose}
      onGuardar={() => enviar('POST', { accion: 'proyecto', datos: p })}
      onBorrar={inicial ? () => enviar('DELETE', { que: 'proyecto', id: p.id }) : undefined}
    >
      <Campo label="Producto nuevo *"><input name="nombre" className={inputCls} required maxLength={200} value={p.nombre} onChange={(e) => pon({ nombre: e.target.value })} /></Campo>
      <Campo label="Responsable"><input name="responsable" className={inputCls} maxLength={200} value={p.responsable} onChange={(e) => pon({ responsable: e.target.value })} /></Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Inicio *"><input type="date" name="inicio" className={inputCls} required value={p.inicio} onChange={(e) => pon({ inicio: e.target.value })} /></Campo>
        <Campo label="Fecha objetivo de lanzamiento *"><input type="date" name="objetivo" className={inputCls} required min={siguienteDia} value={p.objetivo} onChange={(e) => pon({ objetivo: e.target.value })} /></Campo>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs text-slate-400">Fecha en que se terminó cada etapa (vacía = sin terminar)</legend>
        {ETAPAS.map((e) => (
          <label key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-200">
            <span>{e.nombre} <span className="text-xs text-slate-500">{e.pct}%{conPlazo && ` · vence el ${dia(vencimientoEtapa(p, e.pct))}`}</span></span>
            <input
              type="date"
              name={`etapa-${e.id}`}
              className={`${inputCls} !w-40`}
              max={hoy}
              value={p.etapas[e.id] ?? ''}
              onChange={(ev) => {
                const etapas = { ...p.etapas };
                if (ev.target.value) etapas[e.id] = ev.target.value;
                else delete etapas[e.id];
                pon({ etapas });
              }}
            />
          </label>
        ))}
      </fieldset>
      <Campo label="Cancelado el (vacío = sigue activo)"><input type="date" name="cancelado" className={`${inputCls} !w-40`} max={hoy} value={p.cancelado ?? ''} onChange={(e) => pon({ cancelado: e.target.value || null })} /></Campo>
      <Campo label="Notas"><textarea name="notas" className={inputCls} rows={3} maxLength={4000} value={p.notas} onChange={(e) => pon({ notas: e.target.value })} /></Campo>
    </Formulario>
  );
}

interface PaginaProductos {
  items: { id: number; name: string; currentCost: number }[];
  total: number;
}

function ElegirProductos({ elegidos, onChange }: { elegidos: ProductoMejora[]; onChange: (p: ProductoMejora[]) => void }) {
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setBusca(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);
  const q = useApiQuery<PaginaProductos>(['products-cost', busca, 'desarrollo'], `/api/products-cost?${new URLSearchParams({ q: busca, limit: '100' })}`, { enabled: busca.length >= 2 });
  const ids = new Set(elegidos.map((p) => p.id));
  const vigente = busca.length >= 2 && texto.trim() === busca && !q.isPlaceholderData;
  const items = vigente ? (q.data?.items ?? []) : [];
  const faltan = items.filter((i) => !ids.has(i.id));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs text-slate-400">Productos que llevan el cambio *</legend>
      <input
        type="search"
        aria-label="Buscar producto fabricado"
        className={inputCls}
        placeholder="Buscar por nombre, por ejemplo: base azul"
        autoCorrect="off"
        spellCheck={false}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      {texto.trim().length >= 2 && (
        <div className="rounded border border-slate-800">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2 py-1 text-xs text-slate-500" role="status">
            <span>{q.error ? 'No se pudo buscar en Odoo' : !vigente || q.isLoading ? 'Buscando…' : `${q.data?.total ?? 0} productos${(q.data?.total ?? 0) > items.length ? `, se ven los primeros ${items.length}` : ''}`}</span>
            {faltan.length > 1 && <button type="button" className="text-brand-400 hover:underline" onClick={() => onChange([...elegidos, ...faltan.map((i) => ({ id: i.id, nombre: i.name }))])}>Agregar los {faltan.length}</button>}
          </div>
          <ul className="max-h-40 overflow-y-auto">
            {items.map((i) => (
              <li key={i.id}>
                <label className="flex cursor-pointer items-center gap-2 px-2 py-1 text-sm text-slate-200 hover:bg-slate-800/60">
                  <input type="checkbox" checked={ids.has(i.id)} onChange={() => onChange(ids.has(i.id) ? elegidos.filter((p) => p.id !== i.id) : [...elegidos, { id: i.id, nombre: i.name }])} />
                  <span className="flex-1">{i.name}</span>
                  <span className="text-xs tabular-nums text-slate-500" title="Costo actual en Odoo, solo como referencia">{pesos.format(i.currentCost)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      {elegidos.length > 0 && (
        <ul className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
          {elegidos.map((p) => (
            <li key={p.id} className="flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-200">
              {p.nombre}
              <button type="button" aria-label={`Sacar ${p.nombre}`} className="text-slate-400 hover:text-slate-100" onClick={() => onChange(elegidos.filter((x) => x.id !== p.id))}>×</button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

export function FormMejora({ inicial, hoy, editable, enviar, onClose }: Props<Mejora>) {
  const [m, setM] = useState(() => ({
    id: inicial?.id ?? crypto.randomUUID(),
    descripcion: inicial?.descripcion ?? '',
    tipo: inicial?.tipo ?? ('mp' as Mejora['tipo']),
    fecha: inicial?.fecha ?? hoy,
    productos: inicial?.productos ?? [],
    notas: inicial?.notas ?? '',
  }));
  const [antes, setAntes] = useState(inicial ? String(inicial.costoAntes) : '');
  const [despues, setDespues] = useState(inicial ? String(inicial.costoDespues) : '');
  const pon = (x: Partial<typeof m>) => setM((v) => ({ ...v, ...x }));
  const dif = antes && despues ? Number(antes) - Number(despues) : null;
  const guardar = async () => {
    if (!m.productos.length) return 'Elegí al menos un producto.';
    if (Number(despues) >= Number(antes)) return 'El costo de después tiene que ser menor que el de antes.';
    return enviar('POST', { accion: 'mejora', datos: { ...m, costoAntes: Number(antes), costoDespues: Number(despues) } });
  };
  return (
    <Formulario
      titulo={inicial ? 'Mejora' : 'Nueva mejora'}
      editable={editable}
      onClose={onClose}
      onGuardar={guardar}
      onBorrar={inicial ? () => enviar('DELETE', { que: 'mejora', id: m.id }) : undefined}
    >
      <Campo label="Qué se cambió *"><input name="descripcion" className={inputCls} required maxLength={1000} value={m.descripcion} onChange={(e) => pon({ descripcion: e.target.value })} /></Campo>
      <fieldset>
        <legend className="mb-1 text-xs text-slate-400">Dónde está el ahorro</legend>
        <div className="flex gap-4 text-sm text-slate-200">
          {([['mp', 'Materia prima'], ['mo', 'Mano de obra']] as const).map(([v, t]) => (
            <label key={v} className="flex items-center gap-2"><input type="radio" name="tipo" checked={m.tipo === v} onChange={() => pon({ tipo: v })} />{t}</label>
          ))}
        </div>
      </fieldset>
      <ElegirProductos elegidos={m.productos} onChange={(productos) => pon({ productos })} />
      <Campo label="Se fabrica con el cambio desde *"><input type="date" name="fecha" className={`${inputCls} !w-40`} required value={m.fecha} onChange={(e) => pon({ fecha: e.target.value })} /></Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Costo por unidad antes ($) *"><input type="number" name="antes" className={inputCls} required min={0.01} step="any" value={antes} onChange={(e) => setAntes(e.target.value)} /></Campo>
        <Campo label="Costo por unidad después ($) *"><input type="number" name="despues" className={inputCls} required min={0} step="any" value={despues} onChange={(e) => setDespues(e.target.value)} /></Campo>
      </div>
      <p className="text-xs text-slate-500">
        Usá los mismos precios de insumos en los dos costos. Valen para todos los productos elegidos: si el ahorro cambia según la medida, cargá una mejora por medida.
        {dif != null && dif > 0 && <b className="mt-1 block text-slate-200">Ahorro por unidad: {pesos.format(dif)}</b>}
      </p>
      <Campo label="Notas"><textarea name="notas" className={inputCls} rows={3} maxLength={4000} value={m.notas} onChange={(e) => pon({ notas: e.target.value })} /></Campo>
    </Formulario>
  );
}
