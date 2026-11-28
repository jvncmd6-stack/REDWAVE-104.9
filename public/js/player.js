// Mesin sinkronisasi YouTube IFrame Player (Race-Condition Safe + Mobile Audio Unlock)
window.RedwavePlayer = (() => {
  let ytPlayer = null;
  let playerInitialized = false;
  let isReady = false;
  let hasTunedIn = false;
  let isMuted = false;
  let savedVolume = 85;
  let currentTrack = null;
  let serverOffsetMs = 0;
  let progressInterval = null;
  let watchdogInterval = null;
  let onUnplayableCallback = null;
  let lastReportedVideoId = '';

  const vinylDisc = document.getElementById('vinyl-disc');
  const eqBars = document.getElementById('eq-bars');
  const progressFill = document.getElementById('progress-fill');
  const timeCurrentEl = document.getElementById('time-current');
  const timeTotalEl = document.getElementById('time-total');
  const syncStatusEl = document.getElementById('sync-status');

  function formatTime(sec) {
    const clean = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(clean / 60);
    const s = clean % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function setVisualActive(active) {
    if (active) {
      vinylDisc?.classList.add('spinning');
      eqBars?.classList.add('active');
    } else {
      vinylDisc?.classList.remove('spinning');
      eqBars?.classList.remove('active');
    }
  }

  function getExpectedElapsedSec() {
    if (!currentTrack || !currentTrack.startedAt) return 0;
    const nowAdjusted = Date.now() + serverOffsetMs;
    return Math.max(0, (nowAdjusted - currentTrack.startedAt) / 1000);
  }

  function getCurrentPositionSec() {
    if (isReady && ytPlayer && hasTunedIn && typeof ytPlayer.getCurrentTime === 'function') {
      const playerSec = ytPlayer.getCurrentTime();
      if (typeof playerSec === 'number' && playerSec > 0) {
        return playerSec;
      }
    }
    return getExpectedElapsedSec();
  }

  function ensureAudioAudible() {
    if (!isReady || !ytPlayer || !hasTunedIn) return;
    if (!isMuted) {
      if (ytPlayer.unMute) ytPlayer.unMute();
      if (ytPlayer.setVolume) ytPlayer.setVolume(savedVolume);
    }
  }

  function startLoops() {
    if (progressInterval) clearInterval(progressInterval);
    progressInterval = setInterval(() => {
      if (!currentTrack) return;
      const elapsed = getExpectedElapsedSec();
      const total = currentTrack.duration || 180;
      const pct = Math.min(100, (elapsed / total) * 100);

      if (progressFill) progressFill.style.width = `${pct}%`;
      if (timeCurrentEl) timeCurrentEl.textContent = formatTime(Math.min(elapsed, total));
      if (timeTotalEl) timeTotalEl.textContent = formatTime(total);
    }, 400);

    if (watchdogInterval) clearInterval(watchdogInterval);
    watchdogInterval = setInterval(() => {
      if (!isReady || !ytPlayer || !hasTunedIn || !currentTrack) return;
      const state = ytPlayer.getPlayerState ? ytPlayer.getPlayerState() : -1;
      if (
        state === YT.PlayerState.UNSTARTED ||
        state === YT.PlayerState.PAUSED ||
        state === YT.PlayerState.CUED ||
        state === -1
      ) {
        ensureAudioAudible();
        ytPlayer.playVideo();
      } else if (state === YT.PlayerState.PLAYING) {
        ensureAudioAudible();
      }
    }, 2000);
  }

  function syncAudioToTrack(forceReload = false) {
    if (!isReady || !ytPlayer || !currentTrack) return;

    const targetSec = getExpectedElapsedSec();
    const loadedData = ytPlayer.getVideoData ? ytPlayer.getVideoData() : null;
    const loadedId = loadedData ? loadedData.video_id : null;

    if (forceReload || loadedId !== currentTrack.videoId) {
      ytPlayer.loadVideoById({
        videoId: currentTrack.videoId,
        startSeconds: targetSec
      });
      if (!hasTunedIn) {
        ytPlayer.mute();
      } else {
        ensureAudioAudible();
      }
      ytPlayer.playVideo();
      return;
    }

    const actualSec = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : targetSec;
    if (Math.abs(actualSec - targetSec) > 2.5) {
      ytPlayer.seekTo(targetSec, true);
      if (syncStatusEl) syncStatusEl.textContent = 'RE-SYNCED';
      setTimeout(() => {
        if (syncStatusEl) syncStatusEl.textContent = 'SYNCED';
      }, 1500);
    }

    if (hasTunedIn) ensureAudioAudible();
    if (ytPlayer.getPlayerState && ytPlayer.getPlayerState() !== YT.PlayerState.PLAYING) {
      ytPlayer.playVideo();
    }
  }

  function createYTPlayer() {
    if (playerInitialized || !window.YT || !window.YT.Player) return;
    playerInitialized = true;

    ytPlayer = new YT.Player('yt-player', {
      height: '120',
      width: '200',
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        playsinline: 1,
        rel: 0
      },
      events: {
        onReady: () => {
          isReady = true;
          if (!hasTunedIn) {
            ytPlayer.mute();
          }
          if (currentTrack) {
            syncAudioToTrack(true);
          }
          if (hasTunedIn) {
            ensureAudioAudible();
            ytPlayer.playVideo();
          }
        },
        onStateChange: (event) => {
          if (event.data === YT.PlayerState.PLAYING) {
            if (hasTunedIn) ensureAudioAudible();
            setVisualActive(true);
            if (syncStatusEl) syncStatusEl.textContent = 'SYNCED';
          } else if (event.data === YT.PlayerState.BUFFERING) {
            if (syncStatusEl) syncStatusEl.textContent = 'BUFFERING';
          } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
            setVisualActive(false);
          }
        },
        onError: (e) => {
          const code = e?.data;
          if (syncStatusEl) {
            syncStatusEl.textContent = code === 101 || code === 150 ? 'SKIPPING...' : 'STREAM ERR';
          }
          if (currentTrack && currentTrack.videoId && currentTrack.videoId !== lastReportedVideoId) {
            lastReportedVideoId = currentTrack.videoId;
            onUnplayableCallback?.(currentTrack.videoId);
          }
        }
      }
    });
  }

  // Tangkap baik jika YouTube API siap belakangan maupun jika sudah siap duluan
  window.onYouTubeIframeAPIReady = createYTPlayer;
  if (window.YT && window.YT.Player) {
    createYTPlayer();
  } else {
    const apiCheck = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(apiCheck);
        createYTPlayer();
      }
    }, 200);
  }

  return {
    onUnplayable(cb) {
      onUnplayableCallback = cb;
    },
    tuneIn() {
      hasTunedIn = true;
      createYTPlayer();
      startLoops();
      if (isReady && ytPlayer) {
        ytPlayer.unMute();
        ytPlayer.setVolume(savedVolume);
        const state = ytPlayer.getPlayerState ? ytPlayer.getPlayerState() : -1;
        if (currentTrack && state !== YT.PlayerState.PLAYING) {
          syncAudioToTrack(true);
        } else {
          ytPlayer.playVideo();
        }
      }
    },
    updateTrack(track, serverTime) {
      if (serverTime) {
        serverOffsetMs = serverTime - Date.now();
      }
      const isNewTrack = !currentTrack || (track && currentTrack.id !== track.id);
      currentTrack = track;
      createYTPlayer();
      startLoops();
      if (isReady && currentTrack) {
        syncAudioToTrack(isNewTrack);
      }
    },
    heartbeatSync(payload) {
      if (!payload) return;
      if (payload.serverTime) {
        serverOffsetMs = payload.serverTime - Date.now();
      }
      if (currentTrack && currentTrack.videoId === payload.videoId) {
        currentTrack.startedAt = payload.startedAt;
        syncAudioToTrack(false);
      }
    },
    getCurrentPositionSec,
    setVolume(val) {
      savedVolume = Math.max(0, Math.min(100, Number(val)));
      if (isReady && ytPlayer) {
        ytPlayer.setVolume(savedVolume);
        if (savedVolume > 0 && isMuted) {
          ytPlayer.unMute();
          isMuted = false;
        }
      }
      return isMuted;
    },
    toggleMute() {
      if (!isReady || !ytPlayer) return isMuted;
      if (isMuted) {
        ytPlayer.unMute();
        ytPlayer.setVolume(savedVolume);
        isMuted = false;
      } else {
        ytPlayer.mute();
        isMuted = true;
      }
      return isMuted;
    }
  };
})();
