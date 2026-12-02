import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Publisher } from './publish-core.mjs';

try {
  const { values } = parseArgs({ options: {
    watchlist: { type: 'string' }, recommendations: { type: 'string' },
    mode: { type: 'string', default: 'replace' }, site: { type: 'boolean' },
    'dry-run': { type: 'boolean' }, retry: { type: 'boolean' },
    status: { type: 'boolean' }, help: { type: 'boolean' }
  }});
  if (values.help) {
    console.log('node tools/publish.mjs [--watchlist FILE] [--recommendations FILE] [--mode replace|merge] [--site] [--dry-run]\nnode tools/publish.mjs --retry\nnode tools/publish.mjs --status\n默认完整替换所选清单。--mode merge 支持简化数组的保守增量导入。--site 同时提交项目改动。');
  } else {
    if ((values.retry || values.status) && (values.watchlist || values.recommendations || values.site || values['dry-run']) || values.retry && values.status) throw new Error('重试、状态查询与发布参数不能混用。');
    const publisher = new Publisher({ root: fileURLToPath(new URL('../', import.meta.url)), onEvent: text => console.error(text) });
    let result;
    if (values.retry) result = await publisher.retry();
    else if (values.status) result = await publisher.deployment();
    else {
      const uploads = [];
      for (const name of ['watchlist', 'recommendations']) if (values[name]) uploads.push({ name: `${name}.json`, text: await readFile(values[name], 'utf8') });
      const plan = await publisher.prepare({ uploads, includeSite: !!values.site, mode: values.mode });
      result = values['dry-run'] ? plan : await publisher.publish(plan.id);
    }
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
