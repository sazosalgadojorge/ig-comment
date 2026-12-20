// Cálculos de la pestaña «Métricas de la cuenta», separados de la pantalla para poder probarlos.

// Pasa las horas UTC del servidor a la hora local (`offsetHours`, p. ej. -3 en Chile) y marca las 3 con más
// seguidores conectados. Si Meta no tiene a nadie conectado (todo 0), no hay mejores horas que mostrar.
export function bestHours(hoursUtc, offsetHours) {
  if (!Array.isArray(hoursUtc) || hoursUtc.length !== 24) return { hours: [], top: [] };
  const hours = hoursUtc
    .map((value, utc) => ({ hour: (((utc + offsetHours) % 24) + 24) % 24, value: Number(value) || 0 }))
    .sort((a, b) => a.hour - b.hour);
  if (!hours.some((h) => h.value > 0)) return { hours: [], top: [] };
  const top = [...hours].sort((a, b) => b.value - a.value || a.hour - b.hour).slice(0, 3).map((h) => h.hour).sort((a, b) => a - b);
  return { hours, top };
}

export const EUROPE = new Set(['ES', 'PT', 'FR', 'IT', 'DE', 'GB', 'IE', 'NL', 'BE', 'LU', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'GR', 'HR', 'SI', 'RS', 'BA', 'ME', 'MK', 'AL', 'EE', 'LV', 'LT', 'UA', 'MT', 'CY', 'AD', 'MC']);

export const sum = (list) => (list || []).reduce((t, r) => t + (Number(r.value) || 0), 0);

// Porcentaje entero, o null si no hay total con qué calcularlo.
export const pct = (part, total) => (part == null || !total ? null : Math.round((part / total) * 100));

// Parte de España y de Europa entre los países que entrega Meta.
export function countryShares(countries) {
  const total = sum(countries);
  if (!total) return null;
  return {
    spain: pct(countries.find((c) => c.key === 'ES')?.value || 0, total),
    europe: pct(sum(countries.filter((c) => EUROPE.has(c.key))), total),
  };
}
