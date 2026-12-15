/* V14 Film Director: continuity, recording, preview and assembly. */
(() => {
  'use strict';

  const clean = x => String(x || '').trim();

  const angles = {
    wide: 'Wide view of the whole room and all delegates.',
    speaker: 'Medium close-up of the named speaker; face and mouth clearly visible. Natural speaking mouth and jaw movements with subtle head gestures throughout the dialogue.',
    reaction: 'Close-up of the named silent listener, mouth closed.',
    insert: 'Close-up of the named object or gesture.'
  };

  function promptFor(common, type, subject, action, avoid) {

    const p = [
      'Photorealistic fictional live-action cinema. One continuous locked camera shot.',
      common,
      angles[type],
      'Focus: '+subject+'.',
      action,
      'Match the supplied still exactly: same room, people, faces, wardrobe, seating, flags, furniture and lighting. Only small natural movements. Preserve the framing from first to last frame.',
      'A single uninterrupted image. Avoid posters, inserted photos, picture-in-picture, news graphics, text, logos, new people, scene changes, morphing and sudden zooms.',
      avoid && 'Also avoid: '+avoid+'.'
    ].filter(Boolean).join(' ');

    if(p.length>1500)
      throw Error(
        'Combined prompt exceeds 1500 characters. Shorten setting or action.'
      );

    return p;
  }

  function trimFor(original, start, end) {
    if(
      ![5,8].includes(original)||
      !Number.isFinite(start)||
      !Number.isFinite(end)||
      start<0||
      end>original||
      end-start<1||
      !Number.isInteger(start*2)||
      !Number.isInteger(end*2)
    )
      throw Error(
        'Choose a trim of at least 1 second, in 0.5-second steps, within the original 5 or 8 seconds.'
      );

    return {
      startAt:start,
      seconds:end-start
    };
  }

  if(typeof module!=='undefined'&&module.exports){
    module.exports={promptFor,trimFor};
    return;
  }

  const main=document.getElementById('generate');

  if(!main||document.getElementById('filmV14'))
    return;

  const panel=document.createElement('section');

  panel.className='scene';
  panel.id='filmV14';

  panel.innerHTML=`
    <h2>V14 · Film Director + Voice Recording</h2>

    <p>
      Reuse a master still to keep the same room.
      Override it for a different camera angle.
      AI consistency is not guaranteed.
    </p>

    <label>
      Movie title
      <input data-title maxlength="75"
        placeholder="No Deal, Then War!">
    </label>

    <label>
      Shared setting and continuity
      <textarea data-common rows="4"
        maxlength="420"></textarea>
    </label>

    <label>
      Additional things to avoid (optional)
      <input data-avoid maxlength="120"
        placeholder="Unwanted objects or visual changes">
    </label>

    <label>
      Movie format
      <select data-ratio>
        <option value="16:9">Landscape 16:9</option>
        <option value="9:16">Vertical 9:16</option>
        <option value="1:1">Square 1:1</option>
      </select>
    </label>

    <label class="check">
      <input type="checkbox" data-satire checked>
      AI-generated fictional satire label
    </label>

    <fieldset class="scene">

      <legend>Master scene reference</legend>

      <label>
        Upload a complete scene still
        <input type="file" data-master-file
          accept="image/jpeg,image/png,image/webp">
      </label>

      <label>
        Or reuse saved image
        <select data-master-id></select>
      </label>

      <button type="button" data-master-preview>
        Preview master reference
      </button>

      <img data-master-img hidden
        alt="Master reference"
        style="width:100%;border-radius:10px">

      <p data-master-status role="status"
        aria-live="polite"></p>

      <small>
        Uploaded images stay in this tab until refresh
        or sign-out. Reference images are sent to the
        public Hugging Face Space when generating.
        Use only images you can share.
      </small>

    </fieldset>

    <div data-rows
      style="display:grid;gap:14px"></div>

    <div style="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0">

      <button type="button" data-add>
        + Add shot
      </button>

      <button type="button" data-example>
        Fill example movie
      </button>

    </div>

    <p data-length></p>

    <button type="button" data-assemble>
      Assemble selected shots into movie
    </button>

    <p data-status role="status"
      aria-live="polite"></p>

    <small>
      Each generation consumes video quota.
      Recorded audio avoids synthetic voice quota.
      Mouth movements are approximate, not guaranteed
      lip synchronization. Preview and assembly do not
      request new AI footage. Trim may cut dialogue.
      Generic synthetic voices are not cloned voices.
    </small>
  `;

  main.before(panel);

  const q=s=>
    panel.querySelector('[data-'+s+']');

  const g=(row,s)=>
    row.querySelector('[data-'+s+']');

  const rows=q('rows');

  const all=()=>Array.from(rows.children);

  const tell=(el,msg)=>{
    el.textContent=msg;
  };

  let epoch=0;

  const recorders=new WeakMap();

  const micBusy=()=>
    all().some(r=>recorders.get(r)?.isRecording());

  const disposeRows=()=>
    all().forEach(r=>recorders.get(r)?.dispose());

  function fill(select,projects,label){

    const old=select.value;

    select.replaceChildren(new Option(label,''));

    for(const p of projects){
      select.add(new Option(p.title,p.id));
    }

    if(projects.some(p=>p.id===old)){
      select.value=old;
    }
  }

  function choices(){

    const stills=savedProjects.filter(p=>
      ['image/jpeg','image/png','image/webp']
        .includes(p.mime)
    );

    const clips=savedProjects.filter(p=>
      p.mime==='video/mp4'&&p.kind==='video'
    );

    fill(
      q('master-id'),
      stills,
      'Choose a saved still'
    );

    for(const r of all()){

      fill(
        g(r,'still'),
        stills,
        'Use master if none selected'
      );

      fill(
        g(r,'clip'),
        clips,
        'Choose a saved MP4'
      );
    }

    refresh();
  }

  function trim(r){
    return trimFor(
      Number(g(r,'seconds').value),
      Number(g(r,'start').value),
      Number(g(r,'end').value)
    );
  }

  function refresh(){

    let total=0;
    let ready=0;
    let valid=true;

    all().forEach((r,i)=>{

      r.querySelector('legend').textContent=
        'Shot '+(i+1);

      const speaking=
        g(r,'type').value==='speaker';

      const recorder=recorders.get(r);
      const custom=recorder?.useRecording();

      recorder?.refresh(busy);

      g(r,'dialogue').disabled=
        busy||(!speaking&&!custom);

      g(r,'voice').disabled=
        busy||!speaking||custom;

      g(r,'render').disabled=
        busy||micBusy();

      g(r,'remove').disabled=
        busy||micBusy();

      g(r,'up').disabled=
        busy||i===0;

      g(r,'down').disabled=
        busy||i===all().length-1;

      g(r,'preview').disabled=
        busy||!g(r,'clip').value;

      if(g(r,'clip').value)ready++;

      try{
        total+=trim(r).seconds;
      }catch{
        valid=false;
      }
    });

    q('add').disabled=
      busy||micBusy()||all().length>=8;

    q('example').disabled=
      busy||micBusy();

    q('assemble').disabled=
      busy||
      micBusy()||
      !valid||
      !ready||
      ready!==all().length||
      total>60;

    tell(
      q('length'),
      ready+' of '+all().length+
      ' clips selected · '+
      (
        valid
        ?total+3+' seconds including logo outro'
        :'Fix invalid trim values'
      )
    );
  }

  function hideMedia(el){

    if(el.tagName==='VIDEO')el.pause();

    el.removeAttribute('src');

    el.hidden=true;
  }

  async function master(){

    const file=q('master-file').files[0];
    const id=q('master-id').value;

    if(file)
      return encodeReference(file);

    if(id)
      return (
        await api('reference_frame',{id,at:0})
      ).reference;

    throw Error(
      'Upload or select a master still, or choose a shot-specific still.'
    );
  }

  async function cropped(reference,framing){

    if(framing==='full')return reference;

    const img=new Image();

    img.src=reference;

    await img.decode();

    const w=img.naturalWidth;
    const h=img.naturalHeight;

    const c=document.createElement('canvas');

    const cw=Math.max(1,Math.round(w*0.7));
    const ch=Math.max(1,Math.round(h*0.7));

    const x=framing==='left'
      ?0
      :framing==='right'
        ?w-cw
        :Math.round((w-cw)/2);

    c.width=cw;
    c.height=ch;

    c.getContext('2d').drawImage(
      img,
      x,
      Math.round((h-ch)/2),
      cw,
      ch,
      0,
      0,
      cw,
      ch
    );

    return c.toDataURL('image/jpeg',0.88);
  }

  async function reference(r){

    const f=g(r,'file').files[0];
    const id=g(r,'still').value;

    const ref=f
      ?await encodeReference(f)
      :id
        ?(
          await api('reference_frame',{id,at:0})
         ).reference
        :await master();

    return cropped(
      ref,
      g(r,'crop').value
    );
  }

  async function previewRef(r){

    const msg=g(r,'message');
    const run=epoch;

    tell(msg,'Preparing starting frame…');

    try{

      const ref=await reference(r);

      if(!session||run!==epoch||!r.isConnected)
        return;

      const img=g(r,'ref-image');

      img.src=ref;
      img.hidden=false;

      tell(
        msg,
        'Starting frame ready. Check face, room and framing.'
      );

    }catch(e){

      if(run===epoch)
        tell(msg,e.message);
    }
  }

  function addShot(initial={}){

    if(all().length>=8)return;

    const r=document.createElement('fieldset');

    r.className='scene';

    r.innerHTML=`
      <legend>Shot</legend>

      <label>
        Camera direction
        <select data-type>
          <option value="wide">
            Wide — all delegates
          </option>

          <option value="speaker">
            Speaking face — close-up
          </option>

          <option value="reaction">
            Silent listener — reaction
          </option>

          <option value="insert">
            Detail shot
          </option>
        </select>
      </label>

      <label>
        Character or focus
        <input data-subject maxlength="100">
      </label>

      <label>
        Action and facial expression
        <textarea data-action rows="3"
          maxlength="350"></textarea>
      </label>

      <label>
        Original AI clip length
        <select data-seconds>
          <option value="5">5 seconds</option>
          <option value="8">8 seconds</option>
        </select>
      </label>

      <label>
        Dialogue / optional caption for recording
        <textarea data-dialogue rows="2"
          maxlength="96"></textarea>
      </label>

      <div data-recorder></div>

      <label>
        Synthetic voice
        <select data-voice>
          <option>angus</option>
          <option>orion</option>
          <option>asteria</option>
          <option>luna</option>
        </select>
      </label>

      <label>
        Sound effect
        <select data-effect>
          <option value="">None</option>
          <option value="bang">Table bang</option>
          <option value="pen">Pen drop</option>
          <option value="laugh">Comic chuckle</option>
        </select>
      </label>

      <label>
        Override master with a different camera-angle still

        <input type="file" data-file
          accept="image/jpeg,image/png,image/webp">
      </label>

      <label>
        Or select saved still
        <select data-still></select>
      </label>

      <label>
        Reference crop
        <select data-crop>
          <option value="full">Full image</option>
          <option value="left">Crop left</option>
          <option value="center">Crop center</option>
          <option value="right">Crop right</option>
        </select>
      </label>

      <small>
        Crop is a digital zoom, not a new physical
        camera angle. Use a matching still for a reverse shot.
      </small>

      <button type="button" data-ref-preview>
        Preview starting frame
      </button>

      <img data-ref-image hidden
        alt="Starting frame"
        style="width:100%;border-radius:10px">

      <button type="button" data-render>
        Generate / regenerate this shot
      </button>

      <p data-message role="status" aria-live="polite"
        style="color:#dcc5ff;overflow-wrap:anywhere"></p>

      <label>
        Completed clip or existing saved clip
        <select data-clip></select>
      </label>

      <small>
        Use only a matching 5 or 8 second scene with
        the original 3-second logo outro.
        Trim times exclude that outro.
      </small>

      <label>
        Trim start (seconds)
        <input data-start type="number"
          min="0" max="7" step="0.5" value="0">
      </label>

      <label>
        Trim end (seconds)
        <input data-end type="number"
          min="1" max="8" step="0.5" value="5">
      </label>

      <button type="button" data-preview>
        Preview selected clip
      </button>

      <video data-player controls playsinline hidden
        style="width:100%;max-height:360px"></video>

      <p data-preview-status
        role="status" aria-live="polite"></p>

      <div style="display:flex;flex-wrap:wrap;gap:8px">

        <button type="button" data-up>
          ↑ Move earlier
        </button>

        <button type="button" data-down>
          ↓ Move later
        </button>

        <button type="button" data-remove>
          Remove shot
        </button>

      </div>
    `;

    rows.append(r);

    recorders.set(
      r,
      window.mountVoiceRecorder(
        g(r,'recorder'),
        {
          maxSeconds:()=>
            Number(g(r,'seconds').value)-
            (
              g(r,'effect').value==='bang'
              ?0.85
              :0.4
            ),
          onChange:refresh
        }
      )
    );

    for(const k of [
      'type',
      'subject',
      'action',
      'seconds',
      'dialogue',
      'voice',
      'effect',
      'crop'
    ]){

      if(initial[k]!==undefined){
        g(r,k).value=initial[k];
      }
    }

    g(r,'end').value=g(r,'seconds').value;

    g(r,'seconds').onchange=()=>{

      g(r,'start').value=0;

      g(r,'end').value=g(r,'seconds').value;

      refresh();
    };

    g(r,'type').onchange=()=>{

      if(g(r,'type').value!=='speaker'){
        g(r,'dialogue').value='';
      }

      refresh();
    };

    for(const k of ['start','end']){
      g(r,k).oninput=refresh;
    }

    g(r,'clip').onchange=()=>{

      hideMedia(g(r,'player'));

      tell(g(r,'preview-status'),'');

      refresh();
    };

    for(const k of ['file','still','crop']){
      g(r,k).onchange=()=>
        hideMedia(g(r,'ref-image'));
    }

    g(r,'up').onclick=()=>{

      if(!busy&&r.previousElementSibling){
        rows.insertBefore(r,r.previousElementSibling);
      }

      refresh();
    };

    g(r,'down').onclick=()=>{

      if(!busy&&r.nextElementSibling){
        rows.insertBefore(r.nextElementSibling,r);
      }

      refresh();
    };

    g(r,'remove').onclick=()=>{

      if(!busy&&!micBusy()){

        recorders.get(r)?.dispose();

        hideMedia(g(r,'player'));

        r.remove();

        refresh();
      }
    };

    g(r,'ref-preview').onclick=()=>{

      if(session&&!busy)
        previewRef(r);
    };

    g(r,'render').onclick=()=>generate(r);

    g(r,'preview').onclick=async()=>{

      if(!session||busy)return;

      const run=epoch;
      const id=g(r,'clip').value;
      const msg=g(r,'preview-status');

      try{

        const t=trim(r);

        const result=await api('preview',{id});

        if(
          !session||
          run!==epoch||
          !r.isConnected||
          g(r,'clip').value!==id
        )return;

        const v=g(r,'player');

        v.src=result.url;
        v.hidden=false;

        v.onloadedmetadata=()=>{

          if(t.startAt<v.duration){
            v.currentTime=t.startAt;
          }
        };

        v.ontimeupdate=()=>{

          if(v.currentTime>=t.startAt+t.seconds){
            v.pause();
          }
        };

        tell(
          msg,
          'Preview trim '+t.startAt+
          '–'+(t.startAt+t.seconds)+
          ' sec. Play to inspect.'
        );

      }catch(e){

        tell(msg,e.message);
      }
    };

    choices();
  }

  async function generate(r){

    const msg=g(r,'message');

    if(
      busy||
      micBusy()||
      !session||
      kind!=='video'
    ){

      tell(
        msg,
        'Select AI Video and wait for other work to finish.'
      );

      return;
    }

    const type=g(r,'type').value;

    const subject=clean(g(r,'subject').value);
    const action=clean(g(r,'action').value);
    const common=clean(q('common').value);

    const seconds=Number(g(r,'seconds').value);

    const dialogue=clean(g(r,'dialogue').value);

    const recorder=recorders.get(r);
    const custom=recorder.useRecording();

    let prompt;

    try{

      if(!config.reference)
        throw Error(
          'Hugging Face reference video engine is not connected.'
        );

      if(dialogue&&!custom&&!config.movie)
        throw Error('Connect Cloudflare voice first.');

      if(!common||!subject||!action)
        throw Error(
          'Enter shared setting, character/focus and action.'
        );

      if(custom&&!recorder.hasAudio())
        throw Error(
          'Record or upload a voice and preview it.'
        );

      if(type==='speaker'&&!dialogue&&!custom)
        throw Error(
          'Enter the speaking character’s dialogue.'
        );

      if(type!=='speaker'&&dialogue&&!custom)
        throw Error(
          'Only speaking close-ups can have dialogue.'
        );

      if(
        !custom&&(
          dialogue.length>seconds*12||
          dialogue.split(/\s+/)
            .filter(Boolean).length>seconds*2
        )
      )throw Error(
        'Shorten dialogue or select eight seconds.'
      );

      if(
        !g(r,'file').files[0]&&
        !g(r,'still').value&&
        !q('master-file').files[0]&&
        !q('master-id').value
      )throw Error(
        'Choose a master or shot-specific reference still.'
      );

      prompt=promptFor(
        common,
        type,
        subject,
        action,
        clean(q('avoid').value)
      );

    }catch(e){

      tell(msg,e.message);

      return;
    }

    if(!confirm(
      'Generate one '+seconds+
      '-second shot? This uses cloud quota. Existing clips will be kept.'
    ))return;

    const run=epoch;

    const title=
      (clean(q('title').value)||'Film')+
      ' - Shot '+(all().indexOf(r)+1);

    busy=true;

    mode();

    tell(
      msg,
      'Preparing reference and generating. Keep this tab open.'
    );

    try{

      const ref=await reference(r);

      if(!session||run!==epoch)return;

      const recording=await recorder.payload();

      if(!session||run!==epoch)return;

      const p=await api('generate',{
        kind:'video',
        filmShot:true,
        title,
        prompt,
        reference:ref,
        seconds,
        aspectRatio:q('ratio').value,
        dialogue,
        recording,
        speaker:g(r,'voice').value,
        effect:g(r,'effect').value,
        captionMode:'line',
        subtitles:!!dialogue,
        satire:q('satire').checked
      });

      if(!session||run!==epoch)return;

      tell(msg,'Shot saved. Refreshing library…');

      try{

        await list();

      }catch{

        tell(
          msg,
          'Shot saved; reload the library to select it.'
        );

        return;
      }

      if(!session||run!==epoch)return;

      g(r,'clip').value=p.id;
      g(r,'start').value=0;
      g(r,'end').value=seconds;

      hideMedia(g(r,'player'));

      tell(
        msg,
        'Shot saved. Preview and trim before assembling.'
      );

    }catch(e){

      if(run===epoch)
        tell(msg,'Shot error: '+e.message);

    }finally{

      busy=false;

      mode();
    }
  }

  q('master-preview').onclick=async()=>{

    if(!session||busy)return;

    const run=epoch;

    try{

      const ref=await master();

      if(session&&run===epoch){

        q('master-img').src=ref;
        q('master-img').hidden=false;

        tell(
          q('master-status'),
          'Master still ready.'
        );
      }

    }catch(e){

      if(run===epoch)
        tell(q('master-status'),e.message);
    }
  };

  for(const k of ['master-file','master-id']){

    q(k).onchange=()=>{

      hideMedia(q('master-img'));

      all().forEach(r=>
        hideMedia(g(r,'ref-image'))
      );
    };
  }

  q('add').onclick=()=>{

    if(!busy)
      addShot({
        type:'speaker',
        seconds:8
      });
  };

  q('example').onclick=()=>{

    if(busy||micBusy())return;

    if(
      all().some(r=>
        g(r,'action').value||g(r,'clip').value
      )&&
      !confirm(
        'Replace this shot plan? Saved media will remain.'
      )
    )return;

    disposeRows();

    rows.replaceChildren();

    q('title').value='No Deal, Then War!';

    q('common').value=
      'Fictional political comedy. Luxurious diplomatic boardroom, polished dark table, flags, microphones and formally dressed delegates. Cyril Ramaphosa on left, Vladimir Putin on right. Same suits, faces, furniture and warm daylight.';

    q('satire').checked=true;

    addShot({
      type:'speaker',
      subject:'Vladimir Putin',
      action:'He looks sternly at Ramaphosa, strikes the table once and speaks.',
      seconds:5,
      dialogue:"No deal, Mr President! Then it's war!",
      voice:'orion',
      effect:'bang'
    });

    addShot({
      type:'speaker',
      subject:'Cyril Ramaphosa',
      action:'He rises and pleads with watery eyes, hands raised.',
      seconds:8,
      dialogue:'Please, I have one request. Can you borrow us some weapons?',
      voice:'angus'
    });

    addShot({
      type:'wide',
      subject:'All board members',
      action:'Delegates burst into laughter while Putin stares in disbelief.',
      seconds:5,
      effect:'laugh'
    });

    addShot({
      type:'speaker',
      subject:'Cyril Ramaphosa',
      action:'He wipes a tear and looks defeated as he delivers the punchline.',
      seconds:5,
      dialogue:"It's chaiii!",
      voice:'angus'
    });

    tell(
      q('status'),
      'Choose matching reference stills, then generate and preview one shot at a time.'
    );
  };

  q('assemble').onclick=async()=>{

    if(busy||micBusy()||!session)return;

    const msg=q('status');

    let scenes;

    try{

      scenes=all().map(r=>({
        id:g(r,'clip').value,
        ...trim(r),
        dialogue:'',
        motion:'freeze'
      }));

      if(
        !scenes.length||
        scenes.some(s=>!s.id)||
        scenes.reduce((n,s)=>n+s.seconds,0)>60
      )throw Error(
        'Select all clips and keep scenes under 60 seconds.'
      );

      if(!config.movie)
        throw Error(
          'Movie rendering engine is not connected.'
        );

    }catch(e){

      tell(msg,e.message);

      return;
    }

    if(!confirm(
      'Assemble trimmed footage with one logo outro? Review dialogue for cuts. No new AI video request.'
    ))return;

    const run=epoch;

    busy=true;

    mode();

    tell(
      msg,
      'Rendering movie. Keep this tab open.'
    );

    try{

      await api('movie',{
        title:clean(q('title').value)||'Film Director movie',
        scenes,
        aspectRatio:q('ratio').value,
        satire:q('satire').checked,
        subtitles:false,
        music:false,
        transition:'cut'
      });

      if(!session||run!==epoch)return;

      tell(msg,'Movie saved to your library.');

      try{

        await list();

      }catch{

        tell(
          msg,
          'Movie saved. Reload your library.'
        );
      }

    }catch(e){

      if(run===epoch)
        tell(
          msg,
          'Assembly error: '+e.message+
          '. Original clips remain saved.'
        );

    }finally{

      busy=false;

      mode();
    }
  };

  const priorList=list;

  list=async function(...args){

    const result=await priorList.apply(this,args);

    choices();

    return result;
  };

  const priorMode=mode;

  mode=function(...args){

    const result=priorMode.apply(this,args);

    panel.hidden=kind!=='video'||!session;

    for(const e of panel.querySelectorAll(
      'input,button,select,textarea'
    )){
      e.disabled=busy;
    }

    refresh();

    return result;
  };

  document.getElementById('logout')
    .addEventListener('click',()=>{

      epoch++;

      panel.hidden=true;

      disposeRows();

      rows.replaceChildren();

      q('title').value='';
      q('common').value='';
      q('avoid').value='';
      q('master-file').value='';

      q('master-id').replaceChildren(
        new Option('Choose a saved still','')
      );

      q('satire').checked=true;

      hideMedia(q('master-img'));

      tell(q('master-status'),'');
      tell(q('status'),'');

      addShot();
    });

  addShot();

  panel.hidden=true;

})();
