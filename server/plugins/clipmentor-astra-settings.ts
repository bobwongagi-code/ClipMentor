import type {IncomingMessage, ServerResponse} from 'node:http';
import {astraKeychain, serverAstra, validAstraKey} from '../astra-credentials.ts';
import {editorCredentialAuthorized} from '../editor-auth.ts';

async function readChange(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2048) return;
  }
  const data = JSON.parse(raw);
  if (!data || Object.keys(data).length !== 1) return;
  if (data.remove === true) return null;
  if (validAstraKey(data.apiKey)) return data.apiKey;
}

export function createAstraSettingsHandler(vault = astraKeychain) {
  let writing = false;
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, state: string) => {
      res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify({state}));
    };
    if (!editorCredentialAuthorized(req, true) || req.headers['sec-fetch-site'] !== 'same-origin'
      || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return send(403, 'forbidden');
    if (req.url !== '/') return send(400, 'invalid');
    if (req.method !== 'GET' && req.method !== 'POST') return send(405, 'method');
    const {key, base} = serverAstra();
    if (key || base) return send(req.method === 'GET' ? 200 : 409, key && base ? 'managed' : 'incomplete');
    if (!vault.supported) return send(req.method === 'GET' ? 200 : 409, 'unsupported');
    try {
      if (req.method === 'GET') return send(200, await vault.read() ? 'saved' : 'empty');
      const change = await readChange(req);
      if (change === undefined) return send(400, 'invalid');
      if (writing) return send(409, 'busy');
      writing = true;
      try {
        await vault.update(change);
        send(200, change === null ? 'empty' : 'saved');
      } finally {
        writing = false;
      }
    } catch (error) {
      // Both JSON syntax errors and system tool diagnostics may contain submitted data.
      if (error instanceof SyntaxError) return send(400, 'invalid');
      console.error('ClipMentor Astra Keychain unavailable', req.method);
      send(503, 'unavailable');
    }
  };
}
