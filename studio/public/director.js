(() => {

  if (
    typeof api !== 'function' ||
    !$('modes')
  ) return;

  const voices = [
    'angus',
    'orion',
    'asteria',
    'luna'
  ];

  const styles = {

    'Realistic cinema':
      'Photorealistic live-action fictional movie, real human skin pores, natural wrinkles, eye contact, realistic fabric, subtle expressions, restrained gesture, cinematic lighting. No animation or CGI look.',

    'Realistic 3D':
      'High quality realistic 3D cinematic animation, detailed faces, natural proportions and lighting.',

    'Comedy':
      'Cinematic comedy, realistic environment, expressive reactions and natural movement.',

    'Horror':
      'Cinematic horror atmosphere, moody lighting and dramatic shadows.',

    'Documentary':
      'Natural documentary lighting and restrained realistic camera motion.'

  };

  const backgrounds = {

    'Diplomatic conference':
      'Formal diplomatic board meeting around a long polished conference table, multiple adult delegates and interpreters on both sides, nameplates, microphones, documents, water glasses, national flags behind leaders. Natural human reactions and realistic scale.',

    'City street':
      'Realistic urban street, natural surroundings and believable depth.',

    'Office':
      'Modern realistic office, detailed furniture and soft window light.',

    'Outdoor landscape':
      'Natural outdoor setting, realistic terrain and atmospheric depth.',

    'Custom': ''

  };

  const panel = document.createElement('section');

  panel.id = 'directorPanel';

  panel.className = 'panel';

  panel.style.margin = '18px 0';

  panel.hidden = true;

  panel.innerHTML = `

    <div class="eyebrow">
      V9 / DIRECTOR'S WORKSPACE
    </div>

    <h2>Character Manager &amp; Cinema</h2>

    <p>
      Name each character, assign a generic synthetic
      voice and optionally select a reference portrait.

      Profiles stay in this tab until sign-out or refresh.
    </p>

    <div
      data-cast
      style="
        display:grid;
        grid-template-columns:
          repeat(auto-fit,minmax(min(100%,220px),1fr));
        gap:12px">
    </div>

    <button type="button" data-add>
      + Add character
    </button>

    <div
      data-video
      style="display:grid;gap:12px;margin-top:20px">

      <h3>Cinematic direction</h3>

      <label>
        Visual style

        <select data-style></select>
      </label>

      <label>
        Background preset

        <select data-background></select>
      </label>

      <label>
        Extra background details

        <input
          data-custom
          maxlength="180"
          placeholder="Flags, lighting, furniture...">
      </label>

      <label>
        Camera

        <select data-camera>

          <option>
            Wide establishing shot, slow dolly
          </option>

          <option>
            Medium shot, steady cinematic camera
          </option>

          <option>
            Close-up, subtle camera push-in
          </option>

          <option>
            Over-the-shoulder shot
          </option>

        </select>

      </label>

      <label>
        Who is in this clip?

        <select data-subject></select>
      </label>

      <small>
        Select one character for a portrait-based clip,
        or use the existing reference uploader below
        to supply a complete scene image containing
        all characters.

        The generator accepts one image, not multiple
        portraits.

        The existing scene upload takes priority.

        Names and positions guide the model;
        they do not guarantee identity recognition.
      </small>

    </div>

    <div
      data-planner
      hidden
      style="margin-top:20px">

      <h3>Script-to-scene planner</h3>

      <label>
        One speaker and line of dialogue per line

        <textarea
          data-script
          rows="7"
          placeholder="Character 1: Good morning!&#10;Character 2: We need to talk."></textarea>

      </label>

      <small>
        Creates editable Movie Maker rows using your
        assigned voices.

        You select saved images or clips for each row.

        Up to 8 lines, 60 seconds total.

        It does not generate footage automatically.
      </small>

      <button type="button" data-plan>
        Replace movie scenes from script
      </button>

    </div>

    <p
      data-status
      role="status"
      aria-live="polite">
    </p>

  `;

  $('modes').after(panel);

  const q = s => panel.querySelector(s);

  const status = message => {

    q('[data-status]').textContent = message;

  };

  const cast = q('[data-cast]');

  const subject = q('[data-subject]');

  const fill = (select, values) => {

    for (const value of values) {

      select.add(
        new Option(value, value)
      );

    }

  };

  fill(
    q('[data-style]'),
    Object.keys(styles)
  );

  fill(
    q('[data-background]'),
    Object.keys(backgrounds)
  );

  let nextId = 0;

  function profiles() {

    return [...cast.children].map(row => ({

      id: row.dataset.id,

      name: row
        .querySelector('[data-name]')
        .value.trim(),

      position: row
        .querySelector('[data-position]')
        .value,

      voice: row
        .querySelector('[data-voice]')
        .value,

      file: row
        .querySelector('[data-photo]')
        .files[0],

      description: row
        .querySelector('[data-description]')
        .value.trim()

    }));

  }

  function refreshSubjects() {

    const old = subject.value;

    subject.replaceChildren(

      new Option(
        'Full scene / no portrait selected',
        ''
      )

    );

    for (const p of profiles()) {

      if (p.name) {

        subject.add(
          new Option(p.name, p.id)
        );

      }

    }

    subject.value = [...subject.options]
      .some(o => o.value === old)

      ? old

      : '';

  }

  function addCharacter(
    name = '',
    position = 'left',
    voice = 'angus'
  ) {

    if (cast.children.length >= 4) {

      status('Maximum 4 profiles.');

      return;

    }

    const row = document.createElement('fieldset');

    row.className = 'scene';

    row.dataset.id = String(++nextId);

    row.innerHTML = `

      <legend>Character</legend>

      <label>
        Name

        <input
          data-name
          maxlength="50"
          placeholder="Character name">

      </label>

      <label>
        Position in full scene

        <select data-position>

          <option>left</option>
          <option>right</option>
          <option>center</option>
          <option>background</option>

        </select>

      </label>

      <label>
        Voice

        <select data-voice></select>

      </label>

      <label>
        Appearance / acting notes

        <input
          data-description
          maxlength="100"
          placeholder="Suit, expression, personality">

      </label>

      <label>
        Reference portrait

        <input
          data-photo
          type="file"
          accept="image/jpeg,image/png,image/webp">

      </label>

      <img
        data-preview
        hidden
        alt="Selected portrait"
        style="
          width:100%;
          max-height:140px;
          object-fit:contain;
          border-radius:8px">

      <button
        type="button"
        data-remove>

        Remove character

      </button>

    `;

    row.querySelector('[data-name]').value = name;

    row.querySelector('[data-position]').value =
      position;

    const select = row.querySelector('[data-voice]');

    fill(select, voices);

    select.value = voice;

    row.querySelector('[data-name]')
      .addEventListener(
        'input',
        refreshSubjects
      );

    const photo =
      row.querySelector('[data-photo]');

    const preview =
      row.querySelector('[data-preview]');

    function clearPreview() {

      if (preview.src.startsWith('blob:')) {

        URL.revokeObjectURL(preview.src);

      }

      preview.removeAttribute('src');

      preview.hidden = true;

    }

    photo.addEventListener('change', () => {

      clearPreview();

      const file = photo.files[0];

      if (!file) return;

      if (

        ![
          'image/jpeg',
          'image/png',
          'image/webp'
        ].includes(file.type)

        ||

        file.size > 15000000

      ) {

        photo.value = '';

        status(
          'Select a JPEG, PNG or WebP under 15 MB.'
        );

        return;

      }

      preview.src =
        URL.createObjectURL(file);

      preview.hidden = false;

    });

    row.querySelector('[data-remove]').onclick =
      () => {

        clearPreview();

        row.remove();

        refreshSubjects();

      };

    cast.append(row);

    refreshSubjects();

  }

  q('[data-add]').onclick = () => {

    addCharacter();

  };

  addCharacter(
    'Character 1',
    'left',
    'angus'
  );

  addCharacter(
    'Character 2',
    'right',
    'orion'
  );

  function sync() {

    panel.hidden =
      !session ||
      !['video', 'movie'].includes(kind);

    q('[data-video]').hidden =
      kind !== 'video';

    q('[data-planner]').hidden =
      kind !== 'movie';

    for (const el of panel.querySelectorAll(
      'input,select,textarea,button'
    )) {

      el.disabled = busy;

    }

  }

  const oldMode = mode;

  mode = function (...args) {

    const r = oldMode.apply(this, args);

    sync();

    return r;

  };

  $('modes').addEventListener(

    'click',

    e => {

      if (busy) {

        e.stopImmediatePropagation();

        e.preventDefault();

      }

    },

    true

  );

  $('logout').addEventListener('click', () => {

    for (const row of [...cast.children]) {

      row.querySelector('[data-remove]').click();

    }

    addCharacter(
      'Character 1',
      'left',
      'angus'
    );

    addCharacter(
      'Character 2',
      'right',
      'orion'
    );

    q('[data-script]').value = '';

    q('[data-custom]').value = '';

    status('');

    if ($('referenceFile')) {

      $('referenceFile').value = '';

    }

    panel.hidden = true;

  });

  const originalApi = api;

  const prepared = new WeakSet();

  api = async function (

    action,

    body,

    retry = true

  ) {

    // V9 Film Director uses individual shot
    // prompts rather than the general cast prompt.

    if (

      action === 'generate' &&

      body?.kind === 'video' &&

      body.filmShot !== true &&

      !prepared.has(body)

    ) {

      const selected = profiles().find(

        p => p.id === subject.value

      );

      const fullScene =
        !!body.reference ||
        !selected;

      const castNotes = (

        fullScene

          ? profiles().filter(p => p.name)

          : [selected]

      ).map(p =>

        fullScene

          ? p.name +
            ' (' +
            p.position +
            (
              p.description
                ? ', ' + p.description
                : ''
            ) +
            ')'

          : p.name +
            (
              p.description
                ? ' (' + p.description + ')'
                : ''
            )

      ).join('; ');

      const prompt = [

        body.prompt,

        styles[q('[data-style]').value],

        backgrounds[q('[data-background]').value],

        q('[data-custom]').value.trim(),

        q('[data-camera]').value,

        castNotes
          ? 'Cast: ' + castNotes + '.'
          : '',

        fullScene

          ? 'Maintain the identities and positions shown in the scene image if provided.'

          : 'Focus on the selected character; maintain face and clothing from the reference portrait.'

      ].filter(Boolean).join(' ');

      if (prompt.length > 1500) {

        throw new Error(

          'The combined prompt is over 1500 characters. Shorten your description or character notes.'

        );

      }

      let reference = body.reference;

      if (!reference && selected?.file) {

        if (!config.reference) {

          throw new Error(

            'Reference animation requires the Hugging Face integration.'

          );

        }

        reference = await encodeReference(
          selected.file
        );

      }

      const next = {

        ...body,

        prompt,

        reference

      };

      prepared.add(next);

      return originalApi.call(

        this,

        action,

        next,

        retry

      );

    }

    return originalApi.call(

      this,

      action,

      body,

      retry

    );

  };

  q('[data-plan]').onclick = () => {

    if (busy) return;

    try {

      const people = profiles().filter(

        p => p.name

      );

      const names = people.map(

        p => p.name.toLowerCase()

      );

      if (new Set(names).size !== names.length) {

        throw new Error(

          'Give each character a unique name.'

        );

      }

      const lines = q('[data-script]')
        .value
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);

      if (!lines.length || lines.length > 8) {

        throw new Error(

          'Enter 1–8 dialogue lines.'

        );

      }

      const scenes = lines.map((line, i) => {

        const colon = line.indexOf(':');

        if (colon < 1) {

          throw new Error(

            'Line ' + (i + 1) +
            ': use Name: dialogue.'

          );

        }

        const name =
          line.slice(0, colon).trim();

        const person = people.find(

          p => p.name.toLowerCase() ===
            name.toLowerCase()

        );

        if (!person) {

          throw new Error(

            'Line ' + (i + 1) +
            ': add a character named ' +
            name + ' first.'

          );

        }

        const dialogue =
          line.slice(colon + 1).trim();

        if (!dialogue || dialogue.length > 180) {

          throw new Error(

            'Line ' + (i + 1) +
            ': enter 1–180 dialogue characters.'

          );

        }

        const need = Math.max(

          dialogue.length / 13,

          dialogue.split(/\s+/).length / 2

        );

        const seconds = [5, 10, 15].find(

          n => n >= need

        );

        if (!seconds) {

          throw new Error(

            'Line ' + (i + 1) +
            ': shorten this dialogue.'

          );

        }

        return {

          person,

          dialogue,

          seconds

        };

      });

      const duration = scenes.reduce(

        (n, s) => n + s.seconds,

        0

      );

      if (duration > 60) {

        throw new Error(

          'Estimated movie length ' +
          duration +
          's exceeds 60 seconds. Shorten the script.'

        );

      }

      const rows = $('sceneRows');

      if (

        [...rows.children].some(r =>

          r.querySelector('[data-project]')?.value ||

          r.querySelector('[data-dialogue]')?.value

        )

        &&

        !confirm(

          'Replace the current editable scene rows? Saved projects will not be deleted.'

        )

      ) return;

      rows.replaceChildren();

      for (const [i, s] of scenes.entries()) {

        addScene();

        const row = rows.lastElementChild;

        row.querySelector('legend').textContent =

          'Scene ' +
          (i + 1) +
          ' — ' +
          s.person.name;

        row.querySelector('[data-seconds]').value =

          String(s.seconds);

        row.querySelector('[data-dialogue]').value =

          s.dialogue;

        row.querySelector('[data-speaker]').value =

          s.person.voice;

      }

      status(

        'Created ' +
        scenes.length +
        ' editable scenes (' +
        duration +
        's). Select a saved clip or image for each scene, then render.'

      );

      $('movieForm').scrollIntoView({

        behavior: 'smooth',

        block: 'start'

      });

    } catch (e) {

      status(e.message);

    }

  };

  sync();

})();
