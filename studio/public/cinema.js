(() => {

  const form = document.getElementById('generate');

  if (!form) return;

  if (document.getElementById('cinemaV5')) return;

  const section = document.createElement('section');

  section.id = 'cinemaV5';

  section.style.cssText =
    'display:grid;gap:12px;margin-top:20px;' +
    'padding-top:14px;border-top:1px solid #39334d';

  section.innerHTML = `

    <h3>V5 · Composition &amp; Export</h3>

    <label>
      Output format

      <select data-ratio>

        <option value="16:9">
          16:9 — Landscape (768 × 432)
        </option>

        <option value="9:16">
          9:16 — Vertical (432 × 768)
        </option>

        <option value="1:1">
          1:1 — Square (512 × 512)
        </option>

        <option value="original">
          Original (704 × 512)
        </option>

      </select>

    </label>

    <small>
      Output dimensions are exact. Footage is scaled
      to fit, with padding if necessary; this does
      not add AI detail.
    </small>

    <div
      data-compose-controls
      style="display:grid;gap:10px"
    >

      <label class="check">

        <input type="checkbox" data-compose>

        Compose uploaded character portraits
        into a reference frame

      </label>

      <small>
        This creates a photo-panel storyboard,
        not a realistic shared scene.

        Portraits keep their original backgrounds.

        A complete scene image uploaded below
        takes priority.

        Select Full scene in Character Manager.
      </small>

      <label>
        Optional background image

        <input
          type="file"
          data-backdrop
          accept="image/jpeg,image/png,image/webp"
        >

      </label>

      <button
        type="button"
        data-preview-button
      >
        Preview composition (no AI quota)
      </button>

      <img
        data-composition
        hidden
        alt="Combined character reference frame"
        style="
          width:100%;
          max-height:400px;
          object-fit:contain;
          border-radius:12px
        "
      >

    </div>

    <small>
      True lip synchronization: not connected.

      AI clips and Movie Maker can include
      synthetic voice-over audio.

      For continuity, use a saved scene frame
      below instead of a portrait panel.
    </small>

    <p
      data-cinema-status
      role="status"
      aria-live="polite"
    ></p>

  `;

  form.before(section);

  const q = s => section.querySelector(s);

  const status = s => {
    q('[data-cinema-status]').textContent = s;
  };

  const dims = {
    '16:9': [768, 432],
    '9:16': [432, 768],
    '1:1': [512, 512],
    original: [704, 512]
  };

  async function bitmap(file) {

    if (
      !file ||
      !['image/jpeg', 'image/png', 'image/webp']
        .includes(file.type) ||
      file.size > 15000000
    ) {
      throw Error(
        'Choose a JPEG, PNG or WebP below 15 MB.'
      );
    }

    return createImageBitmap(file);
  }

  function cover(ctx, img, x, y, w, h) {

    const s = Math.max(
      w / img.width,
      h / img.height
    );

    const sw = w / s;
    const sh = h / s;

    ctx.drawImage(
      img,

      (img.width - sw) / 2,
      (img.height - sh) / 2,

      sw,
      sh,

      x,
      y,
      w,
      h
    );
  }

  // Combine character reference portraits

  async function compose() {

    const rows = [
      ...document.querySelectorAll('fieldset')
    ].filter(
      row => row.querySelector('input[type="file"]')
    );

    const people = rows.map(row => {

      const file = row.querySelector(
        '[data-photo],input[type="file"]'
      )?.files[0];

      const position =
        row.querySelector('[data-position]') ||
        [...row.querySelectorAll('select')].find(
          el => [...el.options].some(
            o =>
              o.textContent.trim().toLowerCase() ===
              'left'
          )
        );

      return {
        file,

        position: String(
          position?.value || 'center'
        ).toLowerCase()
      };

    }).filter(
      p => p.file
    ).slice(0, 4);

    if (people.length < 2) {
      throw Error(
        'Upload at least two character portraits.'
      );
    }

    const order = {
      left: 0,
      center: 1,
      right: 2,
      background: 3
    };

    people.sort(
      (a, b) =>
        order[a.position] - order[b.position]
    );

    const [w, h] =
      dims[q('[data-ratio]').value] ||
      dims.original;

    const canvas =
      document.createElement('canvas');

    canvas.width = w;
    canvas.height = h;

    const c = canvas.getContext('2d');

    c.fillStyle = '#222332';
    c.fillRect(0, 0, w, h);

    const back =
      q('[data-backdrop]').files[0];

    if (back) {

      const i = await bitmap(back);

      try {

        cover(c, i, 0, 0, w, h);

        c.fillStyle = 'rgba(0,0,0,.25)';

        c.fillRect(0, 0, w, h);

      } finally {
        i.close();
      }
    }

    const columns =
      w < h && people.length === 2
        ? 1
        : w < h
          ? Math.min(2, people.length)
          : Math.min(4, people.length);

    const rowsCount =
      Math.ceil(people.length / columns);

    const margin = 12;
    const gap = 8;

    const cw =
      (w - 2 * margin - (columns - 1) * gap) /
      columns;

    const ch =
      (h - 2 * margin - (rowsCount - 1) * gap) /
      rowsCount;

    for (let n = 0; n < people.length; n++) {

      const i = await bitmap(
        people[n].file
      );

      const x =
        margin + (n % columns) * (cw + gap);

      const y =
        margin +
        Math.floor(n / columns) * (ch + gap);

      try {

        c.fillStyle = '#ddd';

        c.fillRect(
          x - 2,
          y - 2,
          cw + 4,
          ch + 4
        );

        c.fillStyle = '#171923';

        c.fillRect(
          x,
          y,
          cw,
          ch
        );

        const fit = Math.min(
          cw / i.width,
          ch / i.height
        );

        c.drawImage(
          i,

          x + (cw - i.width * fit) / 2,

          y + (ch - i.height * fit) / 2,

          i.width * fit,

          i.height * fit
        );

      } finally {
        i.close();
      }
    }

    return canvas.toDataURL(
      'image/jpeg',
      0.86
    );
  }

  // Preview composition

  q('[data-preview-button]').onclick = async () => {

    if (busy) return;

    try {

      const url = await compose();

      q('[data-composition]').src = url;

      q('[data-composition]').hidden = false;

      status(
        'Reference preview ready. No AI credits used.'
      );

    } catch (e) {
      status(e.message);
    }
  };

  if (typeof api !== 'function') {

    status(
      'Cinema controls loaded, but generation API is not compatible.'
    );

    return;
  }

  const previous = api;

  // Add cinematic settings to generation request

  api = async function(
    action,
    body,
    retry = true
  ) {

    if (
      (action === 'generate' && body?.kind === 'video') ||
      action === 'movie'
    ) {

      const next = {
        ...body,

        aspectRatio:
          body.aspectRatio ||
          q('[data-ratio]').value
      };

      if (
        action === 'generate' &&
        !next.reference &&
        q('[data-compose]').checked
      ) {

        const subject =
          document.querySelector('[data-subject]') ||

          [...document.querySelectorAll('select')].find(
            el =>
              [...el.options].some(
                o => /full scene/i.test(o.textContent)
              )
          );

        if (
          subject &&
          !/full scene/i.test(
            subject.selectedOptions[0]?.textContent || ''
          )
        ) {

          throw Error(
            'Select Full scene in Character Manager before composing multiple portraits.'
          );
        }

        if (!config.reference) {

          throw Error(
            'Composition requires the Hugging Face reference integration.'
          );
        }

        next.reference = await compose();
      }

      // Reuse the same object on retry.
      // Prevent duplicate Director prompts.

      if (
        body.aspectRatio &&
        next.reference === body.reference
      ) {

        return previous.call(
          this,
          action,
          body,
          retry
        );
      }

      return previous.call(
        this,
        action,
        next,
        retry
      );
    }

    return previous.call(
      this,
      action,
      body,
      retry
    );
  };

  // Display cinema controls only when required

  function syncCinema() {

    const current =
      typeof kind !== 'undefined'
        ? kind
        : document.querySelector(
            '#modes .selected'
          )?.dataset.kind;

    section.hidden =
      !['video', 'movie'].includes(current);

    q('[data-compose-controls]').hidden =
      current !== 'video';

    for (
      const el of section.querySelectorAll(
        'input,select,button'
      )
    ) {

      el.disabled =
        typeof busy !== 'undefined' && busy;
    }
  }

  if (typeof mode === 'function') {

    const oldMode = mode;

    mode = function(...args) {

      const result = oldMode.apply(
        this,
        args
      );

      syncCinema();

      return result;
    };
  }

  document.getElementById('modes')
    ?.addEventListener(
      'click',
      syncCinema
    );

  document.getElementById('logout')
    ?.addEventListener(
      'click',
      () => {

        q('[data-backdrop]').value = '';

        q('[data-compose]').checked = false;

        q('[data-composition]')
          .removeAttribute('src');

        q('[data-composition]').hidden = true;

        status('');
      }
    );

  syncCinema();

})();
