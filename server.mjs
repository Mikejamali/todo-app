import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(appDir, 'public', 'index.html');
const MAX_BODY_BYTES = 10_000;

async function loadTasks(dataFile) {
  try {
    return JSON.parse(await readFile(dataFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function saveTasks(dataFile, tasks) {
  await writeFile(dataFile, JSON.stringify(tasks, null, 2));
}

async function readJsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(data));
}

export function createApp({ dataFile = path.join(appDir, 'tasks.json') } = {}) {
  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');

      if (request.method === 'GET' && pathname === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(await readFile(indexPath));
        return;
      }

      if (pathname === '/api/tasks' && request.method === 'GET') {
        sendJson(response, 200, await loadTasks(dataFile));
        return;
      }

      if (pathname === '/api/tasks' && request.method === 'POST') {
        const { text, highPriority = false } = await readJsonBody(request);
        if (typeof text !== 'string' || !text.trim()) {
          throw new HttpError(400, 'Task text is required');
        }
        if (typeof highPriority !== 'boolean') {
          throw new HttpError(400, '"highPriority" must be true or false');
        }
        const tasks = await loadTasks(dataFile);
        const task = { id: randomUUID(), text: text.trim(), done: false, highPriority };
        tasks.push(task);
        await saveTasks(dataFile, tasks);
        sendJson(response, 201, task);
        return;
      }

      const taskMatch = pathname.match(/^\/api\/tasks\/([\w-]+)$/);
      if (taskMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        const tasks = await loadTasks(dataFile);
        const index = tasks.findIndex((task) => task.id === taskMatch[1]);
        if (index === -1) throw new HttpError(404, 'Task not found');

        if (request.method === 'DELETE') {
          tasks.splice(index, 1);
          await saveTasks(dataFile, tasks);
          response.writeHead(204);
          response.end();
          return;
        }

        const { done } = await readJsonBody(request);
        if (typeof done !== 'boolean') throw new HttpError(400, '"done" must be true or false');
        tasks[index].done = done;
        await saveTasks(dataFile, tasks);
        sendJson(response, 200, tasks[index]);
        return;
      }

      throw new HttpError(404, 'Not found');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'Server error' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => {
    console.log(`To-do app running at http://localhost:${port}`);
  });
}
