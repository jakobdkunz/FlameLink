"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, TextInput } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery, useMutation } from 'convex/react';
import { useDemoUser } from '../_components/DemoUserContext';

export default function TeacherProfilePage() {
  const router = useRouter();
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const { demoUserEmail } = useDemoUser();
  const demoArgs = isDemoMode ? { demoUserEmail } : {};
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [sectionTitle, setSectionTitle] = useState("Demo Section");
  const [studentCount, setStudentCount] = useState(25);
  const [daysBack, setDaysBack] = useState(30);
  const [pctPresent, setPctPresent] = useState(50);
  const [pctPresentManual, setPctPresentManual] = useState(10);
  const [pctAbsentManual, setPctAbsentManual] = useState(20);
  const [pctBlank, setPctBlank] = useState(10);
  const [pctNotEnrolledManual, setPctNotEnrolledManual] = useState(10);
  const [generating, setGenerating] = useState(false);
  const [devError, setDevError] = useState<string | null>(null);
  const [devSuccess, setDevSuccess] = useState<string | null>(null);

  // Convex hooks
  const updateUser = useMutation(api.functions.users.update);
  const generateDemo = useMutation(api.functions.demo.generateDemoData);
  const currentUser = useQuery(
    api.functions.auth.getCurrentUser,
    isDemoMode ? { demoUserEmail } : {}
  );
  const identityPolicy = useQuery(api.functions.identityPolicy.get, {});
  const canEditName = identityPolicy?.manualManagement === true;

  // Get teacher data
  const teacher = useQuery(api.functions.users.get, teacherId ? { id: teacherId as unknown as Id<'users'>, ...demoArgs } : "skip");

  useEffect(() => {
    if (currentUser?._id) {
      setTeacherId(currentUser._id as unknown as string);
      return;
    }
    if (!isDemoMode) {
      const id = localStorage.getItem('flamelink.teacherId');
      setTeacherId(id);
    }
  }, [currentUser, isDemoMode]);

  // Update form when teacher data loads
  useEffect(() => {
    if (teacher) {
      setFirstName(teacher.firstName);
      setLastName(teacher.lastName);
      setEmail(teacher.email);
    }
  }, [teacher]);

  async function onSave() {
    if (!canEditName) return;
    if (!teacherId) return;
    setSaving(true);
    try {
      await updateUser({ id: teacherId as Id<'users'>, firstName, lastName, ...demoArgs });
      const name = `${firstName} ${lastName}`;
      localStorage.setItem('flamelink.teacherName', name);
      try { router.refresh(); } catch (error) {
        console.warn('Router refresh failed; reloading the page instead', error);
      }
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    } finally {
      setSaving(false);
    }
  }

  const devMode = (process.env.NEXT_PUBLIC_DEV_MODE ?? "false") === "true";

  async function onGenerateDemo() {
    if (!devMode) return;
    setGenerating(true);
    setDevError(null);
    setDevSuccess(null);
    try {
      const total = pctPresent + pctPresentManual + pctAbsentManual + pctBlank + pctNotEnrolledManual;
      if (total !== 100) {
        setDevError("Percentages must add up to 100%");
        return;
      }
      await generateDemo({
        sectionTitle,
        studentCount,
        daysBack,
        percentages: {
          present: pctPresent,
          presentManual: pctPresentManual,
          absentManual: pctAbsentManual,
          blank: pctBlank,
          notEnrolledManual: pctNotEnrolledManual,
        },
        ...demoArgs,
      });
      setDevSuccess("Demo data generated.");
    } catch (error) {
      setDevError(error instanceof Error ? error.message : "Failed to generate demo data.");
    } finally {
      setGenerating(false);
    }
  }

  if (!teacherId) return null;
  if (!teacher) return <div>Loading...</div>;

  return (
    <div className="max-w-lg mx-auto">
      <Card className="p-6 space-y-4">
        <div className="text-lg font-semibold">Your Profile</div>
        <div className="space-y-2">
          <label htmlFor="teacher-profile-first-name" className="text-sm text-slate-600">First name</label>
          <TextInput id="teacher-profile-first-name" value={firstName} disabled={!canEditName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFirstName(e.target.value)} onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && firstName.trim() && lastName.trim() && !saving) { e.preventDefault(); onSave(); } }} />
        </div>
        <div className="space-y-2">
          <label htmlFor="teacher-profile-last-name" className="text-sm text-slate-600">Last name</label>
          <TextInput id="teacher-profile-last-name" value={lastName} disabled={!canEditName} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLastName(e.target.value)} onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && firstName.trim() && lastName.trim() && !saving) { e.preventDefault(); onSave(); } }} />
        </div>
        <div className="space-y-2">
          <label htmlFor="teacher-profile-email" className="text-sm text-slate-600">Email</label>
          <TextInput id="teacher-profile-email" value={email} disabled />
        </div>
        {!canEditName && <p className="text-sm text-slate-600">Your name comes from Canvas or your sign-in account.</p>}
        {canEditName && <Button onClick={onSave} disabled={saving || !firstName.trim() || !lastName.trim()}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>}

        {devMode && (
          <div className="pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div className="text-lg font-semibold">Developer Tools</div>
              <Button variant="secondary" onClick={() => setDevOpen(!devOpen)}>
                {devOpen ? 'Hide' : 'Show'}
              </Button>
            </div>
            {devOpen && (
              <div className="mt-4 space-y-3">
                <div className="space-y-1">
                  <label htmlFor="teacher-profile-demo-section-name" className="text-sm text-slate-600">Demo section name</label>
                  <TextInput id="teacher-profile-demo-section-name" value={sectionTitle} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSectionTitle(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-students" className="text-sm text-slate-600">Students</label>
                    <TextInput id="teacher-profile-students" type="number" value={studentCount} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStudentCount(Number(e.target.value || 0))} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-days-back-from-today" className="text-sm text-slate-600">Days (back from today)</label>
                    <TextInput id="teacher-profile-days-back-from-today" type="number" value={daysBack} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDaysBack(Number(e.target.value || 0))} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-percent-present" className="text-sm text-slate-600">% Present</label>
                    <TextInput id="teacher-profile-percent-present" type="number" value={pctPresent} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPctPresent(Number(e.target.value || 0))} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-percent-present-manual" className="text-sm text-slate-600">% Present (manual)</label>
                    <TextInput id="teacher-profile-percent-present-manual" type="number" value={pctPresentManual} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPctPresentManual(Number(e.target.value || 0))} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-percent-absent-manual" className="text-sm text-slate-600">% Absent (manual)</label>
                    <TextInput id="teacher-profile-percent-absent-manual" type="number" value={pctAbsentManual} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPctAbsentManual(Number(e.target.value || 0))} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-percent-blank-never-manual" className="text-sm text-slate-600">% Blank (never manual)</label>
                    <TextInput id="teacher-profile-percent-blank-never-manual" type="number" value={pctBlank} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPctBlank(Number(e.target.value || 0))} />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="teacher-profile-percent-not-enrolled-manual" className="text-sm text-slate-600">% Not Enrolled (manual)</label>
                    <TextInput id="teacher-profile-percent-not-enrolled-manual" type="number" value={pctNotEnrolledManual} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPctNotEnrolledManual(Number(e.target.value || 0))} />
                  </div>
                </div>
                <div className="text-xs text-slate-500">Percentages must add to 100%.</div>
                {devError && (
                  <div className="text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded p-2">
                    {devError}
                  </div>
                )}
                {devSuccess && (
                  <div className="text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800 rounded p-2">
                    {devSuccess}
                  </div>
                )}
                <Button onClick={onGenerateDemo} disabled={generating}>
                  {generating ? 'Generating…' : 'Generate demo data'}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
