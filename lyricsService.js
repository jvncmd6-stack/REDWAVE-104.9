// Pencarian Lirik Sinkron (LRCLIB) dengan pembersih judul YouTube otomatis
const lyricsCache = new Map();

function cleanYouTubeTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/\(official.*?\)|\[official.*?\]/gi, '')
    .replace(/\(lyric.*?\)|\[lyric.*?\]/gi, '')
    .replace(/\(lirik.*?\)|\[lirik.*?\]/gi, '')
    .replace(/\(audio.*?\)|\[audio.*?\]/gi, '')
    .replace(/\(mv\)|\[mv\]|\(music video\)|\[music video\]/gi, '')
    .replace(/\(hd\)|\[hd\]|\(4k\)|\[4k\]/gi, '')
    .replace(/\|.*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseArtistAndTrack(cleanTitle) {
  const parts = cleanTitle.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    return {
      artist: parts[0].replace(/feat\..*|ft\..*/gi, '').trim(),
      track: parts.slice(1).join(' - ').replace(/\(.*?\)|\[.*?\]/g, '').trim()
    };
  }
  return { artist: '', track: cleanTitle.replace(/\(.*?\)|\[.*?\]/g, '').trim() };
}

function parseLrcLines(lrcText) {
  if (!lrcText) return [];
  const lines = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)/;

  for (const rawLine of lrcText.split('\n')) {
    const match = rawLine.match(regex);
    if (!match) continue;

    const min = Number(match[1]);
    const sec = Number(match[2]);
    const msPart = (match[3] || '0').padEnd(3, '0').slice(0, 3);
    const timeSec = min * 60 + sec + Number(msPart) / 1000;
    const text = match[4].trim();

    if (text) {
      lines.push({ time: Number(timeSec.toFixed(2)), text });
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

async function fetchLyricsForTrack(rawTitle, durationSec = 0) {
  const cleanTitle = cleanYouTubeTitle(rawTitle);
  const cacheKey = `${cleanTitle.toLowerCase()}:${Math.round(durationSec)}`;
  if (lyricsCache.has(cacheKey)) {
    return lyricsCache.get(cacheKey);
  }

  const { artist, track } = parseArtistAndTrack(cleanTitle);

  try {
    let bestMatch = null;

    // 1. Coba endpoint presisi jika format "Artis - Judul" terdeteksi
    if (artist && track) {
      const getUrl = new URL('https://lrclib.net/api/get');
      getUrl.searchParams.set('artist_name', artist);
      getUrl.searchParams.set('track_name', track);
      if (durationSec > 0) getUrl.searchParams.set('duration', String(Math.round(durationSec)));

      const res = await fetch(getUrl.toString(), {
        headers: { 'User-Agent': 'REDWAVE-104.9/1.2 (https://github.com)' }
      });
      if (res.ok) {
        bestMatch = await res.json();
      }
    }

    // 2. Fallback ke pencarian umum LRCLIB (prioritaskan yang punya syncedLyrics)
    if (!bestMatch || (!bestMatch.syncedLyrics && !bestMatch.plainLyrics)) {
      const searchUrl = new URL('https://lrclib.net/api/search');
      searchUrl.searchParams.set('q', artist && track ? `${artist} ${track}` : cleanTitle);

      const searchRes = await fetch(searchUrl.toString(), {
        headers: { 'User-Agent': 'REDWAVE-104.9/1.2 (https://github.com)' }
      });

      if (searchRes.ok) {
        const list = await searchRes.json();
        if (Array.isArray(list) && list.length > 0) {
          bestMatch =
            list.find((item) => item.syncedLyrics && (!durationSec || Math.abs(item.duration - durationSec) <= 12)) ||
            list.find((item) => item.syncedLyrics) ||
            list.find((item) => item.plainLyrics) ||
            null;
        }
      }
    }

    if (!bestMatch) {
      const empty = { found: false, synced: false, lines: [] };
      lyricsCache.set(cacheKey, empty);
      return empty;
    }

    const syncedLines = parseLrcLines(bestMatch.syncedLyrics);
    if (syncedLines.length > 0) {
      const result = { found: true, synced: true, lines: syncedLines };
      lyricsCache.set(cacheKey, result);
      return result;
    }

    const plainLines = String(bestMatch.plainLyrics || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((text) => ({ time: null, text }));

    const result = {
      found: plainLines.length > 0,
      synced: false,
      lines: plainLines
    };
    lyricsCache.set(cacheKey, result);
    return result;
  } catch (err) {
    console.error('[Lyrics Fetch Error]:', err.message);
    return { found: false, synced: false, lines: [] };
  }
}

module.exports = { fetchLyricsForTrack };
