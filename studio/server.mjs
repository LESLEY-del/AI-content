import http from 'node:http';
import {readFile} from 'node:fs/promises';
import handler from './api/studio.js';
const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css'};
http.createServer(async(req,res)=>{
 if(req.url.startsWith('/api/studio?'))return handler(req,res);
 const f=files[new URL(req.url,'http://localhost').pathname];if(!f){res.writeHead(404);return res.end('Not found');}
 res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html');
 res.end(await readFile(new URL('./public/'+f,import.meta.url)));
}).listen(process.env.PORT||3000,()=>console.log('Studio: http://localhost:3000'));
