const LOCATION_GROUP_ORDER = new Map([
  ["J", 0],
  ["E", 1],
  ["L", 2],
  ["LL", 3],
]);

export function compareLocationCodes(left, right) {
  const a = String(left?.code || "").toUpperCase();
  const b = String(right?.code || "").toUpperCase();
  const parse = (code) => {
    if (code === "PENERIMAAN") return { group: 4, prefix: code, number: 0 };
    if (code.startsWith("MESIN-")) return { group: 6, prefix: code, number: 0 };
    const match = code.match(/^([A-Z]+)-?(\d+)$/);
    const prefix = match?.[1] || code;
    return {
      group: LOCATION_GROUP_ORDER.get(prefix) ?? 5,
      prefix,
      number: Number(match?.[2] || 0),
    };
  };
  const parsedA = parse(a);
  const parsedB = parse(b);
  return parsedA.group - parsedB.group
    || parsedA.prefix.localeCompare(parsedB.prefix, "id")
    || parsedA.number - parsedB.number
    || a.localeCompare(b, "id", { numeric: true });
}

export function sortLocations(locations = []) {
  return [...locations].sort(compareLocationCodes);
}
