import { useState } from 'react';
import Tip from '@/components/shared/Tip';
import { COL } from '@/components/tablero-central/estilos';
import { estadoDe } from '@/lib/tablero-central/semaforo';
import type { PlanProduccionDailyRow, PlanProduccionGauge } from './types';

type Metrica = 'cumplimientoPct' | 'planificadoPct' | 'cerradoPct';

// Mismos objetivos y tolerancia (5%) que las tarjetas del Tablero central: «Cumplimiento de la planificación» (90%) y «Plan consensuado vs real» (95%).
const METRICAS: { key: Metrica; label: string; objetivo: number; ayuda: string }[] = [
  {
    key: 'cumplimientoPct',
    label: 'Cumplimiento',
    objetivo: 90,
    ayuda:
      'Cumplimiento % = lo planificado para un día que se cerró ESE MISMO día ÷ lo planificado hasta hoy. Verde desde 90% (el objetivo del Tablero central), amarillo hasta 5% por debajo, rojo menos.',
  },
  {
    key: 'planificadoPct',
    label: 'Planificado',
    objetivo: 95,
    ayuda: 'Planificado % = lo planificado en el mes ÷ el objetivo mensual de Gerencia. Verde desde 95%, amarillo hasta 5% por debajo, rojo menos.',
  },
  {
    key: 'cerradoPct',
    label: 'Cerrado',
    objetivo: 95,
    ayuda: 'Cerrado % = lo que se cerró en el mes (aunque se haya planificado antes) ÷ el objetivo mensual de Gerencia. Verde desde 95%, amarillo hasta 5% por debajo, rojo menos.',
  },
];

const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const nombreMes = (iso: string) => `${MES_CORTO[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

function Barras({ titulo, rows, pick, metrica, mesElegido, mesEnCurso, onElegir }: {
  titulo: string;
  rows: PlanProduccionDailyRow[];
  pick: (r: PlanProduccionDailyRow) => PlanProduccionGauge;
  metrica: (typeof METRICAS)[number];
  mesElegido: string;
  mesEnCurso: string;
  onElegir: (y: number, m: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">{titulo}</span>
      <div className="flex max-w-full items-end gap-1 overflow-x-auto pt-1">
        {rows.map((r) => {
          const mes = r.date.slice(0, 7);
          const pct = Math.round(pick(r)[metrica.key]);
          const estado = estadoDe({ direccion: '+', tolerancia: 0.05 }, pct, metrica.objetivo);
          const col = COL[estado];
          const parcial = mes === mesEnCurso;
          const texto = `${nombreMes(r.date)}: ${metrica.label} ${pct}% (objetivo ${metrica.objetivo}%).${parcial ? ' Mes en curso: todavía parcial.' : ''}`;
          return (
            <button
              key={mes}
              type="button"
              onClick={() => onElegir(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)))}
              title={texto}
              aria-label={texto}
              className={`flex w-8 shrink-0 flex-col items-center gap-1 rounded-md px-0.5 pb-1 pt-0.5 ${mes === mesElegido ? 'bg-slate-800' : 'hover:bg-slate-800/60'}`}
            >
              <span className="text-[10px] font-bold tabular-nums text-slate-400">{pct}%</span>
              <i
                className="block w-4 rounded-sm"
                style={{
                  height: 8 + (Math.min(pct, 100) / 100) * 48,
                  background: parcial ? `repeating-linear-gradient(45deg, ${col} 0 4px, transparent 4px 7px)` : col,
                  border: parcial ? `1px solid ${col}` : undefined,
                }}
              />
              <span className="text-[10px] font-bold text-slate-500">{MES_CORTO[Number(mes.slice(5, 7)) - 1]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Evolutivo de los últimos meses (barras de semáforo, mes en curso rayado), igual que «% que cumplen» del Tablero central. */
export default function PlanProduccionEvolutivo({ rows, mesElegido, mesEnCurso, onElegir }: {
  rows: PlanProduccionDailyRow[];
  mesElegido: string;
  mesEnCurso: string;
  onElegir: (y: number, m: number) => void;
}) {
  const [key, setKey] = useState<Metrica>('cumplimientoPct');
  const metrica = METRICAS.find((m) => m.key === key)!;
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Tip text={`Mes contra mes, hasta el mes elegido (máximo 12). Cada barra es un mes completo: el color es el semáforo contra el objetivo y el mes en curso va rayado porque todavía está parcial.\n\n${metrica.ayuda}\n\nSolo aparecen los meses con objetivo cargado por Gerencia (hoy desde enero 2026). Tocá una barra para ver ese mes. Todo sale de las órdenes de fabricación de Odoo.`} className="cursor-help border-b border-dotted border-slate-500">
          <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">{metrica.label} · últimos {rows.length === 12 ? '12 meses' : `${rows.length} ${rows.length === 1 ? 'mes' : 'meses'}`}</span>
        </Tip>
        <span role="group" aria-label="Métrica" className="inline-flex overflow-hidden rounded border border-slate-700">
          {METRICAS.map((m) => (
            <button key={m.key} type="button" aria-pressed={m.key === key} onClick={() => setKey(m.key)} className={`px-2.5 py-1 text-xs font-bold ${m.key === key ? 'bg-brand-500 text-white' : 'bg-slate-900 text-slate-300 hover:text-slate-100'}`}>
              {m.label}
            </button>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap items-start justify-center gap-x-12 gap-y-4">
        <Barras titulo="Living" rows={rows} pick={(r) => r.living} metrica={metrica} mesElegido={mesElegido} mesEnCurso={mesEnCurso} onElegir={onElegir} />
        <Barras titulo="Colchones" rows={rows} pick={(r) => r.colchones} metrica={metrica} mesElegido={mesElegido} mesEnCurso={mesEnCurso} onElegir={onElegir} />
      </div>
      <span className="text-[10px] text-slate-500">Objetivo {metrica.objetivo}% · rayado = mes en curso</span>
    </div>
  );
}
