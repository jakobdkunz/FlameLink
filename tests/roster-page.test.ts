import * as React from '../apps/teacher-web/node_modules/react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { getFunctionName } from 'convex/server';

const state = vi.hoisted(() => ({
  mutations: new Map<string, ReturnType<typeof vi.fn>>(),
  user: { _id: 'teacher', role: 'TEACHER' },
  section: { status: 'ok', section: { title: 'Course', source: 'manual' } },
  policy: { manualManagement: true },
  students: [{ id: 'student', firstName: 'Old', lastName: 'Name', email: 'old@test.com' }],
}));
vi.mock('../apps/teacher-web/node_modules/next/navigation.js', () => ({ useParams: () => ({ id: 'course' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../apps/teacher-web/node_modules/@workos-inc/authkit-nextjs/dist/esm/components/index.js', () => ({ useAuth: () => ({ user: { id: 'teacher' }, loading: false }) }));
vi.mock('convex/react', () => ({
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(ref);
    if (!state.mutations.has(name)) state.mutations.set(name, vi.fn());
    return state.mutations.get(name);
  },
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => ({
    'functions/auth:getCurrentUser': state.user,
    'functions/sections:getAccessStatus': state.section,
    'functions/enrollments:getStudentsBySection': state.students,
    'functions/identityPolicy:get': state.policy,
  })[getFunctionName(ref)],
}));
vi.mock('../packages/ui/src/index.ts', async () => {
  const { createElement } = await import('../apps/teacher-web/node_modules/react');
  return {
    Button: (p: React.ComponentProps<'button'>) => createElement('button', p),
    TextInput: (p: React.ComponentProps<'input'>) => createElement('input', p),
    Card: (p: React.ComponentProps<'div'>) => createElement('div', p),
    Skeleton: () => null,
    Modal: (p: React.ComponentProps<'div'> & { open: boolean }) => p.open ? createElement('div', p) : null,
  };
});
vi.mock('../apps/teacher-web/app/modify/[id]/_components/SectionHeader', () => ({ SectionHeader: () => null }));
vi.mock('../apps/teacher-web/app/modify/[id]/_components/ImportCsvModal', () => ({ ImportCsvModal: () => null }));
vi.mock('../apps/teacher-web/app/modify/[id]/_components/RosterRow', () => ({ RosterRow: (p: Record<string, unknown>) => React.createElement('roster-row', p) }));
import Page from '../apps/teacher-web/app/modify/[id]/page';

let renderer: ReactTestRenderer;
afterEach(async () => { await act(async () => renderer?.unmount()); vi.unstubAllGlobals(); state.mutations.clear(); state.policy.manualManagement = true; });
async function mount() {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await act(async () => { renderer = create(React.createElement(Page)); });
}
it('sends the edited email and names to the section-authorized endpoint', async () => {
  await mount();
  await act(async () => renderer.root.findByType('roster-row').props.onBeginEdit());
  await act(async () => {
    const row = renderer.root.findByType('roster-row');
    row.props.onChangeEmail('correct@test.com');
    row.props.onChangeFirst('Correct');
    row.props.onChangeLast('Name');
  });
  await act(async () => { await renderer.root.findByType('roster-row').props.onSaveEdit('student'); });
  expect(state.mutations.get('functions/enrollments:updateStudent')).toHaveBeenCalledWith({
    sectionId: 'course', studentId: 'student', email: 'correct@test.com', firstName: 'Correct', lastName: 'Name',
  });
  expect(state.mutations.has('functions/users:update')).toBe(false);
});
it('a repeated click sends only one Add Student request while it is pending', async () => {
  await mount();
  let finish!: (value: unknown) => void;
  state.mutations.get('functions/enrollments:addStudent')!.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => renderer.root.findAllByType('input').find(i => i.props.placeholder === 'Email')!.props.onChange({ target: { value: 'new@test.com' } }));
  await act(async () => {
    const button = renderer.root.findAllByType('button').find(b => b.props.children === 'Add Student')!;
    void button.props.onClick();
    void button.props.onClick();
  });
  expect(state.mutations.get('functions/enrollments:addStudent')).toHaveBeenCalledTimes(1);
  await act(async () => finish({ needsNames: true }));
});
it('shows a read-only roster when manual management is off', async () => {
  state.policy.manualManagement = false;
  await mount();
  expect(renderer.root.findByType('roster-row').props.readOnly).toBe(true);
  expect(renderer.root.findAllByType('button').some(b => b.props.children === 'Add Student')).toBe(false);
  expect(renderer.root.findAllByType('button').some(b => b.props.children === 'Import CSV')).toBe(false);
});
