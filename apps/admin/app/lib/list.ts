/**
 * Appends the next page to a list, leaving out anyone already shown.
 *
 * A user created since the first page was loaded sits at the top of the list
 * and comes back from the server in a later page, which would show them twice.
 */
export const mergeById = <T extends { id: string }>(shown: T[], added: T[]): T[] => {
  const ids = new Set(shown.map(({ id }) => id));
  return [...shown, ...added.filter(({ id }) => !ids.has(id))];
};
