type Fields = Record<string, unknown>;

/** One JSON object a line, so that Workers Logs can filter by every field (rule 9). */
export const log = {
  info: (event: string, fields?: Fields) => console.info({ event, ...fields }),
  warn: (event: string, fields?: Fields) => console.warn({ event, ...fields }),
  error: (event: string, fields?: Fields) => console.error({ event, ...fields }),
};
