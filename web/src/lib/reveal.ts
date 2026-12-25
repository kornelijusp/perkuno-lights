/** Brings the chosen button of a sideways list into view. Only the list itself moves, never the page or window around it. */
export function reveal(row: HTMLElement): void {
  const el = row.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
  if (el) row.scrollLeft += el.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - el.offsetWidth) / 2;
}
