export function localDateString(value = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function addLocalDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function jakartaHour(value = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(value));
}

export function machineShiftFromDate(value = new Date()) {
  const hour = jakartaHour(value);
  if (hour >= 7 && hour < 15) return "Shift 1";
  if (hour >= 15 && hour < 23) return "Shift 2";
  return "Shift 3";
}

export function productionDateFromDate(value = new Date()) {
  const calendarDate = localDateString(value);
  return jakartaHour(value) < 7 ? addLocalDays(calendarDate, -1) : calendarDate;
}

export function previousLocalDate(value = new Date()) {
  return addLocalDays(localDateString(value), -1);
}

export function shiftFromDate(value = new Date()) {
  const hour = jakartaHour(value);
  if (hour >= 7 && hour < 15) return "Shift 1";
  if (hour >= 15 && hour < 23) return "Shift 2";
  return "Di luar shift";
}
