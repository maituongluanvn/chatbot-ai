/**
 * Runs `finish` for each ID, one after the other. A failure is reported and does not stop the
 * rest.
 */
export async function finishEach(
  ids: string[],
  finish: (id: string) => Promise<void>,
  onError: (id: string, error: unknown) => void | Promise<void>,
): Promise<{ finished: number; failed: number }> {
  let failed = 0;
  for (const id of ids) {
    try {
      await finish(id);
    } catch (error) {
      failed += 1;
      await onError(id, error);
    }
  }
  return { finished: ids.length - failed, failed };
}
