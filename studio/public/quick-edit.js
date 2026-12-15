(() => {

  const library=document.getElementById('projects');

  if(!library||document.getElementById('quickEdit'))
    return;

  const panel=document.createElement('section');

  panel.id='quickEdit';
  panel.className='scene';

  panel.innerHTML=`
    <h3>V14 · Quick Video Editor</h3>

    <label>
      Choose an existing video
      <select data-video>
        <option value="">Select a video</option>
      </select>
    </label>

    <button type="button" data-preview>
      Preview original
    </button>

    <video controls playsinline hidden data-player
      style="width:100%;max-height:300px"></video>

    <label>
      Automatic edit
      <select data-preset>

        <option value="cinema">
          Cinematic colour + clearer sound
        </option>

        <option value="clean">
          Reduce noise + gentle sharpening
        </option>

        <option value="audio">
          Improve audio levels only
        </option>

        <option value="original">
          Trim / resize only
        </option>

      </select>
    </label>

    <label>
      Format
      <select data-ratio>

        <option value="original">
          Keep original framing
        </option>

        <option value="16:9">
          Landscape 16:9
        </option>

        <option value="9:16">
          Phone 9:16
        </option>

        <option value="1:1">
          Square
        </option>

      </select>
    </label>

    <fieldset class="scene">

      <legend>V14 · Branded opening</legend>

      <label class="check">
        <input type="checkbox" data-intro checked>
        Show my logo before the video
      </label>

      <label>
        Opening dialogue / optional recorded caption

        <textarea
          data-intro-text
          maxlength="150"
          rows="3"
          placeholder="POV: What will our president do when other countries turn on us?"
        ></textarea>
      </label>

      <label>
        Female synthetic voice
        <select data-intro-voice>

          <option value="asteria">
            Asteria
          </option>

          <option value="luna">
            Luna
          </option>

        </select>
      </label>

      <div data-intro-recorder></div>

      <small>
        Leave the line blank for a silent 3-second
        logo opening. Synthetic narration uses your
        existing Cloudflare voice quota.
        Recorded narration uses your own voice.
      </small>

    </fieldset>

    <label>
      Final video duration

      <select data-duration>

        <option value="">
          Keep existing length
        </option>

        <option value="15">
          15 seconds
        </option>

        <option value="30">
          30 seconds
        </option>

        <option value="45">
          45 seconds
        </option>

        <option value="60">
          60 seconds
        </option>

        <option value="custom">
          Custom (10–60 seconds)
        </option>

      </select>
    </label>

    <div data-timed hidden>

      <label data-custom-label hidden>
        Custom duration (seconds)

        <input
          type="number"
          data-custom
          min="10"
          max="60"
          step="1"
          value="30"
        >
      </label>

      <p>
        The selected duration includes the opening,
        scenes and a new 3-second logo outro.
        Clips play in selection order, sharing the
        available scene time automatically.
        Cutting may interrupt dialogue.
        If there is insufficient footage,
        add more saved clips.
      </p>

      <div data-extras></div>

      <button type="button" data-add-clip>
        + Add another saved clip
      </button>

      <label class="check">
        <input type="checkbox" data-strip checked>

        Each selected clip ends with a 3-second
        Trish logo outro (remove before assembly)
      </label>

      <label class="check">
        <input type="checkbox" data-satire checked>

        Label new title cards AI-generated fictional satire
      </label>

      <small>
        Uncheck the outro option if selected clips
        do not have the existing 3-second outro.
        Do not mix clips with and without outros
        in one assembly.
      </small>

    </div>

    <details data-trim>

      <summary>Optional trim</summary>

      <label>
        Start (seconds)

        <input
          data-start
          type="number"
          min="0"
          max="62.75"
          step="0.1"
          value="0"
        >
      </label>

      <label>
        End (seconds, blank keeps the ending)

        <input
          data-end
          type="number"
          min="0.25"
          max="63"
          step="0.1"
        >
      </label>

    </details>

    <button type="button" class="primary" data-edit>
      Enhance video
    </button>

    <p data-status role="status"
      aria-live="polite"></p>

    <small>
      No new video AI generation.
      Synthetic intro voice uses Cloudflare quota.
      Your original stays saved.
      Embedded captions, logo and fiction labels
      remain in the frame; trims may remove an
      intro or outro. This does not regenerate faces
      or synchronize speech.
    </small>
  `;

  library.before(panel);

  const q=s=>panel.querySelector(s);

  const setStatus=s=>{
    q('[data-status]').textContent=s;
  };

  let epoch=0;

  const recorder=window.mountVoiceRecorder(
    q('[data-intro-recorder]'),
    {
      maxSeconds:()=>10.8,
      onChange:()=>refresh()
    }
  );

  function refresh(){

    const select=q('[data-video]');
    const old=select.value;

    select.replaceChildren(
      new Option('Select a video','')
    );

    for(const p of savedProjects.filter(
      p=>p.mime?.startsWith('video/')
    )){
      select.add(new Option(p.title,p.id));
    }

    if([...select.options].some(o=>o.value===old)){
      select.value=old;
    }

    if(!select.value&&select.options.length>1){
      select.selectedIndex=1;
    }

    for(const extra of q('[data-extras]')
      .querySelectorAll('select')){

      const previous=extra.value;

      extra.replaceChildren(
        new Option('Choose another clip','')
      );

      for(const p of savedProjects.filter(
        p=>p.mime?.startsWith('video/')
      )){
        extra.add(new Option(p.title,p.id));
      }

      if([...extra.options].some(
        o=>o.value===previous
      )){
        extra.value=previous;
      }
    }

    const duration=q('[data-duration]').value;

    q('[data-timed]').hidden=!duration;

    q('[data-custom-label]').hidden=
      duration!=='custom';

    q('[data-trim]').hidden=!!duration;

    for(const el of panel.querySelectorAll(
      'input,select,button,textarea'
    )){
      el.disabled=busy;
    }

    q('[data-add-clip]').disabled=
      busy||
      q('[data-extras]').children.length>=7;

    q('[data-preview]').disabled=
      busy||!select.value;

    recorder.refresh(
      busy||!q('[data-intro]').checked
    );

    q('[data-intro-voice]').disabled=
      busy||recorder.useRecording();

    q('[data-edit]').disabled=
      busy||
      recorder.isRecording()||
      !select.value;
  }

  q('[data-duration]').onchange=refresh;

  q('[data-intro]').onchange=()=>{

    if(!q('[data-intro]').checked){
      recorder.reset();
    }

    refresh();
  };

  q('[data-add-clip]').onclick=()=>{

    if(
      busy||
      q('[data-extras]').children.length>=7
    )return;

    const row=document.createElement('div');

    row.innerHTML=`
      <label>
        Next saved clip
        <select></select>
      </label>

      <button type="button">
        Remove clip
      </button>
    `;

    row.querySelector('button').onclick=()=>{

      row.remove();

      refresh();
    };

    q('[data-extras]').append(row);

    refresh();
  };

  function clearPlayer(){

    const video=q('[data-player]');

    video.pause();

    video.removeAttribute('src');

    video.load();

    video.hidden=true;
  }

  q('[data-video]').onchange=()=>{

    epoch++;

    clearPlayer();

    setStatus('');

    refresh();
  };

  q('[data-preview]').onclick=async()=>{

    if(!session||busy)return;

    const id=q('[data-video]').value;

    const run=++epoch;

    try{

      const r=await api('preview',{id});

      if(!session||run!==epoch)return;

      const v=q('[data-player]');

      v.src=r.url;

      v.hidden=false;

    }catch(e){

      if(run===epoch)
        setStatus(e.message);
    }
  };

  q('[data-edit]').onclick=async()=>{

    if(
      busy||
      !session||
      recorder.isRecording()
    )return;

    const id=q('[data-video]').value;

    if(!id)return;

    const run=++epoch;

    const body={

      id,

      preset:q('[data-preset]').value,

      aspectRatio:q('[data-ratio]').value,

      intro:q('[data-intro]').checked,

      introText:q('[data-intro-text]').value.trim(),

      introVoice:q('[data-intro-voice]').value,

      start:Number(
        q('[data-start]').value||0
      ),

      end:q('[data-end]').value===''
        ?null
        :Number(q('[data-end]').value)
    };

    const chosen=q('[data-duration]').value;

    if(chosen){

      body.targetSeconds=Number(
        chosen==='custom'
        ?q('[data-custom]').value
        :chosen
      );

      body.extraClips=[
        ...q('[data-extras]')
          .querySelectorAll('select')
      ].map(s=>s.value);

      body.stripOutro=
        q('[data-strip]').checked;

      body.satire=
        q('[data-satire]').checked;

      if(
        !Number.isInteger(body.targetSeconds)||
        body.targetSeconds<10||
        body.targetSeconds>60
      ){

        setStatus('Choose 10–60 whole seconds.');

        return;
      }

      if(
        body.extraClips.some(id=>!id)||
        new Set([id,...body.extraClips]).size!==
          body.extraClips.length+1
      ){

        setStatus(
          'Select a different saved video for each clip.'
        );

        return;
      }
    }

    if(
      !chosen&&(
        body.start<0||
        body.start>=63||
        body.end!==null&&(
          body.end<=body.start||
          body.end>63
        )
      )
    ){

      setStatus('Choose a valid trim range.');

      return;
    }

    busy=true;

    mode();

    refresh();

    setStatus(
      'Editing the video in the cloud. Keep this tab open.'
    );

    try{

      if(body.intro){

        body.introRecording=
          await recorder.payload();
      }

      if(!session||run!==epoch)return;

      const edited=await api(
        'quick_edit',
        body
      );

      if(!session||run!==epoch)return;

      setStatus(
        'Edited copy saved. Original kept.'
      );

      try{

        await list();

        q('[data-video]').value=edited.id;

        q('[data-duration]').value='';

        q('[data-extras]').replaceChildren();

        const r=await api(
          'preview',
          {id:edited.id}
        );

        if(!session||run!==epoch)return;

        const v=q('[data-player]');

        v.src=r.url;

        v.hidden=false;

      }catch(e){

        if(run===epoch)
          setStatus(
            'Edited copy saved. Refresh the library to preview it.'
          );
      }

    }catch(e){

      if(run===epoch)
        setStatus('Edit error: '+e.message);

    }finally{

      busy=false;

      mode();

      refresh();
    }
  };

  const priorList=list;

  list=async function(...args){

    const result=await priorList.apply(this,args);

    refresh();

    return result;
  };

  const priorMode=mode;

  mode=function(...args){

    const result=priorMode.apply(this,args);

    refresh();

    return result;
  };

  document.getElementById('logout')
    .addEventListener('click',()=>{

      epoch++;

      recorder.reset();

      clearPlayer();

      q('[data-intro-text]').value='';

      q('[data-extras]').replaceChildren();

      q('[data-duration]').value='';

      q('[data-video]').replaceChildren(
        new Option('Select a video','')
      );

      setStatus('');
    });

  refresh();

})();
