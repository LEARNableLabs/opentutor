export const DAY_MS = 86_400_000;
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Shift the date label so a daylight-saving change cannot move the result (#310, #513).
export const addCalendarDays = (date, n) => utcDay(Date.parse(date) + n * DAY_MS);

/** The calendar date of an instant in an IANA time zone; UTC for a missing or unknown one (#310). */
export function dayIn(timeZone) {
  if (!timeZone) return utcDay;
  let format;
  try {
    format = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return utcDay;
  }
  return (ms) => {
    const part = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, value]));
    return `${part.year}-${part.month}-${part.day}`;
  };
}
