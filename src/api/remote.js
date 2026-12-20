import { isoDate } from '../utils/dates';
import { request } from './client';

const today = () => `today=${isoDate(new Date())}`;
const digits = (v) => (typeof v === 'string' && /^\d+$/.test(v) ? v : undefined);
const orNull = (v) => (v === '' || v === undefined ? null : v);

const commitment = (c) => ({
  ...(c.id ? { id: String(c.id) } : {}),
  day: c.day,
  name: c.name,
  ...(c.hours !== undefined ? { hours: Number(c.hours) } : { minutes: Number(c.minutes) }),
});

const mini = (m) => ({
  ...(digits(m.id) ? { id: m.id } : {}),
  name: m.name,
  estimatedMinutes: Number(m.estimatedMinutes) || 0,
});

function taskBody(input) {
  const b = {};
  if ('name' in input) b.name = input.name;
  if ('estimatedMinutes' in input) b.estimatedMinutes = Number(input.estimatedMinutes);
  if ('deadline' in input) b.deadline = orNull(input.deadline);
  if ('folderId' in input) b.folderId = orNull(input.folderId);
  if ('dependsOn' in input) b.dependsOn = orNull(input.dependsOn);
  if ('weekId' in input) b.weekId = orNull(input.weekId);
  if ('status' in input) b.status = input.status;
  if ('miniTasks' in input) b.miniTasks = (input.miniTasks || []).map(mini);
  return b;
}

export const bootstrap = () => request('GET', `/bootstrap?${today()}`);

export const createWeek = ({ startDate, capacities, fixedCommitments }) =>
  request('POST', '/weeks', {
    startDate,
    capacities,
    fixedCommitments: (fixedCommitments || []).map(commitment),
  });

export function updateWeek(weekId, patch) {
  const b = {};
  if (patch.capacities) b.capacities = patch.capacities;
  if (patch.fixedCommitments) b.fixedCommitments = patch.fixedCommitments.map(commitment);
  return request('PUT', `/weeks/${weekId}`, b);
}

export const generatePlan = (weekId) => request('POST', `/weeks/${weekId}/generate-plan`, {});
export const closeWeek = (weekId, carryTaskIds) =>
  request('POST', `/weeks/${weekId}/close`, { carryTaskIds });
export const rollover = () => request('POST', '/weeks/rollover', { today: isoDate(new Date()) });

export const addFolder = (name) => request('POST', '/folders', { name });
export const addTask = (input) => request('POST', '/tasks', taskBody(input));
export const updateTask = (id, patch) => request('PUT', `/tasks/${id}`, taskBody(patch));
export const deleteTask = (id) => request('DELETE', `/tasks/${id}`);
export const reopenTask = (id) => request('POST', `/tasks/${id}/reopen`, {});

const tick = (kind) => (weekId, day, id, done) =>
  request('PUT', `/weeks/${weekId}/days/${day}/${kind}/${id}`, { done });
export const setTask = tick('tasks');
export const setMiniTask = tick('mini-tasks');
export const setCommitment = tick('commitments');

export const importLocal = (data, dryRun) =>
  request('POST', `/import${dryRun ? '?dryRun=true' : ''}`, { data });
