import { SCREENS, groupOf, tabLabel } from './nav.js';

const normalize = (text) => text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/^@/, '').replace(/\s+/g, ' ');

export function rememberSearch(history, query) {
  const value = query.trim().replace(/\s+/g, ' ');
  const key = normalize(value);
  if (!key) return history;
  return [value, ...history.filter((term) => normalize(term) !== key)].slice(0, 6);
}

export function searchIndex(search, reels, media, posts) {
  const known = new Map();
  for (const post of [...Object.values(reels).map((r) => r.media), ...media, ...posts]) {
    if (post) known.set(post.id, post);
  }
  const publications = Array.from(known.values(), (p) => ({
    title: p.caption || 'Publicación ' + p.id, detail: 'Instagram · ' + p.id,
    screen: 'dms', target: { id: p.id, media: p },
  }));
  return [...search, ...publications].map((item) => ({
    item,
    title: normalize(item.title || ''),
    text: normalize([SCREENS[item.screen], item.title, item.detail,
      !item.target ? groupOf(item.screen)?.label : '', !item.target ? tabLabel(item.screen) : ''].join(' ')),
  }));
}

export function searchMatches(index, query) {
  const key = normalize(query);
  if (!key) return index.filter(({ item }) => !item.target).map(({ item }) => item);
  const terms = key.split(' ');
  const groups = [[], [], [], []];
  for (const { item, title, text } of index) {
    if (!terms.every((term) => text.includes(term))) continue;
    const rank = title === key ? 0 : title.startsWith(key) ? 1 : title.includes(key) ? 2 : 3;
    groups[rank].push(item);
  }
  return groups.flat();
}
