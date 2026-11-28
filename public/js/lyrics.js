// Modul Apple Music Live Lyrics (Auto-Scroll Sinkron LRC + Estimasi Otomatis untuk Plain Lyrics)
window.RedwaveLyrics = (() => {
  let loadedTrackId = null;
  let currentLines = [];
  let isSynced = false;
  let trackDurationSec = 180;
  let activeIndex = -1;
  let syncTimer = null;
  let userManualScrollUntil = 0;

  const lyricsPanel = document.getElementById('lyrics-panel');
  const lyricsScroll = document.getElementById('lyrics-scroll');
  const lyricsBadge = document.getElementById('lyrics-sync-badge');

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>');
  }

  // Jeda auto-scroll sebentar kalau user lagi geser manual pakai jari/mouse
  ['touchstart', 'wheel', 'pointerdown'].forEach((evt) => {
    lyricsScroll?.addEventListener(evt, () => {
      userManualScrollUntil = Date.now() + 3500;
    }, { passive: true });
  });

  function scrollLineToCenter(el) {
    if (!lyricsScroll || !el) return;
    if (Date.now() < userManualScrollUntil) return;

    const targetTop = el.offsetTop - lyricsScroll.clientHeight / 2 + el.clientHeight / 2;
    lyricsScroll.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth'
    });
  }

  function renderLines() {
    if (!lyricsScroll) return;

    if (!currentLines.length) {
      lyricsScroll.innerHTML = '<div class="lyrics-placeholder">Lirik belum tersedia untuk lagu ini.</div>';
      return;
    }

    lyricsScroll.innerHTML = currentLines
      .map((line, idx) => `<div class="lyric-line" data-idx="${idx}">${escapeHtml(line.text)}</div>`)
      .join('');

    lyricsScroll.scrollTop = 0;
  }

  function highlightActiveLine() {
    if (!currentLines.length || !lyricsScroll) return;

    const posSec = window.RedwavePlayer?.getCurrentPositionSec?.() || 0;
    let nextIdx = -1;

    if (isSynced) {
      for (let i = 0; i < currentLines.length; i++) {
        if (posSec >= currentLines[i].time - 0.25) {
          nextIdx = i;
        } else {
          break;
        }
      }
    } else {
      // Estimasi progres baris otomatis jika LRCLIB hanya punya plain lyrics
      const effectiveDur = Math.max(30, trackDurationSec - 12);
      const ratio = Math.max(0, Math.min(0.99, Math.max(0, posSec - 4) / effectiveDur));
      nextIdx = Math.floor(ratio * currentLines.length);
    }

    if (nextIdx === activeIndex) return;
    activeIndex = nextIdx;

    const nodes = lyricsScroll.querySelectorAll('.lyric-line');
    nodes.forEach((node, idx) => {
      node.classList.toggle('active', idx === activeIndex);
      node.classList.toggle('past', idx < activeIndex);
    });

    if (activeIndex >= 0 && nodes[activeIndex]) {
      scrollLineToCenter(nodes[activeIndex]);
    }
  }

  function startSyncLoop() {
    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(highlightActiveLine, 300);
  }

  async function loadTrackLyrics(track) {
    if (!track || !track.title) return;
    if (track.id === loadedTrackId) return;

    loadedTrackId = track.id;
    trackDurationSec = Number(track.duration) || 180;
    currentLines = [];
    isSynced = false;
    activeIndex = -1;

    if (lyricsBadge) lyricsBadge.textContent = 'MENCARI...';
    if (lyricsScroll) {
      lyricsScroll.innerHTML = '<div class="lyrics-placeholder">Memuat lirik sinkron...</div>';
    }

    try {
      const params = new URLSearchParams({
        title: track.title,
        duration: String(trackDurationSec)
      });
      const res = await fetch(`/api/lyrics?${params.toString()}`);
      const data = await res.json();

      if (track.id !== loadedTrackId) return;

      if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
        currentLines = data.lines;
        isSynced = Boolean(data.synced);
        if (lyricsBadge) lyricsBadge.textContent = isSynced ? 'SYNCED LRC' : 'AUTO-SCROLL';
        renderLines();
        startSyncLoop();
        highlightActiveLine();
      } else {
        if (lyricsBadge) lyricsBadge.textContent = 'NO LYRICS';
        renderLines();
      }
    } catch {
      if (lyricsBadge) lyricsBadge.textContent = 'OFFLINE';
      if (lyricsScroll) {
        lyricsScroll.innerHTML = '<div class="lyrics-placeholder">Gagal memuat lirik.</div>';
      }
    }
  }

  return {
    loadTrackLyrics,
    toggleVisibility() {
      if (!lyricsPanel) return true;
      lyricsPanel.classList.toggle('hidden');
      return !lyricsPanel.classList.contains('hidden');
    }
  };
})();
