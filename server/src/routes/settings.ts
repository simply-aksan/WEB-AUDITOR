import { Router } from 'express';
import { SCORING_RUBRICS } from '../../../shared/types.js';
import { getSettingsPublic, getSettingsRaw, updateSettings } from '../db/repository.js';
import { testAiConnection } from '../engine/aiAnalyzer.js';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  res.json({
    settings: getSettingsPublic(),
    rubrics: SCORING_RUBRICS,
  });
});

settingsRouter.put('/', (req, res) => {
  const updated = updateSettings(req.body ?? {});
  res.json({
    settings: updated,
    rubrics: SCORING_RUBRICS,
  });
});

settingsRouter.post('/test-ai', async (_req, res) => {
  const raw = getSettingsRaw();
  const result = await testAiConnection(raw);
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});
