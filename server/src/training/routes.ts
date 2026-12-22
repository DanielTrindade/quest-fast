import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { users } from '@quest-fast/db';
import type { Context } from '../context.ts';
import { requireAuth } from '../middleware.ts';
import {
  TRAINING_ACTIVITY_TOUCH_MS,
  TRAINING_SWEEP_LIMIT,
  cleanupExpiredTraining,
  createTrainingCampaign,
  deleteTrainingCampaign,
  findTrainingCampaign,
  touchTrainingCampaign,
  trainingStatus,
} from './service.ts';

export function trainingRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    const campaign = findTrainingCampaign(db, c.var.user.id);
    return c.json(trainingStatus(db, c.var.user, campaign));
  });

  routes.post('/', async (c) => {
    const deps = c.var.deps;
    const { db } = deps;
    const userId = c.var.user.id;
    await cleanupExpiredTraining(deps, { userId, limit: 1 });
    let campaign = findTrainingCampaign(db, userId);
    if (campaign) {
      const user = db.select().from(users).where(eq(users.id, userId)).get() ?? c.var.user;
      const status = trainingStatus(db, user, campaign);
      if (status.completed) {
        await deleteTrainingCampaign(deps, campaign.id, userId);
        campaign = undefined;
      } else {
        if (!campaign.lastActivityAt || Date.now() - campaign.lastActivityAt.getTime() > TRAINING_ACTIVITY_TOUCH_MS) {
          touchTrainingCampaign(db, campaign.id);
        }
        return c.json(status);
      }
    }

    await cleanupExpiredTraining(deps, { limit: TRAINING_SWEEP_LIMIT });
    try {
      createTrainingCampaign(db, userId);
    } catch (error) {
      const existing = findTrainingCampaign(db, userId);
      if (!existing) throw error;
      const user = db.select().from(users).where(eq(users.id, userId)).get() ?? c.var.user;
      return c.json(trainingStatus(db, user, existing));
    }
    const created = findTrainingCampaign(db, userId)!;
    const user = db.select().from(users).where(eq(users.id, userId)).get() ?? c.var.user;
    return c.json(trainingStatus(db, user, created), 201);
  });

  routes.delete('/', async (c) => {
    const deps = c.var.deps;
    const campaign = findTrainingCampaign(deps.db, c.var.user.id);
    if (campaign) {
      const deleted = await deleteTrainingCampaign(deps, campaign.id, c.var.user.id);
      if (!deleted) return c.json({ error: 'Há alterações em andamento nesta mesa. Tente de novo em instantes.' }, 409);
    }
    return c.body(null, 204);
  });

  return routes;
}
