export const usd = (value: number): string =>
  value > 0 && value < 0.01
    ? "less than $0.01"
    : value.toLocaleString("en-US", { style: "currency", currency: "USD" });

export const number = (value: number): string => value.toLocaleString("en-US");

export const plural = (count: number, word: string): string =>
  `${number(count)} ${word}${count === 1 ? "" : "s"}`;

/** A day of the report is a UTC date, so it must not shift with the reader's time zone. */
export const shortDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
