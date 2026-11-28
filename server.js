const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const yts = require('yt-search');
const { initTelegramBot } = require('./bot');
const { fetchLyricsForTrack } = require('./lyricsService');
const { registerSocketHandlers } = require('./socketHandler');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : '*',
    methods: ['GET', 'POST']
  }
});

app.use(cors());
app.use(express.json());

// Matikan cache agar Telegram Mobile WebView selalu memuat versi terbaru
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { etag: false, maxAge: 0 }));

const OWNER_IDS = (process.env.OWNER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const AUTO_DJ_QUERIES = [
  { query: 'Hindia Cincin Official Audio', fallbackId: '7J88_k2sV5k', title: 'Hindia - Cincin', duration: 266 },
  { query: 'Nadin Amizah Bertaut Official Audio', fallbackId: 'P027oGJygy0', title: 'Nadin Amizah - Bertaut', duration: 316 },
  { query: 'Chase Atlantic Swim Official Audio', fallbackId: '1-xGerv5FOk', title: 'Chase Atlantic - Swim', duration: 229 },
  { query: 'Sal Priadi Gala Bunga Matahari Official Audio', fallbackId: 'B5bK7tO3n7k', title: 'Sal Priadi - Gala Bunga Matahari', duration: 209 },
  { query: 'NIKI lowkey Official Audio', fallbackId: 'mxyucLe9YE4', title: 'NIKI - lowkey', duration: 171 }
];

const resolvedAutoDjCache = new Map();
const blockedVideoIds = new Set();
let autoDjIndex = 0;
let trackTimer = null;

const radioState = {
  currentTrack: null,
  queue: [],
  skipVotes: new Set(),
  listeners: new Map(),
  shoutouts: []
};

function getPublicState() {
  const listenerCount = radioState.listeners.size;
  const requiredSkips = Math.max(1, Math.floor(listenerCount / 2) + 1);

  return {
    currentTrack: radioState.currentTrack,
    queue: radioState.queue,
    listenerCount,
    skipVotes: radioState.skipVotes.size,
    requiredSkips,
    shoutouts: radioState.shoutouts.slice(-20),
    serverTime: Date.now()
  };
}

function broadcastState() {
  io.emit('state_update', getPublicState());
}

function pushShoutout(senderName, text) {
  const cleanText = String(text || '').trim().slice(0, 160);
  if (!cleanText) return null;

  const entry = {
    id: Date.now() + Math.random(),
    sender: String(senderName || 'Warga').trim().slice(0, 28),
    text: cleanText,
    isDj: false,
    time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  };

  radioState.shoutouts.push(entry);
  if (radioState.shoutouts.length > 40) {
    radioState.shoutouts.shift();
  }

  broadcastState();
  io.emit('new_shoutout', entry);
  return entry;
}

async function resolveNextAutoDjTrack() {
  const preset = AUTO_DJ_QUERIES[autoDjIndex % AUTO_DJ_QUERIES.length];
  autoDjIndex++;

  if (resolvedAutoDjCache.has(preset.query)) {
    const cached = resolvedAutoDjCache.get(preset.query);
    if (!blockedVideoIds.has(cached.videoId)) {
      return cached;
    }
  }

  try {
    const searchRes = await yts(preset.query);
    const valid = (searchRes.videos || []).find(
      (v) => v.seconds > 30 && v.seconds <= 600 && !blockedVideoIds.has(v.videoId)
    );

    if (valid) {
      const trackData = {
        videoId: valid.videoId,
        title: preset.title,
        duration: Number(valid.seconds) || preset.duration,
        thumbnail: valid.thumbnail || `https://i.ytimg.com/vi/${valid.videoId}/hqdefault.jpg`
      };
      resolvedAutoDjCache.set(preset.query, trackData);
      return trackData;
    }
  } catch (err) {
    console.error('[Auto-DJ Resolve Error]:', err.message);
  }

  return {
    videoId: preset.fallbackId,
    title: preset.title,
    duration: preset.duration,
    thumbnail: `https://i.ytimg.com/vi/${preset.fallbackId}/hqdefault.jpg`
  };
}

let tgBot = { notifyNowPlaying: () => {} };

async function playNextTrack() {
  if (trackTimer) {
    clearTimeout(trackTimer);
    trackTimer = null;
  }

  radioState.skipVotes.clear();

  let next = null;
  if (radioState.queue.length > 0) {
    radioState.queue.sort((a, b) => b.upvotes.length - a.upvotes.length);
    next = radioState.queue.shift();
  } else {
    const autoTrack = await resolveNextAutoDjTrack();
    next = {
      id: `autodj-${Date.now()}`,
      videoId: autoTrack.videoId,
      title: autoTrack.title,
      duration: autoTrack.duration,
      thumbnail: autoTrack.thumbnail,
      requestedBy: 'AUTO-DJ',
      upvotes: []
    };
  }

  radioState.currentTrack = {
    ...next,
    startedAt: Date.now()
  };

  broadcastState();
  tgBot.notifyNowPlaying(radioState.currentTrack, radioState.queue.length);

  const durationMs = (radioState.currentTrack.duration + 1.5) * 1000;
  trackTimer = setTimeout(() => {
    playNextTrack();
  }, durationMs);
}

function reportUnplayableVideo(videoId) {
  if (!videoId || !radioState.currentTrack) return;
  if (radioState.currentTrack.videoId !== videoId) return;

  console.log(`[REDWAVE] Video ${videoId} diblokir embed, otomatis ganti kaset...`);
  blockedVideoIds.add(videoId);
  playNextTrack();
}

tgBot = initTelegramBot({
  radioState,
  broadcastState,
  getPublicState,
  playNextTrack,
  pushShoutout
});

registerSocketHandlers({
  io,
  radioState,
  ownerIds: OWNER_IDS,
  getPublicState,
  broadcastState,
  playNextTrack,
  reportUnplayableVideo
});

app.get('/api/search', async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ results: [] });

  try {
    const searchRes = await yts(q);
    const videos = (searchRes.videos || [])
      .filter((v) => v.seconds > 15 && v.seconds <= 900 && !blockedVideoIds.has(v.videoId))
      .slice(0, 8)
      .map((v) => ({
        videoId: v.videoId,
        title: v.title,
        duration: v.seconds,
        timestamp: v.timestamp,
        thumbnail: v.thumbnail,
        author: v.author?.name || 'Unknown'
      }));

    res.json({ results: videos });
  } catch (err) {
    console.error('[Search Error]:', err.message);
    res.status(500).json({ error: 'Gagal mencari lagu' });
  }
});

app.get('/api/lyrics', async (req, res) => {
  const title = (req.query.title || '').trim();
  const duration = Number(req.query.duration) || 0;
  if (!title) return res.json({ found: false, synced: false, lines: [] });

  const data = await fetchLyricsForTrack(title, duration);
  res.json(data);
});

setInterval(() => {
  if (radioState.currentTrack) {
    io.emit('time_sync', {
      videoId: radioState.currentTrack.videoId,
      startedAt: radioState.currentTrack.startedAt,
      serverTime: Date.now()
    });
  }
}, 10000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`[REDWAVE 104.9] Broadcasting on port ${PORT}`);
});
