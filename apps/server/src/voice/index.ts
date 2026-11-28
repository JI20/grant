// Voice routes: GET /tts/:id streams a live-rendered line (rendered by the brain via renderLive()).
import { createReadStream, statSync } from 'node:fs';
import type { RegisterVoiceRoutes } from '../contracts';
import { liveFile } from './clips';

export { renderLive, clipFor, loadManifest } from './clips';
export { renderTts, getTtsConfig, estimateDurationMs } from './tts';

export const registerVoiceRoutes: RegisterVoiceRoutes = (app) => {
  app.get<{ Params: { id: string } }>('/tts/:id', async (req, reply) => {
    const id = req.params.id.replace(/\.(m4a|mp3)$/, '');
    const f = liveFile(id);
    if (!f) return reply.code(404).send({ error: 'unknown tts id' });
    const size = statSync(f.file).size;
    reply
      .header('content-type', f.ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4')
      .header('cache-control', 'public, max-age=86400')
      .header('accept-ranges', 'bytes');
    // Range support (Safari insists on it for media elements).
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? parseInt(m[1], 10) : size - parseInt(m[2], 10);
      let end = m[1] && m[2] ? parseInt(m[2], 10) : size - 1;
      start = Math.max(0, start); end = Math.min(size - 1, end);
      if (start > end) return reply.code(416).header('content-range', `bytes */${size}`).send();
      return reply
        .code(206)
        .header('content-range', `bytes ${start}-${end}/${size}`)
        .header('content-length', end - start + 1)
        .send(createReadStream(f.file, { start, end }));
    }
    return reply.header('content-length', size).send(createReadStream(f.file));
  });
};
