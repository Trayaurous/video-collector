#!/usr/bin/env node
import { readFile, writeFile, mkdir, open, rename, unlink, copyFile } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { emptyDocument, makeItem, migrateDocument, readJson, importItems, mergeItems, updateItem, serialize, toMarkdown, COLLECTION_FILES, readCollectionDocument } from '../extension/shared/core.mjs';

const defaultFiles = Object.fromEntries(Object.entries(COLLECTION_FILES).map(([name, file]) => [name, fileURLToPath(new URL(`../data/${file}`, import.meta.url))]));
let selectedCollection;
const help = `VIDEO LIBRARY 视频清单工具（Node.js 20+，无需安装依赖）

node tools/videos.mjs <命令> [参数] [--list 待看|推荐] [--file 清单路径]

init                         新建空清单；已有文件不会覆盖
add --url URL --title 标题    添加视频，重复时仅补充缺失信息
import 输入.json [--dry-run]  导入导出文档或简化记录数组，默认保留已有评价
update ID [字段参数]         显式修改指定条目（ID 从 list 获得）
archive ID                   将条目标为 archived，不删除数据
list [--json]                列出所有条目；--json 输出完整 JSON
validate                     检查 JSON 结构、ID、链接、评分和重复记录
export [--format json|markdown] [--out 文件] [--force]
                             不传 --out 则输出到终端；文件默认禁止覆盖

字段参数：
--creator 作者  --reason 推荐理由  --tags "标签1,标签2"  --collection 待看|推荐
--by user|agent（仅 add：默认 user；agent 默认加入“推荐”）
--status queued|watched|archived  --cover HTTPS地址（空字符串可清除）
--rating 1..5|null
--rated-by user|agent  --rating-note 评分说明

新增评分来源默认与 --by 一致；agent 在 --reason 中说明依据。
update 修改分数时，沿用既有来源；可显式修改。清除评分使用 --rating null。
--list 选择清单，默认待看；add --by agent 默认推荐。
import 自动识别单一清单；混合清单请先拆分。
默认文件：${defaultFiles["待看"]} / ${defaultFiles["推荐"]}
--file 可指定自定义文件。
写入自动保留上一个版本 .bak，使用 .lock 防止并发写入。
本工具不抓取网页、不联网、不自动发布；完整用法见 README.md。
`;
const stringOptions = ['list', 'file', 'url', 'title', 'creator', 'reason', 'tags', 'collection', 'by', 'status', 'cover', 'rating', 'rated-by', 'rating-note', 'format', 'out'];
const booleanOptions = ['help', 'json', 'dry-run', 'force'];
const options = Object.fromEntries([...stringOptions.map(k => [k, { type: 'string' }]), ...booleanOptions.map(k => [k, { type: 'boolean' }])]);

async function readDocument(file, allowMissing = false) {
  try { const value = readJson(await readFile(file, 'utf8')); return selectedCollection ? readCollectionDocument(value, selectedCollection) : migrateDocument(value); }
  catch (error) { if (allowMissing && error.code === 'ENOENT') return emptyDocument(); throw error; }
}

