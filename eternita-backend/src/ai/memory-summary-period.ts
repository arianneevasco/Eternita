export interface SummaryPeriod {
  startDate: string;
  endDate: string;
}

export function getManilaWeekPeriod(weekOf: string): SummaryPeriod {
  const [year, month, day] = weekOf.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const offsetFromMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offsetFromMonday);
  const startDate = formatUtcDate(date);
  date.setUTCDate(date.getUTCDate() + 6);
  return { startDate, endDate: formatUtcDate(date) };
}

export function getManilaMonthPeriod(month: string): SummaryPeriod {
  const [year, monthNumber] = month.split("-").map(Number);
  const endDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {
    startDate: `${month}-01`,
    endDate: `${month}-${String(endDay).padStart(2, "0")}`,
  };
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
