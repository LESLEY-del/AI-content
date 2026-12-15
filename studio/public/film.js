/* TRISH CREATIVE STUDIO V9
   Cinematic Film Director */

(() => {
  'use strict';

  const shots = {
    wide: 'Wide establishing shot of the entire meeting room, all seated delegates and the table. Stable camera, natural restrained body movement.',

    speaker: 'Medium close-up of ONLY the named speaker in sharp focus, eyes and mouth clearly visible, shoulders and upper body visible. Other delegates out of focus or outside the frame. Natural gestures and facial movement.',

    reaction: 'Medium close-up of ONLY the named silent listener, subtle believable reaction, natural eye movement, lips closed.',

    insert: 'Cinematic detail shot of the specified object or gesture, no speaking faces.'
  };

  const voices = [
    'angus',
    'orion',
    'asteria',
    'luna'
  ];

  const effects = [
    '',
    'bang',
    'pen',
    'laugh'
  ];

  const clean = s => String(s || '').trim();

  function shotPrompt(common, type, subject, action) {

    const prompt = [
      'Photorealistic live-action fiction. Natural skin texture, realistic anatomy, soft directional lighting, subtle expressions, consistent wardrobe and location. No cuts inside this individual shot.',

      common,

      shots[type],

      subject && 'Focus: ' + subject + '.',

      action,

      'Match the supplied camera-angle reference. Do not create a portrait collage, extra foreground faces, graphics, captions or logos.'

    ].filter(Boolean).join(' ');

    if (prompt.length > 1500) {
      throw Error(
        'Shorten your setting or shot description. Combined limit is 1500 characters.'
      );
    }

    return prompt;
  }

  function validateShot(s, common) {

    if (!common) {
      throw Error('Enter the shared movie setting.');
    }

    if (
      !shots[s.type] ||
      ![5, 8].includes(s.seconds) ||
      !voices.includes(s.speaker) ||
      !effects.includes(s.effect)
    ) {
      throw Error('Invalid shot options.');
    }

    if (
      s.type === 'speaker' &&
      (!s.subject || !s.dialogue)
    ) {
      throw Error(
        'A speaking shot needs the character name and dialogue.'
      );
    }

    if (
      s.type === 'reaction' &&
      !s.subject
    ) {
      throw Error(
        'Name the listener for a reaction shot.'
      );
    }

    if (
      s.type !== 'speaker' &&
      s.dialogue
    ) {
      throw Error(
        'Move dialogue into a speaking close-up.'
      );
    }

    if (!s.action) {
      throw Error('Describe the action for this shot.');
    }

    if (
      s.dialogue.length > s.seconds * 12 ||
      s.dialogue.split(/\s+/).filter(Boolean).length >
      s.seconds * 2
    ) {
      throw Error(
        'Shorten the dialogue or select 8 seconds.'
      );
    }

    if (!s.file && !s.referenceId) {
      throw Error(
        'Choose a still image for this exact camera angle.'
      );
    }

    return shotPrompt(
      common,
      s.type,
      s.subject,
      s.action
    );
  }

  const main = document.getElementById('generate');

  if (
    !main ||
    document.getElementById('filmV9')
  ) return;

  const panel = document.createElement('section');

  panel.id = 'filmV9';
  panel.className = 'scene';

  panel.innerHTML = `

    <h2>V9 · Film Director</h2>

    <p>
      Build realistic movies with wide camera angles,
      individual speaking faces and reaction shots.
      Generate each shot separately before assembling
      your complete movie.
    </p>

    <label>
      Movie title
      <input
        data-film-title
        maxlength="75"
        placeholder="The diplomatic meeting">
    </label>

    <label>
      Shared setting and continuity

      <textarea
        data-film-common
        rows="4"
        maxlength="600"
        placeholder="Same room, suits, lighting, seating positions and time of day in every camera angle">
      </textarea>
    </label>

    <label>
      Movie format

      <select data-film-ratio>
        <option value="16:9">
          Landscape 16:9
        </option>

        <option value="9:16">
          Vertical 9:16
        </option>

        <option value="1:1">
          Square 1:1
        </option>
      </select>
    </label>

    <label class="check">

      <input
        type="checkbox"
        data-film-satire
        checked>

      AI-generated fictional satire label.
      Keep enabled for political satire.

    </label>

    <p>
      Use a matching realistic reference image for
      each camera angle. Upload an image or select
      a saved AI image.
    </p>

    <div
      data-film-rows
      style="display:grid;gap:14px">
    </div>

    <div style="
      display:flex;
      flex-wrap:wrap;
      gap:8px;
      margin:12px 0">

      <button type="button" data-add-shot>
        + Add shot
      </button>

      <button type="button" data-example>
        Fill example movie
      </button>

    </div>

    <p data-film-length></p>

    <button
      type="button"
      data-film-assemble>

      Assemble selected shots into movie

    </button>

    <p
      data-film-status
      role="status"
      aria-live="polite">
    </p>

    <small>
      Each generated shot uses one video request
      plus voice quota if speaking.

      Assembly uses cloud rendering.

      Close-ups improve framing but do not guarantee
      automatic lip synchronization.

      Use V8 experimental lip sync on a saved
      speaking clip, then select the returned clip
      in the corresponding shot.
    </small>

  `;

  main.before(panel);

  const q = s => panel.querySelector(s);

  const rows = q('[data-film-rows]');

  const status = s => {
    q('[data-film-status]').textContent = s;
  };

  const getRows = () => Array.from(rows.children);

  const get = (row, name) => {
    return row.querySelector('[data-' + name + ']');
  };

  let epoch = 0;

  function populate(select, projects, label) {

    const old = select.value;

    select.replaceChildren(
      new Option(label, '')
    );

    for (const p of projects) {
      select.add(
        new Option(p.title, p.id)
      );
    }

    if (projects.some(p => p.id === old)) {
      select.value = old;
    }
  }

  function choices() {

    for (const row of getRows()) {

      populate(
        get(row, 'still'),

        savedProjects.filter(p =>
          ['image/jpeg', 'image/png'].includes(p.mime)
        ),

        'Choose a saved still'
      );

      populate(
        get(row, 'clip'),

        savedProjects.filter(p =>
          p.mime === 'video/mp4' &&
          p.kind === 'video'
        ),

        'Choose a saved MP4'
      );
    }

    refresh();
  }

  function refresh() {

    const current = getRows();

    let seconds = 0;
    let ready = 0;

    current.forEach((row, i) => {

      row.querySelector('legend').textContent =
        'Shot ' + (i + 1);

      const talking =
        get(row, 'type').value === 'speaker';

      get(row, 'dialogue').disabled =
        busy || !talking;

      get(row, 'voice').disabled =
        busy || !talking;

      seconds += Number(
        get(row, 'seconds').value
      );

      if (get(row, 'clip').value) {
        ready++;
      }

      get(row, 'up').disabled =
        busy || i === 0;

      get(row, 'down').disabled =
        busy || i === current.length - 1;

      get(row, 'preview').disabled =
        busy || !get(row, 'clip').value;
    });

    q('[data-film-length]').textContent =
      ready + ' of ' + current.length +
      ' clips selected · ' +
      seconds + ' seconds + 3 second logo outro';

    q('[data-add-shot]').disabled =
      busy || current.length >= 8;

    q('[data-film-assemble]').disabled =
      busy ||
      !current.length ||
      ready !== current.length ||
      seconds > 60;
  }

  function addShot(initial = {}) {

    if (rows.children.length >= 8) return;

    const row = document.createElement('fieldset');

    row.className = 'scene';

    row.innerHTML = `

      <legend>Shot</legend>

      <label>
        Camera angle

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
            Detail shot — hands, table or object
          </option>

        </select>

      </label>

      <label>
        Character or focus

        <input
          data-subject
          maxlength="100"
          placeholder="Name of the person in focus">

      </label>

      <label>
        Action and facial expression

        <textarea
          data-action
          rows="3"
          maxlength="420"
          placeholder="What happens in this camera shot?">
        </textarea>

      </label>

      <label>
        Duration

        <select data-seconds>
          <option value="5">5 seconds</option>
          <option value="8">8 seconds</option>
        </select>

      </label>

      <label>
        Dialogue (speaking shot only)

        <textarea
          data-dialogue
          rows="2"
          maxlength="96"
          placeholder="One short line">
        </textarea>

      </label>

      <label>
        Synthetic character voice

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

          <option value="">
            None
          </option>

          <option value="bang">
            Table bang
          </option>

          <option value="pen">
            Pen drop
          </option>

          <option value="laugh">
            Laughter
          </option>

        </select>

      </label>

      <label>
        Upload reference image for this camera angle

        <input
          type="file"
          data-file
          accept="image/jpeg,image/png,image/webp">

      </label>

      <label>
        Or select a saved reference image

        <select data-still></select>

      </label>

      <button type="button" data-render>
        Generate this shot
      </button>

      <label>
        Completed clip or existing saved clip

        <select data-clip></select>

      </label>

      <small>
        When reusing footage, select a clip with the
        same format and original 5 or 8 second scene
        duration, excluding its logo outro.
        Existing audio and captions are preserved.
      </small>

      <button type="button" data-preview>
        Preview selected clip
      </button>

      <video
        data-player
        controls
        playsinline
        hidden
        style="width:100%;max-height:360px">
      </video>

      <p
        data-shot-status
        role="status"
        aria-live="polite">
      </p>

      <div style="
        display:flex;
        flex-wrap:wrap;
        gap:8px">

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

    rows.append(row);

    for (const key of [
      'type',
      'subject',
      'action',
      'seconds',
      'dialogue',
      'voice',
      'effect'
    ]) {

      if (initial[key] !== undefined) {
        get(row, key).value = initial[key];
      }
    }

    get(row, 'type').onchange = () => {

      if (get(row, 'type').value !== 'speaker') {
        get(row, 'dialogue').value = '';
      }

      refresh();
    };

    get(row, 'seconds').onchange = refresh;

    get(row, 'clip').onchange = () => {

      const video = get(row, 'player');

      video.pause();
      video.removeAttribute('src');
      video.hidden = true;

      refresh();
    };

    get(row, 'up').onclick = () => {

      if (!busy && row.previousElementSibling) {

        rows.insertBefore(
          row,
          row.previousElementSibling
        );
      }

      refresh();
    };

    get(row, 'down').onclick = () => {

      if (!busy && row.nextElementSibling) {

        rows.insertBefore(
          row.nextElementSibling,
          row
        );
      }

      refresh();
    };

    get(row, 'remove').onclick = () => {

      if (!busy) {
        row.remove();
      }

      refresh();
    };

    get(row, 'preview').onclick = async () => {

      if (!session || busy) return;

      const run = epoch;

      try {

        const r = await api('preview', {

          id: get(row, 'clip').value

        });

        if (
          !session ||
          epoch !== run ||
          !row.isConnected
        ) return;

        const player = get(row, 'player');

        player.src = r.url;
        player.hidden = false;

      } catch (e) {

        get(row, 'shot-status').textContent =
          e.message;
      }
    };

    get(row, 'render').onclick = () => {
      renderShot(row);
    };

    choices();
  }

  async function renderShot(row) {

    if (
      busy ||
      !session ||
      kind !== 'video'
    ) return;

    const msg = get(row, 'shot-status');

    const s = {

      type: get(row, 'type').value,

      subject: clean(
        get(row, 'subject').value
      ),

      action: clean(
        get(row, 'action').value
      ),

      seconds: Number(
        get(row, 'seconds').value
      ),

      dialogue: clean(
        get(row, 'dialogue').value
      ),

      speaker: get(row, 'voice').value,

      effect: get(row, 'effect').value,

      file: get(row, 'file').files[0],

      referenceId: get(row, 'still').value
    };

    let prompt;

    try {

      if (!config.reference) {

        throw Error(
          'Connect the Hugging Face reference video engine first.'
        );
      }

      if (s.dialogue && !config.movie) {

        throw Error(
          'Connect Cloudflare voice first.'
        );
      }

      prompt = validateShot(
        s,
        clean(q('[data-film-common]').value)
      );

    } catch (e) {

      msg.textContent = e.message;

      return;
    }

    if (!confirm(
      'Generate one ' + s.seconds +
      '-second AI shot? This uses cloud quota.'
    )) return;

    const run = epoch;

    const title =
      (clean(q('[data-film-title]').value) ||
        'Film') +
      ' - Shot ' +
      (getRows().indexOf(row) + 1);

    busy = true;

    mode();

    msg.textContent =
      'Preparing reference and generating cinematic shot. Keep this tab open.';

    try {

      const reference = s.file

        ? await encodeReference(s.file)

        : (await api('reference_frame', {

          id: s.referenceId,

          at: 0

        })).reference;

      if (
        !session ||
        run !== epoch
      ) return;

      const project = await api('generate', {

        kind: 'video',

        filmShot: true,

        title,

        prompt,

        reference,

        seconds: s.seconds,

        aspectRatio: q('[data-film-ratio]').value,

        speaker: s.speaker,

        dialogue: s.dialogue,

        effect: s.effect,

        captionMode: 'line',

        subtitles: !!s.dialogue,

        satire: q('[data-film-satire]').checked

      });

      if (
        !session ||
        run !== epoch
      ) return;

      msg.textContent =
        'Shot saved. Refreshing your library...';

      try {

        await list();

      } catch (e) {

        msg.textContent =
          'Shot saved, but library refresh failed. Reload before assembling.';

        return;
      }

      if (
        !session ||
        run !== epoch
      ) return;

      get(row, 'clip').value = project.id;

      msg.textContent =
        'Shot saved. Preview the face, expression, sound and timing before assembling.';

    } catch (e) {

      msg.textContent =
        'Shot error: ' + e.message;

    } finally {

      busy = false;

      mode();
    }
  }

  q('[data-add-shot]').onclick = () => {

    if (!busy) {

      addShot({
        type: 'speaker',
        seconds: 8
      });
    }
  };

  q('[data-example]').onclick = () => {

    if (busy) return;

    if (
      getRows().some(r =>
        get(r, 'action').value ||
        get(r, 'clip').value
      ) &&

      !confirm(
        'Replace this shot plan? Saved media will not be deleted.'
      )

    ) return;

    rows.replaceChildren();

    q('[data-film-title]').value =
      'The diplomatic meeting';

    q('[data-film-common]').value =
      'Fictional political comedy. A luxurious diplomatic boardroom, long dark wooden table, South African and Russian flags, several formally dressed delegates seated on both sides, notebooks and microphones. Same room, wardrobe, seating positions, warm daylight and realistic cinematic lighting across all shots.';

    q('[data-film-satire]').checked = true;

    // SCENE 1 — ESTABLISHING SHOT

    addShot({

      type: 'wide',

      subject: 'Both presidents and delegates',

      action:
        'Wide view of the entire table. Delegates sit silently. Tense atmosphere.',

      seconds: 5

    });

    // SCENE 2 — PUTIN SPEAKING

    addShot({

      type: 'speaker',

      subject: 'Vladimir Putin',

      action:
        'He looks sternly toward Ramaphosa, raises his hand and strikes the table once, then speaks.',

      seconds: 8,

      dialogue:
        'Mr Ramaphosa, Russia declares war on South Africa!',

      voice: 'orion',

      effect: 'bang'

    });

    // SCENE 3 — RAMAPHOSA SPEAKING

    addShot({

      type: 'speaker',

      subject: 'Cyril Ramaphosa',

      action:
        'He remains calm, looks toward Putin and asks with a serious expression.',

      seconds: 8,

      dialogue:
        'Eish, can you lend us some weapons first?',

      voice: 'angus'

    });

    // SCENE 4 — REACTION SHOT

    addShot({

      type: 'reaction',

      subject: 'Vladimir Putin',

      action:
        'He stares in disbelief, pauses silently and slowly lowers his pen.',

      seconds: 5,

      effect: 'pen'

    });

    status(
      'Example loaded. Choose a matching reference still for each shot, then generate one at a time.'
    );
  };

  q('[data-film-assemble]').onclick = async () => {

    if (busy || !session) return;

    const scenes = getRows().map(row => ({

      id: get(row, 'clip').value,

      seconds: Number(
        get(row, 'seconds').value
      ),

      startAt: 0,

      dialogue: '',

      motion: 'freeze',

      speaker: get(row, 'voice').value

    }));

    if (
      !scenes.length ||
      scenes.some(s => !s.id) ||
      scenes.reduce((n, s) => n + s.seconds, 0) > 60
    ) return;

    if (!config.movie) {

      status(
        'Movie rendering engine is not configured.'
      );

      return;
    }

    if (!confirm(
      'Assemble ' + scenes.length +
      ' saved shots with straight cuts and one logo outro? No new video generation request is made.'
    )) return;

    const run = epoch;

    busy = true;

    mode();

    status(
      'Rendering your cinematic movie. Keep this tab open.'
    );

    try {

      await api('movie', {

        title:
          clean(q('[data-film-title]').value) ||
          'Film Director movie',

        scenes,

        aspectRatio:
          q('[data-film-ratio]').value,

        subtitles: false,

        satire:
          q('[data-film-satire]').checked,

        music: false,

        transition: 'cut'

      });

      if (
        !session ||
        epoch !== run
      ) return;

      status(
        'Movie saved. Download it from your project library.'
      );

      try {

        await list();

      } catch (e) {

        status(
          'Movie saved, but refresh failed. Reload to find it in your library.'
        );
      }

    } catch (e) {

      status(
        'Assembly error: ' +
        e.message +
        ' — your individual clips remain saved.'
      );

    } finally {

      busy = false;

      mode();
    }
  };

  const previousList = list;

  list = async function (...args) {

    const result =
      await previousList.apply(this, args);

    choices();

    return result;
  };

  const previousMode = mode;

  mode = function (...args) {

    const result =
      previousMode.apply(this, args);

    panel.hidden =
      kind !== 'video' ||
      !session;

    for (const el of panel.querySelectorAll(
      'input,button,select,textarea'
    )) {

      el.disabled = busy;
    }

    refresh();

    return result;
  };

  document
    .getElementById('logout')
    .addEventListener('click', () => {

      epoch++;

      panel.hidden = true;

      rows.replaceChildren();

      q('[data-film-title]').value = '';

      q('[data-film-common]').value = '';

      status('');

      addShot();
    });

  addShot();

  panel.hidden = true;

})();
