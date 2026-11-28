// Kontrol UI iOS Liquid Glass, Sapaan Balik Mas Brian, Live Chat & Mobile Tabs
(() => {
  const socket = io();
  const tg = window.Telegram?.WebApp;
  const STORAGE_KEY = 'redwave_user_alias';

  // DOM Elements
  const ambientArt = document.getElementById('ambient-art');
  const tuneOverlay = document.getElementById('tune-overlay');
  const newUserBox = document.getElementById('new-user-box');
  const returningUserBox = document.getElementById('returning-user-box');
  const savedUserNameEl = document.getElementById('saved-user-name');
  const btnSwitchName = document.getElementById('btn-switch-name');
  const aliasInput = document.getElementById('alias-input');
  const btnTuneIn = document.getElementById('btn-tune-in');

  const userGreetingBar = document.getElementById('user-greeting-bar');
  const btnEditAlias = document.getElementById('btn-edit-alias');
  const currentUserPill = document.getElementById('current-user-pill');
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

  const mainWorkspace = document.getElementById('main-workspace');
  const mobileNavTabs = document.querySelectorAll('.nav-tab');

  let tgUserId = null;
  let lastAmbientUrl = '';
  let activeAlias = '';

  function getSavedAlias() {
    try {
      return (localStorage.getItem(STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function saveAlias(name) {
    const clean = String(name || '').trim().slice(0, 24);
    if (!clean) return;
    activeAlias = clean;
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {}
    if (currentUserPill) currentUserPill.textContent = clean;
    if (userGreetingBar) userGreetingBar.textContent = `HALO, ${clean.toUpperCase()} • OP: MAS BRIAN`;
  }

  function showNewUserMode(prefill = '') {
    newUserBox?.classList.remove('hidden');
    returningUserBox?.classList.add('hidden');
    if (aliasInput && prefill) aliasInput.value = prefill;
  }

  function showReturningUserMode(name) {
    newUserBox?.classList.add('hidden');
    returningUserBox?.classList.remove('hidden');
    if (savedUserNameEl) savedUserNameEl.textContent = name;
  }

  // Cek Telegram WebApp & Riwayat Nama di LocalStorage
  let tgDisplayName = '';
  if (tg) {
    tg.ready();
    tg.expand();
    const user = tg.initDataUnsafe?.user;
    if (user) {
      tgUserId = String(user.id);
      tgDisplayName = user.username ? `@${user.username}` : (user.first_name || '');
    }
  }

  const storedAlias = getSavedAlias();
  if (storedAlias) {
    activeAlias = storedAlias;
    showReturningUserMode(storedAlias);
  } else if (tgDisplayName) {
    activeAlias = tgDisplayName;
    saveAlias(tgDisplayName);
    showReturningUserMode(tgDisplayName);
  } else {
    showNewUserMode('');
  }

  btnSwitchName?.addEventListener('click', () => {
    showNewUserMode(activeAlias);
    aliasInput?.focus();
  });

  btnEditAlias?.addEventListener('click', () => {
    const nextName = window.prompt('Ganti nama / callsign panggilan kamu:', activeAlias || '');
    if (nextName && nextName.trim()) {
      saveAlias(nextName.trim());
      socket.emit('register_user', { name: activeAlias, tgId: tgUserId });
    }
  });

  // Masuk frekuensi, buka kunci audio HP, & minta sapaan balik Mas Brian
  btnTuneIn?.addEventListener('click', () => {
    if (!newUserBox?.classList.contains('hidden')) {
      const typed = aliasInput?.value.trim() || '';
      if (typed) {
        saveAlias(typed);
      } else if (!activeAlias) {
        saveAlias('Warga');
      }
    }

    if (activeAlias) {
      saveAlias(activeAlias);
    }

    socket.emit('register_user', { name: activeAlias, tgId: tgUserId });
    window.RedwaveFX?.enableAudioFX();
    window.RedwavePlayer.tuneIn();
    socket.emit('join_broadcast', { name: activeAlias });
    tuneOverlay?.classList.add('hidden');
  });

  // Navigasi Tab Mobile iOS
  mobileNavTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.target;
      if (!target || !mainWorkspace) return;
      mainWorkspace.dataset.mobileTab = target;
      mobileNavTabs.forEach((t) => t.classList.toggle('active', t === tab));
    });
  });

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"');
  }

  function updateAmbientArt(thumbUrl) {
    if (!thumbUrl || thumbUrl === lastAmbientUrl) return;
    lastAmbientUrl = thumbUrl;
    if (trackThumb) trackThumb.src = thumbUrl;
    if (ambientArt) {
      ambientArt.style.backgroundImage = `url('${thumbUrl}')`;
    }
  }

  // Toggle Suara DJ Mas Brian
  btnTts?.addEventListener('click', () => {
    if (!window.RedwaveFX) return;
    const enabled = window.RedwaveFX.toggleTTS();
    if (ttsLabel) ttsLabel.textContent = enabled ? 'DJ: ON' : 'DJ: OFF';
    btnTts.classList.toggle('active', enabled);
  });

  // Kontrol Volume & Mute
  volumeSlider?.addEventListener('input', (e) => {
    const muted = window.RedwavePlayer.setVolume(e.target.value);
    if (muteLabel) muteLabel.textContent = muted ? '🔇' : '🔊';
  });

  btnMute?.addEventListener('click', () => {
    const muted = window.RedwavePlayer.toggleMute();
    if (muteLabel) muteLabel.textContent = muted ? '🔇' : '🔊';
  });

  // Vote Skip / Owner Force Skip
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
      searchResults.innerHTML = '<div class="track-row"><span class="row-meta">Gagal memuat hasil pencarian.</span></div>';
      searchResults.classList.remove('hidden');
    } finally {
      btnSearch.textContent = 'Cari';
      btnSearch.disabled = false;
    }
  });

  function renderSearchResults(results) {
    if (!results.length) {
      searchResults.innerHTML = '<div class="track-row"><span class="row-meta">Lagu tidak ditemukan.</span></div>';
      searchResults.classList.remove('hidden');
      return;
    }

    searchResults.innerHTML = results
      .map(
        (item, idx) => `
        <div class="track-row">
          <img src="${escapeHtml(item.thumbnail)}" alt="" class="row-thumb" loading="lazy" />
          <div class="row-info">
            <div class="row-title">${escapeHtml(item.title)}</div>
            <div class="row-meta">${escapeHtml(item.author)} • ${escapeHtml(item.timestamp)}</div>
          </div>
          <button type="button" class="btn-queue-add" data-idx="${idx}">+ Antre</button>
        </div>`
      )
      .join('');

    searchResults.classList.remove('hidden');

    searchResults.querySelectorAll('.btn-queue-add').forEach((btn) => {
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

  // Kirim Live Chat Biasa
  shoutoutForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = shoutoutInput?.value.trim();
    if (!text) return;
    socket.emit('send_shoutout', text);
    shoutoutInput.value = '';
  });

  function renderQueue(queue) {
    if (queueCountEl) queueCountEl.textContent = `${queue.length} lagu`;

    if (!queue.length) {
      queueList.innerHTML = `
        <div class="empty-box">
          Antrean kosong. Auto-DJ sedang memutar playlist pilihan. Cari lagu di atas untuk request!
        </div>`;
      return;
    }

    queueList.innerHTML = queue
      .map((item, idx) => {
        const hasVoted = Array.isArray(item.upvotes) && item.upvotes.includes(socket.id);
        const thumb = item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
        return `
          <div class="queue-row">
            <div class="queue-index">${idx + 1}</div>
            <img src="${escapeHtml(thumb)}" alt="" class="row-thumb" loading="lazy" />
            <div class="row-info">
              <div class="row-title">${escapeHtml(item.title)}</div>
              <div class="row-meta">Req: ${escapeHtml(item.requestedBy)}</div>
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
        <div class="shout-bubble ${s.isDj ? 'dj-msg' : ''}">
          <div class="shout-top">
            <strong>${escapeHtml(s.sender)}</strong>
            <span>${escapeHtml(s.time)}</span>
          </div>
          <div>${escapeHtml(s.text)}</div>
        </div>`
      )
      .join('');

    shoutoutList.scrollTop = shoutoutList.scrollHeight;

    const latest = shoutouts[shoutouts.length - 1];
    if (tickerContent && latest) {
      tickerContent.textContent = `${latest.isDj ? '🎙' : '💬'} ${latest.sender}: "${latest.text}"   •   REDWAVE 104.9 LIVE`;
    }
  }

  // Socket.io Real-Time Listeners
  socket.on('connect', () => {
    if (activeAlias) {
      socket.emit('register_user', { name: activeAlias, tgId: tgUserId });
    }
  });

  socket.on('state_update', (state) => {
    if (!state) return;

    if (listenerCountEl) listenerCountEl.textContent = state.listenerCount || 1;
    if (skipCountEl) skipCountEl.textContent = `${state.skipVotes || 0}/${state.requiredSkips || 1}`;

    if (state.currentTrack) {
      if (trackTitle) trackTitle.textContent = state.currentTrack.title;
      if (trackRequester) trackRequester.textContent = `REQ BY: ${state.currentTrack.requestedBy}`;
      updateAmbientArt(state.currentTrack.thumbnail);
      window.RedwavePlayer.updateTrack(state.currentTrack, state.serverTime);
      window.RedwaveLyrics?.loadTrackLyrics(state.currentTrack);
    }

    renderQueue(state.queue || []);
    renderShoutouts(state.shoutouts || []);
  });

  // Sapaan suara sekali saat kamu masuk deck
  socket.on('brian_greeting', (payload) => {
    if (payload?.name) {
      window.RedwaveFX?.greetListenerJoin(payload.name);
    }
  });

  // TTS khusus untuk /salam resmi dari Telegram
  socket.on('new_shoutout', (entry) => {
    window.RedwaveFX?.speakOfficialSalam(entry);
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
