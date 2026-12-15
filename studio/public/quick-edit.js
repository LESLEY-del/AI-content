/* TRISH CREATIVE STUDIO V11
   Quick Video Editor with Branded Narration */

(() => {

  const library =
    document.getElementById('projects');

  if (
    !library ||
    document.getElementById('quickEdit')
  ) return;

  const panel =
    document.createElement('section');

  panel.id = 'quickEdit';

  panel.className = 'scene';

  panel.innerHTML = `

    <h2>V11 · Quick Video Editor</h2>

    <p>
      Edit your existing video and add
      your branded opening narration.
    </p>

    <label>
      Choose an existing video

      <select data-video>
        <option value="">
          Select a video
        </option>
      </select>
    </label>

    <button type="button" data-preview>
      Preview original
    </button>

    <video
      controls
      playsinline
      hidden
      data-player
      style="width:100%;max-height:300px">
    </video>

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

      Video format

      <select data-ratio>

        <option value="original">
          Keep original framing
        </option>

        <option value="16:9">
          Landscape 16:9
        </option>

        <option value="9:16">
          TikTok / Facebook Reels 9:16
        </option>

        <option value="1:1">
          Square
        </option>

      </select>

    </label>

    <fieldset class="scene">

      <legend>
        V11 · Branded opening
      </legend>

      <label class="check">

        <input
          type="checkbox"
          data-intro
          checked>

        Show my logo before the video

      </label>

      <label>

        What should the female voice say?

        <textarea
          data-intro-text
          maxlength="150"
          rows="3"
          placeholder="POV: What will our president do when other countries turn on us?"></textarea>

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

      <small>

        Leave the line blank for a silent
        3-second logo opening.

        Narrated introductions use your
        existing Cloudflare voice quota.

        The existing video and its original
        outro follow the opening.

      </small>

    </fieldset>

    <details>

      <summary>
        Optional video trimming
      </summary>

      <label>

        Start (seconds)

        <input
          data-start
          type="number"
          min="0"
          max="62.75"
          step="0.1"
          value="0">

      </label>

      <label>

        End (seconds, blank keeps the ending)

        <input
          data-end
          type="number"
          min="0.25"
          max="63"
          step="0.1">

      </label>

    </details>

    <button
      type="button"
      class="primary"
      data-edit>

      ✦ Enhance video

    </button>

    <p
      data-status
      role="status"
      aria-live="polite">
    </p>

    <small>

      No new video AI generation.

      Intro voice uses Cloudflare quota.

      Your original video stays saved.

      Embedded captions, logo and fiction
      labels remain in the frame.

      Trimming may remove an intro or outro.

      This editor does not regenerate faces
      or synchronize speech.

    </small>

  `;

  library.before(panel);

  const q = s => panel.querySelector(s);

  const setStatus = s => {

    q('[data-status]').textContent = s;

  };

  let epoch = 0;

  function refresh() {

    const select = q('[data-video]');

    const old = select.value;

    select.replaceChildren(
      new Option('Select a video','')
    );

    for (const p of savedProjects.filter(
      p=>p.mime?.startsWith('video/')
    )) {

      select.add(
        new Option(p.title,p.id)
      );

    }

    if ([...select.options].some(
      o=>o.value===old
    )) {

      select.value=old;

    }

    if (
      !select.value &&
      select.options.length>1
    ) {

      select.selectedIndex=1;

    }

    for (const el of panel.querySelectorAll(
      'input,select,button'
    )) {

      el.disabled=busy;

    }

    q('[data-preview]').disabled =
      busy || !select.value;

    q('[data-edit]').disabled =
      busy || !select.value;

  }

  function clearPlayer() {

    const video = q('[data-player]');

    video.pause();

    video.removeAttribute('src');

    video.load();

    video.hidden=true;

  }

  q('[data-video]').onchange = () => {

    epoch++;

    clearPlayer();

    setStatus('');

    refresh();

  };

  q('[data-preview]').onclick = async () => {

    if (!session || busy) return;

    const id = q('[data-video]').value;

    const run = ++epoch;

    try {

      const r = await api('preview',{id});

      if (!session || run!==epoch) return;

      const v = q('[data-player]');

      v.src=r.url;

      v.hidden=false;

    } catch(e) {

      if (run===epoch) {

        setStatus(e.message);

      }

    }

  };

  q('[data-edit]').onclick = async () => {

    if (busy || !session) return;

    const id = q('[data-video]').value;

    if (!id) return;

    const run = ++epoch;

    const body = {

      id,

      preset:
        q('[data-preset]').value,

      aspectRatio:
        q('[data-ratio]').value,

      intro:
        q('[data-intro]').checked,

      introText:
        q('[data-intro-text]').value.trim(),

      introVoice:
        q('[data-intro-voice]').value,

      start:
        Number(q('[data-start]').value || 0),

      end:
        q('[data-end]').value===''
          ? null
          : Number(q('[data-end]').value)

    };

    if (
      body.start<0 ||
      body.start>=63 ||
      (
        body.end!==null &&
        (
          body.end<=body.start ||
          body.end>63
        )
      )
    ) {

      setStatus('Choose a valid trim range.');

      return;

    }

    busy=true;

    mode();

    refresh();

    setStatus(
      'Editing your video and preparing its branded opening in the cloud. Keep this tab open.'
    );

    try {

      const edited = await api(
        'quick_edit',
        body
      );

      if (!session || run!==epoch) return;

      setStatus(
        'Edited copy saved. Original kept.'
      );

      try {

        await list();

        q('[data-video]').value=edited.id;

        const r = await api('preview',{
          id:edited.id
        });

        if (!session || run!==epoch) return;

        const v = q('[data-player]');

        v.src=r.url;

        v.hidden=false;

      } catch(e) {

        if (run===epoch) {

          setStatus(
            'Edited copy saved. Refresh the library to preview it.'
          );

        }

      }

    } catch(e) {

      if (run===epoch) {

        setStatus(
          'Edit error: '+e.message
        );

      }

    } finally {

      busy=false;

      mode();

      refresh();

    }

  };

  const priorList = list;

  list = async function(...args) {

    const result = await priorList.apply(
      this,
      args
    );

    refresh();

    return result;

  };

  const priorMode = mode;

  mode = function(...args) {

    const result = priorMode.apply(
      this,
      args
    );

    refresh();

    return result;

  };

  document
    .getElementById('logout')
    .addEventListener('click',()=>{

      epoch++;

      clearPlayer();

      q('[data-intro-text]').value='';

      q('[data-video]').replaceChildren(
        new Option('Select a video','')
      );

      setStatus('');

    });

  refresh();

})();
