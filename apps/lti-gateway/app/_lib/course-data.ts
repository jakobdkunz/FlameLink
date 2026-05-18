import { cookies } from 'next/headers';
import { api, createConvexHttpClient, type Id } from './convex';
import { SESSION_COOKIE, requireGatewaySession } from './session';

export type CanvasCourseInstructor = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isPrimary: boolean;
};

export type CanvasCourseStudent = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
};

export type CanvasCourseSnapshot = {
  section: {
    id: string;
    title: string;
    gradient: string;
    source: 'manual' | 'canvas';
    canvasCourseId: string | null;
    canvasCourseLabel: string | null;
    canvasCourseCode: string | null;
    canvasDeploymentId: string | null;
    canvasInstitutionKey: string | null;
    canvasContextMembershipsUrl: string | null;
    canvasRosterSyncedAt: number | null;
    permittedAbsences: number | null;
    permittedAbsencesMode: 'policy' | 'custom' | null;
    policyTimesPerWeek: number | null;
    policyDuration: 'semester' | '8week' | null;
  };
  instructors: CanvasCourseInstructor[];
  students: CanvasCourseStudent[];
  studentCount: number;
  instructorCount: number;
  sessionRole: 'teacher' | 'student';
  sessionName: string | null;
  sessionEmail: string | null;
  sessionCourseTitle: string | null;
  sessionCourseLabel: string | null;
  launchedAt: number;
};

export async function fetchCanvasCourseSnapshot(courseId: string): Promise<{
  session: Awaited<ReturnType<typeof requireGatewaySession>>;
  snapshot: CanvasCourseSnapshot | null;
}> {
  const session = await requireGatewaySession(courseId);
  if (!session?.sectionId) return { session, snapshot: null };

  const cookieStore = await cookies();
  const rawSession = cookieStore.get(SESSION_COOKIE)?.value;
  if (!rawSession) return { session, snapshot: null };

  const convex = createConvexHttpClient();
  const snapshot = await convex.query(api.functions.canvas.getCanvasCourseSnapshot, {
    sectionId: session.sectionId as Id<'sections'>,
    gatewaySessionToken: rawSession,
  });

  return { session, snapshot: snapshot as CanvasCourseSnapshot | null };
}
