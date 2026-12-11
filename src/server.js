import { createServer as createHttpServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAppointments, RequestError } from './appointments.js';

const publicFiles = {
  '/': ['doctor.html', 'text/html'],
  '/display': ['display.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/doctor.js': ['doctor.js', 'text/javascript'],
  '/display.js': ['display.js', 'text/javascript'],
};
const defaultFile = fileURLToPath(new URL('../data/appointments.json', import.meta.url));

function json(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, 'Send an application/json request.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 4096) {
      request.resume();
      throw new RequestError(413, 'The request is too large.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Send valid JSON.');
  }
}

export function createServer(file = defaultFile) {
  const appointments = createAppointments(file);
  const displays = new Set();

  function frame() {
    return 'data: ' + JSON.stringify(appointments.display()) + '\n\n';
  }

  function broadcast() {
    if (!displays.size) return;
    const update = frame();
    for (const display of displays) {
      // A stalled client reconnects and gets the current snapshot.
      if (!display.write(update)) display.destroy();
    }
  }

  return createHttpServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      const method = request.method;
      if (method === 'GET' && Object.hasOwn(publicFiles, pathname)) {
        const [filename, type] = publicFiles[pathname];
        const content = readFileSync(new URL('../public/' + filename, import.meta.url));
        response.writeHead(200, {
          'Content-Type': type + '; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        response.end(content);
        return;
      }

      if (method === 'GET' && pathname === '/api/events') {
        const initial = frame();
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        });
        response.write('retry: 2000\n' + initial);
        displays.add(response);
        const keepAlive = setInterval(() => {
          if (!response.write(': keep-alive\n\n')) response.destroy();
        }, 20_000);
        response.on('close', () => {
          clearInterval(keepAlive);
          displays.delete(response);
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/display') {
        return json(response, 200, appointments.display());
      }
      if (method === 'GET' && pathname === '/api/appointments') {
        return json(response, 200, appointments.list());
      }
      if (method === 'POST' && pathname === '/api/appointments') {
        const record = appointments.register(await readJson(request));
        broadcast();
        return json(response, 201, record);
      }

      const appointment = /^\/api\/appointments\/([1-9]\d*)$/.exec(pathname);
      if (appointment && method === 'PATCH') {
        const { action } = (await readJson(request)) ?? {};
        if (action !== 'call' && action !== 'complete') {
          throw new RequestError(400, 'Choose the call or complete action.');
        }
        const updated = appointments.change(Number(appointment[1]), action);
        broadcast();
        return json(response, 200, updated);
      }
      if (appointment && method === 'DELETE') {
        appointments.change(Number(appointment[1]), 'remove');
        broadcast();
        response.writeHead(204);
        return response.end();
      }

      json(response, 404, { error: 'Page or endpoint not found.' });
    } catch (error) {
      if (error instanceof RequestError) {
        return json(response, error.status, { error: error.message });
      }
      console.error(error);
      if (response.headersSent) return response.destroy();
      json(response, 500, { error: 'The server could not load or save the appointment data.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const data = process.env.APPOINTMENTS_FILE ? resolve(process.env.APPOINTMENTS_FILE) : defaultFile;
  const server = createServer(data);
  server.listen(port, host, () => console.log('Appointment desk running on http://' + host + ':' + server.address().port));
}
