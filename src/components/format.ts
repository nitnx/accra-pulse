export const fmt = (n: number, dp = 0): string =>
  n.toLocaleString('en-GH', { minimumFractionDigits: dp, maximumFractionDigits: dp });
