(() => {
  const form=document.getElementById('generate');
  if(!form)return;
  if(document.getElementById('cinemaV5'))return;

  const section=document.createElement('section');
  section.id='cinemaV5';
  section.style.cssText='display:grid;gap:12px;margin-top:20px;padding-top:14px;border-top:1px solid #39334d';

  section.innerHTML=`
    <h3>V8 · Composition &amp; Export</h3>
    <label>Output format<select data-ratio>
      <option value="16:9">16:9 — Landscape (768 × 432)</option>
      <option value="16:9-hd">16:9 — HD export (1280 × 720, upscaled)</option>
      <option value="9:16">9:16 — Vertical (432 × 768)</option>
      <option value="1:1">1:1 — Square (512 × 512)</option>
      <option value="original">Original (704 × 512)</option>
    </select></label>

    <small>Output dimensions are exact. Footage is scaled to fit, with padding if necessary; this does not add AI detail.</small>

    <div data-compose-controls style="display:grid;gap:10px">
      <label class="check"><input type="checkbox" data-compose> Compose uploaded character portraits into a reference frame</label>
      <small>This creates a photo-panel storyboard, not a realistic shared scene. Portraits keep their original backgrounds. A complete scene image uploaded below takes priority. Select Full scene in Character Manager.</small>
      <label>Optional background image<input type="file" data-backdrop accept="image/jpeg,image/png,image/webp"></label>
      <button type="button" data-preview-button>Preview composition (no AI quota)</button>
      <img data-composition hidden alt="Combined character reference frame" style="width:100%;max-height:400px;object-fit:contain;border-radius:12px">
    </div>

    <small>Experimental lip synchronization is a separate step for a saved single-speaker close-up. AI clips and Movie Maker can include synthetic voice-over audio. For continuity, use a saved scene frame below instead of a portrait panel. HD export upscales the generated footage; it does not create new AI detail.</small>

    <div data-sequence hidden style="display:grid;gap:10px;border-top:1px solid #39334d;padding-top:12px">
      <h3>V8 · Multi-scene generator</h3>
      <small>Use the main form below for the common setting and initial reference. Enter 2–4 lines here in the format voice | effect | action | dialogue. Each line is a separate cloud video request. The next clip uses the previous scene ending frame before the logo outro; identity and motion may still drift. Keep the tab open.</small>

      <label>Script and actions<textarea data-sequence-text rows="6" maxlength="1800" placeholder="orion | bang | The man on the right looks puzzled | What do you mean?&#10;angus | none | The man on the left smiles | Let me explain."></textarea></label>

      <small>Voices: angus, orion, asteria, luna. Effects: none, bang, pen, laugh. Dialogue may be empty. Uses the main form's 5- or 8-second clip setting and caption mode. Use a photorealistic complete scene reference, not a portrait collage. The assembled movie has a single logo outro.</small>

      <label class="check"><input type="checkbox" data-sequence-assemble checked> Assemble the completed clips into one movie</label>
      <button type="button" data-sequence-run>Generate sequence (2–4 separate clips)</button>
      <button type="button" data-sequence-stop hidden>Stop after current clip</button>
      <p data-sequence-status role="status" aria-live="polite"></p>
    </div>

    <fieldset class="scene" data-lipsync>
      <legend>V8 · Experimental AI lip synchronization</legend>

      <p>Use a short saved MP4 with clean speech and exactly one clearly visible speaking face. Use wide meeting shots separately. This sends the selected clip and audio to a public Hugging Face Space and may use 180 seconds of free GPU quota. Keep the original clip.</p>

      <label>Saved close-up
        <select data-lip-project>
          <option value="">Choose a saved MP4</option>
        </select>
      </label>

      <label>Original scene duration (exclude 3-second outro)
        <select data-lip-seconds>
          <option>5</option>
          <option>8</option>
        </select>
      </label>

      <label class="check"><input type="checkbox" data-lip-consent> I allow the public Space to process this video and audio.</label>
      <label class="check"><input type="checkbox" data-lip-single> This clip contains one visible speaking face and clean dialogue.</label>
      <button type="button" data-lip-run>Try AI lip synchronization</button>
      <small role="status" data-lip-status>Optional service; results and availability are not guaranteed.</small>
    </fieldset>

    <p data-cinema-status role="status" aria-live="polite"></p>
  `;

  form.before(section);

  const q=s=>section.querySelector(s);
  const status=s=>q('[data-cinema-status]').textContent=s;

  const dims={
    '16:9':[768,432],
    '16:9-hd':[768,432],
    '9:16':[432,768],
    '1:1':[512,512],
    original:[704,512]
  };

  async function bitmap(file){
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15000000)
      throw Error('Choose a JPEG, PNG or WebP below 15 MB.');

    return createImageBitmap(file);
  }

  function cover(ctx,img,x,y,w,h){
    const s=Math.max(w/img.width,h/img.height);
    const sw=w/s,sh=h/s;
    ctx.drawImage(img,(img.width-sw)/2,(img.height-sh)/2,sw,sh,x,y,w,h);
  }

  async function compose(){
    const rows=[...document.querySelectorAll('#directorPanel fieldset')]
      .filter(row=>row.querySelector('[data-photo]'));

    const people=rows.map(row=>{
      const file=row.querySelector('[data-photo],input[type="file"]')?.files[0];

      const position=row.querySelector('[data-position]')||
        [...row.querySelectorAll('select')].find(el=>
          [...el.options].some(o=>o.textContent.trim().toLowerCase()==='left')
        );

      return {
        file,
        position:String(position?.value||'center').toLowerCase()
      };
    }).filter(p=>p.file).slice(0,4);

    if(people.length<2)
      throw Error('Upload at least two character portraits.');

    const order={left:0,center:1,right:2,background:3};

    people.sort((a,b)=>order[a.position]-order[b.position]);

    const [w,h]=dims[q('[data-ratio]').value]||dims.original;

    const canvas=document.createElement('canvas');
    canvas.width=w;
    canvas.height=h;

    const c=canvas.getContext('2d');

    c.fillStyle='#222332';
    c.fillRect(0,0,w,h);

    const back=q('[data-backdrop]').files[0];

    if(back){
      const i=await bitmap(back);

      try{
        cover(c,i,0,0,w,h);
        c.fillStyle='rgba(0,0,0,.25)';
        c.fillRect(0,0,w,h);
      }finally{
        i.close();
      }
    }

    const columns=w<h&&people.length===2
      ?1:w<h?Math.min(2,people.length):Math.min(4,people.length);

    const rowsCount=Math.ceil(people.length/columns);

    const margin=12,gap=8;
    const cw=(w-2*margin-(columns-1)*gap)/columns;
    const ch=(h-2*margin-(rowsCount-1)*gap)/rowsCount;

    for(let n=0;n<people.length;n++){
      const i=await bitmap(people[n].file);

      const x=margin+(n%columns)*(cw+gap);
      const y=margin+Math.floor(n/columns)*(ch+gap);

      try{
        c.fillStyle='#ddd';
        c.fillRect(x-2,y-2,cw+4,ch+4);
        c.fillStyle='#171923';
        c.fillRect(x,y,cw,ch);

        const fit=Math.min(cw/i.width,ch/i.height);

        c.drawImage(
          i,x+(cw-i.width*fit)/2,y+(ch-i.height*fit)/2,
          i.width*fit,i.height*fit
        );
      }finally{
        i.close();
      }
    }

    return canvas.toDataURL('image/jpeg',0.86);
  }

  q('[data-preview-button]').onclick=async()=>{
    if(busy)return;

    try{
      const url=await compose();
      q('[data-composition]').src=url;
      q('[data-composition]').hidden=false;
      status('Reference preview ready. No AI credits used.');
    }catch(e){
      status(e.message);
    }
  };

  if(typeof api!=='function'){
    status('Cinema controls loaded, but generation API is not compatible.');
    return;
  }

  const previous=api;

  api=async function(action,body,retry=true){
    if((action==='generate'&&body?.kind==='video')||action==='movie'){
      const next={
        ...body,
        aspectRatio:body.aspectRatio||q('[data-ratio]').value
      };

      if(action==='generate'&&!next.reference&&q('[data-compose]').checked){
        const subject=document.querySelector('[data-subject]')||
          [...document.querySelectorAll('select')].find(el=>
            [...el.options].some(o=>/full scene/i.test(o.textContent))
          );

        if(subject&&!/full scene/i.test(subject.selectedOptions[0]?.textContent||''))
          throw Error('Select Full scene in Character Manager before composing multiple portraits.');

        if(!config.reference)
          throw Error('Composition requires the Hugging Face reference integration.');

        next.reference=await compose();
      }

      if(body.aspectRatio&&next.reference===body.reference)
        return previous.call(this,action,body,retry);

      return previous.call(this,action,next,retry);
    }

    return previous.call(this,action,body,retry);
  };

  let sequenceRunning=false,stopSequence=false;

  const seqStatus=message=>q('[data-sequence-status]').textContent=message;

  q('[data-sequence-stop]').onclick=()=>{
    stopSequence=true;
    seqStatus('Stopping after the in-flight request. Completed clips remain saved.');
  };

  q('[data-sequence-run]').onclick=async()=>{
    if(busy||!session||kind!=='video')return;

    if(!config.reference){
      seqStatus('Hugging Face reference video engine is not configured.');
      return;
    }

    const f=document.getElementById('generate');
    const values=Object.fromEntries(new FormData(f));

    const seconds=Number(values.seconds||5);
    const ratio=q('[data-ratio]').value;
    const common=String(values.prompt||'').trim();

    let scenes;

    try{
      if(!common)
        throw Error('Enter the common scene description in the main form below.');

      scenes=q('[data-sequence-text]').value
        .split(/\r?\n/).filter(l=>l.trim()).map((line,i)=>{
          const parts=line.split('|').map(x=>x.trim());

          if(parts.length!==4)
            throw Error('Line '+(i+1)+': use voice | effect | action | dialogue.');

          const [speaker,effect,action,dialogue]=parts;

          if(!['angus','orion','asteria','luna'].includes(speaker)||
            !['none','bang','pen','laugh'].includes(effect)||!action)
            throw Error('Line '+(i+1)+': invalid voice, effect or empty action.');

          if(dialogue.length>seconds*12||
            dialogue.split(/\s+/).filter(Boolean).length>seconds*2)
            throw Error('Line '+(i+1)+': shorten dialogue or choose 8 seconds.');

          if(common.length+action.length>850)
            throw Error('Shorten the common description or action to leave room for Director settings.');

          return {
            speaker,
            effect:effect==='none'?'':effect,
            action,
            dialogue
          };
        });

      if(scenes.length<2||scenes.length>4)
        throw Error('Enter 2–4 scene lines.');

      if(scenes.some(s=>s.dialogue)&&!config.movie)
        throw Error('Cloudflare voice engine is not configured.');

      if(!document.getElementById('referenceFile').files[0]&&
        !document.getElementById('savedReference').value)
        throw Error('Choose a complete scene image or a saved clip as your starting reference below.');

    }catch(e){
      seqStatus(e.message);
      return;
    }

    if(!confirm('Generate '+scenes.length+' separate AI clips ('+
      (seconds*scenes.length)+' seconds)? Each request uses cloud quota. Stop if a quota error appears.'))return;

    const assemble=q('[data-sequence-assemble]').checked;
    const subtitles=f.elements.subtitles.checked;
    const satire=f.elements.satire.checked;
    const title=String(values.title||'V8 sequence').slice(0,75);

    const saved=[];

    sequenceRunning=true;
    stopSequence=false;
    busy=true;
    mode();

    try{
      const file=document.getElementById('referenceFile').files[0];

      let reference=file
        ?await encodeReference(file)
        :(await api('reference_frame',{
          id:document.getElementById('savedReference').value,
          at:Number(document.getElementById('referenceTime').value)
        })).reference;

      for(const [i,scene] of scenes.entries()){
        if(stopSequence||!session)break;

        seqStatus('Generating clip '+(i+1)+' of '+scenes.length+
          ' … '+saved.length+' already saved.');

        const project=await api('generate',{
          kind:'video',
          title:title+' - Scene '+(i+1),
          prompt:common+' '+scene.action,
          reference,
          seconds,
          aspectRatio:ratio,
          speaker:scene.speaker,
          dialogue:scene.dialogue,
          effect:scene.effect,
          captionMode:values.captionMode,
          subtitles,
          satire
        });

        saved.push({
          id:project.id,
          seconds,
          dialogue:'',
          speaker:scene.speaker,
          motion:'freeze',
          startAt:0
        });

        if(stopSequence||!session)break;

        await list();

        if(i<scenes.length-1){
          reference=(await api('reference_frame',{
            id:project.id,
            at:seconds-0.15
          })).reference;
        }
      }

      if(!stopSequence&&session&&saved.length===scenes.length&&assemble){
        seqStatus('All clips saved. Assembling their existing voices and captions into one movie …');

        await api('movie',{
          title,
          scenes:saved,
          aspectRatio:ratio,
          subtitles:false,
          satire,
          music:false,
          transition:'cut'
        });

        await list();

        seqStatus('Finished: '+saved.length+' clips and one assembled movie saved.');
      }else{
        seqStatus('Finished: '+saved.length+' of '+scenes.length+
          ' clips saved. You can assemble them in Movie Maker.');
      }

    }catch(e){
      seqStatus('Stopped after '+saved.length+' saved clip(s): '+
        e.message+' — completed clips were kept.');

    }finally{
      sequenceRunning=false;
      busy=false;
      mode();

      if(session)await list().catch(()=>{});
    }
  };

  function updateLipChoices(){
    const select=q('[data-lip-project]');
    const old=select.value;

    select.replaceChildren(new Option('Choose a saved MP4',''));

    for(const p of savedProjects){
      if(p.kind==='video'&&p.mime==='video/mp4')
        select.add(new Option(p.title,p.id));
    }

    if([...select.options].some(o=>o.value===old))
      select.value=old;
  }

  const priorList=list;

  list=async function(...args){
    const result=await priorList.apply(this,args);
    updateLipChoices();
    return result;
  };

  q('[data-lip-run]').onclick=async()=>{
    if(busy||!session)return;

    const id=q('[data-lip-project]').value;
    const consent=q('[data-lip-consent]').checked;
    const singleSpeaker=q('[data-lip-single]').checked;

    const msg=q('[data-lip-status]');

    if(!config.lipSyncConfigured){
      msg.textContent='HF_TOKEN is missing or V8 server is not deployed.';
      return;
    }

    if(!id||!consent||!singleSpeaker){
      msg.textContent='Choose a clip and confirm both checkboxes.';
      return;
    }

    if(!confirm('Send this clip and sound to public LatentSync? This consumes GPU quota.'))return;

    busy=true;
    mode();

    msg.textContent='Requesting AI lip synchronization. Keep this page open.';

    try{
      await api('lip_sync',{
        id,
        consent,
        singleSpeaker,
        seconds:Number(q('[data-lip-seconds]').value),
        aspectRatio:q('[data-ratio]').value
      });

      await list();

      msg.textContent='Provider returned a new MP4. Preview the lip movement to verify it; the original was kept.';

    }catch(e){
      msg.textContent=e.message;

    }finally{
      busy=false;
      mode();
    }
  };

  function syncCinema(){
    const current=typeof kind!=='undefined'
      ?kind:document.querySelector('#modes .selected')?.dataset.kind;

    section.hidden=!['video','movie'].includes(current);
    q('[data-compose-controls]').hidden=current!=='video';
    q('[data-sequence]').hidden=current!=='video';
    q('[data-lipsync]').hidden=current!=='video';

    for(const el of section.querySelectorAll('input,select,button,textarea'))
      el.disabled=typeof busy!=='undefined'&&busy;

    q('[data-sequence-stop]').hidden=!sequenceRunning;
    q('[data-sequence-stop]').disabled=!sequenceRunning;
  }

  if(typeof mode==='function'){
    const oldMode=mode;

    mode=function(...args){
      const result=oldMode.apply(this,args);
      syncCinema();
      return result;
    };
  }

  document.getElementById('modes')?.addEventListener('click',syncCinema);

  document.getElementById('logout')?.addEventListener('click',()=>{
    stopSequence=true;
    q('[data-sequence-text]').value='';
    seqStatus('');
    updateLipChoices();
    q('[data-lip-consent]').checked=false;
    q('[data-lip-single]').checked=false;
    q('[data-lip-status]').textContent='Optional service; results and availability are not guaranteed.';
    q('[data-backdrop]').value='';
    q('[data-compose]').checked=false;
    q('[data-composition]').removeAttribute('src');
    q('[data-composition]').hidden=true;
    status('');
  });

  syncCinema();
})();
