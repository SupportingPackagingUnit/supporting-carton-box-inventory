export function localDateString(value = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

export function shiftFromDate(value = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(value));
  if (hour >= 7 && hour < 15) return "Shift 1";
  if (hour >= 15 && hour < 23) return "Shift 2";
  return "Di luar shift";
}
