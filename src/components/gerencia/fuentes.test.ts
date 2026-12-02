import { describe, expect, it } from 'vitest';
import { fuenteDe, type TabGerencia } from './fuentes';

// Etiquetas tal como se ven en las tarjetas, barras y evolutivos de cada pestaña.
const ETIQUETAS: Record<TabGerencia, string[]> = {
  ventas: ['Sillones · UE', 'Sillones · unidades', 'Colchones · UE', 'Colchones · unidades', 'Block (kg)', 'Block kg', 'Reventa $', 'Reventa ($)', 'Total eq. sillones', 'Total equivalente (unid.)', 'Total equivalente (sillones)'],
  produccion: ['Sillones · UE', 'Sillones · unidades', 'Colchones · UE', 'Colchones · unidades', 'Total eq. sillones', 'Total equivalente (unid.)', 'Total equivalente (sillones)'],
  facturacion: ['Sillones · UE', 'Colchones · unidades', 'Block (kg)', 'Block kg', 'Total eq. sillones', 'Total equivalente (unid.)', 'Total equivalente (sillones)', 'Total facturado $', 'Total facturado ($)', 'Sillones $', 'Colchones $', 'Block $', 'Reventa $', 'Flete $'],
};

describe('fuenteDe', () => {
  for (const [tab, labels] of Object.entries(ETIQUETAS) as [TabGerencia, string[]][]) {
    it(`explica todos los indicadores de ${tab}`, () => {
      for (const l of labels) expect(fuenteDe(tab, l), `${tab} · ${l}`).toMatch(/Real:[\s\S]*Objetivo:/);
    });
  }

  it('distingue UE de unidades', () => {
    expect(fuenteDe('ventas', 'Sillones · UE')).toContain('unidad equivalente');
    expect(fuenteDe('ventas', 'Sillones · unidades')).toContain('sin ponderar');
  });

  it('los desgloses $ de facturación aclaran que no tienen objetivo', () => {
    expect(fuenteDe('facturacion', 'Flete $')).toContain('solo se muestra el real');
  });

  it('un indicador desconocido no inventa explicación', () => {
    expect(fuenteDe('ventas', 'Algo raro')).toBeUndefined();
  });
});
