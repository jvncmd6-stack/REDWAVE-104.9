// Modul Lirik Otomatis Ala Apple Music (Synced Auto-Scroll & Highlight)
window.RedwaveLyrics = (() => {
  let currentTrackId = null;
  let currentLines = [];
  let isSynced = false;
  let activeIndex = -1;
  let syncLoop = null;
  let isVisible = true;
  let userScrollingUntil = 0;

  const lyricsPanel = document.getElementById('lyrics-panel');
  const lyricsScroll = document.getElementById('lyrics-scroll');
  const lyricsBadge = document.getElementById('lyrics-sync-badge');

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Jeda auto-scroll 3.5 detik jika user sedang scroll manual
  lyricsScroll?.addEventListener(
    'wheel',
    () => {
      userScrollingUntil = Date.now() + 3500;
    },
    { passive: true }
  );

  lyricsScroll?.addEventListener(
    'touchmove',
    () => {
      userScrollingUntil = Date.now() + 3500;
    },
    { passive: true }
  );

  function setStatusMessage(msg) {
    if (!lyricsScroll) return;
    lyricsScroll.innerHTML = `<div class="lyrics-placeholder">${escapeHtml(msg)}</div>`;
  }

  function renderLines() {
    if (!lyricsScroll) return;
    if (!currentLines.length) {
      setStatusMessage('Lirik tidak tersedia untuk lagu ini.');
      return;
    }

    lyricsScroll.innerHTML = currentLines
      .map(
        (line, idx) =>
          `<div class="lyric-line ${isSynced ? 'synced' : 'plain'}" data-idx="${idx}">${escapeHtml(line.text)}</div>`
      )
      .join('');

    lyricsScroll.scrollTop = 0;
  }

  function updateActiveLine() {
    if (!isSynced || !currentLines.length || !lyricsScroll || !isVisible) return;

    const currentSec = window.RedwavePlayer?.getCurrentPositionSec
      ? window.RedwavePlayer.getCurrentPositionSec()
      : 0;

    // Cari baris lirik aktif dengan offset 0.25 detik agar terasa pas dengan vokal
    let foundIdx = -1;
    for (let i = 0; i < currentLines.length; i++) {
      if (currentLines[i].time !== null && currentLines[i].time <= currentSec + 0.25) {
        foundIdx = i;
      } else {
        break;
      }
    }

    if (foundIdx === activeIndex) return;
    activeIndex = foundIdx;

    const lineEls = lyricsScroll.querySelectorAll('.lyric-line');
    lineEls.forEach((el, idx) => {
      el.classList.toggle('active', idx === activeIndex);
      el.classList.toggle('past', activeIndex >= 0 && idx < activeIndex);
    });

    if (activeIndex >= 0 && lineEls[activeIndex] && Date.now() > userScrollingUntil) {
      const targetEl = lineEls[activeIndex];
      const containerHeight = lyricsScroll.clientHeight;
      const targetScrollTop =
        targetEl.offsetTop - lyricsScroll.offsetTop - containerHeight / 2 + targetEl.clientHeight / 2;

      lyricsScroll.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: 'smooth'
      });
    }
  }

  function startSyncLoop() {
    if (syncLoop) clearInterval(syncLoop);
    syncLoop = setInterval(updateActiveLine, 250);
  }

  async function loadTrackLyrics(track) {
    if (!track || !track.id || track.id === currentTrackId) return;
    currentTrackId = track.id;
    currentLines = [];
    isSynced = false;
    activeIndex = -1;

    if (lyricsBadge) lyricsBadge.textContent = 'MENCARI...';
    setStatusMessage('Mencari lirik lagu...');

    try {
      const params = new URLSearchParams({
        title: track.title || '',
        duration: String(track.duration || 0)
      });
      const res = await fetch(`/api/lyrics?${params.toString()}`);
      const data = await res.json();

      // Pastikan lagu belum berganti selama proses fetch
      if (currentTrackId !== track.id) return;

      if (!data.found || !Array.isArray(data.lines) || !data.lines.length) {
        if (lyricsBadge) lyricsBadge.textContent = 'NO LYRICS';
        setStatusMessage('Lirik belum tersedia untuk lagu ini.');
        return;
      }

      currentLines = data.lines;
      isSynced = Boolean(data.synced);
      if (lyricsBadge) {
        lyricsBadge.textContent = isSynced ? 'SYNCED' : 'PLAIN TEXT';
      }

      renderLines();
      if (isSynced) {
        startSyncLoop();
        updateActiveLine();
      } else if (syncLoop) {
        clearInterval(syncLoop);
        syncLoop = null;
      }
    } catch {
      if (currentTrackId === track.id) {
        if (lyricsBadge) lyricsBadge.textContent = 'OFFLINE';
        setStatusMessage('Gagal memuat lirik.');
      }
    }
  }

  function toggleVisibility() {
    isVisible = !isVisible;
    lyricsPanel?.classList.toggle('hidden', !isVisible);
    if (isVisible && isSynced) {
      updateActiveLine();
    }
    return isVisible;
  }

  return {
    loadTrackLyrics,
    toggleVisibility
  };
})();
