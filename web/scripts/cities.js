// GeoNames (CC BY 4.0) vía cities.json. Solo distribuimos los nombres por país.
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import countryList from 'country-list';

const cities = createRequire(import.meta.url)('cities.json');
const dir = new URL('../public/cities/', import.meta.url);
await mkdir(dir, { recursive: true });
const groups = new Map(countryList.getCodes().map((code) => [code, new Set()]));
const spanishNames = {
  'MX:Mexico City': 'Ciudad de México',
  'PA:Panama City': 'Ciudad de Panamá',
  'GT:Guatemala City': 'Ciudad de Guatemala',
  'CU:Havana': 'La Habana',
  'US:New York City': 'Nueva York',
};
for (const { country, name } of cities) {
  if (!groups.has(country)) groups.set(country, new Set());
  groups.get(country).add(spanishNames[country + ':' + name] || name.trim());
}

const sort = new Intl.Collator('es').compare;
const regions = new Intl.DisplayNames('es-CL', { type: 'region' });
const countries = [];
for (const [code, names] of groups) {
  countries.push({ code, name: regions.of(code) });
  await writeFile(new URL(code + '.json', dir), JSON.stringify([...names].sort(sort)));
}
countries.sort((a, b) => sort(a.name, b.name));
await writeFile(new URL('countries.json', dir), JSON.stringify(countries));
