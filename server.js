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
app.use(express.static(path.join(__dirname, 'public')));

const OWNER_IDS = (process.env.OWNER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const AUTO_DJ_POOL = [
  { videoId: '7J88_k2sV5k', title: 'Hindia - Cincin (Official Lyric Video)', duration: 266, requestedBy: 'AUTO-DJ' },
  { videoId: 'P027oGJygy0', title: 'Nadin Amizah - Bertaut (Official Music Video)', duration: 316, requestedBy: 'AUTO-DJ' },
  { videoId: '1-xGerv5FOk', title: 'Chase Atlantic - Swim (Official Music Video)', duration: 229, requestedBy: 'AUTO-DJ' },
  { videoId: 'B5bK7tO3n7k', title: 'Sal Priadi - Gala Bunga Matahari', duration: 209, requestedBy: 'AUTO-DJ' }
];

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
    shoutouts: radioState.shoutouts.slice(-15),
    serverTime: Date.now()
  };
}

function broadcastState() {
  io.emit('state_update', getPublicState());
}

function pushShoutout(senderName, text) {
  const cleanText = String(text || '').trim().slice(0, 140);
  if (!cleanText) return null;

  const shoutoutEntry = {
    id: Date.now(),
    sender: String(senderName || 'Warga').trim().slice(0, 24),
    text: cleanText,
    time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  };

  radioState.shoutouts.push(shoutoutEntry);
  if (radioState.shoutouts.length > 30) {
    radioState.shoutouts.shift();
  }

  broadcastState();
  io.emit('new_shoutout', shoutoutEntry);
  return shoutoutEntry;
}

let tgBot = { notifyNowPlaying: () => {} };

function playNextTrack() {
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
    const fallback = AUTO_DJ_POOL[autoDjIndex % AUTO_DJ_POOL.length];
    autoDjIndex++;
    next = {
      id: `autodj-${Date.now()}`,
      videoId: fallback.videoId,
      title: fallback.title,
      duration: fallback.duration,
      thumbnail: `https://i.ytimg.com/vi/${fallback.videoId}/hqdefault.jpg`,
      requestedBy: fallback.requestedBy,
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
  pushShoutout
});

app.get('/api/search', async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ results: [] });

  try {
    const searchRes = await yts(q);
    const videos = (searchRes.videos || [])
      .filter((v) => v.seconds > 15 && v.seconds <= 900)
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
