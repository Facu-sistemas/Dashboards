import { jsonResponse } from '@/lib/api-helpers';
import { CORTE_VALIDO_MS, type CorteBase } from '@/lib/admin-tipos';
import { getSupabaseAdminClient } from './admin';
import { faltaSql } from './admin-panel';

/**
 * ¿Responde la base? El cartel "la base de datos no responde" sale únicamente de acá: dos intentos seguidos sin respuesta.
 * Un error de la consulta (falta una tabla, un permiso) no es un corte: la base contestó.
 */
export interface EstadoBase {
  ok: boolean;
  motivo: string;
}

const TOPE_MS = 6_000;
const MEMORIA_MS = 10_000;

/** Respuesta de Supabase que significa "no se pudo llegar a la base", y no "la consulta está mal". */
export const sinRespuesta = (status: number | undefined) => status === 0 || (status !== undefined && status >= 500);

async function intentar(): Promise<EstadoBase> {
  try {
    // Sin los reintentos de la librería: acá ya se prueba dos veces, y taparían el motivo real.
    const { status, error } = await getSupabaseAdminClient().from('perfiles').select('id').limit(1).retry(false).abortSignal(AbortSignal.timeout(TOPE_MS));
    if (!error || !sinRespuesta(status)) return { ok: true, motivo: '' };
    return { ok: false, motivo: status ? `Error ${status}` : `Sin respuesta en ${TOPE_MS / 1000} s` };
  } catch {
    return { ok: false, motivo: `Sin respuesta en ${TOPE_MS / 1000} s` };
  }
}

let ultimo: { estado: EstadoBase; venceEn: number } | null = null;
let enCurso: Promise<EstadoBase> | null = null;

export async function comprobarBase(): Promise<EstadoBase> {
  if (ultimo && Date.now() < ultimo.venceEn) return ultimo.estado;
  enCurso ??= (async () => {
    let estado = await intentar();
    if (!estado.ok) {
      await new Promise((r) => setTimeout(r, 3_000));
      estado = await intentar();
    }
    if (!estado.ok) console.error('[base sin respuesta]', estado.motivo);
    ultimo = { estado, venceEn: Date.now() + MEMORIA_MS };
    enCurso = null;
    return estado;
  })();
  return enCurso;
}

export const respuestaCaida = (estado: EstadoBase) =>
  jsonResponse(
    // `baseCaida` solo si está confirmado: es lo que muestra el cartel y anota el corte.
    { ok: false, error: 'La base de datos no responde. Probá de nuevo en un momento.', baseCaida: !estado.ok, motivo: estado.motivo, ahora: new Date().toISOString() },
    { status: 503, headers: { 'Retry-After': '15' } },
  );

/** Página propia para cuando no se puede ni validar la sesión. No muestra ningún dato y vuelve sola cuando la base contesta. */
export const paginaCaida = () =>
  new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>La base de datos no responde — Frontera Living</title>
<style>:root{color-scheme:dark light}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Manrope,system-ui,sans-serif;background:#020617;color:#f1f5f9;padding:1rem;box-sizing:border-box}main{max-width:32rem;border:1px solid #f87171;border-radius:.75rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .75rem}p{color:#cbd5e1;margin:.5rem 0;line-height:1.5}</style></head>
<body><main role="alert"><h1>La base de datos no responde</h1><p>La web no puede cargar hasta que vuelva. Tu sesión sigue abierta: no hace falta que entres de nuevo.</p><p>Avisale a Sistemas. Esta página se actualiza sola.</p></main>
<script>
const CLAVE='fl-base-corte';
async function revisar(){
  try{
    const r=await fetch('/api/latido',{method:'POST',credentials:'same-origin',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify({ruta:'',visita:false})});
    if(r.status!==503)return location.reload();
    const j=await r.json();
    if(j.baseCaida){const p=JSON.parse(localStorage.getItem(CLAVE)||'null');localStorage.setItem(CLAVE,JSON.stringify({desde:p?p.desde:j.ahora,hasta:j.ahora,motivo:j.motivo}));}
  }catch{}
  setTimeout(revisar,15000);
}
setTimeout(revisar,3000);
</script></body></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '15' } },
  );

/** Anota un corte que avisó un navegador. Se descarta lo que no cierra: del futuro, al revés o de hace más de un día. */
export async function registrarCorte(corte: { desde: string; hasta: string; motivo: string }): Promise<void> {
  const desde = Date.parse(corte.desde);
  const hasta = Date.parse(corte.hasta);
  const ahora = Date.now();
  if (!(desde <= hasta && hasta <= ahora + 60_000 && desde >= ahora - CORTE_VALIDO_MS)) return;
  const { error } = await getSupabaseAdminClient().rpc('registrar_corte', { p_inicio: corte.desde, p_fin: corte.hasta, p_motivo: corte.motivo });
  if (error) console.error('[corte de la base]', error.message);
}

export async function listCortes(): Promise<CorteBase[] | null> {
  const { data, error } = await getSupabaseAdminClient().from('base_cortes').select('inicio, fin, motivo').order('fin', { ascending: false }).limit(100);
  if (faltaSql(error)) return null;
  if (error) throw new Error(error.message);
  return data as CorteBase[];
}
