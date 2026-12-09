import { fmtPct2, semaforo } from './s5-calc';
import { SEM_TEXT } from './sgc-ui';

/** % con semáforo y 2 decimales (53,50%). */
export function PctSem({ pct, className = '' }: { pct: number | null; className?: string }) {
  return <span className={`font-semibold tabular-nums ${SEM_TEXT[semaforo(pct)]} ${className}`}>{fmtPct2(pct)}</span>;
}
