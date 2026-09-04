import { expect, it } from 'vitest';
import { absenceSuffix } from '../src/attendance-copy';

it.each([
  [0, null, 'absences'], [1, null, 'absence'], [2, null, 'absences'],
  [0, 1, 'of 1 absence used'], [1, 1, 'of 1 absence used'], [1, 5, 'of 5 absences used'],
] as const)('formats %s absences with allowance %s', (count, permitted, expected) => {
  expect(absenceSuffix(count, permitted)).toBe(expected);
});
