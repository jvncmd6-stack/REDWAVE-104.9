// Modul Pencari & Parser Lirik Otomatis (LRCLIB API) untuk REDWAVE 104.9
const lyricsCache = new Map();

function cleanYouTubeTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/\[.*?\]/g, ' ')
    .replace(/\(.*?(official|video|lyric|lyrics|audio|mv|visualizer|live|hd|4k|remaster).*?\)/gi, ' ')
    .replace(/\b(official\s*(music)?\s*video|official\s*audio|lyric\s*video|lyrics|visualizer|full\s*album)\b/gi, ' ')
    .replace(/[|•]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLrcLines(lrcText) {
  if (!lrcText) return [];
  const lines = [];
  const regex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;

  for (const rawLine of lrcText.split('\n')) {
    const match = rawLine.trim().match(regex);
    if (!match) continue;

    const min = Number(match[1]);
    const sec = Number(match[2]);
    const msPart = match[3] ? Number(match[3].padEnd(3, '0')) : 0;
    const text = match[4].trim();

    if (text) {
      lines.push({
        time: min * 60 + sec + msPart / 1000,
        text
      });
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

async function fetchLyricsForTrack(rawTitle, durationSec = 0) {
  const cleaned = cleanYouTubeTitle(rawTitle);
  if (!cleaned) {
    return { found: false, synced: false, lines: [], plain: '' };
  }

  const cacheKey = `${cleaned.toLowerCase()}-${Math.round(Number(durationSec) || 0)}`;
  if (lyricsCache.has(cacheKey)) {
    return lyricsCache.get(cacheKey);
  }

  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(cleaned)}`;
    const response = await fetch(url, {
      headers: { 'User-Agent': 'REDWAVE-104.9-Radio/1.0' }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const candidates = await response.json();
    if (!Array.isArray(candidates) || candidates.length === 0) {
      const emptyResult = { found: false, synced: false, lines: [], plain: '' };
      lyricsCache.set(cacheKey, emptyResult);
      return emptyResult;
    }

    // Prioritaskan kandidat yang punya syncedLyrics & durasinya paling mendekati
    const targetDur = Number(durationSec) || 0;
    const sorted = candidates.sort((a, b) => {
      const aHasSync = a.syncedLyrics ? 1 : 0;
      const bHasSync = b.syncedLyrics ? 1 : 0;
      if (bHasSync !== aHasSync) return bHasSync - aHasSync;

      if (targetDur > 0 && a.duration && b.duration) {
        return Math.abs(a.duration - targetDur) - Math.abs(b.duration - targetDur);
      }
      return 0;
    });

    const best = sorted[0];
    const parsedSynced = parseLrcLines(best.syncedLyrics);

    let result;
    if (parsedSynced.length > 0) {
      result = {
        found: true,
        synced: true,
        trackName: best.trackName || cleaned,
        artistName: best.artistName || '',
        lines: parsedSynced,
        plain: best.plainLyrics || ''
      };
    } else if (best.plainLyrics) {
      const plainLines = best.plainLyrics
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text) => ({ time: null, text }));

      result = {
        found: true,
        synced: false,
        trackName: best.trackName || cleaned,
        artistName: best.artistName || '',
        lines: plainLines,
        plain: best.plainLyrics
      };
    } else {
      result = { found: false, synced: false, lines: [], plain: '' };
    }

    // Batasi ukuran cache di RAM maksimal 100 lagu
    if (lyricsCache.size > 100) {
      const firstKey = lyricsCache.keys().next().value;
      lyricsCache.delete(firstKey);
    }
    lyricsCache.set(cacheKey, result);

    return result;
  } catch (err) {
    console.error('[Lyrics Fetch Error]:', err.message);
    return { found: false, synced: false, lines: [], plain: '' };
  }
}

module.exports = { fetchLyricsForTrack };
