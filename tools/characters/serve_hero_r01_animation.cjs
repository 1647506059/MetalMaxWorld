'use strict';
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const folder=path.resolve(__dirname,'../../art/characters/hero_r01/animation_v02');
const mime={'.html':'text/html; charset=utf-8','.png':'image/png','.gif':'image/gif','.json':'application/json; charset=utf-8','.zip':'application/zip','.md':'text/plain; charset=utf-8'};
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  let url;try{url=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch{res.writeHead(400);res.end();return;}
  if(url==='/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ready:true,asset:'hero.r01.animation.v02',frames:24,clips:8}));return;}
  if(url==='/')url='/preview.html';
  const file=path.resolve(folder,'.'+url);
  if(!file.startsWith(folder+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end('Not found');return;}
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
server.on('error',e=>{console.error(e.message);process.exitCode=1;});
server.listen(Number(process.env.HERO_PREVIEW_PORT||4197),'127.0.0.1',()=>console.log(`Hero frame review: http://127.0.0.1:${server.address().port}`));
