'use client';

import { useState } from 'react';
import { Button, FocusHelpTooltip, TextInput } from '@flamelink/ui';
import type { CanvasCourseSnapshot } from '../../../../_lib/course-data';

const gradients = [
  { id: 'gradient-3', name: 'Blue Cyan', class: 'gradient-3' },
  { id: 'gradient-4', name: 'Green Teal', class: 'gradient-4' },
  { id: 'gradient-1', name: 'Purple Blue', class: 'gradient-1' },
  { id: 'gradient-9', name: 'Sunset', class: 'gradient-9' },
  { id: 'gradient-6', name: 'Teal Pink', class: 'gradient-6' },
  { id: 'gradient-2', name: 'Pink Red', class: 'gradient-2' },
  { id: 'gradient-7', name: 'Peach', class: 'gradient-7' },
  { id: 'gradient-8', name: 'Sky Blue', class: 'gradient-8' },
];

function policyAbsenceLimit(timesPerWeek: 1 | 2 | 3, duration: 'semester' | '8week') {
  if (timesPerWeek === 3) return duration === 'semester' ? 4 : 2;
  if (timesPerWeek === 2) return duration === 'semester' ? 3 : 1;
  return 1;
}

export function CanvasSectionSettingsForm({
  courseId,
  section,
  fallbackTitle,
  onCancel,
  onSaved,
}: {
  courseId: string;
  section: CanvasCourseSnapshot['section'] | null;
  fallbackTitle: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(section?.title ?? fallbackTitle);
  const [gradient, setGradient] = useState(section?.gradient ?? 'gradient-1');
  const [absencesEnabled, setAbsencesEnabled] = useState(typeof section?.permittedAbsences === 'number');
  const [permMode, setPermMode] = useState<'policy' | 'custom'>(section?.permittedAbsencesMode ?? 'policy');
  const [timesPerWeek, setTimesPerWeek] = useState<1 | 2 | 3>((section?.policyTimesPerWeek as 1 | 2 | 3 | null) ?? 3);
  const [duration, setDuration] = useState<'semester' | '8week'>(section?.policyDuration ?? 'semester');
  const [customAbsences, setCustomAbsences] = useState(
    typeof section?.permittedAbsences === 'number' ? String(section.permittedAbsences) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      let permittedAbsences: number | undefined;
      if (absencesEnabled) {
        if (permMode === 'policy') {
          permittedAbsences = policyAbsenceLimit(timesPerWeek, duration);
        } else {
          const count = Number(customAbsences);
          permittedAbsences = Number.isFinite(count) ? Math.max(0, Math.min(60, Math.floor(count))) : undefined;
        }
      }
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          gradient,
          permittedAbsences,
          clearPermittedAbsences: !absencesEnabled,
          permittedAbsencesMode: absencesEnabled ? permMode : undefined,
          policyTimesPerWeek: absencesEnabled && permMode === 'policy' ? timesPerWeek : undefined,
          policyDuration: absencesEnabled && permMode === 'policy' ? duration : undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to save section settings');
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save section settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</div>
      ) : null}

      <div>
        <TextInput
          aria-label="Course title"
          className="text-lg leading-tight font-bold"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Enter section title"
        />
      </div>

      <div role="group" aria-labelledby="canvas-course-color-label">
        <div id="canvas-course-color-label" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Color</div>
        <div className="grid grid-cols-4 gap-2">
          {gradients.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGradient(item.id)}
              aria-pressed={gradient === item.id}
              aria-label={item.name}
              className={`relative aspect-[3/2] w-full rounded border-0 transition overflow-hidden ${item.class} ${gradient === item.id ? 'ring-4 ring-neutral-700 dark:ring-neutral-300 ring-offset-2 ring-offset-white dark:ring-offset-neutral-900' : 'hover:opacity-95'}`}
              title={item.name}
            >
              <div className="absolute inset-0 bg-black/10" />
              <div className="absolute inset-0 grid place-items-center text-white text-center px-2">
                <div className="font-bold text-sm leading-tight">{title || 'Section'}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="inline-flex items-center gap-2">
            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Elective Absence limit</span>
            <FocusHelpTooltip text="Track Elective Absences used by each student, and monitor whether students use more than the permitted number." className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs text-neutral-700 dark:text-neutral-300" />
          </div>
          <button onClick={() => setAbsencesEnabled((value) => !value)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${absencesEnabled ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={absencesEnabled} aria-label="Toggle elective absence tracking">
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${absencesEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
          </button>
        </div>
        {absencesEnabled ? (
          <div className="space-y-2 pl-3 border-l border-neutral-200 dark:border-neutral-800">
            <div className="flex gap-2 flex-wrap">
              <button aria-pressed={permMode === 'policy'} className={`px-3 py-1.5 rounded border transition-colors ${permMode === 'policy' ? 'bg-blue-600 text-white border-blue-600' : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'}`} onClick={() => setPermMode('policy')}>University Policy</button>
              <button aria-pressed={permMode === 'custom'} className={`px-3 py-1.5 rounded border transition-colors ${permMode === 'custom' ? 'bg-blue-600 text-white border-blue-600' : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'}`} onClick={() => setPermMode('custom')}>Custom</button>
            </div>
            {permMode === 'policy' ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Meets</span>
                <select aria-label="Meetings per week" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={timesPerWeek} onChange={(event) => setTimesPerWeek(Number(event.target.value) as 1 | 2 | 3)}>
                  <option value={1}>1x/week</option>
                  <option value={2}>2x/week</option>
                  <option value={3}>3x/week</option>
                </select>
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Course length</span>
                <select aria-label="Course length" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={duration} onChange={(event) => setDuration(event.target.value as 'semester' | '8week')}>
                  <option value="semester">Semester-long</option>
                  <option value="8week">8-week</option>
                </select>
                <span className="text-sm text-neutral-700 dark:text-neutral-300">Permitted: <span className="font-medium">{policyAbsenceLimit(timesPerWeek, duration)}</span></span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Number</span>
                <TextInput aria-label="Permitted elective absences" value={customAbsences} onChange={(event) => setCustomAbsences(event.target.value)} placeholder="e.g., 3" />
              </div>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex gap-2 pt-4 justify-end">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button onClick={save} disabled={saving || !title.trim()}>{saving ? 'Saving...' : 'Save Changes'}</Button>
      </div>
    </div>
  );
}
