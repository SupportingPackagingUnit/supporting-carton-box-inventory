const normalizeSearchValue = (value) => String(value ?? "")
  .normalize("NFKC")
  .toLocaleLowerCase("id-ID")
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .replace(/\s+/g, " ")
  .trim();

export function matchesSearch(values, query) {
  const terms = normalizeSearchValue(query).split(" ").filter(Boolean);
  if (terms.length === 0) return true;

  const candidates = values
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map(normalizeSearchValue);

  return terms.every((term) => candidates.some((candidate) => candidate.includes(term)));
}
