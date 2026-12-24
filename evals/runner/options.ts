/** Finds what someone typed on the command line among the names that exist. */
export function pick<T extends string>(what: string, name: string, known: readonly T[]): T {
  const match = known.find((k) => k === name);
  if (match === undefined) throw new Error(`Unknown ${what} "${name}". Choose from: ${known.join(", ")}`);
  return match;
}
