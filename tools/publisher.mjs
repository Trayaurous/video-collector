import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve, extname } from 'node:path';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Publisher } from './publish-core.mjs';
import { OUTPUT_FILES } from './build-site.mjs';
const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
export async function startPublisher({root=defaultRoot,port=4174,openBrowser=false,publisher=null}={}) {
  const token=randomBytes(32).toString('hex'),jobs=new Map();let activeJob=null;
  const engine=publisher||new Publisher({root});
  engine.onEvent=message=>{if(activeJob)activeJob.events.push(message);};
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
  let base;
  const server=http.createServer(async(req,res)=>{
    const send=(status,value)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    try {
      if(req.headers.host!==new URL(base).host||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==base))return send(403,{error:'只允许本机发布页面访问。'});
      const path=new URL(req.url,base).pathname;
      if(path==='/api/session'&&req.method==='GET')return send(200,{token});
      if(path.startsWith('/api/')) {
        const auth=Buffer.from(String(req.headers['x-publish-token']||'')),expected=Buffer.from(token);
        if(auth.length!==expected.length||!timingSafeEqual(auth,expected))return send(403,{error:'发布会话已过期，请刷新页面。'});
        let body={};
        if(req.method==='POST') {
          if(!String(req.headers['content-type']).startsWith('application/json'))return send(415,{error:'需要 JSON 请求。'});
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>18*1024*1024)return send(413,{error:'文件总大小超过限制。'});chunks.push(chunk);}
          try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(400,{error:'请求格式错误。'});}
        }
        if(path==='/api/context'&&req.method==='GET')return send(200,await engine.context());
        if(path==='/api/prepare'&&req.method==='POST') {if(activeJob?.running)throw new Error('正在发布，请稍后重试。');return send(200,await engine.prepare(body));}
        if(['/api/publish','/api/retry'].includes(path)&&req.method==='POST') {
          if(activeJob?.running)throw new Error('正在发布，请勿重复点击。');
          const job={id:randomUUID(),running:true,events:[],result:null,error:null};jobs.set(job.id,job);activeJob=job;
          if(jobs.size>20)jobs.delete(jobs.keys().next().value);
          job.status='running';
          const action=path==='/api/retry'?engine.retry():engine.publish(body.id);
          action.then(result=>{job.result=result;job.status='complete';},error=>{job.error=error.message;job.status='failed';}).finally(()=>{job.running=false;});
          return send(202,{id:job.id});
        }
        if(path.startsWith('/api/jobs/')&&req.method==='GET'){const job=jobs.get(path.slice('/api/jobs/'.length));return send(job?200:404,job||{error:'任务不存在，请检查发布状态。'});}
        if(path==='/api/deployment'&&req.method==='GET')return send(200,await engine.deployment());
        return send(404,{error:'接口不存在。'});
      }
      if(req.method!=='GET'&&req.method!=='HEAD')return send(405,{error:'不支持的请求方法。'});
      let file;
      const assets={'/':'publisher/index.html','/app.mjs':'publisher/app.mjs','/app.css':'publisher/app.css','/design.css':'extension/shared/design.css'};
      if(assets[path])file=join(root,assets[path]);
      else if(path.startsWith('/preview/')) {
        const match=/^\/preview\/([a-f0-9-]+)\/(.*)$/.exec(path),plan=match&&engine.plans.get(match[1]),name=match?.[2]||'index.html';
        if(plan&&OUTPUT_FILES.includes(name))file=join(plan.folder,'docs',name);
      }
      if(!file)return send(404,{error:'页面不存在。'});
      const content=await readFile(file),types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.json':'application/json'};
      const pageHeaders=path.startsWith('/preview/')?{...headers,'Content-Security-Policy':headers['Content-Security-Policy'].replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")}:headers;
      res.writeHead(200,{...pageHeaders,'Content-Type':`${types[extname(file)]||'text/plain'}; charset=utf-8`});res.end(req.method==='HEAD'?undefined:content);
    }catch(error){send(error.code==='ENOENT'?404:400,{error:error.message});}
  });
  await new Promise((yes,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',yes);});base=`http://127.0.0.1:${server.address().port}`;
  if(openBrowser) {
    let command,args;
    if(process.platform==='win32'){command='powershell.exe';args=['-NoProfile','-NonInteractive','-Command',`Start-Process -WindowStyle Hidden '${base}/'`];}
    else if(process.platform==='darwin'){command='open';args=[`${base}/`];}
    else{command='xdg-open';args=[`${base}/`];}
    const child=spawn(command,args,{windowsHide:true,stdio:'ignore'});child.on('error',()=>{});child.unref();
  }
  return {server,url:base,engine};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {
    const {url}=await startPublisher({openBrowser:!process.argv.includes('--no-open')});
    console.log(`VIDEO LIBRARY 发布工具：${url}/`);console.log('保持此终端打开，按 Ctrl+C 停止服务。');
  }catch(error){console.error(error.code==='EADDRINUSE'?'4174 端口已占用；如果发布工具已启动，请打开 http://127.0.0.1:4174/。':error.message);process.exitCode=1;}
}
