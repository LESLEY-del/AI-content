import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
const fail=(status,message)=>Object.assign(new Error(message),{status});

const glyphs={
 A:[14,17,17,31,17,17,17],C:[14,17,16,16,16,17,14],
 E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],
 G:[14,17,16,23,17,17,14],H:[17,17,17,31,17,17,17],
 I:[31,4,4,4,4,4,31],L:[16,16,16,16,16,16,31],
 N:[17,25,21,19,17,17,17],O:[14,17,17,17,17,17,14],
 P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],
 S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],
 U:[17,17,17,17,17,17,14],Y:[17,17,10,4,4,4,4],
 '(':[2,4,8,8,8,4,2],')':[8,4,2,2,2,4,8],
 B:[30,17,17,30,17,17,30],D:[30,17,17,17,17,17,30],
 J:[7,2,2,2,18,18,12],K:[17,18,20,24,20,18,17],
 M:[17,27,21,21,17,17,17],Q:[14,17,17,17,21,18,13],
 V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,21,10],
 X:[17,17,10,4,10,17,17],Z:[31,1,2,4,8,16,31],
 '0':[14,17,19,21,25,17,14],'1':[4,12,4,4,4,4,14],
 '2':[14,17,1,2,4,8,31],'3':[30,1,1,14,1,1,30],
 '4':[2,6,10,18,31,2,2],'5':[31,16,16,30,1,1,30],
 '6':[14,16,16,30,17,17,14],'7':[31,1,2,4,8,8,8],
 '8':[14,17,17,14,17,17,14],'9':[14,17,17,15,1,1,14],
 '.':[0,0,0,0,0,12,12],',':[0,0,0,0,0,4,8],
 '!':[4,4,4,4,4,0,4],'?':[14,17,1,2,4,0,4],
 "'":[4,4,8,0,0,0,0],':':[0,4,4,0,4,4,0],
 '-':[0,0,0,31,0,0,0],' ':[0,0,0,0,0,0,0]
};

export function outputSize(ratio){
 const sizes={
  '16:9':[768,432],
  '16:9-hd':[1280,720],
  '9:16':[432,768],
  '1:1':[512,512],
  original:[704,512]
 };

 return Object.hasOwn(sizes,ratio)
  ?sizes[ratio]
  :sizes.original;
}

