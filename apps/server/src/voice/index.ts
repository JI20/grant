// STUB (orchestrator) — agent C replaces this file, keeping the `registerVoiceRoutes` export signature.
import type { RegisterVoiceRoutes } from '../contracts';

export const registerVoiceRoutes: RegisterVoiceRoutes = (app) => {
  app.get('/tts/:id', async (_req, reply) => reply.code(404).send({ error: 'tts not implemented' }));
};
