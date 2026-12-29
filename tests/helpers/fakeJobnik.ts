import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_INTERNAL_SERVER_ERROR = 500;
const HTTP_NOT_IMPLEMENTED = 501;

const readBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf-8');
  return text === '' ? undefined : (JSON.parse(text) as unknown);
};

const send = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

export interface JobnikCalls {
  job?: { name: string; data: Record<string, unknown> };
  stages: string[];
  stageData: Record<string, unknown>[];
  tasks: { stageId: string; data: Record<string, unknown> }[];
  status?: string;
}

export interface FakeJobnikOptions {
  failTasks?: boolean;
  failJobStatus?: boolean;
  dropJobStatus?: boolean;
}

export interface FakeJobnik {
  url: string;
  calls: JobnikCalls;
  reset: (jobs?: unknown[], options?: FakeJobnikOptions) => void;
  close: () => Promise<void>;
}

export const startFakeJobnik = async (): Promise<FakeJobnik> => {
  let calls: JobnikCalls = { stages: [], stageData: [], tasks: [] };
  let existingJobs: unknown[] = [];
  let failTasks = false;
  let failJobStatus = false;
  let dropJobStatus = false;
  const stageTypes = new Map<string, string>();

  const server: Server = createServer((req, res) => {
    void (async (): Promise<void> => {
      const body = await readBody(req);
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      const stageMatch = /^\/v1\/stages\/(stage-\d+)(\/tasks)?$/.exec(path);

      if (req.method === 'GET' && path === '/v1/jobs') {
        return send(res, HTTP_OK, { items: existingJobs });
      }
      if (req.method === 'POST' && path === '/v1/jobs') {
        calls.job = body as JobnikCalls['job'];
        return send(res, HTTP_CREATED, { id: 'job-1', status: 'PENDING', ...(body as object) });
      }
      if (req.method === 'GET' && path === '/v1/jobs/job-1') {
        return send(res, HTTP_OK, { id: 'job-1', status: 'PENDING' });
      }
      const isJobRequest = req.method === 'GET' && /^\/v1\/jobs\/[^/]+$/.test(path);
      const requestedJob = existingJobs.find((job) => path === `/v1/jobs/${(job as { id: string }).id}`);
      if (isJobRequest && dropJobStatus) {
        return void req.socket.destroy();
      }
      if (isJobRequest && failJobStatus) {
        return send(res, HTTP_INTERNAL_SERVER_ERROR, { message: 'jobnik failed' });
      }
      if (isJobRequest && requestedJob !== undefined) {
        return send(res, HTTP_OK, requestedJob);
      }
      if (isJobRequest) {
        return send(res, HTTP_NOT_FOUND, { message: 'job not found' });
      }
      if (req.method === 'POST' && path === '/v1/jobs/job-1/stage') {
        const { type, data } = body as { type: string; data: Record<string, unknown> };
        calls.stages.push(type);
        calls.stageData.push(data);
        const id = `stage-${calls.stages.length}`;
        stageTypes.set(id, type);
        return send(res, HTTP_CREATED, { id, type, status: 'CREATED' });
      }
      if (req.method === 'GET' && stageMatch && stageMatch[2] === undefined) {
        const id = stageMatch[1] as string;
        return send(res, HTTP_OK, { id, type: stageTypes.get(id), status: 'CREATED' });
      }
      if (req.method === 'PUT' && path === '/v1/jobs/job-1/status') {
        calls.status = (body as { status: string }).status;
        return send(res, HTTP_OK, {});
      }
      if (req.method === 'POST' && stageMatch?.[2] !== undefined && failTasks) {
        return send(res, HTTP_BAD_REQUEST, { message: 'tasks refused' });
      }
      if (req.method === 'POST' && stageMatch?.[2] !== undefined) {
        for (const task of body as { data: Record<string, unknown> }[]) {
          calls.tasks.push({ stageId: stageMatch[1] as string, data: task.data });
        }
        return send(res, HTTP_CREATED, []);
      }
      send(res, HTTP_NOT_IMPLEMENTED, { message: `unexpected ${req.method} ${path}` });
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const fake: FakeJobnik = {
    url: `http://127.0.0.1:${port}`,
    calls,
    reset: (jobs: unknown[] = [], options: FakeJobnikOptions = {}): void => {
      calls = { stages: [], stageData: [], tasks: [] };
      fake.calls = calls;
      existingJobs = jobs;
      failTasks = options.failTasks ?? false;
      failJobStatus = options.failJobStatus ?? false;
      dropJobStatus = options.dropJobStatus ?? false;
      stageTypes.clear();
    },
    close: async (): Promise<void> => new Promise((resolve) => server.close(() => resolve())),
  };
  return fake;
};
