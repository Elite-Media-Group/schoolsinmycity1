'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const origin = 'https://schoolsinmycity.com';
const key = 'c902c6fec8354a9fa37efce2815c3c3a';
const keyLocation = origin + '/' + key + '.txt';
const checkpoint = '.netlify/emg-indexnow-v1.json';
const decode = s => s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const eligible = s => {try {const u=new URL(s);return u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false;}};
const within = (root,p) => {const f=path.resolve(root,p);if(!f.startsWith(path.resolve(root)+path.sep))throw Error('Unsafe sitemap path');return f;};
async function readSitemaps(root){
  const visited=new Set(), urls=new Set();
  async function visit(name){
    if(visited.has(name))return; visited.add(name);
    const xml=await fs.readFile(within(root,name),'utf8');
    const index=/<(?:\w+:)?sitemapindex\b/i.test(xml);
    if(!index&&!/<(?:\w+:)?urlset\b/i.test(xml))throw Error('Invalid sitemap '+name);
    for(const m of xml.matchAll(/<(?:\w+:)?loc\b[^>]*>([^<]+)<\/(?:\w+:)?loc>/gi)){
      const u=decode(m[1].trim()); if(!eligible(u))continue;
      if(index)await visit(decodeURIComponent(new URL(u).pathname).slice(1)); else urls.add(u);
    }
  }
  await visit('sitemap.xml'); if(!urls.size)throw Error('No canonical sitemap URLs');return [...urls];
}
async function snapshot(root){
  const urls=await readSitemaps(root), hashes={};let missing=0;
  for(let i=0;i<urls.length;i+=64)await Promise.all(urls.slice(i,i+64).map(async u=>{
    const route=decodeURIComponent(new URL(u).pathname).slice(1);
    const candidates=!route||route.endsWith('/')?[route+'index.html']:[route,route+'.html',route+'/index.html'];
    let html;
    for(const candidate of candidates){try{const p=within(root,candidate);if(!(await fs.stat(p)).isFile())continue;html=await fs.readFile(p,'utf8');break;}catch(e){if(!['ENOENT','ENOTDIR'].includes(e.code))throw e;}}
    if(html===undefined){missing++;return;}
    if(!/<html\b/i.test(html)){missing++;return;}
    if(/<meta\b[^>]*(?:name\s*=\s*["']?(?:robots|bingbot)["']?[^>]*content\s*=\s*["'][^"']*noindex|content\s*=\s*["'][^"']*noindex[^"']*["'][^>]*name\s*=\s*["']?(?:robots|bingbot))/i.test(html))return;
    hashes[u]=createHash('sha256').update(html).digest('hex');
  }));
  if(!Object.keys(hashes).length)throw Error('No indexable static pages resolved');
  if(missing)console.warn('IndexNow: '+missing+' sitemap routes not resolved as static HTML; excluded.');
  return hashes;
}
async function save(utils,state){await fs.mkdir(path.dirname(checkpoint),{recursive:true});await fs.writeFile(checkpoint,JSON.stringify(state));await utils.cache.save(checkpoint);}
async function submit(urlList){
  const response=await fetch('https://api.indexnow.org/indexnow',{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify({host:new URL(origin).hostname,key,keyLocation,urlList}),signal:AbortSignal.timeout(25000)});
  if(![200,202].includes(response.status))throw Error('IndexNow HTTP '+response.status);
  console.log('IndexNow: accepted '+urlList.length+' URLs, HTTP '+response.status);
}
exports.onPostBuild=async({constants})=>{
  if(process.env.CONTEXT!=='production')return;
  const file=path.join(constants.PUBLISH_DIR,key+'.txt');
  await fs.writeFile(file,key,'utf8');
};
exports.onSuccess=async({constants,utils})=>{
  if(process.env.CONTEXT!=='production')return;
  try{
    const verification=await fetch(keyLocation,{redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!verification.ok||(await verification.text()).trim()!==key)throw Error('Public verification file is not available');
    const current=await snapshot(constants.PUBLISH_DIR);
    const restored=await utils.cache.restore(checkpoint);
    if(!restored){
      // Establish a baseline; IndexNow is not a bulk sitemap submission service.
      await save(utils,current);
      console.log('IndexNow: baseline recorded for '+Object.keys(current).length+' URLs; later deploys submit changes only.');
      return;
    }
    const previous=JSON.parse(await fs.readFile(checkpoint,'utf8'));
    const changed=[...new Set([...Object.keys(current),...Object.keys(previous)])].filter(u=>eligible(u)&&current[u]!==previous[u]);
    const acknowledged={...previous};
    for(let i=0;i<changed.length;i+=10000){
      const batch=changed.slice(i,i+10000);await submit(batch);
      for(const u of batch){if(Object.hasOwn(current,u))acknowledged[u]=current[u];else delete acknowledged[u];}
      await save(utils,acknowledged);
    }
    if(!changed.length)console.log('IndexNow: no changed canonical pages.');
  }catch(e){console.warn('IndexNow: '+e.message+'; unacknowledged changes will be retried on the next successful production deployment.');}
};
