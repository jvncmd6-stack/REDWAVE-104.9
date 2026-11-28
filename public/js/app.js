// Kontrol UI, Socket.io, Pencarian Lagu, Antrean, Shoutout & Reactions REDWAVE 104.9
(() => {
  const socket = io();
  const tg = window.Telegram?.WebApp;

  // DOM Elements
  const tuneOverlay = document.getElementById('tune-overlay');
  const aliasInput = document.getElementById('alias-input');
  const btnTuneIn = document.getElementById('btn-tune-in');

  const listenerCountEl = document.getElementById('listener-count');
  const btnTts = document.getElementById('btn-tts');
  const ttsLabel = document.getElementById('tts-label');
  const btnMute = document.getElementById('btn-mute');
  const muteLabel = document.getElementById('mute-label');
  const volumeSlider = document.getElementById('volume-slider');

  const trackThumb = document.getElementById('track-thumb');
  const trackRequester = document.getElementById('track-requester');
  const trackTitle = document.getElementById('track-title');
  const btnSkip = document.getElementById('btn-skip');
  const skipCountEl = document.getElementById('skip-count');

  const tickerContent = document.getElementById('ticker-content');
  const shoutoutList = document.getElementById('shoutout-list');
  const shoutoutForm = document.getElementById('shoutout-form');
  const shoutoutInput = document.getElementById('shoutout-input');

  const searchForm = document.getElementById('search-form');
  const searchInput = document.getElementById('search-input');
  const btnSearch = document.getElementById('btn-search');
  const searchResults = document.getElementById('search-results');
  const queueList = document.getElementById('queue-list');
  const queueCountEl = document.getElementById('queue-count');

  let tgUserId = null;

  // Inisialisasi Telegram Mini App jika dibuka dari dalam Telegram
  if (tg) {
    tg.ready();
    tg.expand();
    const user = tg.initDataUnsafe?.user;
    if (user) {
      tgUserId = String(user.id);
      const displayName = user.username ? `@${user.username}` : user.first_name;
      if (aliasInput && displayName) {
        aliasInput.value = displayName;
      }
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"');
  }

  // Masuk ke frekuensi (membuka izin audio & TTS browser)
  btnTuneIn?.addEventListener('click', () => {
    const name = aliasInput?.value.trim() || '';
    socket.emit('register_user', { name, tgId: tgUserId });
    window.RedwavePlayer.tuneIn();
    window.RedwaveFX?.enableAudioFX();
    tuneOverlay?.classList.add('hidden');
  });

  // Toggle Suara DJ TTS
  btnTts?.addEventListener('click', () => {
    if (!window.RedwaveFX) return;
    const enabled = window.RedwaveFX.toggleTTS();
    if (ttsLabel) ttsLabel.textContent = enabled ? 'DJ TTS: ON' : 'DJ TTS: OFF';
    btnTts.classList.toggle('active', enabled);
  });

  // Kontrol Volume & Mute
  volumeSlider?.addEventListener('input', (e) => {
    const muted = window.RedwavePlayer.setVolume(e.target.value);
    if (muteLabel) muteLabel.textContent = muted ? 'VOL: MUTE' : 'VOL: ON';
  });

  btnMute?.addEventListener('click', () => {
    const muted = window.RedwavePlayer.toggleMute();
    if (muteLabel) muteLabel.textContent = muted ? 'VOL: MUTE' : 'VOL: ON';
  });

  // Vote Skip / Force Skip
  btnSkip?.addEventListener('click', () => {
    socket.emit('vote_skip');
  });

  // Floating Emoji Reactions
  document.querySelectorAll('.btn-react').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.RedwaveFX && !window.RedwaveFX.canSendReaction()) return;
      const emoji = btn.dataset.emoji;
      if (emoji) socket.emit('send_reaction', emoji);
    });
  });

  // Pencarian Lagu
  searchForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = searchInput?.value.trim();
    if (!query) return;

    btnSearch.textContent = '...';
    btnSearch.disabled = true;

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      renderSearchResults(data.results || []);
    } catch {
      searchResults.innerHTML = '<div class="search-item"><span class="search-sub">Gagal memuat hasil pencarian.</span></div>';
      searchResults.classList.remove('hidden');
    } finally {
      btnSearch.textContent = 'CARI';
      btnSearch.disabled = false;
    }
  });

  function renderSearchResults(results) {
    if (!results.length) {
      searchResults.innerHTML = '<div class="search-item"><span class="search-sub">Lagu tidak ditemukan.</span></div>';
      searchResults.classList.remove('hidden');
      return;
    }

    searchResults.innerHTML = results
      .map(
        (item, idx) => `
        <div class="search-item">
          <div class="search-info">
            <div class="search-title">${escapeHtml(item.title)}</div>
            <div class="search-sub">${escapeHtml(item.author)} • ${escapeHtml(item.timestamp)}</div>
          </div>
          <button type="button" class="btn-add" data-idx="${idx}">+ QUEUE</button>
        </div>`
      )
      .join('');

    searchResults.classList.remove('hidden');

    searchResults.querySelectorAll('.btn-add').forEach((btn) => {
      btn.addEventListener('click', () => {
        const track = results[Number(btn.dataset.idx)];
        if (track) {
          socket.emit('add_track', track);
          searchResults.classList.add('hidden');
          searchInput.value = '';
        }
      });
    });
  }

  // Kirim Live Shoutout
  shoutoutForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = shoutoutInput?.value.trim();
    if (!text) return;
    socket.emit('send_shoutout', text);
    shoutoutInput.value = '';
  });

  function renderQueue(queue) {
    if (queueCountEl) queueCountEl.textContent = `${queue.length} TRACKS`;

    if (!queue.length) {
      queueList.innerHTML = `
        <div class="empty-state">
          Antrean kosong. Auto-DJ memutar playlist cadangan. Cari lagu di atas untuk masuk antrean!
        </div>`;
      return;
    }

    queueList.innerHTML = queue
      .map((item, idx) => {
        const hasVoted = Array.isArray(item.upvotes) && item.upvotes.includes(socket.id);
        return `
          <div class="queue-item">
            <div class="queue-rank">#${idx + 1}</div>
            <div class="queue-info">
              <div class="queue-title">${escapeHtml(item.title)}</div>
              <div class="queue-req">REQ BY: ${escapeHtml(item.requestedBy)}</div>
            </div>
            <button type="button" class="btn-upvote ${hasVoted ? 'active' : ''}" data-id="${escapeHtml(item.id)}">
              ▲ ${item.upvotes?.length || 0}
            </button>
          </div>`;
      })
      .join('');

    queueList.querySelectorAll('.btn-upvote').forEach((btn) => {
      btn.addEventListener('click', () => {
        socket.emit('toggle_upvote', btn.dataset.id);
      });
    });
  }

  function renderShoutouts(shoutouts) {
    if (!shoutouts || !shoutouts.length) return;

    shoutoutList.innerHTML = shoutouts
      .map(
        (s) => `
        <div class="shout-item">
          <div class="shout-meta"><strong>${escapeHtml(s.sender)}</strong> • ${escapeHtml(s.time)}</div>
          <div>${escapeHtml(s.text)}</div>
        </div>`
      )
      .join('');

    shoutoutList.scrollTop = shoutoutList.scrollHeight;

    const latest = shoutouts[shoutouts.length - 1];
    if (tickerContent && latest) {
      tickerContent.textContent = `[${latest.sender}]: ${latest.text}   ///   REDWAVE 104.9 UNDERGROUND BROADCAST`;
    }
  }

  // Listener Socket.io dari Server
  socket.on('state_update', (state) => {
    if (!state) return;

    if (listenerCountEl) listenerCountEl.textContent = state.listenerCount || 1;
    if (skipCountEl) skipCountEl.textContent = `${state.skipVotes || 0}/${state.requiredSkips || 1}`;

    if (state.currentTrack) {
      if (trackTitle) trackTitle.textContent = state.currentTrack.title;
      if (trackRequester) trackRequester.textContent = `REQ BY: ${state.currentTrack.requestedBy}`;
      if (trackThumb && state.currentTrack.thumbnail) {
        trackThumb.src = state.currentTrack.thumbnail;
      }
      window.RedwavePlayer.updateTrack(state.currentTrack, state.serverTime);
    }

    renderQueue(state.queue || []);
    renderShoutouts(state.shoutouts || []);
  });

  socket.on('new_shoutout', (entry) => {
    window.RedwaveFX?.speakShoutout(entry);
  });

  socket.on('emoji_reaction', (payload) => {
    if (payload?.emoji) {
      window.RedwaveFX?.spawnFloatingEmoji(payload.emoji);
    }
  });

  socket.on('time_sync', (payload) => {
    window.RedwavePlayer.heartbeatSync(payload);
  });
})();
