export function absenceSuffix(count: number | undefined, permitted?: number | null) {
  if (permitted != null) return `of ${permitted} ${permitted === 1 ? 'absence' : 'absences'} used`;
  return count === 1 ? 'absence' : 'absences';
}
