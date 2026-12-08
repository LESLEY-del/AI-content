(() => {
  const studio = document.getElementById('studio');

  if (!studio) return;

  const panel = document.createElement('section');

  panel.style.cssText = `
    padding:20px;
    margin:20px 0;
    border:1px solid #39334d;
    border-radius:18px;
    background:#191825;
    color:#eeeaf8;
  `;

  panel.innerHTML = `
    <h2 style="margin:0 0 8px">
      Usage Tracker
    </h2>

    <p style="font-size:13px">
      Completed creations today.
      Resets at 02:00 South African time.
    </p>

    <div data-usage-grid style="
      display:grid;
      grid-template-columns:
        repeat(auto-fit,minmax(110px,1fr));
      gap:10px;
    "></div>

    <p data-storage></p>

    <progress
      data-bar
      max="100"
      value="0"
      style="width:100%;accent-color:#bca2ff"
    ></progress>

    <p
      data-warning
      role="status"
      style="font-size:14px"
    ></p>

    <small>
      Counts include saved creations and future
      deleted projects. Targets are estimates,
      not live provider quotas. Failed attempts
      may also consume provider quota.
      Storage counts saved Studio projects only.
    </small>

    <p style="font-size:13px">

      <a
        style="color:#c9b5ff"
        href="https://dash.cloudflare.com/"
        target="_blank"
        rel="noopener"
      >Cloudflare</a>

      ·

      <a
        style="color:#c9b5ff"
        href="https://huggingface.co/settings/billing"
        target="_blank"
        rel="noopener"
      >Hugging Face</a>

      ·

      <a
        style="color:#c9b5ff"
        href="https://supabase.com/dashboard"
        target="_blank"
        rel="noopener"
      >Supabase</a>

      ·

      <a
        style="color:#c9b5ff"
        href="https://vercel.com/dashboard"
        target="_blank"
        rel="noopener"
      >Vercel</a>

    </p>

    <button type="button" data-refresh>
      Refresh usage
    </button>
  `;

  const modes = document.getElementById('modes');

  if (modes) {
    modes.after(panel);
  } else {
    studio.prepend(panel);
  }

  const q = s => panel.querySelector(s);

  const warning = q('[data-warning]');

  let requestId = 0;

  async function refresh() {

    const id = ++requestId;

    const token =
      typeof session !== 'undefined' &&
      session?.access_token;

    if (!token) return;

    warning.textContent = 'Checking usage...';

    try {

      const response = await fetch('/api/usage', {
        headers: {
          Authorization: 'Bearer ' + token
        },
        cache: 'no-store'
      });

      const data = await response.json();

      if (
        id !== requestId ||
        session?.access_token !== token
      ) {
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.error || 'Usage unavailable'
        );
      }

      const grid = q('[data-usage-grid]');

      grid.replaceChildren();

      const categories = [
        ['image', 'Images'],
        ['cartoon', 'Cartoons'],
        ['video', 'AI Clips'],
        ['movie', 'Movies']
      ];

      for (const [kind, label] of categories) {

        const card = document.createElement('div');

        card.style.cssText = `
          padding:12px;
          background:#242235;
          border-radius:10px;
        `;

        const title = document.createElement('div');

        title.textContent = label;

        const count = document.createElement('strong');

        count.style.cssText = `
          font-size:25px;
          display:block;
        `;

        count.textContent = data.today[kind] || 0;

        const total = document.createElement('small');

        total.textContent =
          (data.total[kind] || 0) + ' all time tracked';

        card.append(title, count, total);

        grid.append(card);
      }

      // Storage reference limit: 1 GB

      const bytes = Number(data.bytes || 0);

      const percent = bytes / 1000000000 * 100;

      q('[data-storage]').textContent =
        (bytes / 1000000).toFixed(2) +
        ' MB / 1,000 MB reference storage';

      q('[data-bar]').value =
        Math.min(percent, 100);

      // Suggested daily targets

      const images =
        Number(data.today.image || 0) +
        Number(data.today.cartoon || 0);

      const clips =
        Number(data.today.video || 0);

      const movies =
        Number(data.today.movie || 0);

      const alerts = [];

      if (percent >= 80) {
        alerts.push(
          'Storage near or above 80%. ' +
          'Download and delete saved files.'
        );
      }

      if (images >= 64) {
        alerts.push(
          'Near or above daily image and cartoon target.'
        );
      }

      if (clips >= 3) {
        alerts.push(
          'Daily AI clip target reached.'
        );
      }

      if (movies >= 3) {
        alerts.push(
          'Daily movie target reached.'
        );
      }

      warning.style.color =
        alerts.length ? '#ffd080' : '#b8ebc5';

      warning.textContent =

        (
          alerts.length
            ? alerts.join(' ')
            : 'Below your suggested targets.'
        )

        + ' Daily targets: '
        + images + '/80 images and cartoons, '
        + clips + '/3 AI clips, '
        + movies + '/3 movies.';

    } catch (error) {

      if (id !== requestId) return;

      warning.style.color = '#ffd080';

      warning.textContent =
        error.message || 'Unable to load usage';

    }
  }

  q('[data-refresh]').addEventListener(
    'click',
    refresh
  );

  // Refresh after generation and deletion.

  if (typeof list === 'function') {

    const original = list;

    list = async function (...args) {

      const result =
        await original.apply(this, args);

      void refresh();

      return result;
    };
  }

  void refresh();

})();