async function mutate(file, transform) {
  await mkdir(dirname(file), { recursive: true });
  let lock;
  try { lock = await open(`${file}.lock`, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`清单正在被修改：${file}.lock。若上次进程异常退出，请确认没有工具正在运行后删除此锁文件。`);
    throw error;
  }
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    const before = await readDocument(file, true);
    const after = await transform(before);
    if (selectedCollection) readCollectionDocument(after, selectedCollection);
    const text = serialize(after);
    try { await copyFile(file, `${file}.bak`); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const handle = await open(temp, 'wx');
    try { await handle.writeFile(text, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
    await lock.close();
    await unlink(`${file}.lock`);
  }
}

function getFields(values) {
  const fields = {};
  if (values.by !== undefined) fields.collectedBy = values.by;
  for (const key of ['url', 'title', 'creator', 'reason', 'collection', 'status']) if (values[key] !== undefined) fields[key] = values[key];
  if (values.cover !== undefined) fields.cover = values.cover || null;
  if (values.tags !== undefined) fields.tags = values.tags.split(/[,，]/).map(t => t.trim()).filter(Boolean);
  if (values.rating !== undefined) {
    if (values.rating !== 'null' && !/^[1-5]$/.test(values.rating)) throw new Error('--rating 必须是 1–5 或 null');
    fields.rating = values.rating === 'null' ? null : Number(values.rating);
  }
  for (const [arg, key] of [['rated-by', 'ratedBy'], ['rating-note', 'ratingNote']]) if (values[arg] !== undefined) fields[key] = values[arg];
  return fields;
}

async function main() {
  const { values, positionals } = parseArgs({ options, allowPositionals: true, strict: true });
  const [command, arg, ...extra] = positionals;
  if (values.help || !command) { console.log(help); return; }
  const fieldArgs = ['title', 'creator', 'reason', 'tags', 'collection', 'status', 'cover', 'rating', 'rated-by', 'rating-note'];
  const allowed = {
    init: [], add: ['url', 'by', ...fieldArgs], import: ['dry-run'], update: fieldArgs, archive: [],
    list: ['json'], validate: [], export: ['format', 'out', 'force']
  };
  if (!Object.hasOwn(allowed, command)) throw new Error(`未知命令：${command}，使用 --help 查看帮助`);
  const takesArg = ['import', 'update', 'archive'].includes(command);
  if (extra.length || (takesArg ? !arg : arg !== undefined)) throw new Error(`${command} ${takesArg ? '需要且只接受一个文件或 ID 参数' : '不接受位置参数'}`);
  for (const key of Object.keys(values)) if (!['list', 'file', 'help', ...allowed[command]].includes(key)) throw new Error(`${command} 不接受 --${key}`);
  if (values.list !== undefined && !Object.hasOwn(COLLECTION_FILES, values.list)) throw new Error('--list 只能是待看或推荐');
  let incoming;
  if (command === 'import') incoming = importItems(readJson(await readFile(resolve(arg), 'utf8')));
  const inferred = incoming && [...new Set(incoming.map(v => v.collection))];
  if (!values.file && inferred?.length > 1) throw new Error('输入包含两个清单，请分别导出后导入，或使用 --file 操作独立混合文档');
  const chosen = values.list || (command === 'add' ? values.collection || (values.by === 'agent' ? '推荐' : '待看') : inferred?.[0]) || '待看';
  if (!Object.hasOwn(COLLECTION_FILES, chosen)) throw new Error('请选择待看或推荐清单');
  const file = resolve(values.file || defaultFiles[chosen]);
  const namedCollection = Object.entries(COLLECTION_FILES).find(([,name]) => name === basename(file))?.[0];
  if (values.list && namedCollection && values.list !== namedCollection) throw new Error('--list 与目标文件不一致');
  selectedCollection = namedCollection || values.list || (!values.file ? chosen : undefined);
  if (command === 'init') {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, serialize(emptyDocument()), { encoding: 'utf8', flag: 'wx' });
    console.log(`已新建：${file}`); return;
  }
  if (command === 'validate') {
    const doc = await readDocument(file);
    console.log(`校验通过：${doc.items.length} 条视频。${file}`); return;
  }
  if (command === 'list') {
    const doc = await readDocument(file);
    if (values.json) process.stdout.write(serialize(doc));
    else if (!doc.items.length) console.log('清单为空。使用 add 或 import 添加视频。');
    else for (const v of doc.items) console.log(`${v.id}\t${v.rating ?? '未评分'}${v.rating === null ? '' : `/5 (${v.ratedBy})`}\t${v.status}\t${v.title.replace(/\s/g, ' ')}`);
    return;
  }
  if (command === 'export') {
    const format = values.format || 'json';
    if (!['json', 'markdown'].includes(format)) throw new Error('--format 仅支持 json 或 markdown');
    const doc = await readDocument(file);
    const output = format === 'json' ? serialize(doc) : toMarkdown(doc);
    if (values.out) {
      const target = resolve(values.out);
      if ([file, `${file}.bak`, `${file}.lock`].includes(target)) throw new Error('导出目标不能是正式清单或其备份/锁文件');
      await writeFile(target, output, { encoding: 'utf8', flag: values.force ? 'w' : 'wx' });
      console.log(`已导出：${target}`);
    } else process.stdout.write(output);
    return;
  }
  let stats;
  if (command === 'add' || command === 'import') {
    const items = command === 'add'
      ? [makeItem({ ...getFields(values), ...(selectedCollection && values.collection === undefined ? { collection: selectedCollection } : {}) })]
      : incoming;
    if (selectedCollection) readCollectionDocument({ ...emptyDocument(), items }, selectedCollection);
    if (values['dry-run']) stats = mergeItems(await readDocument(file, true), items).stats;
    else await mutate(file, before => {
      const result = mergeItems(before, items); stats = result.stats; return result.doc;
    });
    console.log(`${values['dry-run'] ? '预览（未写入）' : '已保存'}：新增 ${stats.added}，补充 ${stats.enriched}，保留 ${stats.unchanged}。已有标题、推荐理由和评分不会被覆盖。`);
  } else {
    const patch = command === 'archive' ? { status: 'archived' } : getFields(values);
    if (!Object.keys(patch).length) throw new Error('update 至少需要一个修改字段');
    await mutate(file, before => updateItem(before, arg, patch));
    console.log(`已更新：${arg}`);
  }
}

main().catch(error => {
  console.error(`错误：${error.code === 'EEXIST' ? '目标文件已存在，不会覆盖。' : error.message}`);
  process.exitCode = 1;
});
