import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/studio.js';
Object.assign(process.env,{SUPABASE_URL:'https://test.supabase.co',SUPABASE_ANON_KEY:'fake',OWNER_EMAIL:'owner@example.com',CF_ACCOUNT_ID:'fake',CF_AI_TOKEN:'fake'});
const user={id:'abcd',email:'owner@example.com'};
let project,stored=false;
const original=global.fetch;
global.fetch=async(url,opt={})=>{
 const u=String(url), method=opt.method||'GET';
 if(u.includes('/auth/v1/user'))return Response.json(user);
 if(u.includes('/auth/v1/token'))return Response.json({access_token:'token',refresh_token:'refresh',user});
 if(u==='https://video.example.test/generate')return new Response('video fixture',{headers:{'Content-Type':'video/mp4'}});
 if(u.includes('api.cloudflare.com'))return Response.json({result:{image:Buffer.from('test fixture').toString('base64')}});
 if(u.includes('/object/sign/'))return Response.json({signedURL:'/object/sign/studio/file?token=fixture'});
 if(u.includes('/object/studio')){stored=method!=='DELETE';return Response.json({});}
 if(u.includes('/rest/v1/projects')){if(method==='POST'){project=JSON.parse(opt.body);return Response.json({});}if(method==='DELETE'){project=null;return Response.json({});}return Response.json(project?[project]:[]);}
 throw Error('Unexpected URL '+u);
};
async function call(action,body,auth=true){let result;const req={url:'/api/studio?action='+action,method:body===undefined?'GET':'POST',body,headers:auth?{authorization:'Bearer token'}:{}};const res={setHeader(){},end(v){result=JSON.parse(v)}};await handler(req,res);return [res.statusCode,result];}
test('private studio full API flow with mocked services',async()=>{
 assert.equal((await call('config'))[1].configured,true);
 assert.equal((await call('list',undefined,false))[0],401);
 assert.equal((await call('login',{email:'stranger@example.com',password:'x'},false))[0],403);
 assert.equal((await call('login',{email:user.email,password:'x'},false))[0],200);
 assert.equal((await call('generate',{kind:'video',prompt:'test'}))[0],503);
 assert.equal((await call('generate',{kind:'image',prompt:''}))[0],400);
 const [status,p]=await call('generate',{kind:'cartoon',prompt:'a cat'});assert.equal(status,201);assert.equal(stored,true);
 assert.equal((await call('list'))[1].length,1);
 assert.match((await call('preview',{id:p.id}))[1].url,/token=fixture/);
 assert.match((await call('download',{id:p.id}))[1].url,/download=/);
 assert.equal((await call('delete',{id:p.id}))[0],200);assert.equal(stored,false);assert.equal((await call('list'))[1].length,0);
 process.env.VIDEO_ENDPOINT='https://video.example.test/generate';
 const [vs,v]=await call('generate',{kind:'video',prompt:'moving clouds'});assert.equal(vs,201);assert.equal(v.mime,'video/mp4');assert.equal((await call('delete',{id:v.id}))[0],200);
});
test.after(()=>{global.fetch=original});
