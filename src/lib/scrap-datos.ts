import { withTtlCache } from '@/lib/cache';
import { leerConsumoOdoo } from '@/lib/odoo/scrap-consumo';
import { leerScrapSheets, type ScrapSheets } from '@/lib/scrap-sheets';

/**
 * Desperdicio de las hojas de Google + consumo de Odoo (el que Producción cargaba a mano en las hojas pasa a salir de Odoo).
 * Si Odoo no responde, se devuelven las hojas tal cual y se avisa en `avisoConsumo`.
 */
export async function leerScrap(): Promise<ScrapSheets> {
  return withTtlCache('scrap-datos', 60_000, async () => {
    const hojas = await leerScrapSheets();
    try {
      const desdeMadera = hojas.madera.dias[0]?.fecha ?? new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
      const odoo = await leerConsumoOdoo(desdeMadera, hojas.madera.kgPorM2);
      const poliester = hojas.poliester.map((f) => ({ ...f, consumoKg: odoo.poliester.find((x) => x.mes === f.mes)?.kg ?? f.consumoKg.map(() => 0) }));
      return { ...hojas, poliester, consumoMadera: odoo.madera, consumoDeOdoo: true };
    } catch (err) {
      console.error('[scrap] consumo de Odoo', err);
      return { ...hojas, poliester: hojas.poliester.map((f) => ({ ...f, consumoKg: f.consumoKg.map(() => 0) })), consumoDeOdoo: false, avisoConsumo: 'No se pudo leer el consumo de Odoo: sin él no se calculan los porcentajes de desperdicio.' };
    }
  });
}
