const $ = id => document.getElementById(id);
let token, context, uploads = [], plan, revision = 0, timer, busy = false, deploymentTimer;
const canonical = name => name.trim().replace(/(?:\s*[（(]\d+[）)]|[-_]\d+)(?=\.json$)/i, '').toLowerCase();
function showError(id, message = '') { $(id).textContent = message; $(id).hidden = !message; }
function link(id, url) { $(id).hidden = !url; if (url) $(id).href = url; }
function node(tag, text, className) { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; }
async function api(path, body) {
  const response = await fetch(`/api/${path}`, { headers: { 'X-Publish-Token': token || '', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || '请求失败'); return data;
}
function invalidate() { revision++; plan = null; $('publish').disabled = true; $('plan-status').textContent = '等待检查'; $('preview-link').hidden = true; clearTimeout(timer); timer = setTimeout(prepare, 500); }
function drawUploads() {
  $('uploads').replaceChildren();
  uploads.forEach((upload, index) => {
    const card = node('div', undefined, 'upload'), top = node('div', undefined, 'upload-top');
    top.append(node('span', upload.original)); const remove = node('button', '移除', 'text-button'); remove.disabled = busy;
    remove.onclick = () => { uploads.splice(index, 1); drawUploads(); invalidate(); }; top.append(remove);
    const label = node('label', '发布文件名'), input = node('input', undefined, 'filename'); input.value = upload.name; input.disabled = busy; input.spellcheck = false;
    input.oninput = () => { upload.name = input.value; invalidate(); }; label.append(input); card.append(top, label); $('uploads').append(card);
  });
}
async function choose(files) {
  if (busy) return;
  try {
    if (files.length > 2) throw new Error('最多同时选择两份清单。');
    const next = [];
    for (const file of files) { if (file.size > 8 * 1024 * 1024) throw new Error('每份清单不能超过 8 MB。'); next.push({ original: file.name, name: canonical(file.name), text: await file.text() }); }
    uploads = next; drawUploads(); showError('plan-error'); invalidate();
  } catch (error) { showError('plan-error', error.message); }
}
function setBusy(value) { busy = value; for (const id of ['choose', 'files', 'include-site', 'prepare', 'retry']) $(id).disabled = value; $('publish').disabled = value || !plan || plan.noChanges; drawUploads(); }
async function prepare() {
  if (busy || !context?.ok) return;
  clearTimeout(timer); const current = ++revision; plan = null; $('publish').disabled = true; $('plan-status').textContent = '正在校验和构建'; showError('plan-error');
  try {
    const result = await api('prepare', { uploads: uploads.map(({ name, text }) => ({ name, text })), includeSite: $('include-site').checked });
    if (current !== revision) return; plan = result; $('summary-empty').hidden = true; $('summary').replaceChildren();
    for (const stat of result.stats) {
      const row = node('div', undefined, 'stat'), heading = node('div', undefined, 'stat-heading');
      heading.append(node('strong', stat.collection), node('span', `${stat.before} → ${stat.after}`));
      row.append(heading, node('p', `新增 ${stat.added}　移除 ${stat.removed}　修改 ${stat.changed}`));
      if (stat.removedTitles.length) { const details = node('details'), list = node('ul'); details.append(node('summary', '查看移除的视频')); stat.removedTitles.forEach(title => list.append(node('li', title))); details.append(list); row.append(details); }
      $('summary').append(row);
    }
    $('commit-files').replaceChildren(...result.files.map(file => node('li', file)));
    $('commit-summary').textContent = `提交文件 ${result.files.length}${result.files.length ? '（另含上线标记）' : ''}`; $('commit-details').hidden = !result.files.length;
    link('preview-link', result.previewUrl); $('publish').disabled = result.noChanges;
    $('plan-status').textContent = result.noChanges ? '没有需要发布的变化' : result.ahead ? `就绪，同时推送 ${result.ahead} 个已有提交` : '构建完成，可以发布';
  } catch (error) { if (current === revision) { showError('plan-error', error.message); $('plan-status').textContent = '请处理后重新检查'; } }
}
async function loadContext() {
  context = await api('context');
  if (!context.ok) { showError('setup-error', context.error); return; }
  showError('setup-error'); $('repository').textContent = context.repository; $('branch').textContent = `${context.branch} → ${context.remote}`; link('site-link', context.pagesUrl);
  $('source-option').hidden = !context.sourceChanges.length; $('source-label').textContent = `同时发布项目改动（${context.sourceChanges.length} 个文件）`;
  $('source-files').replaceChildren(...context.sourceChanges.map(file => node('li', file)));
  if (['pending-push', 'committing'].includes(context.pending?.phase)) {
    $('progress-panel').hidden = false; $('retry').hidden = false; $('result-message').textContent = context.pending.error || '上次发布尚未完成，请重试推送。';
  }
}
async function checkDeployment() {
  try {
    const result = await api('deployment'); if (!result) return;
    $('result-message').textContent = result.phase === 'live' ? '新版本已上线' : result.message || '已推送，等待 GitHub Pages 部署';
    if (result.phase === 'live') { clearTimeout(deploymentTimer); $('progress-title').textContent = '发布完成'; $('check-deployment').hidden = true; }
    return result.phase === 'live';
  } catch (error) { $('result-message').textContent = `暂时无法检查上线状态：${error.message}`; }
}
async function monitorDeployment(attempt = 0) {
  if (await checkDeployment() || attempt >= 23) return;
  deploymentTimer = setTimeout(() => monitorDeployment(attempt + 1), 5000);
}
async function publish(retry = false) {
  if (busy || (!retry && !plan)) return;
  clearTimeout(deploymentTimer); setBusy(true); $('progress-panel').hidden = false; $('progress-title').textContent = '正在发布'; $('events').replaceChildren(); $('result-message').textContent = ''; $('retry').hidden = true; $('check-deployment').hidden = true; link('result-link'); link('actions-link');
  try {
    const { id } = await api(retry ? 'retry' : 'publish', retry ? {} : { id: plan.id });
    let job;
    do {
      await new Promise(resolve => setTimeout(resolve, 700)); job = await api(`jobs/${id}`);
      $('events').replaceChildren(...job.events.map(event => node('li', event)));
    } while (job.status === 'running');
    if (job.status === 'failed') throw new Error(job.error);
    const result = job.result; $('progress-title').textContent = result.phase === 'unchanged' ? '检查完成' : '推送完成';
    $('result-message').textContent = result.message || '已推送，等待 GitHub Pages 部署'; link('result-link', result.pagesUrl);
    if (context.repository.startsWith('https://')) link('actions-link', `${context.repository}/actions`);
    if (result.phase === 'pushed') { $('check-deployment').hidden = false; void monitorDeployment(); }
    plan = null; link('preview-link'); $('plan-status').textContent = '可选择下一批清单';
  } catch (error) { $('progress-title').textContent = '发布未完成'; $('result-message').textContent = error.message; }
  finally { setBusy(false); await loadContext().catch(error => showError('setup-error', error.message)); }
}
$('choose').onclick = () => $('files').click();
$('files').onchange = () => { void choose([...$('files').files]); $('files').value = ''; };
$('dropzone').ondragover = event => { event.preventDefault(); $('dropzone').classList.add('drag'); };
$('dropzone').ondragleave = () => $('dropzone').classList.remove('drag');
$('dropzone').ondrop = event => { event.preventDefault(); $('dropzone').classList.remove('drag'); void choose([...event.dataTransfer.files]); };
$('include-site').onchange = invalidate; $('prepare').onclick = prepare; $('publish').onclick = () => publish(); $('retry').onclick = () => publish(true); $('check-deployment').onclick = checkDeployment;
try { ({ token } = await api('session')); await loadContext(); document.body.dataset.ready = 'true'; }
catch (error) { showError('setup-error', `本地服务不可用：${error.message}`); }
