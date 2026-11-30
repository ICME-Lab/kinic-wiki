export function databaseNameCounts(databases) {
  const counts = new Map();
  for (const database of databases) {
    const key = databaseNameKey(database.name);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function databaseNameKey(name) {
  return String(name || "").trim().toLowerCase();
}
