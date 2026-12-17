interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = new Map<string, number>();
  for (const part of parts) {
    if (part.type !== 'literal') {
      map.set(part.type, Number(part.value));
    }
  }

  const rawHour = map.get('hour') ?? 0;
  return {
    year: map.get('year') ?? 1970,
    month: map.get('month') ?? 1,
    day: map.get('day') ?? 1,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: map.get('minute') ?? 0,
    second: map.get('second') ?? 0,
  };
}

function zonedWallClockToUtc(year: number, month: number, day: number, timeZone: string): Date {
  const targetWallMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  // Iterasi 2 langkah agar akurat meski ada transisi DST pada zona waktu tertentu
  let utcMs = targetWallMs;
  for (let i = 0; i < 2; i++) {
    const actual = getZonedParts(new Date(utcMs), timeZone);
    const actualWallMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0,
    );
    utcMs += targetWallMs - actualWallMs;
  }
  return new Date(utcMs);
}

/**
 * Menghitung batas awal hari (00:00:00) dan waktu reset berikutnya pada zona waktu IANA tertentu.
 */
export function getQuotaDayBounds(
  now: Date,
  timeZone: string,
): { startOfDay: Date; nextReset: Date } {
  const today = getZonedParts(now, timeZone);
  const startOfDay = zonedWallClockToUtc(today.year, today.month, today.day, timeZone);
  const nextDayRef = new Date(Date.UTC(today.year, today.month - 1, today.day + 1, 0, 0, 0, 0));
  const nextReset = zonedWallClockToUtc(
    nextDayRef.getUTCFullYear(),
    nextDayRef.getUTCMonth() + 1,
    nextDayRef.getUTCDate(),
    timeZone,
  );
  return { startOfDay, nextReset };
}

export function formatQuotaResetTime(date: Date, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
  return `${formatted} (${timeZone})`;
}
