import { useEffect, useState } from 'react';
import QueryProvider from '@/components/QueryProvider';
import { useApiQuery } from '@/components/dashboard/useApiQuery';
import { INDICADORES } from '@/lib/tablero-central/catalogo';
import type { Estado } from '@/lib/tablero-central/semaforo';
import type { Accion } from '@/lib/supabase/tablero-central-acciones';
import PlanAccionPanel, { CLAVE_ACCIONES, abierta } from './PlanAccionPanel';

/** Misma clave que escribe el Tablero central al tocar una tarjeta (ver TableroCentralApp). */
const CLAVE_VOLVER = 'fl-volver-tablero';

interface Marca {
  destino: string;
  plan?: { id: string; codigo: string; estado: Estado; valor: number | null; objetivo: number; mesTexto: string };
}

function Boton({ marca }: { marca: NonNullable<Marca['plan']> }) {
  const [abierto, setAbierto] = useState(false);
  const { data } = useApiQuery<{ disponible: boolean; acciones: Accion[] }>(CLAVE_ACCIONES, '/api/tablero-central-acciones');
  const ind = INDICADORES.find((i) => i.id === marca.id);
  if (!ind) return null;
  const acciones = (data?.acciones ?? []).filter((a) => a.indicadorId === ind.id);
  const abiertas = acciones.filter(abierta).length;
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title="Plan de acción y ficha técnica de este indicador: qué se va a hacer para corregir el desvío, cómo se calcula y de dónde sale el dato."
        className="mb-2 inline-flex w-fit items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-4 py-1.5 text-sm font-semibold text-slate-100 shadow-lg transition hover:border-brand-500"
      >
        Plan de acción y ficha técnica
        {abiertas > 0 && <span className="rounded-full bg-amber-500/20 px-2 text-xs font-bold text-amber-400">{abiertas} {abiertas === 1 ? 'abierta' : 'abiertas'}</span>}
      </button>
      {abierto && (
        <PlanAccionPanel
          ind={ind}
          codigo={marca.codigo}
          estado={marca.estado}
          valor={marca.valor}
          objetivo={marca.objetivo}
          mesTexto={marca.mesTexto}
          acciones={acciones}
          disponible={data?.disponible ?? true}
          onClose={() => setAbierto(false)}
        />
      )}
    </>
  );
}

/** Botón de la pestaña de detalle: solo aparece si se llegó desde una tarjeta del Tablero central (la tarjeta deja los datos del indicador en sessionStorage). */
export default function PlanAccionDetalle() {
  const [marca, setMarca] = useState<NonNullable<Marca['plan']> | null>(null);
  useEffect(() => {
    try {
      const m = JSON.parse(sessionStorage.getItem(CLAVE_VOLVER) || 'null') as Marca | null;
      if (m?.plan && m.destino === location.pathname) setMarca(m.plan);
    } catch {
      /* sin sessionStorage no hay indicador de origen: el botón no aparece */
    }
  }, []);
  if (!marca) return null;
  return (
    <QueryProvider>
      <Boton marca={marca} />
    </QueryProvider>
  );
}
