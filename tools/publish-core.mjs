import { readFile, writeFile, mkdir, lstat, unlink, open, rename, rm } from 'node:fs/promises';
import { join, resolve, relative, dirname, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildSite, SOURCE_FILES, OUTPUT_FILES } from './build-site.mjs';
import { readJson, readCollectionDocument, COLLECTION_FILES, serialize, importItems, emptyDocument, mergeItems } from '../extension/shared/core.mjs';
const exec = promisify(execFile);
const hash = value => createHash('sha256').update(value).digest('hex');
const errorText = error => String(error.stderr || error.message || error).replace(/(https?:\/\/)[^\s/@]+@/g,'$1[redacted]@').replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/g,'[redacted]').slice(-1800);
const sourcePath = path => /^(site|extension|tools|publisher|test|schema|examples)\//.test(path) || ['package.json','.gitignore','README.md','AGENT_GUIDE.md','TAGS.md','Publish Windows.cmd','Publish macOS.command'].includes(path);
const managed = [...Object.values(COLLECTION_FILES).map(name=>`data/${name}`),...OUTPUT_FILES.map(name=>`docs/${name}`),'docs/data/videos.json'];
export function canonicalFilename(name) {
  return String(name).trim().replace(/(?:\s*[（(]\d+[）)]|[-_]\d+)(?=\.json$)/i,'').toLowerCase();
}
export function githubRepository(remote) {
  const match = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(remote);
  if (!match) return null;
  return { owner:match[1],name:match[2],url:`https://github.com/${match[1]}/${match[2]}`,pagesUrl:match[2].toLowerCase()===`${match[1].toLowerCase()}.github.io`?`https://${match[1].toLowerCase()}.github.io/`:`https://${match[1].toLowerCase()}.github.io/${match[2]}/` };
}
export function collectionDiff(before, after) {
  const old = new Map(before.items.map(v=>[v.id,v])), current = new Map(after.items.map(v=>[v.id,v]));
  const added=after.items.filter(v=>!old.has(v.id)),removed=before.items.filter(v=>!current.has(v.id));
  const changed=after.items.filter(v=>old.has(v.id)&&JSON.stringify(v)!==JSON.stringify(old.get(v.id)));
  return { before:before.items.length,after:after.items.length,added:added.length,removed:removed.length,changed:changed.length,addedTitles:added.map(v=>v.title),removedTitles:removed.map(v=>v.title) };
}
export class Publisher {
  constructor({root,allowLocalRemote=false,fetchImpl=fetch,onEvent=()=>{}}) {
    this.root=resolve(root);this.runtime=join(this.root,'.publisher');this.allowLocalRemote=allowLocalRemote;this.fetchImpl=fetchImpl;this.onEvent=onEvent;this.plans=new Map();this.busy=false;
  }
  async git(args, options={}) {
    try { return (await exec('git',args,{cwd:this.root,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'},...options})).stdout.trimEnd(); }
    catch(error) {throw new Error(`Git 操作失败：${errorText(error)}`);}
  }
  async optionalGit(args) {try{return await this.git(args);}catch{return null;}}
  async file(path) {
    const full=resolve(this.root,path),rel=relative(this.root,full);
    if(rel.startsWith(`..${sep}`)||rel==='..'||!rel)throw new Error('文件路径越界');
    let check=this.root;
    for(const segment of rel.split(sep)) {check=join(check,segment);try{if((await lstat(check)).isSymbolicLink())throw new Error(`不支持符号链接：${path}`);}catch(e){if(e.code==='ENOENT')break;throw e;}}
    return full;
  }
  async bytes(path) {try{return await readFile(await this.file(path));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
  async workspace() {
    const staged=await this.git(['diff','--cached','--name-only']);if(staged)throw new Error('暂存区已有修改，请先提交或取消暂存，再使用发布工具。');
    const raw=await this.git(['status','--porcelain=v1','-z','--untracked-files=all']);
    const paths=raw.split('\0').filter(Boolean).map(line=>line.slice(3).replaceAll('\\','/'));
    const conflicts=await this.git(['diff','--name-only','--diff-filter=U']);if(conflicts)throw new Error('仓库存在未解决的合并冲突。');
    return paths;
  }
  async repository() {
    const top=await this.git(['rev-parse','--show-toplevel']);if(resolve(top).toLowerCase()!==this.root.toLowerCase())throw new Error('请在 video-collector 仓库根目录运行发布工具。');
    const branch=await this.git(['branch','--show-current']);if(!branch)throw new Error('当前不在普通分支上，请切换到发布分支。');
    const remote=(await this.optionalGit(['config','--get',`branch.${branch}.remote`]))||'origin';
    if(!/^[A-Za-z0-9_.-]+$/.test(remote)||remote.startsWith('-'))throw new Error('不支持此 Git remote 名称。');
    const merge=(await this.optionalGit(['config','--get',`branch.${branch}.merge`]))||`refs/heads/${branch}`;
    if(!merge.startsWith('refs/heads/'))throw new Error('发布目标必须是普通分支。');
    const fetchUrl=await this.git(['remote','get-url',remote]);
    const pushUrls=(await this.git(['remote','get-url','--push','--all',remote])).split('\n');
    const github=githubRepository(fetchUrl);
    if(pushUrls.length!==1||pushUrls[0]!==fetchUrl)throw new Error('读取与推送地址需一致，且只配置一个推送地址。');
    if(!github&&!this.allowLocalRemote)throw new Error('当前版本支持 github.com 上的仓库，请检查 remote 地址。');
    const head=await this.git(['rev-parse','HEAD']);
    const repo={branch,remote,merge,head,remoteHash:hash(fetchUrl),github,pagesUrl:github?.pagesUrl||'https://example.invalid/'};
    const cname=(await this.bytes('docs/CNAME'))?.toString('utf8').trim();
    if(cname&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(cname)&&!cname.endsWith('.local'))repo.pagesUrl=`https://${cname}/`;
    return repo;
  }
  async context() {
    try {
      const repo=await this.repository();const dirty=await this.workspace();
      const files=dirty.filter(p=>sourcePath(p));const pending=await this.readState();
      return {ok:true,root:this.root,branch:repo.branch,remote:repo.remote,repository:repo.github?.url||'本地测试仓库',pagesUrl:repo.pagesUrl,sourceChanges:files,ignoredChanges:dirty.filter(p=>!sourcePath(p)&&!managed.includes(p)&&!p.startsWith('.publisher/')),pending};
    }catch(error){return {ok:false,error:error.message,root:this.root};}
  }
  async readState() {try{return JSON.parse(await readFile(join(this.runtime,'state.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
  async saveState(state) {await mkdir(this.runtime,{recursive:true});const temp=join(this.runtime,'state.tmp');await writeFile(temp,JSON.stringify(state,null,2));await rename(temp,join(this.runtime,'state.json'));}
  async fingerprint() {
    const repo=await this.repository(),dirty=await this.workspace();
    const paths=[...new Set([...SOURCE_FILES,'tools/build-site.mjs','tools/publish-core.mjs','package.json',...managed,...dirty.filter(sourcePath)])].sort();
    const files={};for(const path of paths)files[path]=hash((await this.bytes(path))||Buffer.from('<missing>'));
    return hash(JSON.stringify({repo,dirty,files}));
  }
  async prepare({uploads=[],includeSite=false,mode='replace'}={}) {
    if(this.busy)throw new Error('正在发布，请稍后重试。');
    if(!Array.isArray(uploads)||uploads.length>2||!['replace','merge'].includes(mode)||typeof includeSite!=='boolean')throw new Error('发布参数无效。');
    const pending=await this.readState();if(pending?.phase==='pending-push'||pending?.phase==='committing')throw new Error('上次发布尚未推送，请先使用“重试推送”。');
    const repo=await this.repository(),dirty=await this.workspace();
    const sourceChanges=dirty.filter(sourcePath);
    if(sourceChanges.length&&!includeSite)throw new Error(`有 ${sourceChanges.length} 个项目文件尚未提交。请勾选“同时发布项目改动”，或先处理这些改动。`);
    const unknownDocs=dirty.filter(p=>p.startsWith('docs/')&&!managed.includes(p));if(unknownDocs.length)throw new Error(`docs/ 有未管理的改动，请先处理：${unknownDocs.join('、')}`);
    const beforeFingerprint=await this.fingerprint();
    const documents={},stats=[];const oldDocs={};
    for(const [collection,name] of Object.entries(COLLECTION_FILES)) {
      documents[name]=readCollectionDocument(readJson((await this.bytes(`data/${name}`))?.toString('utf8')||''),collection);
      const committed=await this.optionalGit(['show',`HEAD:data/${name}`]);oldDocs[name]=committed?readCollectionDocument(readJson(committed),collection):emptyDocument();
    }
    const seen=new Set();
    for(const upload of uploads) {
      if(!upload||typeof upload.name!=='string'||typeof upload.text!=='string'||Buffer.byteLength(upload.text)>8*1024*1024)throw new Error('每份清单应为不超过 8 MB 的 JSON 文件。');
      const name=canonicalFilename(upload.name),collection=Object.keys(COLLECTION_FILES).find(key=>COLLECTION_FILES[key]===name);
      if(!collection)throw new Error(`文件名应为 watchlist.json 或 recommendations.json：${upload.name}`);
      if(seen.has(name))throw new Error(`重复选择了 ${name}`);seen.add(name);
      const value=readJson(upload.text);
      if(mode==='replace')documents[name]=readCollectionDocument(value,collection);
      else {const items=importItems(value);readCollectionDocument({...emptyDocument(),items},collection);documents[name]=mergeItems(documents[name],items).doc;}
    }
    for(const [collection,name] of Object.entries(COLLECTION_FILES))stats.push({collection,name,selected:seen.has(name),...collectionDiff(oldDocs[name],documents[name])});
    const id=randomUUID(),folder=join(this.runtime,'plans',id);await mkdir(join(folder,'data'),{recursive:true});
    for(const [name,doc] of Object.entries(documents))await writeFile(join(folder,'data',name),serialize(doc));
    const built=join(folder,'docs');await buildSite({root:this.root,dataDir:join(folder,'data'),outputDir:built});
    const files={};
    for(const name of Object.values(COLLECTION_FILES))files[`data/${name}`]=await readFile(join(folder,'data',name));
    for(const name of OUTPUT_FILES.filter(name=>name!=='release.json'))files[`docs/${name}`]=await readFile(join(built,name));
    if(await this.bytes('docs/data/videos.json'))files['docs/data/videos.json']=null;
    const changed=[];
    for(const [path,content] of Object.entries(files)) {
      const committed=await this.optionalGit(['show',`HEAD:${path}`]);
      // Git may normalize line endings; compare text semantics at file boundaries.
      if((committed===null?null:committed.replaceAll('\r\n','\n').trimEnd())!==(content===null?null:content.toString('utf8').replaceAll('\r\n','\n').trimEnd()))changed.push(path);
    }
    const commitFiles=[...new Set([...changed,...(includeSite?sourceChanges:[])])].sort();
    if(commitFiles.length>250)throw new Error('本次文件过多，请先分批提交项目改动。');
    if(await this.fingerprint()!==beforeFingerprint)throw new Error('准备期间工作区发生变化，请重新预览。');
    const ahead=Number(await this.optionalGit(['rev-list','--count',`${repo.remote}/${repo.merge.slice('refs/heads/'.length)}..HEAD`]))||0;
    const plan={id,repo,folder,files,commitFiles,fingerprint:beforeFingerprint,stats,includeSite,createdAt:Date.now()};this.plans.set(id,plan);
    while(this.plans.size>8){const oldest=this.plans.keys().next().value,old=this.plans.get(oldest);this.plans.delete(oldest);const expected=resolve(this.runtime,'plans',oldest);if(old.folder===expected&&/^[a-f0-9-]+$/.test(oldest))await rm(expected,{recursive:true,force:true});}
    return {id,stats,files:commitFiles,sourceChanges:includeSite?sourceChanges:[],pagesUrl:repo.pagesUrl,branch:repo.branch,repository:repo.github?.url||'本地测试仓库',ahead,noChanges:!commitFiles.length&&!ahead,previewUrl:`/preview/${id}/`};
  }
  async lock(action) {
    await mkdir(this.runtime,{recursive:true});const file=join(this.runtime,'publish.lock');let handle;
    try{handle=await open(file,'wx');await handle.writeFile(String(process.pid));}catch(error){if(error.code==='EEXIST')throw new Error('另一个发布任务正在运行；若程序已异常退出，请确认没有任务后移除 .publisher/publish.lock。');throw error;}
    this.busy=true;try{return await action();}finally{this.busy=false;await handle.close();await unlink(file);}
  }
  event(message){this.onEvent(message);}
  async checkRemote(repo) {
    this.event('检查远端分支');
    await this.git(['fetch','--no-tags',repo.remote,repo.merge]);
    const fetched=await this.git(['rev-parse','FETCH_HEAD']);
    if(await this.optionalGit(['merge-base','--is-ancestor',fetched,repo.head])===null)throw new Error('远端分支有本地尚未包含的更新，请先在终端同步并解决冲突，再重新发布。');
    const ahead=await this.git(['rev-list','--count',`${fetched}..${repo.head}`]);
    if(Number(ahead)>0)this.event(`将同时推送本地已有的 ${ahead} 个提交`);
  }
  async publish(id) {
    return this.lock(async()=>{
      const plan=this.plans.get(id);if(!plan||Date.now()-plan.createdAt>30*60*1000)throw new Error('预览已过期，请重新预览。');
      if(await this.fingerprint()!==plan.fingerprint)throw new Error('工作区已变化，请重新预览后再发布。');
      await this.checkRemote(plan.repo);
      if(await this.fingerprint()!==plan.fingerprint)throw new Error('工作区已变化，请重新预览后再发布。');
      if(!plan.commitFiles.length) {
        const remoteHead=await this.git(['rev-parse','FETCH_HEAD']);
        if(remoteHead===plan.repo.head)return {phase:'unchanged',message:'没有需要发布的变化',pagesUrl:plan.repo.pagesUrl};
        const state={phase:'pending-push',...plan.repo,commit:plan.repo.head,releaseId:null,files:[],createdAt:new Date().toISOString()};await this.saveState(state);return this.push(state);
      }
      this.event('构建校验已完成，备份并替换清单');
      const release={id:plan.id,createdAt:new Date().toISOString()};
      plan.files['docs/release.json']=Buffer.from(JSON.stringify(release)+'\n');
      plan.commitFiles.push('docs/release.json');
      const backup=join(this.runtime,'backups',plan.id);await mkdir(backup,{recursive:true});
      const originals={};for(const path of Object.keys(plan.files)) {const bytes=await this.bytes(path);originals[path]=bytes?bytes.toString('base64'):null;}
      await writeFile(join(backup,'files.json'),JSON.stringify(originals));
      let committed=false;const applied=[];
      const state={phase:'committing',...plan.repo,commit:null,releaseId:plan.id,files:plan.commitFiles,backup:relative(this.root,backup).replaceAll('\\','/'),createdAt:release.createdAt};
      await this.saveState(state);
      try {
        for(const [path,bytes] of Object.entries(plan.files)) {const file=await this.file(path);await mkdir(dirname(file),{recursive:true});if(bytes===null)await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});else await writeFile(file,bytes);applied.push(path);}
        this.event(`提交 ${plan.commitFiles.length} 个文件`);
        await this.git(['add','--',...plan.commitFiles]);
        const staged=(await this.git(['diff','--cached','--name-only','-z'])).split('\0').filter(Boolean);
        if(staged.some(path=>!plan.commitFiles.includes(path)))throw new Error('暂存区被其他操作修改，已停止发布。');
        if(await this.git(['rev-parse','HEAD'])!==plan.repo.head)throw new Error('当前提交已改变，停止发布，请重新预览。');
        await this.git(['commit','-m','Update VIDEO LIBRARY','-m',`Publication-Id: ${plan.id}`]);
        committed=true;state.commit=await this.git(['rev-parse','HEAD']);state.phase='pending-push';await this.saveState(state);
      }catch(error) {
        if(!committed) {
          this.event('提交未完成，恢复本次写入');
          for(const path of applied) {
            const current=await this.bytes(path),written=plan.files[path];
            if((current===null)!==(written===null)||(current&&written&&!current.equals(written)))continue;
            const file=await this.file(path),old=originals[path];if(old===null)await unlink(file).catch(()=>{});else await writeFile(file,Buffer.from(old,'base64'));
          }
          await this.git(['restore','--staged','--',...plan.commitFiles]).catch(()=>{});
          await this.saveState({...state,phase:'failed',error:error.message});
        }
        throw error;
      }
      this.plans.delete(id);return this.push(state);
    });
  }
  async push(state) {
    this.event('推送到 GitHub');
    try {await this.git(['push',state.remote,`${state.commit}:${state.merge}`]);}
    catch(error){await this.saveState({...state,phase:'pending-push',error:error.message});throw new Error(`本地提交已保存，推送未完成。可点击“重试推送”。${error.message}`);}
    const result={...state,phase:'pushed',pushedAt:new Date().toISOString(),error:null};await this.saveState(result);this.event('推送完成，等待 GitHub Pages 部署');return result;
  }
  async retry() {
    return this.lock(async()=>{
      const state=await this.readState();if(!state||!['pending-push','committing'].includes(state.phase))throw new Error('没有待重试的推送。');
      const repo=await this.repository();
      if(state.phase==='committing') {
        const message=await this.git(['log','-1','--format=%B']);
        if(!message.includes(`Publication-Id: ${state.releaseId}`))throw new Error('上次操作在提交前中断，请检查工作区及 .publisher/backups/，处理后再发布。');
        state.commit=repo.head;state.phase='pending-push';await this.saveState(state);
      }
      if(repo.head!==state.commit||repo.branch!==state.branch||repo.remoteHash!==state.remoteHash||repo.merge!==state.merge)throw new Error('仓库分支或提交已改变，请在终端检查待推送提交。');
      await this.checkRemote({...repo,head:state.commit});return this.push(state);
    });
  }
  async deployment() {
    const state=await this.readState();if(this.busy||!state||!['pushed','live'].includes(state.phase))return state;
    if(!state.releaseId)return {...state,message:'已推送；请在 GitHub 检查部署结果。'};
    try {
      const response=await this.fetchImpl(`${state.pagesUrl}release.json?check=${state.releaseId}`,{signal:AbortSignal.timeout(8000),redirect:'error',headers:{'Cache-Control':'no-cache'}});
      if(response.ok) {
        const length=Number(response.headers.get('content-length')||0);if(length>4096)throw new Error('response too large');
        const reader=response.body.getReader();let text='',size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096)throw new Error('response too large');text+=Buffer.from(value).toString('utf8');}}finally{await reader.cancel();}
        if(JSON.parse(text).id===state.releaseId){if(this.busy||(await this.readState())?.releaseId!==state.releaseId)return this.readState();const live={...state,phase:'live'};await this.saveState(live);return live;}
      }
    }catch{/* A push is not proof of deployment; keep the explicit pending state. */}
    return {...state,message:'已推送，尚未确认新版本上线；可查看 GitHub Actions。'};
  }
}
