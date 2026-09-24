/** Limits for complete reads that are intentionally kept within one Convex call. */
export const MAX_COURSE_MEMBERSHIP_ROWS = 5_000;
export const MAX_USER_COURSES = 500;
export const MAX_TEACHER_COURSES = 1_000;
export const MAX_SECTION_INSTRUCTORS = 100;
export const MAX_CLASS_DAY_ROWS = 5_000;
export const MAX_WORD_CLOUD_ANSWERS = 25_000;
export const MAX_POLL_ANSWERS = 5_000;
export const MAX_ACTIVE_CODE_ROWS = 100;

export async function takeRequired<T>(
  query: { take: (count: number) => Promise<T[]> },
  maximum: number,
  label: string,
): Promise<T[]> {
  const rows = await query.take(maximum + 1);
  if (rows.length > maximum) {
    throw new Error(`${label} exceeds the supported limit of ${maximum}; use a paginated workflow.`);
  }
  return rows;
}
