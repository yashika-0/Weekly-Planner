// One-time import of an exported IndexedDB snapshot into an EMPTY account.
// Copy semantics: the browser data is never modified. Runs in one
// transaction (rolled back on any error, and always for a dry run).
import crypto from 'node:crypto';
import { z } from 'zod';
import { DAYS } from '../../../shared/dates.js';
import { withTransaction } from '../db.js';
import { HttpError, badRequest, conflict } from '../errors.js';

const arr = z.array(z.record(z.string(), z.any())).max(50000).default([]);
const payloadSchema = z.object({
  data: z.object({
    weeks: arr, tasks: arr, folders: arr, dailyRecords: arr, weeklyReports: arr,
  }),
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DRY = Symbol('dry-run');
const sql = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 23).replace('T', ' ') : null);
const clampH = (v) => (Number.isFinite(Number(v)) ? Math.min(24, Math.max(0, Number(v))) : 0);
const str = (v, max) => String(v ?? '').trim().slice(0, max);

export async function importData(pool, userId, body, { dryRun }) {
  let parsed;
  try { parsed = payloadSchema.parse(body); } catch { throw badRequest('Invalid import payload'); }
  const d = parsed.data;
  const batchKey = crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex');

  const [prior] = await pool.query('SELECT summary FROM import_batches WHERE user_id = ? AND batch_key = ?', [userId, batchKey]);
  if (prior[0]) return { alreadyImported: true, dryRun, summary: prior[0].summary };

  const warnings = [];
  const warn = (m) => { if (warnings.length < 50) warnings.push(m); };
  const counts = { folders: 0, weeks: 0, commitments: 0, tasks: 0, miniTasks: 0, completions: 0, reports: 0 };

  try {
    await withTransaction(pool, async (c) => {
      const [[have]] = await c.query(
        `SELECT (SELECT COUNT(*) FROM weeks WHERE user_id = ?) + (SELECT COUNT(*) FROM tasks WHERE user_id = ?)
                + (SELECT COUNT(*) FROM folders WHERE user_id = ?) AS n`, [userId, userId, userId]);
      if (have.n > 0) throw conflict('Import is only allowed into an account that has no data yet');

      // ---- folders (merge by name)
      const folderMap = new Map(); const byName = new Map();
      for (const f of d.folders) {
        const name = str(f.name, 100); if (!name) { warn('Skipped folder without a name'); continue; }
        if (!byName.has(name)) {
          const [r] = await c.query('INSERT INTO folders (user_id, name) VALUES (?,?)', [userId, name]);
          byName.set(name, r.insertId); counts.folders += 1;
        }
        folderMap.set(String(f.id), byName.get(name));
      }

      // ---- weeks (only one may stay active: keep the newest)
      const weeksIn = d.weeks.filter((w) => DATE_RE.test(String(w.startDate)));
      if (weeksIn.length !== d.weeks.length) warn('Skipped weeks with an invalid start date');
      const actives = weeksIn.filter((w) => w.status !== 'closed')
        .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)) || (b.createdAt || 0) - (a.createdAt || 0));
      const keepActive = actives[0]?.id;
      if (actives.length > 1) warn(`${actives.length - 1} extra active week(s) were imported as closed`);
      const weekMap = new Map(); const commitMap = new Map(); const weekRows = [];
      for (const w of weeksIn) {
        const caps = Object.fromEntries(DAYS.map((day) => [day, clampH(w.capacities?.[day])]));
        const status = w.status !== 'closed' && w.id === keepActive ? 'active' : 'closed';
        const [r] = await c.query(
          'INSERT INTO weeks (user_id, start_date, status, capacities, created_at) VALUES (?,?,?,?,COALESCE(?, CURRENT_TIMESTAMP(3)))',
          [userId, w.startDate, status, JSON.stringify(caps), sql(w.createdAt)]);
        weekMap.set(String(w.id), r.insertId); weekRows.push(w); counts.weeks += 1;
        for (const fc of Array.isArray(w.fixedCommitments) ? w.fixedCommitments : []) {
          const mins = Math.round(fc.hours !== undefined ? Number(fc.hours) * 60 : Number(fc.minutes));
          if (!DAYS.includes(fc.day) || !(mins > 0) || mins > 1440) { warn('Skipped an invalid fixed commitment'); continue; }
          const [cr] = await c.query('INSERT INTO commitments (user_id, week_id, day, name, minutes) VALUES (?,?,?,?,?)',
            [userId, r.insertId, fc.day, str(fc.name, 120) || 'Commitment', mins]);
          commitMap.set(String(fc.id), cr.insertId); counts.commitments += 1;
        }
      }

      // ---- tasks + mini-tasks
      const taskMap = new Map(); const miniMap = new Map(); const taskRows = [];
      for (const t of d.tasks) {
        const name = str(t.name, 255); const mins = Math.round(Number(t.estimatedMinutes));
        if (!name || !(mins >= 1)) { warn(`Skipped invalid task "${name || t.id}"`); continue; }
        const folderId = t.folderId ? folderMap.get(String(t.folderId)) ?? null : null;
        const weekId = t.weekId ? weekMap.get(String(t.weekId)) ?? null : null;
        const carried = t.carriedFrom ? weekMap.get(String(t.carriedFrom)) ?? null : null;
        if (t.weekId && !weekId) warn(`Task "${name}" referenced a missing week; moved out of any week`);
        const [r] = await c.query(
          `INSERT INTO tasks (user_id, folder_id, week_id, carried_from_week_id, name, estimated_minutes, deadline, status, created_at)
           VALUES (?,?,?,?,?,?,?,?,COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [userId, folderId, weekId, carried, name, mins, DATE_RE.test(String(t.deadline)) ? t.deadline : null,
           t.status === 'done' ? 'done' : 'active', sql(t.createdAt)]);
        taskMap.set(String(t.id), r.insertId); taskRows.push(t); counts.tasks += 1;
        let pos = 0;
        for (const m of Array.isArray(t.miniTasks) ? t.miniTasks : []) {
          const mn = str(m.name, 255); if (!mn) continue;
          const [mr] = await c.query('INSERT INTO mini_tasks (user_id, task_id, name, estimated_minutes, position) VALUES (?,?,?,?,?)',
            [userId, r.insertId, mn, Math.max(0, Math.round(Number(m.estimatedMinutes) || 0)), pos++]);
          miniMap.set(String(m.id), mr.insertId); counts.miniTasks += 1;
        }
      }

      // ---- dependencies (second pass; drop dangling, self and cyclic links)
      const dep = new Map();
      for (const t of taskRows) {
        if (!t.dependsOn) continue;
        const me = taskMap.get(String(t.id)); const target = taskMap.get(String(t.dependsOn));
        if (!target || target === me) { warn(`Dependency of "${t.name}" pointed at a missing task; cleared`); continue; }
        let cur = target; let cyc = false; const seen = new Set();
        while (cur && !seen.has(cur)) { if (cur === me) { cyc = true; break; } seen.add(cur); cur = dep.get(cur); }
        if (cyc) { warn(`Circular dependency on "${t.name}" removed`); continue; }
        dep.set(me, target);
        await c.query('UPDATE tasks SET depends_on_task_id = ? WHERE id = ? AND user_id = ?', [target, me, userId]);
      }

      // ---- schedules: rewrite task / mini-task ids inside the stored JSON
      const remapSchedule = (s) => {
        if (!s || typeof s !== 'object' || !s.days) return null;
        const out = JSON.parse(JSON.stringify(s));
        for (const day of DAYS) {
          out.days[day] = (out.days[day] || []).flatMap((e) => {
            const id = taskMap.get(String(e.taskId)); if (!id) return [];
            const ne = { ...e, taskId: String(id) };
            if (Array.isArray(e.miniTaskIds)) ne.miniTaskIds = e.miniTaskIds.map((m) => String(miniMap.get(String(m)) ?? m));
            return [ne];
          });
        }
        out.unscheduled = (out.unscheduled || []).flatMap((u) => {
          const id = taskMap.get(String(u.taskId)); return id ? [{ ...u, taskId: String(id) }] : [];
        });
        return out;
      };
      for (const w of weekRows) {
        const s = remapSchedule(w.schedule);
        if (s) await c.query('UPDATE weeks SET schedule = ? WHERE id = ? AND user_id = ?', [JSON.stringify(s), weekMap.get(String(w.id)), userId]);
      }

      // ---- completions from dailyRecords
      for (const rec of d.dailyRecords) {
        const weekId = weekMap.get(String(rec.weekId));
        if (!weekId || !DAYS.includes(rec.day)) { continue; }
        const add = async (kind, col, ref) => {
          if (!ref) return;
          const [r] = await c.query(`INSERT IGNORE INTO completions (user_id, week_id, day, kind, ${col}) VALUES (?,?,?,?,?)`, [userId, weekId, rec.day, kind, ref]);
          counts.completions += r.affectedRows;
        };
        for (const id of rec.completedTaskIds || []) await add('task', 'task_id', taskMap.get(String(id)));
        for (const id of rec.completedMiniTaskIds || []) await add('mini_task', 'mini_task_id', miniMap.get(String(id)));
        for (const id of rec.completedCommitmentIds || []) await add('commitment', 'commitment_id', commitMap.get(String(id)));
      }

      // ---- reports (snapshots; ids inside are remapped)
      for (const rep of d.weeklyReports) {
        const weekId = weekMap.get(String(rep.weekId));
        if (!weekId || !DATE_RE.test(String(rep.startDate))) { warn('Skipped a report whose week was not imported'); continue; }
        const { id, weekId: _w, startDate, closedAt, ...rest } = rep; // eslint-disable-line no-unused-vars
        const map = (list) => (list || []).flatMap((x) => (taskMap.has(String(x)) ? [String(taskMap.get(String(x)))] : []));
        const payload = { ...rest, completedTaskIds: map(rest.completedTaskIds), incompleteTaskIds: map(rest.incompleteTaskIds) };
        const o = rest.overall || {};
        await c.query(
          `INSERT INTO weekly_reports (user_id, week_id, start_date, total_items, completed_items, pct, payload, closed_at)
           VALUES (?,?,?,?,?,?,?,COALESCE(?, CURRENT_TIMESTAMP(3)))`,
          [userId, weekId, startDate, Math.max(0, o.totalItems | 0), Math.max(0, o.completedItems | 0),
           Number.isFinite(o.pct) ? o.pct : null, JSON.stringify(payload), sql(closedAt)]);
        counts.reports += 1;
      }

      if (dryRun) throw DRY;
      await c.query('INSERT INTO import_batches (user_id, batch_key, summary) VALUES (?,?,?)', [userId, batchKey, JSON.stringify({ counts, warnings })]);
    });
  } catch (err) {
    if (err !== DRY) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(422, 'IMPORT_FAILED', 'Import failed and was rolled back; no data was changed');
    }
  }
  return { alreadyImported: false, dryRun, summary: { counts, warnings } };
}
