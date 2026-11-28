// Mesin sinkronisasi YouTube IFrame Player untuk REDWAVE 104.9
window.RedwavePlayer = (() => {
  let ytPlayer = null;
  let isReady = false;
  let hasTunedIn = false;
  let isMuted = false;
  let currentTrack = null;
  let serverOffsetMs = 0;
  let progressInterval = null;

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

  function startProgressLoop() {
    if (progressInterval) clearInterval(progressInterval);
    progressInterval = setInterval(() => {
      if (!currentTrack) return;
      const elapsed = getExpectedElapsedSec();
      const total = currentTrack.duration || 180;
      const pct = Math.min(100, (elapsed / total) * 100);

      if (progressFill) progressFill.style.width = `${pct}%`;
      if (timeCurrentEl) timeCurrentEl.textContent = formatTime(Math.min(elapsed, total));
      if (timeTotalEl) timeTotalEl.textContent = formatTime(total);
    }, 500);
  }

  function syncAudioToTrack(forceReload = false) {
    if (!isReady || !ytPlayer || !hasTunedIn || !currentTrack) return;

    const targetSec = getExpectedElapsedSec();
    const loadedData = ytPlayer.getVideoData ? ytPlayer.getVideoData() : null;
    const loadedId = loadedData ? loadedData.video_id : null;

    if (forceReload || loadedId !== currentTrack.videoId) {
      ytPlayer.loadVideoById({
        videoId: currentTrack.videoId,
        startSeconds: targetSec
      });
      if (!isMuted) ytPlayer.unMute();
      ytPlayer.playVideo();
      setVisualActive(true);
      if (syncStatusEl) syncStatusEl.textContent = 'SYNCED';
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

    if (ytPlayer.getPlayerState && ytPlayer.getPlayerState() !== YT.PlayerState.PLAYING) {
      ytPlayer.playVideo();
    }
  }

  window.onYouTubeIframeAPIReady = function () {
    ytPlayer = new YT.Player('yt-player', {
      height: '10',
      width: '10',
      playerVars: {
        autoplay: 0,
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
          ytPlayer.setVolume(85);
          if (hasTunedIn && currentTrack) {
            syncAudioToTrack(true);
          }
        },
        onStateChange: (event) => {
          if (event.data === YT.PlayerState.PLAYING) {
            setVisualActive(true);
          } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
            setVisualActive(false);
          }
        },
        onError: () => {
          if (syncStatusEl) syncStatusEl.textContent = 'STREAM ERR';
        }
      }
    });
  };

  return {
    tuneIn() {
      hasTunedIn = true;
      startProgressLoop();
      if (isReady && currentTrack) {
        syncAudioToTrack(true);
      }
    },
    updateTrack(track, serverTime) {
      if (serverTime) {
        serverOffsetMs = serverTime - Date.now();
      }
      const isNewTrack = !currentTrack || (track && currentTrack.id !== track.id);
      currentTrack = track;
      startProgressLoop();
      if (hasTunedIn && isReady && currentTrack) {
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
      const vol = Math.max(0, Math.min(100, Number(val)));
      if (isReady && ytPlayer) {
        ytPlayer.setVolume(vol);
        if (vol > 0 && isMuted) {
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
        isMuted = false;
      } else {
        ytPlayer.mute();
        isMuted = true;
      }
      return isMuted;
    }
  };
})();
