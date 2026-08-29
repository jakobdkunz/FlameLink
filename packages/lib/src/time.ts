const EASTERN_TIME_ZONE = 'America/New_York';

export function getEasternDayBounds(epochMs: number = Date.now()) {
  const ymd = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(epochMs);
  const year = Number(ymd.find((part) => part.type === 'year')!.value);
  const month = Number(ymd.find((part) => part.type === 'month')!.value);
  const day = Number(ymd.find((part) => part.type === 'day')!.value);

  const midnightFor = (y: number, m: number, d: number) => {
    const guess = Date.UTC(y, m - 1, d, 5, 0, 0, 0);
    const hms = new Intl.DateTimeFormat('en-US', {
      timeZone: EASTERN_TIME_ZONE,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(guess);
    const hour = Number(hms.find((part) => part.type === 'hour')!.value);
    const minute = Number(hms.find((part) => part.type === 'minute')!.value);
    const second = Number(hms.find((part) => part.type === 'second')!.value);
    return guess - ((hour * 60 + minute) * 60 + second) * 1000;
  };

  return {
    startMs: midnightFor(year, month, day),
    nextStartMs: midnightFor(year, month, day + 1),
  };
}

export function getEasternStartOfDay(epochMs: number = Date.now()) {
  return getEasternDayBounds(epochMs).startMs;
}

export function getEasternDateString(epochMs: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(epochMs);
  const year = parts.find((part) => part.type === 'year')!.value;
  const month = parts.find((part) => part.type === 'month')!.value;
  const day = parts.find((part) => part.type === 'day')!.value;
  return `${year}-${month}-${day}`;
}
