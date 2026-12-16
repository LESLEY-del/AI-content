/* V15: Funny voice effects, recording and preview. */
(() => {
  'use strict';

  const LIMIT = 600000;
  const RATE = 24000;

  let active = null;

  const effects = {
    original: 'Original voice',
    chipmunk: 'Chipmunk — very high',
    cartoon: 'Cartoon lady — bright and high',
    giant: 'Deep giant — low and dramatic',
    goofy: 'Goofy — wobbly pitch',
    robot: 'Robot — metallic',
    radio: 'Tiny radio — telephone sound'
  };

  function pitchShift(input, ratio, wobble = 0) {
    const n = input.length;
    const hop = 480;
    const grain = 960;
    const search = 240;

    const out = new Float32Array(n);
    const weights = new Float32Array(n);

    const sample = x => {
      if (x < 0 || x >= n) return 0;

      const i = Math.floor(x);
      const f = x - i;

      return input[i] * (1 - f) +
        (input[i + 1] || 0) * f;
    };

    for (let pos = 0; pos < n; pos += hop) {

      const rate = ratio +
        wobble * Math.sin(
          2 * Math.PI * pos / RATE * 3
        );

      let start = pos;

      if (pos) {

        let best = -Infinity;

        for (
          let offset = -search;
          offset <= search;
          offset += 8
        ) {

          const candidate = pos + offset;

          if (
            candidate < 0 ||
            candidate >= n
          ) continue;

          let xy = 0;
          let xx = 0;
          let yy = 0;

          for (
            let i = 0;
            i < hop && pos + i < n;
            i += 8
          ) {

            const w = weights[pos + i];

            if (w < 0.05) continue;

            const x = out[pos + i] / w;
            const y = sample(
              candidate + i * rate
            );

            xy += x * y;
            xx += x * x;
            yy += y * y;
          }

          const score =
            xy / Math.sqrt(xx * yy + 1e-9) -
            Math.abs(offset) / search * 0.025;

          if (score > best) {
            best = score;
            start = candidate;
          }
        }
      }

      for (
        let i = 0;
        i < grain && pos + i < n;
        i++
      ) {

        const w = i < hop
          ? (pos ? i / hop : 1)
          : (grain - i) / hop;

        out[pos + i] +=
          sample(start + i * rate) * w;

        weights[pos + i] += w;
      }
    }

    for (let i = 0; i < n; i++) {
      out[i] /= Math.max(weights[i], 1e-6);
    }

    return out;
  }

  function effectSamples(input, style) {

    let out = new Float32Array(input);

    if (style === 'chipmunk') {
      out = pitchShift(input, 1.48);
    }

    if (style === 'cartoon') {
      out = pitchShift(input, 1.23);
    }

    if (style === 'giant') {
      out = pitchShift(input, 0.72);
    }

    if (style === 'goofy') {
      out = pitchShift(input, 1.16, 0.13);
    }

    if (style === 'robot') {

      for (let i = 0; i < out.length; i++) {
        out[i] *= 0.55 +
          0.45 * Math.sin(
            2 * Math.PI * 75 * i / RATE
          );
      }
    }

    if (style === 'radio') {

      let low = 0;
      let high = 0;

      const a =
        1 - Math.exp(-2 * Math.PI * 350 / RATE);

      const b =
        1 - Math.exp(-2 * Math.PI * 3000 / RATE);

      for (let i = 0; i < out.length; i++) {

        low += a * (out[i] - low);

        high += b * (out[i] - low - high);

        out[i] = Math.tanh(high * 2.5) * 0.8;
      }
    }

    let peak = 0;

    for (const x of out) {
      peak = Math.max(peak, Math.abs(x));
    }

    if (peak > 0.95) {

      for (let i = 0; i < out.length; i++) {
        out[i] *= 0.95 / peak;
      }
    }

    return out;
  }

  function wave(samples) {

    const buf = new ArrayBuffer(
      44 + samples.length * 2
    );

    const v = new DataView(buf);

    const str = (p, s) => {

      for (let i = 0; i < s.length; i++) {
        v.setUint8(p + i, s.charCodeAt(i));
      }
    };

    str(0, 'RIFF');

    v.setUint32(4, buf.byteLength - 8, true);

    str(8, 'WAVE');
    str(12, 'fmt ');

    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true);
    v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);

    str(36, 'data');

    v.setUint32(
      40,
      samples.length * 2,
      true
    );

    for (let i = 0; i < samples.length; i++) {

      const x = Math.max(
        -1,
        Math.min(1, samples[i])
      );

      v.setInt16(
        44 + i * 2,
        Math.round(x * 32767),
        true
      );
    }

    return new Blob(
      [buf],
      { type: 'audio/wav' }
    );
  }

  async function applyEffect(blob, style) {

    if (style === 'original') return blob;

    const Offline =
      window.OfflineAudioContext ||
      window.webkitOfflineAudioContext;

    if (!Offline) {

      throw Error(
        'Voice effects are unavailable here. ' +
        'Choose Original voice or use another browser.'
      );
    }

    const ctx = new Offline(1, 1, RATE);

    const decoded = await ctx.decodeAudioData(
      await blob.arrayBuffer()
    );

    if (
      !Number.isFinite(decoded.duration) ||
      decoded.duration > 12
    ) {
      throw Error(
        'Choose a recording under 12 seconds.'
      );
    }

    const n = Math.round(
      decoded.duration * RATE
    );

    if (n < 1 || 44 + n * 2 > LIMIT) {
      throw Error(
        'Recording is empty or too large.'
      );
    }

    const samples = new Float32Array(n);

    for (
      let ch = 0;
      ch < decoded.numberOfChannels;
      ch++
    ) {

      const data = decoded.getChannelData(ch);

      for (let i = 0; i < n; i++) {

        const p =
          i * decoded.sampleRate / RATE;

        const j = Math.floor(p);
        const f = p - j;

        samples[i] += (
          (data[j] || 0) * (1 - f) +
          (data[j + 1] || 0) * f
        ) / decoded.numberOfChannels;
      }
    }

    return wave(
      effectSamples(samples, style)
    );
  }

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {

    module.exports = {
      pitchShift,
      effectSamples,
      wave,
      RATE
    };

    return;
  }

  window.mountVoiceRecorder = (
    host,
    {
      maxSeconds = () => 8,
      onChange = () => {}
    } = {}
  ) => {

    host.innerHTML = `
      <label>
        Voice source

        <select data-vr-mode>

          <option value="synthetic">
            Synthetic voice / sound effects
          </option>

          <option value="recorded">
            My recorded audio
          </option>

        </select>
      </label>

      <div data-vr-controls hidden>

        <div style="display:flex;flex-wrap:wrap;gap:8px">

          <button type="button" data-vr-start>
            ● Record my voice
          </button>

          <button type="button" data-vr-stop disabled>
            ■ Stop recording
          </button>

          <button type="button" data-vr-delete>
            Delete recording
          </button>

        </div>

        <label>

          Or upload recorded audio (max 600 KB)

          <input
            type="file"
            data-vr-file
            accept="audio/*,.webm,.m4a,.mp4,.mp3,.wav,.ogg"
          >

        </label>

        <label>

          Funny voice effect

          <select data-vr-effect>

            ${Object.entries(effects)
              .map(([id, label]) =>
                '<option value="' + id + '">' +
                label + '</option>'
              )
              .join('')}

          </select>

        </label>

        <button type="button" data-vr-play>
          Preview selected voice
        </button>

        <audio
          data-vr-player
          controls
          preload="metadata"
          hidden
          style="width:100%"
        ></audio>

        <p
          data-vr-status
          role="status"
          aria-live="polite"
        ></p>

        <small>
          Record one line, choose any funny voice
          and preview it. Switch effects without
          recording again. The selected voice is
          used in the video. Effects run on your
          device without AI credits. Final volume
          is normalized. Recordings remain in this
          tab until saved in a rendered video.
        </small>

      </div>
    `;

    const q = n =>
      host.querySelector('[data-vr-' + n + ']');

    const player = q('player');

    let blob = null;
    let processed = null;
    let url = '';
    let rec = null;
    let stream = null;
    let timer = null;
    let started = 0;
    let pending = false;
    let disposed = false;
    let epoch = 0;
    let locked = false;
    let processing = false;
    let effectEpoch = 0;

    const status = s => {
      q('status').textContent = s;
    };

    const recorded = () =>
      q('mode').value === 'recorded';

    const recording = () =>
      pending || !!rec || processing;

    function refresh(disabled = locked) {

      locked = disabled;

      q('controls').hidden = !recorded();

      q('mode').disabled =
        locked || recording();

      q('start').disabled =
        locked ||
        recording() ||
        (
          active !== null &&
          active !== controller
        );

      q('stop').disabled =
        !rec || rec.state !== 'recording';

      q('delete').disabled =
        locked || recording() || !blob;

      q('file').disabled =
        locked || recording();

      q('play').disabled =
        locked ||
        recording() ||
        !processed;

      q('effect').disabled =
        locked || recording();
    }

    function clearPreview() {

      player.pause();

      player.removeAttribute('src');

      player.load();

      player.hidden = true;

      if (url) {
        URL.revokeObjectURL(url);
      }

      url = '';
      processed = null;
    }

    function clearAudio() {

      effectEpoch++;

      processing = false;

      clearPreview();

      blob = null;
    }

    async function updateEffect() {

      if (!blob) return;

      const run = ++effectEpoch;

      clearPreview();

      processing = true;

      refresh();

      onChange();

      const style = q('effect').value;

      status('Preparing selected voice…');

      try {

        const output = await applyEffect(
          blob,
          style
        );

        if (
          disposed ||
          run !== effectEpoch
        ) return;

        processed = output;

        url = URL.createObjectURL(output);

        player.src = url;
        player.hidden = false;

        status(
          effects[style] +
          ' ready. Press Preview selected voice.'
        );

      } catch (e) {

        if (run === effectEpoch) {

          status(
            'Voice effect error: ' +
            e.message +
            ' Select Original voice to retry.'
          );
        }

      } finally {

        if (run === effectEpoch) {

          processing = false;

          refresh();

          onChange();
        }
      }
    }

    function take(b) {

      if (!b?.size || b.size > LIMIT) {

        status(
          'Recording is empty or exceeds 600 KB. ' +
          'Record a shorter line or upload a smaller audio file.'
        );

        return;
      }

      clearAudio();

      blob = b;

      updateEffect();
    }

    function release() {

      clearInterval(timer);

      timer = null;

      if (stream) {

        stream.getTracks().forEach(
          t => t.stop()
        );
      }

      stream = null;
      rec = null;
      pending = false;

      if (active === controller) {
        active = null;
      }

      refresh();

      onChange();
    }

    function cancel() {

      epoch++;

      if (
        rec &&
        rec.state !== 'inactive'
      ) {

        try {
          rec.stop();
        } catch {}
      }

      release();
    }

    async function start() {

      if (
        disposed ||
        locked ||
        recording()
      ) return;

      if (
        active &&
        active !== controller
      ) {

        status(
          'Stop the other recording first.'
        );

        return;
      }

      if (
        !navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder
      ) {

        status(
          'Microphone recording is unavailable ' +
          'in this browser. Upload an audio file instead.'
        );

        return;
      }

      player.pause();

      pending = true;

      active = controller;

      const run = ++epoch;

      refresh();

      onChange();

      status('Allow microphone access…');

      try {

        const s =
          await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false
          });

        if (
          disposed ||
          run !== epoch ||
          !host.isConnected
        ) {

          s.getTracks().forEach(
            t => t.stop()
          );

          return;
        }

        stream = s;

        const mime = [

          'audio/webm;codecs=opus',
          'audio/mp4',
          'audio/ogg;codecs=opus',
          'audio/webm'

        ].find(t =>
          MediaRecorder.isTypeSupported(t)
        );

        rec = new MediaRecorder(s, {

          ...(mime ? { mimeType: mime } : {}),

          audioBitsPerSecond: 64000
        });

        const chunks = [];

        rec.ondataavailable = e => {

          if (e.data.size) {
            chunks.push(e.data);
          }
        };

        rec.onerror = () => {

          if (epoch === run) {

            status(
              'Microphone recording failed. ' +
              'Try again or upload audio.'
            );

            cancel();
          }
        };

        rec.onstop = () => {

          if (
            epoch !== run ||
            disposed
          ) return;

          const b = new Blob(chunks, {

            type:
              rec.mimeType ||
              chunks[0]?.type ||
              'audio/webm'
          });

          release();

          take(b);
        };

        pending = false;

        rec.start(200);

        started = performance.now();

        const maximum = Math.max(
          1,
          Number(maxSeconds()) || 8
        );

        status(
          'Recording… 0.0 / ' +
          maximum.toFixed(1) +
          ' sec'
        );

        timer = setInterval(() => {

          if (
            !rec ||
            epoch !== run
          ) return;

          const elapsed =
            (performance.now() - started) /
            1000;

          status(

            'Recording… ' +
            elapsed.toFixed(1) +
            ' / ' +
            maximum.toFixed(1) +
            ' sec'
          );

          if (
            elapsed >= maximum &&
            rec.state === 'recording'
          ) {

            rec.stop();
          }

        }, 100);

        refresh();

        onChange();

      } catch (e) {

        if (run === epoch) {

          release();

          status(
            'Could not record: ' +
            (
              e.message ||
              'Microphone access denied'
            )
          );
        }
      }
    }

    function reset() {

      cancel();

      clearAudio();

      q('file').value = '';

      q('mode').value = 'synthetic';

      q('effect').value = 'original';

      status('');

      refresh();

      onChange();
    }

    const controller = {

      useRecording: recorded,

      isRecording: recording,

      hasAudio: () => !!processed,

      refresh,

      reset,

      dispose() {

        disposed = true;

        cancel();

        clearAudio();
      },

      async payload() {

        if (!recorded()) {
          return undefined;
        }

        if (recording()) {

          throw Error(
            'Stop recording before continuing.'
          );
        }

        if (!processed) {

          throw Error(
            'Record or upload audio and preview ' +
            'the selected voice first.'
          );
        }

        return new Promise((resolve, reject) => {

          const reader = new FileReader();

          reader.onerror = () => {

            reject(
              Error('Could not read audio.')
            );
          };

          reader.onload = () => {

            resolve(
              String(reader.result).split(',')[1]
            );
          };

          reader.readAsDataURL(processed);
        });
      }
    };

    q('mode').onchange = () => {

      refresh();

      onChange();
    };

    q('start').onclick = start;

    q('stop').onclick = () => {

      if (rec?.state === 'recording') {

        rec.stop();

        refresh();
      }
    };

    q('delete').onclick = () => {

      clearAudio();

      q('file').value = '';

      status('Recording deleted.');

      refresh();

      onChange();
    };

    q('file').onchange = () => {

      if (q('file').files[0]) {

        take(q('file').files[0]);
      }
    };

    q('effect').onchange = () => {

      updateEffect();
    };

    q('play').onclick = () => {

      if (processed) {

        try {
          player.currentTime = 0;
        } catch {}

        player.play().catch(e => {

          status(
            'Playback unavailable: ' +
            e.message
          );
        });
      }
    };

    player.onerror = () => {

      status(
        'This browser cannot play this audio. ' +
        'Try recording in the browser or upload MP3/M4A.'
      );
    };

    refresh();

    return controller;

  };

  window.addEventListener('pagehide', () => {

    active?.dispose();

  });

})();
