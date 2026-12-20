import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { parse } from '../middleware/validate.js';
import { withTransaction } from '../db.js';
import { wrap } from '../errors.js';
import { DAYS } from '../../../shared/dates.js';
import { computeStreaksData } from '../../../shared/streaks.js';
import * as svc from '../services/planner.js';
import {
  loadTasks, loadWeeks, loadWeek, loadFolders, loadDailyRecords, loadReports, localDate,
} from '../services/queries.js';
import { lifecycleRoutes } from './lifecycle.js';

const idStr = z.string().regex(/^\d+$/, 'Invalid id');
const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Invalid date');
const day = z.enum(DAYS);
const name = (max) => z.string().trim().min(1, 'Required').max(max);

const miniIn = z.object({
  id: idStr.optional(),
  name: name(255),
  estimatedMinutes: z.number().min(0).max(100000).optional().nullable(),
});

const taskBody = z.object({
  name: name(255),
  estimatedMinutes: z.number().min(1).max(100000).transform(Math.round),
  deadline: dateStr.nullable().optional(),
  folderId: idStr.nullable().optional(),
  dependsOn: idStr.nullable().optional(),
  weekId: idStr.nullable().optional(),
  miniTasks: z.array(miniIn).max(200).optional(),
  status: z.enum(['active', 'done']).optional(),
});

const capacities = z.object(Object.fromEntries(DAYS.map((d) => [d, z.number().min(0).max(24)])));
const commitment = z
  .object({
    id: z.string().optional(),
    day,
    name: name(120),
    hours: z.number().gt(0).max(24).optional(),
    minutes: z.number().gt(0).max(1440).optional(),
  })
  .refine((c) => c.hours !== undefined || c.minutes !== undefined, 'hours or minutes required');

const weekCreate = z.object({
  startDate: dateStr,
  capacities,
  fixedCommitments: z.array(commitment).max(100).optional(),
});
const weekUpdate = z.object({
  capacities: capacities.optional(),
  fixedCommitments: z.array(commitment).max(100).optional(),
});
const tickBody = z.object({ done: z.boolean() });

export const todayOf = (q) => {
  const t = typeof q === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : null;
  return t ? localDate(t) : new Date();
};

export function apiRoutes(app, { config, pool }) {
  const r = Router();
  const tx = (fn) => withTransaction(pool, fn);
  const ok = (res, data, status = 200) => res.status(status).json({ data });

  // ----- bootstrap (replaces the app's refreshAll) -----
  r.get('/bootstrap', wrap(async (req, res) => {
    const u = req.user.id;
    const [weeks, tasks, folders, reports] = await Promise.all([
      loadWeeks(pool, u), loadTasks(pool, u), loadFolders(pool, u), loadReports(pool, u),
    ]);
    const dailyRecords = await loadDailyRecords(pool, u, weeks);
    const streaks = computeStreaksData(weeks, tasks, dailyRecords, todayOf(req.query.today));
    ok(res, { weeks, tasks, folders, dailyRecords, weeklyReports: reports, streaks });
  }));

  r.get('/streaks', wrap(async (req, res) => {
    const u = req.user.id;
    const weeks = await loadWeeks(pool, u);
    const tasks = await loadTasks(pool, u);
    const recs = await loadDailyRecords(pool, u, weeks);
    ok(res, computeStreaksData(weeks, tasks, recs, todayOf(req.query.today)));
  }));

  r.get('/reports', wrap(async (req, res) => ok(res, await loadReports(pool, req.user.id))));

  // ----- folders -----
  r.get('/folders', wrap(async (req, res) => ok(res, await loadFolders(pool, req.user.id))));
  r.post('/folders', wrap(async (req, res) => {
    const b = parse(z.object({ name: name(100) }), req.body);
    ok(res, await svc.createFolder(pool, req.user.id, b.name), 201);
  }));

  // ----- tasks -----
  r.get('/tasks', wrap(async (req, res) => {
    const weekId = req.query.weekId;
    ok(res, await loadTasks(pool, req.user.id, weekId ? { weekId: parse(idStr, weekId) } : {}));
  }));
  r.post('/tasks', wrap(async (req, res) => {
    const b = parse(taskBody, req.body);
    ok(res, await tx((c) => svc.createTask(c, req.user.id, b)), 201);
  }));
  r.put('/tasks/:taskId', wrap(async (req, res) => {
    const id = parse(idStr, req.params.taskId);
    const b = parse(taskBody.partial(), req.body);
    ok(res, await tx((c) => svc.updateTask(c, req.user.id, id, b)));
  }));
  r.delete('/tasks/:taskId', wrap(async (req, res) => {
    await svc.deleteTask(pool, req.user.id, parse(idStr, req.params.taskId));
    ok(res, { deleted: true });
  }));
  r.post('/tasks/:taskId/reopen', wrap(async (req, res) => {
    const id = parse(idStr, req.params.taskId);
    ok(res, await tx((c) => svc.reopenTask(c, req.user.id, id)));
  }));

  // ----- weeks -----
  r.get('/weeks', wrap(async (req, res) => ok(res, await loadWeeks(pool, req.user.id))));
  r.get('/weeks/:weekId', wrap(async (req, res) => {
    const w = await loadWeek(pool, req.user.id, parse(idStr, req.params.weekId));
    if (!w) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Week not found' } });
    ok(res, w);
  }));
  r.post('/weeks', wrap(async (req, res) => {
    const b = parse(weekCreate, req.body);
    ok(res, await tx((c) => svc.createWeek(c, req.user.id, b)), 201);
  }));
  r.put('/weeks/:weekId', wrap(async (req, res) => {
    const id = parse(idStr, req.params.weekId);
    const b = parse(weekUpdate, req.body);
    ok(res, await tx((c) => svc.updateWeek(c, req.user.id, id, b)));
  }));
  r.post('/weeks/:weekId/generate-plan', wrap(async (req, res) => {
    const id = parse(idStr, req.params.weekId);
    ok(res, await tx((c) => svc.generatePlan(c, req.user.id, id)));
  }));

  // ----- completions (idempotent "set", not toggle) -----
  const tick = (fn) => wrap(async (req, res) => {
    const p = req.params;
    const weekId = parse(idStr, p.weekId);
    const d = parse(day, p.day);
    const ref = parse(idStr, p.refId);
    const { done } = parse(tickBody, req.body);
    ok(res, await tx((c) => fn(c, req.user.id, weekId, d, ref, done)) ?? { ok: true });
  });
  r.put('/weeks/:weekId/days/:day/tasks/:refId', tick(svc.setTaskDone));
  r.put('/weeks/:weekId/days/:day/mini-tasks/:refId', tick(svc.setMiniTaskDone));
  r.put('/weeks/:weekId/days/:day/commitments/:refId', tick(svc.setCommitmentDone));

  lifecycleRoutes(r, { config, pool, tx, ok });

  app.use('/api', requireAuth({ config, pool }), r);
}
