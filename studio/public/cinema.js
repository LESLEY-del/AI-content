
(() => {
  const form = document.getElementById('generate');

  if (!form) return;
  if (document.getElementById('cinemaV5')) return;

  const section = document.createElement('section');

  section.id = 'cinemaV5';

  section.style.cssText = `
    display:grid;
    gap:12px;
    margin-top:20px;
    padding:18px;
    border:1px solid #39334d;
    border-radius:14px;
  `;

  section.innerHTML = `

    <h3>V5 — Cinema Edition</h3>

    <label>
      Video output format

      <select data-ratio>

        <option value="16:9">
          Landscape — 16:9 (768 × 432)
        </option>

        <option value="9:16">
          Portrait — 9:16 (432 × 768)
        </option>

        <option value="1:1">
          Square — 1:1 (512 × 512)
        </option>

        <option value="original">
          Original (704 × 512)
        </option>

      </select>
    </label>

    <div data-compose-controls
      style="display:grid;gap:12px">

      <label style="
        display:flex;
        align-items:center;
        gap:10px;
      ">

        <input type="checkbox" data-compose>

        Automatically combine character portraits

      </label>

      <small>
        Creates a reference storyboard from
        your uploaded character portraits.
        Select Full scene in Character Manager.
        A complete scene photo takes priority.
      </small>

      <label>
        Optional background image

        <input
          type="file"
          data-backdrop
          accept="image/jpeg,image/png,image/webp">

      </label>

      <button
        type="button"
        data-preview-button>

        Preview composition

      </button>

      <img
        data-composition
        hidden
        alt="Character composition preview"
        style="
          width:100%;
          max-height:400px;
          object-fit:contain;
          border-radius:12px;
        ">

    </div>

    <small>
      Composition preview uses no AI credits.
      True lip synchronization is not connected.
      Movie Maker uses voice-over audio.
    </small>

    <p
      data-cinema-status
      role="status"
      aria-live="polite">
    </p>
  `;

  // Mount directly in the creation panel.
  form.before(section);

  const q = selector =>
    section.querySelector(selector);

  function status(message) {
    q('[data-cinema-status]').textContent =
      message;
  }

  const dimensions = {
    '16:9': [768, 432],
    '9:16': [432, 768],
    '1:1': [512, 512],
    original: [704, 512]
  };

  async function bitmap(file) {

    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (
      !file ||
      !allowed.includes(file.type) ||
      file.size > 15000000
    ) {
      throw new Error(
        'Choose a JPEG, PNG or WebP below 15 MB.'
      );
    }

    return createImageBitmap(file);
  }

  function cover(ctx, img, x, y, w, h) {

    const scale = Math.max(
      w / img.width,
      h / img.height
    );

    const sw = w / scale;
    const sh = h / scale;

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

  async function compose() {

    // Find character portraits without relying
    // on the old Character Manager element ID.

    const rows = [
      ...document.querySelectorAll('fieldset')
    ].filter(row =>
      row.querySelector('input[type="file"]')
    );

    const people = rows.map(row => {

      const file = row.querySelector(
        '[data-photo],input[type="file"]'
      )?.files[0];

      const position =
        row.querySelector('[data-position]') ||

        [...row.querySelectorAll('select')]
          .find(select =>
            [...select.options].some(option =>
              option.textContent
                .trim()
                .toLowerCase() === 'left'
            )
          );

      return {
        file,
        position: String(
          position?.selectedOptions[0]?.textContent ||
          position?.value ||
          'center'
        ).trim().toLowerCase()
      };

    }).filter(person => person.file)
      .slice(0, 4);

    if (people.length < 2) {

      throw new Error(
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
        (order[a.position] ?? 1) -
        (order[b.position] ?? 1)
    );

    const [w, h] =
      dimensions[q('[data-ratio]').value] ||
      dimensions.original;

    const canvas =
      document.createElement('canvas');

    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#222332';
    ctx.fillRect(0, 0, w, h);

    const background =
      q('[data-backdrop]').files[0];

    if (background) {

      const img = await bitmap(background);

      try {

        cover(ctx, img, 0, 0, w, h);

        ctx.fillStyle = 'rgba(0,0,0,.25)';
        ctx.fillRect(0, 0, w, h);

      } finally {

        img.close();
      }
    }

    const columns =
      w < h && people.length === 2

        ? 1

        : w < h

          ? Math.min(2, people.length)

          : Math.min(4, people.length);

    const rowCount =
      Math.ceil(people.length / columns);

    const margin = 12;
    const gap = 8;

    const cw =
      (w - 2 * margin -
      (columns - 1) * gap) / columns;

    const ch =
      (h - 2 * margin -
      (rowCount - 1) * gap) / rowCount;

    for (let n = 0; n < people.length; n++) {

      const img = await bitmap(people[n].file);

      const x =
        margin + (n % columns) * (cw + gap);

      const y =
        margin +
        Math.floor(n / columns) * (ch + gap);

      try {

        ctx.fillStyle = '#ddd';

        ctx.fillRect(
          x - 2,
          y - 2,
          cw + 4,
          ch + 4
        );

        ctx.fillStyle = '#171923';

        ctx.fillRect(x, y, cw, ch);

        const fit = Math.min(
          cw / img.width,
          ch / img.height
        );

        ctx.drawImage(
          img,
          x + (cw - img.width * fit) / 2,
          y + (ch - img.height * fit) / 2,
          img.width * fit,
          img.height * fit
        );

      } finally {

        img.close();
      }
    }

    return canvas.toDataURL(
      'image/jpeg',
      0.86
    );
  }

  q('[data-preview-button]').onclick =
    async () => {

      if (
        typeof busy !== 'undefined' &&
        busy
      ) return;

      try {

        status('Preparing composition...');

        const url = await compose();

        q('[data-composition]').src = url;

        q('[data-composition]').hidden = false;

        status(
          'Composition ready. No AI credits used.'
        );

      } catch (error) {

        status(error.message);
      }
    };

  // Connect V5 controls to the existing API.

  if (typeof api !== 'function') {

    status(
      'Cinema controls loaded, but generation API is not compatible.'
    );

    return;
  }

  const previousApi = api;

  api = async function (
    action,
    body,
    retry = true
  ) {

    if (
      (action === 'generate' &&
        body?.kind === 'video') ||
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

          document.querySelector(
            '[data-subject]'
          ) ||

          [...document.querySelectorAll('select')]
            .find(select =>
              [...select.options].some(option =>
                /full scene/i.test(
                  option.textContent
                )
              )
            );

        if (
          subject &&
          !/full scene/i.test(
            subject.selectedOptions[0]
              ?.textContent || ''
          )
        ) {

          throw new Error(
            'Select Full scene in Character Manager.'
          );
        }

        if (
          typeof config === 'undefined' ||
          !config.reference
        ) {

          throw new Error(
            'Composition requires the Hugging Face reference integration.'
          );
        }

        next.reference = await compose();
      }

      if (
        body.aspectRatio &&
        next.reference === body.reference
      ) {

        return previousApi.call(
          this,
          action,
          body,
          retry
        );
      }

      return previousApi.call(
        this,
        action,
        next,
        retry
      );
    }

    return previousApi.call(
      this,
      action,
      body,
      retry
    );
  };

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
      const element of section.querySelectorAll(
        'input,select,button'
      )
    ) {

      element.disabled =
        typeof busy !== 'undefined' && busy;
    }
  }

  if (typeof mode === 'function') {

    const oldMode = mode;

    mode = function (...args) {

      const result = oldMode.apply(this, args);

      syncCinema();

      return result;
    };
  }

  document.getElementById('modes')
    ?.addEventListener('click', syncCinema);

  document.getElementById('logout')
    ?.addEventListener('click', () => {

      q('[data-backdrop]').value = '';

      q('[data-compose]').checked = false;

      q('[data-composition]')
        .removeAttribute('src');

      q('[data-composition]').hidden = true;

      status('');
    });

  syncCinema();

})();
