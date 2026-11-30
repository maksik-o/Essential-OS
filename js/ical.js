/* Развёрнутое расписание iCalendar: отдельное событие на каждое занятие. */
const unfold = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
const unescapeText = text => (text || '').replace(/\\([nN,;\\])/g, (_, ch) => /[nN]/.test(ch) ? '\n' : ch);
const pad = n => String(n).padStart(2, '0');
const dayKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const clock = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function readEvents(text) {
  const lines = unfold(text).trim().split('\n');
  if (lines[0].toUpperCase() !== 'BEGIN:VCALENDAR' || lines.at(-1).toUpperCase() !== 'END:VCALENDAR') {
    throw new Error('Выберите файл расписания в формате .ics.');
  }
  const events = [];
  const stack = [];
  let event = null;
  for (const line of lines) {
    // Двоеточие внутри кавычек (например, в TZID) не отделяет значение.
    const prop = /^([\w-]+)((?:;(?:[^:"]|"[^"]*")*)?):(.*)$/u.exec(line);
    if (!prop) continue;
    const [, name, params, value] = prop;
    const key = name.toUpperCase();
    if (key === 'BEGIN') {
      const part = value.trim().toUpperCase();
      if (part === 'VEVENT' && stack.length === 1 && stack[0] === 'VCALENDAR') event = new Map();
      stack.push(part);
    } else if (key === 'END') {
      const part = stack.pop();
      if (part !== value.trim().toUpperCase()) throw new Error('Файл расписания повреждён.');
      if (part === 'VEVENT' && event && stack.length === 1) {
        events.push(event);
        event = null;
      }
    } else if (stack.length === 2 && event && !event.has(key)) {
      event.set(key, { params, value });
    }
  }
  if (stack.length) throw new Error('Файл расписания повреждён.');
  return events;
}

function inZone(wall, zone, formatters) {
  const fixed = /^(?:\()?GMT([+-])(\d{2}):(\d{2})(?:\)|$)/i.exec(zone);
  if (fixed) {
    const [, sign, hours, minutes] = fixed;
    if (+hours > 23 || +minutes > 59) throw new Error(`Неизвестный часовой пояс: ${zone}.`);
    return wall - (sign === '+' ? 1 : -1) * (+hours * 60 + +minutes) * 60000;
  }
  let formatter = formatters.get(zone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric',
      });
    } catch {
      throw new Error(`Неизвестный часовой пояс: ${zone}.`);
    }
    formatters.set(zone, formatter);
  }
  const offsetAt = instant => {
    const p = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
  };
  const before = wall - offsetAt(wall - 86400000);
  const after = wall - offsetAt(wall + 86400000);
  // На переходе часов выбираем первое вхождение или смещение до пропуска.
  return before + offsetAt(before) === wall ? before : after + offsetAt(after) === wall ? after : before;
}

function dateTime(prop, formatters) {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i.exec(prop?.value.trim());
  if (!match) throw new Error('У занятия некорректная или отсутствующая дата и время.');
  const [year, month, day, hours, minutes, seconds] = match.slice(1, 7).map(Number);
  const wall = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day
      || hours > 23 || minutes > 59 || seconds > 59) {
    throw new Error('У занятия некорректная дата и время.');
  }
  if (match[7]) return new Date(wall);
  const zone = /(?:^|;)TZID=(?:"([^"]+)"|([^;]+))/i.exec(prop.params);
  if (zone) return new Date(inZone(wall, unescapeText(zone[1] || zone[2]), formatters));
  return new Date(year, month - 1, day, hours, minutes, seconds);
}

function parseLesson(event, formatters) {
  const value = name => unescapeText(event.get(name)?.value).trim();
  const start = event.get('DTSTART');
  if (value('STATUS').toUpperCase() === 'CANCELLED' || /^\d{8}$/.test(start?.value.trim())) return null;
  if (['RRULE', 'RDATE', 'EXDATE', 'EXRULE', 'RECURRENCE-ID'].some(key => event.has(key))) {
    throw new Error('Выгрузите расписание, в котором каждое занятие записано отдельным событием.');
  }
  const from = dateTime(start, formatters);
  let to;
  if (event.has('DTEND')) {
    to = dateTime(event.get('DTEND'), formatters);
  } else {
    const duration = /^\+?PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(value('DURATION'));
    if (!duration) throw new Error('У занятия не указано время окончания.');
    const [, hours = 0, minutes = 0, seconds = 0] = duration;
    to = new Date(+from + ((+hours * 60 + +minutes) * 60 + +seconds) * 1000);
  }
  const date = dayKey(from);
  if (date !== dayKey(to) || clock(to) <= clock(from) || to <= from) {
    throw new Error('Начало и конец занятия должны быть в одном дне, с точностью до минут.');
  }
  const title = value('SUMMARY');
  if (!title) throw new Error('У одного из занятий отсутствует название.');
  const description = value('DESCRIPTION');
  const lines = description.split('\n').map(line => line.trim());
  const groupLine = lines.findIndex(line => /^[гп]:\s*\S/i.test(line));
  const kind = groupLine < 0 ? value('CATEGORIES') : lines[groupLine + 2] || '';
  return {
    uid: value('UID'), title, date, start: clock(from), end: clock(to),
    location: value('LOCATION'), description, kind,
    group: groupLine < 0 ? '' : lines[groupLine].replace(/^[гп]:\s*/i, ''),
    teacher: groupLine < 0 ? '' : lines[groupLine + 3] || '',
  };
}

export function lessonKey(lesson) {
  return JSON.stringify([lesson.title, lesson.date, lesson.start, lesson.end, lesson.location,
    lesson.kind, lesson.group, lesson.teacher]);
}

export function readExternalSchedule(text) {
  const formatters = new Map();
  const events = readEvents(text);
  const lessons = [];
  const seen = new Set();
  const uids = new Map();
  for (const event of events) {
    const lesson = parseLesson(event, formatters);
    if (!lesson) continue;
    const key = lessonKey(lesson);
    if (lesson.uid && uids.has(lesson.uid) && uids.get(lesson.uid) !== key) {
      throw new Error('В файле есть разные занятия с одним идентификатором.');
    }
    if (lesson.uid) uids.set(lesson.uid, key);
    if (seen.has(key)) continue;
    seen.add(key);
    lessons.push(lesson);
  }
  return lessons.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}
