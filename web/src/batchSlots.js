import { calendarItems, localTime, shiftDay } from './calendarData.js';

export function proposal({ start, time, weekdays, count, events, posts, zone, now = Date.now(), taken = [] }) {
  const slots = [];
  const last = shiftDay(localTime(now, zone), 60).slice(0, 10);
  if (!start || !time || start > last || !weekdays.length) return slots;
  const calendar = calendarItems(events, posts, zone, start, last);
  const occupied = new Set(taken);
  const minimum = localTime(now + 120000, zone);
  for (let day = start; day <= last && slots.length < count; day = shiftDay(day, 1)) {
    if (!weekdays.includes(new Date(day).getUTCDay())) continue;
    const at = day + 'T' + time;
    if (at < minimum || occupied.has(at)) continue;
    if (calendar.some((e) => e.allDay ? e.start <= day && day <= e.end :
      e.category === 'post' ? e.start === at : e.start <= at && e.end > at)) continue;
    slots.push(at);
  }
  return slots;
}
