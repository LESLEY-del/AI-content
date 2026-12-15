/* V14: Voice recording, audio upload and playback preview. */
(() => {
  'use strict';

  const LIMIT = 600000;
  let active = null;

  window.mountVoiceRecorder = (
    host,
    { maxSeconds = () => 8, onChange = () => {} } = {}
  ) => {
    host.innerHTML = `
      <label>Voice source
        <select data-vr-mode>
          <option value="synthetic">Synthetic voice / sound effects</option>
          <option value="recorded">My recorded audio</option>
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

        <button type="button" data-vr-play>
          Preview recording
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
          Record only what should be heard in this shot.
          The preview is your original recording.
          Final audio is normalized without changing your
          speaking speed. Recordings remain in this tab
          until saved in a rendered video.
        </small>

      </div>
    `;

    const q = n =>
      host.querySelector('[data-vr-' + n + ']');

    const player = q('player');

    let blob = null;
    let url = '';
    let rec = null;
    let stream = null;
    let timer = null;
    let started = 0;
    let pending = false;
    let disposed = false;
    let epoch = 0;
    let locked = false;

    const status = s => {
      q('status').textContent = s;
    };

    const recorded = () =>
      q('mode').value === 'recorded';

    const recording = () =>
      pending || !!rec;

    function refresh(disabled = locked) {
      locked = disabled;

      q('controls').hidden = !recorded();

      q('mode').disabled =
        locked || recording();

      q('start').disabled =
        locked ||
        recording() ||
        (active !== null && active !== controller);

      q('stop').disabled =
        !rec || rec.state !== 'recording';

      q('delete').disabled =
        locked || recording() || !blob;

      q('file').disabled =
        locked || recording();

      q('play').disabled =
        locked || recording() || !blob;
    }

    function clearAudio() {
      player.pause();
      player.removeAttribute('src');
      player.load();
      player.hidden = true;

      if (url) {
        URL.revokeObjectURL(url);
      }

      url = '';
      blob = null;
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
      url = URL.createObjectURL(b);

      player.src = url;
      player.hidden = false;

      status(
        'Recording ready. Press Preview recording ' +
        'to listen, or record again.'
      );

      refresh();
      onChange();
    }

    function release() {
      clearInterval(timer);
      timer = null;

      if (stream) {
        stream.getTracks().forEach(t => t.stop());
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

      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {}
      }

      release();
    }

    async function start() {
      if (disposed || locked || recording()) {
        return;
      }

      if (active && active !== controller) {
        status('Stop the other recording first.');
        return;
      }

      if (
        !navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder
      ) {
        status(
          'Microphone recording is unavailable in this browser. ' +
          'Upload an audio file instead.'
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
          s.getTracks().forEach(t => t.stop());
          return;
        }

        stream = s;

        const mime = [
          'audio/webm;codecs=opus',
          'audio/mp4',
          'audio/ogg;codecs=opus',
          'audio/webm'
        ].find(t => MediaRecorder.isTypeSupported(t));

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
          if (epoch !== run || disposed) {
            return;
          }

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
          if (!rec || epoch !== run) {
            return;
          }

          const elapsed =
            (performance.now() - started) / 1000;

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
            (e.message || 'Microphone access denied')
          );
        }
      }
    }

    function reset() {
      cancel();
      clearAudio();

      q('file').value = '';
      q('mode').value = 'synthetic';

      status('');

      refresh();
      onChange();
    }

    const controller = {
      useRecording: recorded,

      isRecording: recording,

      hasAudio: () => !!blob,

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

        if (!blob) {
          throw Error(
            'Record or upload audio and preview it first.'
          );
        }

        return new Promise((resolve, reject) => {
          const reader = new FileReader();

          reader.onerror = () => {
            reject(Error('Could not read audio.'));
          };

          reader.onload = () => {
            resolve(
              String(reader.result).split(',')[1]
            );
          };

          reader.readAsDataURL(blob);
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

    q('play').onclick = () => {
      if (blob) {
        try {
          player.currentTime = 0;
        } catch {}

        player.play().catch(e => {
          status(
            'Playback unavailable: ' + e.message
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
