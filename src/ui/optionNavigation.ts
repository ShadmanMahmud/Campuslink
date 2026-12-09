/** Suggestion lists keep focus on the combobox and move its active descendant. */
export function nextOptionIndex(index: number, count: number, direction: 1 | -1) {
  if (!count) return -1
  if (index < 0 || index >= count) return direction === 1 ? 0 : count - 1
  return (index + direction + count) % count
}
