import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const env=process.env;
const json=(res,status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(value));};
async function request(url,options={}) {
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(85000),redirect:'error'});
 if(!r.ok) throw fail(r.status===429?429:r.status===401?401:502,'Service returned '+r.status+'. Check configuration or free quota.');
 return r;
}
export default async function handler(req,res){
 try{
 const base=env.SUPABASE_URL?.replace(/\/$/,''); const key=env.SUPABASE_ANON_KEY;
 const action=new URL(req.url,'http://localhost').searchParams.get('action');
 if(action==='config') return json(res,200,{configured:!!(base&&key&&env.OWNER_EMAIL),image:!!(env.CF_ACCOUNT_ID&&env.CF_AI_TOKEN),video:!!env.VIDEO_ENDPOINT});
 if(!base||!key||!env.OWNER_EMAIL) throw fail(503,'Studio is not configured. Follow the setup guide.');
 let body={};
 if(req.method==='POST'){
 if(req.body && typeof req.body==='object') body=req.body;
 else {let raw='';if(typeof req.body==='string')raw=req.body;else for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw fail(413,'Request too large');}try{body=JSON.parse(raw||'{}')}catch{throw fail(400,'Invalid JSON')}}
 }
 const authHeaders={apikey:key,'Content-Type':'application/json'};
 if(action==='login'&&req.method==='POST'){
 if(String(body.email).toLowerCase()!==env.OWNER_EMAIL.toLowerCase())throw fail(403,'Private studio: owner only.');
 const r=await request(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:authHeaders,body:JSON.stringify({email:body.email,password:body.password})});
 const s=await r.json();return json(res,200,{access_token:s.access_token,refresh_token:s.refresh_token});
 }
 if(action==='refresh'&&req.method==='POST'){
 const r=await request(base+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:authHeaders,body:JSON.stringify({refresh_token:body.refresh_token})});
 const s=await r.json();if(s.user?.email?.toLowerCase()!==env.OWNER_EMAIL.toLowerCase())throw fail(403,'Owner only');return json(res,200,{access_token:s.access_token,refresh_token:s.refresh_token});
 }
 const token=req.headers.authorization;
 if(!token?.startsWith('Bearer '))throw fail(401,'Please sign in.');
 const h={...authHeaders,Authorization:token};
 const user=await (await request(base+'/auth/v1/user',{headers:h})).json();
 if(user.email?.toLowerCase()!==env.OWNER_EMAIL.toLowerCase())throw fail(403,'Owner only');
 const table=base+'/rest/v1/projects';
 const storage=base+'/storage/v1';
 const own='user_id=eq.'+user.id;
 const getProjects=async()=> (await (await request(table+'?'+own+'&order=created_at.desc',{headers:h})).json());
 const signed=async(p,download=false)=>{const d=await(await request(storage+'/object/sign/studio/'+p.path,{method:'POST',headers:h,body:JSON.stringify({expiresIn:300})})).json();return storage+d.signedURL+(download?'&download='+encodeURIComponent(p.id+'.'+({'image/jpeg':'jpg','image/png':'png','video/mp4':'mp4','video/webm':'webm'}[p.mime])):'');};
 if(action==='list'&&req.method==='GET')return json(res,200,await getProjects());
 if(['preview','download','delete'].includes(action)&&req.method==='POST'){
 if(!/^[0-9a-f-]{36}$/i.test(body.id||''))throw fail(400,'Invalid project');
 const p=(await(await request(table+'?'+own+'&id=eq.'+body.id,{headers:h})).json())[0];
 if(!p)throw fail(404,'Project not found');
 if(action!=='delete')return json(res,200,{url:await signed(p,action==='download')});
 await request(storage+'/object/studio',{method:'DELETE',headers:h,body:JSON.stringify({prefixes:[p.path]})});
 await request(table+'?'+own+'&id=eq.'+p.id,{method:'DELETE',headers:h});
 return json(res,200,{deleted:true});
 }
 if(action==='generate'&&req.method==='POST'){
 const kind=body.kind, prompt=String(body.prompt||'').trim();
 if(!['image','cartoon','video'].includes(kind)||!prompt||prompt.length>1500)throw fail(400,'Choose a mode and enter 1–1500 characters.');
 let data,mime;
 if(kind==='video'){
 if(!env.VIDEO_ENDPOINT)throw fail(503,'Video engine is not connected. See setup guide.');
 const r=await request(env.VIDEO_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(env.VIDEO_TOKEN||'')},body:JSON.stringify({prompt})});
 mime=r.headers.get('content-type')?.split(';')[0];if(!['video/mp4','video/webm'].includes(mime))throw fail(502,'Video engine did not return a video.');
 data=Buffer.from(await r.arrayBuffer());
 }else{
 if(!env.CF_ACCOUNT_ID||!env.CF_AI_TOKEN)throw fail(503,'Image engine is not connected.');
 const r=await request('https://api.cloudflare.com/client/v4/accounts/'+env.CF_ACCOUNT_ID+'/ai/run/@cf/black-forest-labs/flux-1-schnell',{method:'POST',headers:{Authorization:'Bearer '+env.CF_AI_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({prompt:kind==='cartoon'?'Original colorful animated cartoon illustration, expressive characters, clean shapes, '+prompt:prompt,steps:4})});
 const j=await r.json();if(!j.result?.image)throw fail(502,'Image engine returned no image.');
 data=Buffer.from(j.result.image,'base64');mime='image/jpeg';
 }
 if(!data.length||data.length>25000000)throw fail(413,'Generated file exceeds the 25 MB studio limit.');
 const id=randomUUID(),ext=mime==='image/jpeg'?'jpg':mime==='video/mp4'?'mp4':'webm',path=user.id+'/'+id+'.'+ext;
 await request(storage+'/object/studio/'+path,{method:'POST',headers:{...h,'Content-Type':mime},body:data});
 const p={id,user_id:user.id,title:String(body.title||prompt.slice(0,60)).slice(0,100),prompt,kind,path,mime,bytes:data.length};
 try{await request(table,{method:'POST',headers:h,body:JSON.stringify(p)});}catch(e){await request(storage+'/object/studio',{method:'DELETE',headers:h,body:JSON.stringify({prefixes:[path]})}).catch(()=>{});throw e;}
 return json(res,201,p);
 }
 throw fail(404,'Unknown action');
 }catch(e){return json(res,e.status||500,{error:e.status?e.message:'Request failed or timed out. Check service availability.'});}
}
