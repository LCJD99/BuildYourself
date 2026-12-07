import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const viewerDirectory = dirname(fileURLToPath(import.meta.url));
const runsDirectory = resolve(viewerDirectory, '../runs');
const publicDirectory = resolve(viewerDirectory, 'public');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 8787);
const filePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.jsonl$/;
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function json(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function fail(response, status, message) {
  json(response, status, { error: message });
}

function percentile(values, quantile) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(quantile * sorted.length) - 1)];
}

function summarize(rows) {
  const eligible = rows.filter((row) => row.status !== 'infra_error');
  const passed = eligible.filter((row) => row.hardPassed === true).length;
  const latencies = rows.map((row) => row.latencyMs);
  return {
    total: rows.length,
    eligible: eligible.length,
    passed,
    failed: eligible.length - passed,
    parseErrors: rows.filter((row) => row.status === 'parse_error').length,
    infra: rows.filter((row) => row.status === 'infra_error').length,
    passRate: eligible.length ? passed / eligible.length : null,
    p50: percentile(latencies, 0.5),
    p95: percentile(latencies, 0.95),
  };
}

function parseRows(content, fileName) {
  const rows = [];
  content.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) {
      return;
    }
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || typeof row.caseId !== 'string') {
        throw new Error('缺少 caseId');
      }
      rows.push(row);
    } catch (error) {
      throw new Error(`${fileName} 第 ${index + 1} 行无效：${error.message}`, { cause: error });
    }
  });
  if (!rows.length) {
    throw new Error(`${fileName} 是空文件`);
  }
  return rows;
}

async function readTrace(fileName) {
  if (!filePattern.test(fileName)) {
    throw new Error('无效的文件名');
  }
  let content;
  try {
    content = await readFile(resolve(runsDirectory, fileName), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error('文件不存在', { cause: error });
    }
    throw error;
  }
  const rows = parseRows(content, fileName);
  const first = rows[0];
  return {
    file: {
      fileName,
      runId: first.runId ?? '',
      agent: first.agent ?? '',
      model: first.model ?? '',
      timestamp: first.timestamp ?? '',
      gitCommit: first.gitCommit ?? '',
      gitDirty: first.gitDirty ?? false,
      sizeBytes: Buffer.byteLength(content),
      summary: summarize(rows),
    },
    rows,
  };
}

async function listTraces() {
  let entries;
  try {
    entries = await readdir(runsDirectory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const names = entries
    .filter((entry) => entry.isFile() && filePattern.test(entry.name))
    .map((entry) => entry.name);
  return Promise.all(names.map(async (fileName) => {
    try {
      return (await readTrace(fileName)).file;
    } catch (error) {
      return {
        fileName,
        model: '',
        timestamp: '',
        gitCommit: '',
        summary: summarize([]),
        error: error.message,
      };
    }
  }));
}

async function serveStatic(pathname, response) {
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = resolve(publicDirectory, relative);
  if (!filePath.startsWith(`${publicDirectory}/`)) {
    fail(response, 403, '禁止访问');
    return;
  }
  let content;
  try {
    content = await readFile(filePath);
  } catch {
    fail(response, 404, '页面不存在');
    return;
  }
  response.writeHead(200, {
    'Content-Type': contentTypes[extname(filePath)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  response.end(content);
}

async function handle(request, response) {
  const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
  if (url.pathname === '/api/traces' && request.method === 'GET') {
    const files = await listTraces();
    files.sort((left, right) => (right.timestamp ?? '').localeCompare(left.timestamp ?? ''));
    json(response, 200, { files });
    return;
  }
  const match = url.pathname.match(/^\/api\/traces\/([^/]+)$/);
  if (match && request.method === 'GET') {
    json(response, 200, await readTrace(decodeURIComponent(match[1])));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    fail(response, 404, '接口不存在');
    return;
  }
  await serveStatic(url.pathname, response);
}

const server = createServer((request, response) => {
  void handle(request, response).catch((error) => {
    if (!response.headersSent) {
      fail(response, 500, error.message);
    } else {
      response.end();
    }
  });
});

server.listen(port, host, () => {
  console.log(`Eval trace viewer: http://${host}:${port}`);
  console.log(`Reading: ${runsDirectory}`);
});
