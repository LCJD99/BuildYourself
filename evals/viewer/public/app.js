const state = { files: [], trace: null, filter: 'all', query: '' };
const element = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function verdict(row) {
  if (row.status === 'parse_error') return 'parse_error';
  if (row.status === 'infra_error') return 'infra';
  if (row.hardPassed === true) return 'passed';
  if (row.hardPassed === false) return 'failed';
  return 'failed';
}

const verdictLabels = {
  passed: '通过', failed: '失败', parse_error: '解析错误', infra: '基础设施错误',
};

function rowKey(row) {
  return `${row.caseId}#${row.repeatIndex}`;
}

function latency(value) {
  if (value === null || value === undefined) return '—';
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`;
}

function formatTime(value) {
  if (!value) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(value));
}

async function request(path) {
  const response = await fetch(path, { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `请求失败 (${response.status})`);
  return data;
}

function renderError(message = '') {
  element('error').hidden = !message;
  element('error').textContent = message;
}

function renderFiles() {
  element('file-count').textContent = state.files.length;
  element('files').innerHTML = state.files.length ? state.files.map((file) => {
    const active = file.fileName === state.trace?.file.fileName;
    const summary = file.error ? '读取失败'
      : `${file.summary.passRate === null ? '—' : `${Math.round(file.summary.passRate * 100)}%`} · ${file.summary.total} 条`;
    return `<button class="file-item ${active ? 'active' : ''}" data-file="${escapeHtml(file.fileName)}">
      <strong>${escapeHtml(file.fileName)}</strong>
      <small>${escapeHtml(file.model || '无法读取文件')}</small>
      <small class="summary"><span>${escapeHtml(formatTime(file.timestamp))}</span><span>${escapeHtml(summary)}</span></small>
    </button>`;
  }).join('') : '<p class="empty">还没有运行记录<br>先运行 npm run eval</p>';
}

function renderOverview() {
  const file = state.trace?.file;
  element('overview').hidden = !file;
  if (!file) return;
  const stats = file.summary;
  element('file-name').textContent = file.fileName;
  element('model').textContent = file.model;
  element('git').textContent = `git ${file.gitCommit.slice(0, 7)}${file.gitDirty ? ' · dirty' : ''}`;
  element('pass-rate').textContent = stats.passRate === null ? '—' : `${Math.round(stats.passRate * 100)}%`;
  element('passed').textContent = `${stats.passed}/${stats.eligible} 条有效样本`;
  element('failures').textContent = `${stats.failed} / ${stats.parseErrors}`;
  element('total').textContent = `${stats.total} 条 trace`;
  element('infra').textContent = stats.infra;
  element('latency').textContent = latency(stats.p50);
  element('latency-hint').textContent = `p95 ${latency(stats.p95)}`;
}

function filteredRows() {
  const query = state.query.trim().toLowerCase();
  return (state.trace?.rows ?? []).filter((row) => {
    const matchesFilter = state.filter === 'all' || verdict(row) === state.filter;
    const matchesQuery = !query || [row.caseId, row.input?.message, row.output?.reply,
      row.output?.draft?.title, row.error].some((value) => String(value ?? '').toLowerCase().includes(query));
    return matchesFilter && matchesQuery;
  });
}

function renderList() {
  const rows = filteredRows();
  const selected = element('detail').dataset.selected;
  element('list-count').textContent = `${rows.length} / ${state.trace?.rows.length ?? 0} 条`;
  element('trace-list').dataset.rows = JSON.stringify(rows.map(rowKey));
  element('trace-list').innerHTML = rows.length ? rows.map((row) => {
    const result = verdict(row);
    return `<button class="trace-item ${selected === rowKey(row) ? 'active' : ''}" data-row="${escapeHtml(rowKey(row))}">
      <div class="trace-head"><strong>${escapeHtml(row.caseId)}</strong><span class="badge ${result}">${verdictLabels[result]}</span></div>
      <p class="trace-preview">${escapeHtml(row.input?.message)}</p>
      <small>repeat #${escapeHtml(row.repeatIndex)} · ${latency(row.latencyMs)}${row.error ? ` · ${escapeHtml(row.error)}` : ''}</small>
    </button>`;
  }).join('') : '<p class="empty">没有符合条件的 trace</p>';
}

function jsonBlock(title, value) {
  return `<section class="section"><h2>${escapeHtml(title)}</h2><pre>${escapeHtml(JSON.stringify(value, null, 2))}</pre></section>`;
}

function renderConversation(row) {
  const transcript = row.input?.transcript ?? [];
  return `<section class="section"><h2>用户输入</h2>
    <div class="message">${escapeHtml(row.input?.message)}</div>
    ${transcript.map((item) => `<div class="conversation"><code>${escapeHtml(item.role)}</code>${escapeHtml(item.message)}</div>`).join('')}
  </section>`;
}

function renderDraft(row) {
  const output = row.output;
  if (!output) return `<p class="notice">没有可用输出：${escapeHtml(row.error ?? 'output 为 null')}</p>`;
  const draft = output.draft ?? {};
  const attributes = draft.attributes ?? [];
  const questions = draft.clarifyingQuestions ?? [];
  return `<section class="section"><h2>模型回复</h2><div class="message reply">${escapeHtml(output.reply)}</div></section>
    <section class="section"><h2>目标草稿</h2><div class="draft">
      <h3>${escapeHtml(draft.title ?? '未命名')}</h3><p>${escapeHtml(draft.description ?? '')}</p>
      <div class="tags"><span>constraints: ${escapeHtml(draft.constraints?.status ?? 'missing')}</span>
      <span>${attributes.length} 个属性</span><span>${questions.length} 个待澄清问题</span></div>
    </div></section>
    <div class="cards">${attributes.map((attribute) => `<div class="card"><strong>${escapeHtml(attribute.name)}</strong><p>${escapeHtml(attribute.description)}</p></div>`).join('')}</div>
    ${questions.length ? `<ol class="questions">${questions.map((question) => `<li>${escapeHtml(question)}</li>`).join('')}</ol>` : ''}`;
}

function renderChecks(row) {
  const checks = row.hardChecks ?? [];
  if (!checks.length) return '<p class="empty">没有硬检查结果</p>';
  return checks.map((check) => `<div class="check ${check.passed ? '' : 'bad'}">
    <span>${check.passed ? '✓' : '✗'}</span><div><code>${escapeHtml(check.name)}</code><small>${escapeHtml(check.detail)}</small></div>
  </div>`).join('');
}

function renderDetail(row) {
  const result = verdict(row);
  element('detail').dataset.selected = rowKey(row);
  element('detail').innerHTML = `<header class="detail-header">
      <span class="badge ${result}">${verdictLabels[result]}</span>
      <h1>${escapeHtml(row.caseId)} <small class="muted">#${escapeHtml(row.repeatIndex)}</small></h1>
      <div class="meta"><span>${escapeHtml(formatTime(row.timestamp))}</span><span>${latency(row.latencyMs)}</span><span>${escapeHtml(row.model)}</span><span>${escapeHtml(row.status)}</span></div>
      ${row.error ? `<div class="notice">${escapeHtml(row.error)}</div>` : ''}
    </header>
    <nav class="tabs" aria-label="trace 视图">
      <button data-tab="reading" class="active">阅读</button><button data-tab="checks">硬检查 (${checksCount(row)})</button><button data-tab="raw">原始数据</button>
    </nav>
    <div id="tab-content"></div>`;
  renderTab('reading', row);
}

function checksCount(row) {
  return row.hardChecks?.length ?? 0;
}

function renderTab(tab, row = state.trace?.rows.find((item) => rowKey(item) === element('detail').dataset.selected)) {
  if (!row) return;
  document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  if (tab === 'reading') {
    element('tab-content').innerHTML = renderConversation(row) + renderDraft(row)
      + (row.input?.currentDraft ? jsonBlock('input.currentDraft', row.input.currentDraft) : '')
      + jsonBlock('expect', row.expect);
  } else if (tab === 'checks') {
    element('tab-content').innerHTML = renderChecks(row);
  } else {
    element('tab-content').innerHTML = jsonBlock('input', row.input) + jsonBlock('output', row.output)
      + jsonBlock('run metadata', { runId: row.runId, gitCommit: row.gitCommit, gitDirty: row.gitDirty,
        promptFileHash: row.promptFileHash, datasetHash: row.datasetHash });
  }
}

function ensureVisibleSelection() {
  const visibleKeys = JSON.parse(element('trace-list').dataset.rows || '[]');
  const selected = element('detail').dataset.selected;
  if (visibleKeys.includes(selected)) return;
  delete element('detail').dataset.selected;
  const nextRow = visibleKeys.length
    ? state.trace?.rows.find((item) => rowKey(item) === visibleKeys[0])
    : null;
  if (nextRow) {
    renderDetail(nextRow);
    renderList();
  } else {
    element('detail').innerHTML = '<p class="empty">没有符合条件的 trace 可阅读。</p>';
  }
}

async function selectFile(fileName) {
  renderError();
  element('refresh').disabled = true;
  try {
    const trace = await request(`/api/traces/${encodeURIComponent(fileName)}`);
    state.trace = trace;
    const params = new URLSearchParams(location.search);
    params.set('file', fileName);
    history.replaceState(null, '', `?${params}`);
    renderFiles();
    renderOverview();
    renderList();
    if (trace.rows[0]) renderDetail(trace.rows[0]);
  } catch (error) {
    renderError(error.message);
  } finally {
    element('refresh').disabled = false;
  }
}

async function refresh() {
  renderError();
  try {
    state.files = (await request('/api/traces')).files;
    const requested = new URLSearchParams(location.search).get('file');
    const selected = state.files.find((file) => file.fileName === requested && !file.error)
      ?? state.files.find((file) => !file.error) ?? state.files[0];
    if (selected) await selectFile(selected.fileName);
    else {
      state.trace = null;
      renderFiles();
      renderOverview();
      renderList();
    }
  } catch (error) {
    renderError(error.message);
  }
}

element('refresh').addEventListener('click', () => void refresh());
element('search').addEventListener('input', (event) => {
  state.query = event.target.value;
  renderList();
  ensureVisibleSelection();
});
element('filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  state.filter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach((item) => item.classList.toggle('active', item === button));
  renderList();
  ensureVisibleSelection();
});
element('files').addEventListener('click', (event) => {
  const button = event.target.closest('[data-file]');
  if (button) void selectFile(button.dataset.file);
});
element('trace-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-row]');
  if (!button) return;
  const row = state.trace.rows.find((item) => rowKey(item) === button.dataset.row);
  if (row) renderDetail(row);
  renderList();
});
element('detail').addEventListener('click', (event) => {
  const button = event.target.closest('[data-tab]');
  if (button) renderTab(button.dataset.tab);
});

void refresh();