function watermark(satire,subtitle,w,h){
 const pixels=Buffer.alloc(w*h*3);

 for(let i=0;i<pixels.length;i+=3){
  pixels[i+1]=255;
 }

 function rect(x,y,width,height,rgb){
  for(let yy=y;yy<y+height;yy++){
   for(let xx=x;xx<x+width;xx++){

    if(xx<0||yy<0||xx>=w||yy>=h)continue;

    const i=(yy*w+xx)*3;

    pixels[i]=rgb[0];
    pixels[i+1]=rgb[1];
    pixels[i+2]=rgb[2];
   }
  }
 }

 function label(text,x,y,scale,color){
  rect(
   x-5,
   y-5,
   text.length*6*scale+10,
   7*scale+10,
   [12,12,12]
  );

  for(let i=0;i<text.length;i++){
   const glyph=glyphs[text[i]]||glyphs[' '];

   for(let row=0;row<7;row++){
    for(let col=0;col<5;col++){
     if(glyph[row]&(1<<(4-col))){
      rect(
       x+i*6*scale+col*scale,
       y+row*scale,
       scale,
       scale,
       color
      );
     }
    }
   }
  }
 }

 const brand='YOUNG TEE (TRISH)';
 const brandScale=w<500?2:w>=1000?4:3;

 label(
  brand,
  w-brand.length*6*brandScale-14,
  14,
  brandScale,
  [255,215,0]
 );

 if(satire){
  label(
   'FICTIONAL POLITICAL SATIRE',
   14,
   h-28,
   2,
   [255,255,255]
  );
 }

 if(subtitle){
  const clean=subtitle
   .toUpperCase()
   .replace(/[‘’]/g,"'")
   .replace(/[^A-Z0-9 .,!?'():-]/g,' ');

  const scale=w>=1000?3:2;
  const charWidth=6*scale;
  const maxChars=Math.floor((w-32)/charWidth);

  const lines=[];
  let line='';

  for(const word of clean.match(
   new RegExp('\\S{1,'+maxChars+'}','g')
  )||[]){
   if(line&&line.length+word.length+1>maxChars){
    lines.push(line);
    line='';
   }

   line+=(line?' ':'')+word;
  }

  if(line)lines.push(line);

  const lineHeight=12*scale;
  const start=h-48-lines.length*lineHeight;

  lines.forEach((l,i)=>{
   label(
    l,
    Math.round((w-l.length*charWidth)/2),
    start+i*lineHeight,
    scale,
    [255,255,255]
   );
  });
 }

 return Buffer.concat([
  Buffer.from('P6\n'+w+' '+h+'\n255\n'),
  pixels
 ]);
}

// V7 sound effects

function soundEffect(kind){
 const rate=44100;
 const n=rate*2;
 const b=Buffer.alloc(44+n*2);

 b.write('RIFF',0);
 b.writeUInt32LE(b.length-8,4);
 b.write('WAVEfmt ',8);
 b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);
 b.writeUInt16LE(1,22);
 b.writeUInt32LE(rate,24);
 b.writeUInt32LE(rate*2,28);
 b.writeUInt16LE(2,32);
 b.writeUInt16LE(16,34);
 b.write('data',36);
 b.writeUInt32LE(n*2,40);

 for(let i=0;i<n;i++){
  const t=i/rate;
  let v=0;

  if(kind==='bang'){
   const noise=
    (Math.random()*2-1)*Math.exp(-t*43);

   v=
    0.54*noise+
    0.36*Math.sin(2*Math.PI*155*t)*Math.exp(-t*12)+
    0.30*Math.sin(2*Math.PI*430*t)*Math.exp(-t*22)+
    0.14*Math.sin(2*Math.PI*870*t)*Math.exp(-t*38);
  }

  if(kind==='pen'){
   v=(
    Math.sin(2*Math.PI*1600*t)*0.4+
    Math.sin(2*Math.PI*2900*t)*0.25
   )*Math.exp(-t*33);
  }

  if(kind==='laugh'){
   const a=t%0.29;

   v=(
    Math.sin(
     2*Math.PI*(180+40*Math.sin(t*9))*t
    )+
    0.4*Math.sin(2*Math.PI*520*t)
   )*
   Math.sin(Math.PI*Math.min(1,a/0.24))*
   Math.exp(-t*1.5)*0.35;
  }

  b.writeInt16LE(
   Math.round(
    Math.max(-1,Math.min(1,v))*32767
   ),
   44+i*2
  );
 }

 return b;
}

async function ffmpegBin(){
 return process.env.FFMPEG_PATH||
  (await import('ffmpeg-static')).default;
}

async function hasAudio(input,startAt=0){
 const bin=await ffmpegBin();

 try{
  await run(bin,[
   '-hide_banner',
   '-loglevel','error',
   '-ss',String(startAt),
   '-i',input,
   '-map','0:a:0',
   '-t','0.1',
   '-f','null','-'
  ],{
   timeout:10000,
   maxBuffer:1024*1024
  });

  return true;
 }catch{
  return false;
 }
}

async function ffmpeg(args){
 const bin=await ffmpegBin();

 if(!bin){
  throw fail(503,'Movie renderer not installed.');
 }

 try{
  await run(bin,[
   '-hide_banner',
   '-loglevel','error',
   '-y',
   '-threads','2',
   '-filter_threads','1',
   '-filter_complex_threads','1',
   ...args
  ],{
   timeout:75000,
   maxBuffer:1024*1024
  });

 }catch(e){
  console.error(
   'Movie render failed',
   e.stderr||e.message
  );

  throw fail(
   502,
   'Movie rendering failed or timed out. Try fewer scenes.'
  );
 }
}

// V7 speech duration measurement

export async function audioDuration(data){
 const dir=await mkdtemp(
  join(tmpdir(),'trish-audio-')
 );

 try{
  const file=join(dir,'voice.mp3');

  await writeFile(file,data);

  const bin=await ffmpegBin();

  const {stdout}=await run(bin,[
   '-hide_banner',
   '-loglevel','error',
   '-i',file,
   '-map','0:a:0',
   '-progress','pipe:1',
   '-nostats',
   '-f','null','-'
  ],{
   timeout:15000,
   maxBuffer:1024*1024
  });

  const times=[
   ...stdout.matchAll(/out_time_us=(\d+)/g)
  ].map(m=>Number(m[1])/1000000);

  const duration=Math.max(0,...times);

  if(!duration||!Number.isFinite(duration)){
   throw Error('Invalid audio duration');
  }

  return duration;

 }catch{
  throw fail(
   502,
   'Could not measure the voice audio. Try again before generating video.'
  );
 }finally{
  await rm(dir,{
   recursive:true,
   force:true
  });
 }
}

export function estimatedCues(text,duration){
 const words=text.trim()
  .split(/\s+/)
  .filter(Boolean);

 return words.map((word,i)=>({
  text:word,
  start:i*duration/words.length,
  end:(i+1)*duration/words.length
 }));
}

// V7 audio-only preview

export async function previewAudio({
 audio,
 seconds,
 effect,
 effectAt,
 voiceDelay=0
}){
 const dir=await mkdtemp(
  join(tmpdir(),'trish-audio-preview-')
 );

 try{
  const args=[];
  const out=join(dir,'preview.mp3');

  if(audio){
   const file=join(dir,'voice.mp3');

   await writeFile(file,audio);

   args.push('-i',file);
  }else{
   args.push(
    '-f','lavfi',
    '-i',
    'anullsrc=channel_layout=stereo:sample_rate=44100'
   );
  }

  let graph=
   '[0:a]aresample=44100,aformat=channel_layouts=stereo'+
   (
    audio
    ?',volume=0.85,adelay='+voiceDelay+':all=1'
    :''
   )+
   ',apad[a]';

  let output='[a]';

  if(['bang','pen','laugh'].includes(effect)){
   const file=join(dir,'effect.wav');

   await writeFile(file,soundEffect(effect));

   args.push('-i',file);

   const delay=Math.max(
    0,
    Math.min(seconds*1000-100,effectAt)
   );

   graph+=
    ';[1:a]aresample=44100,'+
    'aformat=channel_layouts=stereo,'+
    'volume='+(effect==='bang'?1.5:0.9)+
    ',adelay='+Math.round(delay)+':all=1[fx];'+
    '[a][fx]amix=inputs=2:duration=first:normalize=0,'+
    'alimiter=limit=0.95:level=false[final]';

   output='[final]';
  }

  await ffmpeg([
   ...args,
   '-filter_complex',graph,
   '-map',output,
   '-t',String(seconds),
   '-c:a','libmp3lame',
   '-b:a','96k',
   out
  ]);

  return await readFile(out);

 }finally{
  await rm(dir,{
   recursive:true,
   force:true
  });
 }
}

// Extract frame from an existing project

export async function referenceFrame(data,mime,at=3){
 const dir=await mkdtemp(
  join(tmpdir(),'trish-ref-')
 );

 try{
  const input=join(
   dir,
   mime.startsWith('image/')
    ?'source.img'
    :'source.mp4'
  );

  const output=join(dir,'frame.jpg');

  await writeFile(input,data);

  await ffmpeg([
   ...(
    mime.startsWith('video/')
     ?['-ss',String(at)]
     :[]
   ),
   '-i',input,
   '-frames:v','1',
   '-vf',
   'scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2',
   '-q:v','3',
   output
  ]);

  const image=await readFile(output).catch(()=>{
   throw fail(
    400,
    'No frame at that time. Choose an earlier timestamp.'
   );
  });

  if(image.length>1000000){
   throw fail(413,'Extracted reference is too large.');
  }

  return image;

 }finally{
  await rm(dir,{
   recursive:true,
   force:true
  });
 }
}

// V7 movie renderer

export async function renderMovie(
 scenes,
 {
  music=false,
  satire=false,
  aspectRatio="original",
  transition="cut"
 }={}
){
 const [w,h]=outputSize(aspectRatio);

 const dir=await mkdtemp(
  join(tmpdir(),'trish-')
 );

 try{
  const files=[];

  for(let i=0;i<scenes.length;i++){
   const s=scenes[i];

   const input=join(
    dir,
    'source'+i+
    (s.mime.startsWith('image/')?'.jpg':'.mp4')
   );

   const audio=join(dir,'voice'+i+'.mp3');
   const out=join(dir,'scene'+i+'.mp4');
   const mark=join(dir,'watermark'+i+'.ppm');

   const cues=Array.isArray(s.cues)
    ?s.cues.slice(0,36)
    :[];

   await writeFile(
    mark,
    watermark(
     satire,
     cues.length?'':s.subtitle,
     w,h
    )
   );

   await writeFile(input,s.data);

   if(s.audio){
    await writeFile(audio,s.audio);
   }

   const sourceAudio=
    !s.audio&&
    s.mime.startsWith('video/')&&
    await hasAudio(input,s.startAt||0);

   const duration=s.seconds;

   const voiceDelay=s.audio
    ?Math.max(0,Math.round(Number(s.voiceDelay)||0))
    :0;

   const args=s.mime.startsWith('image/')
    ?[
     '-loop','1',
     '-framerate','24',
     '-i',input
    ]
    :[
     ...(s.startAt?['-ss',String(s.startAt)]:[]),
     ...(s.motion==='loop'?['-stream_loop','-1']:[]),
     '-i',input
    ];

   if(s.audio){
    args.push('-i',audio);
   }else{
    args.push(
     '-f','lavfi',
     '-i',
     'anullsrc=channel_layout=stereo:sample_rate=44100'
    );
   }

   if(music){
    args.push(
     '-f','lavfi',
     '-i',
     'sine=frequency=220:sample_rate=44100'
    );
   }

   let base=
    'scale='+w+':'+h+
    ':force_original_aspect_ratio=decrease'+
    ':force_divisible_by=2'+
    ',pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2'+
    ',setsar=1,fps=24'+
    (
     s.mime.startsWith('video/')&&s.motion!=='loop'
      ?',tpad=stop_mode=clone:stop_duration='+duration
      :''
    );

   if(transition==='fade'&&scenes.length>1){
    base+=
     ',fade=t=in:st=0:d=0.25'+
     ',fade=t=out:st='+
     Math.max(0,duration-0.25)+
     ':d=0.25';
   }

   let effectIndex;

   if(['bang','pen','laugh'].includes(s.effect)){
    const effectFile=join(dir,'effect'+i+'.wav');

    await writeFile(
     effectFile,
     soundEffect(s.effect)
    );

    effectIndex=music?3:2;

    args.push('-i',effectFile);
   }

   const index=
    (music?3:2)+
    (effectIndex===undefined?0:1);

   // Word-by-word subtitle overlays

   if(cues.length){
    const entries=[];
    let cursor=0;

    const append=(file,seconds)=>{
     if(seconds>=0.04){
      entries.push({file,seconds});
     }
    };

    for(const [j,cue] of cues.entries()){
     const from=Math.max(
      cursor,
      Math.min(
       duration,
       Number(cue.start)+voiceDelay/1000
      )
     );

     const to=Math.max(
      from,
      Math.min(
       duration,
       Number(cue.end)+voiceDelay/1000
      )
     );

     if(
      !Number.isFinite(from)||
      !Number.isFinite(to)||
      to-from<0.04||
      !cue.text
     ){
      continue;
     }

     append(mark,from-cursor);

     const file=join(
      dir,
      'caption-'+i+'-'+j+'.ppm'
     );

     await writeFile(
      file,
      watermark(
       satire,
       String(cue.text).slice(0,80),
       w,h
      )
     );

     append(file,to-from);
     cursor=to;
    }

    append(mark,duration-cursor);

    if(entries.length){
     const manifest=join(
      dir,
      'overlays-'+i+'.txt'
     );

     const names=entries.map(
      e=>"file '"+e.file+"'\nduration "+
      e.seconds.toFixed(6)
     );

     names.push("file '"+mark+"'");

     await writeFile(
      manifest,
      'ffconcat version 1.0\n'+
      names.join('\n')+'\n'
     );

     args.push(
      '-f','concat',
      '-safe','0',
      '-i',manifest
     );

    }else{
     args.push('-i',mark);
    }

   }else{
    args.push('-i',mark);
   }

   const videoGraph=
    '[0:v]'+base+'[base];'+
    '['+index+':v]fps=24,'+
    'format=rgba,colorkey=0x00ff00:0.15:0.0[logo];'+
    '[base][logo]overlay=0:0[v]';

   let graph=
    videoGraph+
    ';['+(sourceAudio?'0':'1')+':a]'+
    'aresample=44100,aformat=channel_layouts=stereo'+
    (
     s.audio
      ?',volume=0.85,adelay='+voiceDelay+':all=1'
      :''
    )+
    ',apad[a]'+
    (
     music
      ?';[2:a]volume=0.025,afade=t=in:d=0.4[m];'+
       '[a][m]amix=inputs=2:duration=first:normalize=0[mix]'
      :''
    );

   let outputAudio=music?'[mix]':'[a]';

   if(effectIndex!==undefined){
    const delay=Math.max(
     0,
     Math.min(
      duration*1000-100,
      Number(s.effectAt??(s.effect==='bang'?80:1800))
     )
    );

    graph+=
     ';['+effectIndex+':a]aresample=44100,'+
     'aformat=channel_layouts=stereo,'+
     'volume='+(s.effect==='bang'?1.5:0.9)+
     ',adelay='+Math.round(delay)+':all=1[fx];'+
     outputAudio+
     '[fx]amix=inputs=2:duration=first:normalize=0,'+
     'alimiter=limit=0.95:level=false[final]';

    outputAudio='[final]';
   }

   await ffmpeg([
    ...args,
    '-filter_complex',graph,
    '-map','[v]',
    '-map',outputAudio,
    '-t',String(duration),
    '-c:v','libx264',
    '-preset','ultrafast',
    '-crf','26',
    '-pix_fmt','yuv420p',
    '-c:a','aac',
    '-b:a','96k',
    '-movflags','+faststart',
    out
   ]);

   files.push(out);
  }

  const manifest=join(dir,'list.txt');

  await writeFile(
   manifest,
   files.map(f=>"file '"+f+"'").join('\n')
  );

  const out=join(dir,'movie.mp4');

  await ffmpeg([
   '-f','concat',
   '-safe','0',
   '-i',manifest,
   '-c','copy',
   '-movflags','+faststart',
   out
  ]);

  const result=await readFile(out);

  if(result.length>25000000){
   throw fail(
    413,
    'Movie exceeds 25 MB. Use shorter scenes.'
   );
  }

  return result;

 }finally{
  await rm(dir,{
   recursive:true,
   force:true
  });
 }
}
