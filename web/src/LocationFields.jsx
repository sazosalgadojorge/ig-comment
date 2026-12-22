import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { limits } from '../../server/src/contactFields.js';

const normalize = (value) => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const pageSize = 60;

function useCatalog(key) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    fetch('/cities/' + key + '.json', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((rows) => {
        if (!Array.isArray(rows)) throw new Error();
        if (!controller.signal.aborted) setResult({ key, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, rows: [], failed: true });
      });
    return () => controller.abort();
  }, [key]);
  return result?.key === key ? result : null;
}

function PlaceSelect({ label, placeholder, items, value, onChange, disabled, maxLength, custom }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(pageSize);
  const list = useRef(null);
  const search = normalize(query);
  const indexed = useMemo(() => items.map((name) => ({ name, key: normalize(name) })), [items]);
  const matches = useMemo(() => {
    const rows = indexed.filter((item) => item.key.includes(search));
    if (search) rows.sort((a, b) => Number(b.key.startsWith(search)) - Number(a.key.startsWith(search)));
    return rows;
  }, [indexed, search]);
  const options = matches.slice(0, limit).map(({ name }) => ({ name, text: name }));
  if (custom && search && !matches.some((item) => item.key === search)) {
    options.push({ name: query.trim(), text: 'Usar «' + query.trim() + '»' });
  }
  if (value && !search) options.unshift({ name: '', text: 'Quitar selección' });

  function reset(text) {
    setQuery(text);
    setLimit(pageSize);
    setActive(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function choose(name) {
    onChange(name);
    setOpen(false);
  }
  function navigate(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (options[active]) choose(options[active].name);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, Math.min(options.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      if (next >= limit - 1 && matches.length > limit) setLimit(limit + pageSize);
      setActive(next);
      list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    }
  }

  return (
    <div className="grid min-w-0 gap-2">
      <label htmlFor={id}>{label}</label>
      <Popover.Root open={open} onOpenChange={(next) => { if (next) reset(''); setOpen(next); }}>
        <Popover.Trigger asChild>
          <Button id={id} type="button" variant="outline" disabled={disabled}
            className="w-full min-w-0 justify-between px-3 font-normal">
            <span className={cn('truncate', !value && 'text-muted-foreground')}>{value || placeholder}</span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={4} collisionPadding={12} aria-label={label}
            className="z-50 flex max-h-[min(20rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] flex-col rounded-lg border bg-popover text-sm text-popover-foreground shadow-md">
            <div className="flex items-center gap-2 border-b px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input role="combobox" aria-label={'Buscar ' + label.toLowerCase()} aria-expanded="true"
                aria-controls={id + '-list'} aria-autocomplete="list" autoComplete="off"
                aria-activedescendant={options[active] ? id + '-' + active : undefined}
                className="h-10 w-full min-w-0 bg-transparent text-base outline-none md:text-sm"
                value={query} maxLength={maxLength} placeholder={'Buscar ' + label.toLowerCase() + '…'}
                onChange={(e) => reset(e.target.value)} onKeyDown={navigate} />
            </div>
            <div ref={list} id={id + '-list'} role="listbox" aria-label={label} className="overflow-y-auto overscroll-contain p-1"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (matches.length > limit && el.scrollTop + el.clientHeight >= el.scrollHeight - 80) setLimit(limit + pageSize);
              }}>
              {options.map(({ name, text }, i) => (
                <button type="button" key={name} tabIndex={-1} id={id + '-' + i} role="option"
                  aria-selected={name === value} onClick={() => choose(name)}
                  className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left wrap-anywhere hover:bg-accent',
                    active === i && 'bg-accent', !name && 'text-muted-foreground')}>
                  {text}{name && name === value && <Check className="size-4 shrink-0" />}
                </button>
              ))}
            </div>
            {!options.length && <p className="p-3 text-muted-foreground">{custom ? 'Escribe tu ciudad.' : 'Sin coincidencias.'}</p>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export default function LocationFields({ country = '', city = '', onChange }) {
  const countries = useCatalog('countries');
  const names = useMemo(() => countries?.rows.map((row) => row.name) || [], [countries]);
  const code = countries?.rows.find((row) => normalize(row.name) === normalize(country) || row.code === country.toUpperCase())?.code;
  const cities = useCatalog(code);
  const loading = !countries || Boolean(code && !cities);
  return (
    <>
      {countries?.failed ? (
        <label className="grid gap-2">País
          <Input value={country} maxLength={limits.country} onChange={(e) => onChange(e.target.value, '')} />
        </label>
      ) : (
        <PlaceSelect label="País" items={names} value={country} maxLength={limits.country} disabled={!countries}
          placeholder={countries ? 'Selecciona un país' : 'Cargando países…'}
          onChange={(next) => onChange(next, normalize(next) === normalize(country) ? city : '')} />
      )}
      <PlaceSelect label="Ciudad" items={cities?.rows || []} value={city} maxLength={limits.city} custom
        disabled={loading || (!country && !city)}
        placeholder={!country ? 'Primero elige un país' : loading ? 'Cargando ciudades…' : 'Selecciona una ciudad'}
        onChange={(next) => onChange(country, next)} />
    </>
  );
}
