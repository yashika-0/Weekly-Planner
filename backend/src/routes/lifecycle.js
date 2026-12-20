import { z } from 'zod';
import { parse } from '../middleware/validate.js';
import { wrap } from '../errors.js';
import * as life from '../services/lifecycle.js';
import { importData } from '../services/importService.js';

const idStr = z.string().regex(/^\d+$/, 'Invalid id');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function lifecycleRoutes(r, { pool, tx, ok }) {
  r.post('/weeks/rollover', wrap(async (req, res) => {
    const { today } = parse(z.object({ today: dateStr }), req.body);
    ok(res, await tx((c) => life.rollover(c, req.user.id, today)));
  }));

  r.post('/weeks/:weekId/close', wrap(async (req, res) => {
    const weekId = parse(idStr, req.params.weekId);
    const { carryTaskIds } = parse(z.object({ carryTaskIds: z.array(idStr).max(1000).default([]) }), req.body ?? {});
    await tx((c) => life.closeWeek(c, req.user.id, weekId, carryTaskIds));
    ok(res, { closed: true });
  }));

  r.post('/import', wrap(async (req, res) => {
    const dryRun = req.query.dryRun === 'true';
    ok(res, await importData(pool, req.user.id, req.body, { dryRun }));
  }));
}
