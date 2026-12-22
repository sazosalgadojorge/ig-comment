import { useEffect, useState } from 'react';

export function readPref(key, fallback) {
  try { return JSON.parse(localStorage.getItem('flash:' + key)) ?? fallback; }
  catch { return fallback; }
}

export function usePreference(key, initial) {
  const [value, set] = useState(() => readPref(key, initial));
  useEffect(() => {
    try { localStorage.setItem('flash:' + key, JSON.stringify(value)); }
    catch { /* La vista sigue funcionando en navegación privada. */ }
  }, [key, value]);
  return [value, set];
}

export function applyTheme(mode) {
  const dark = mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}
applyTheme(readPref('theme', 'auto'));
