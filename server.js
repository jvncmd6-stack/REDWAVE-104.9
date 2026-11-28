const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const yts = require('yt-search');
const { initTelegramBot } = require('./bot');
const { fetchLyricsForTrack } = require('./lyricsService');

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

const ALLOWED_REACTIONS = new Set(['🔥', '💔', '🎸', '⚡', '🍷', '💀']);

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

// Endpoint Lirik Otomatis (Synced LRC / Plain Lyrics)
app.get('/api/lyrics', async (req, res) => {
  const title = (req.query.title || '').trim();
  const duration = Number(req.query.duration) || 0;
  if (!title) return res.json({ found: false, synced: false, lines: [] });

  const data = await fetchLyricsForTrack(title, duration);
  res.json(data);
});

io.on('connection', (socket) => {
  radioState.listeners.set(socket.id, {
    id: socket.id,
    tgId: null,
    name: `Anon-${socket.id.slice(0, 4)}`
  });

  if (!radioState.currentTrack) {
    playNextTrack();
  } else {
    socket.emit('state_update', getPublicState());
  }

  broadcastState();

  socket.on('register_user', (payload = {}) => {
    const cleanName = String(payload.name || '').trim().slice(0, 24);
    const tgId = payload.tgId ? String(payload.tgId).trim() : null;

    radioState.listeners.set(socket.id, {
      id: socket.id,
      tgId,
      name: cleanName || `Anon-${socket.id.slice(0, 4)}`
    });
    broadcastState();
  });

  socket.on('add_track', (track) => {
    if (!track || !track.videoId || !track.title) return;

    const alreadyQueued = radioState.queue.some((t) => t.videoId === track.videoId);
    if (alreadyQueued) return;

    const user = radioState.listeners.get(socket.id);
    radioState.queue.push({
      id: `${track.videoId}-${Date.now()}`,
      videoId: String(track.videoId),
      title: String(track.title).slice(0, 100),
      duration: Number(track.duration) || 180,
      thumbnail: track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
      requestedBy: user ? user.name : 'Listener',
      upvotes: [socket.id]
    });

    broadcastState();
  });

  socket.on('toggle_upvote', (trackId) => {
    const item = radioState.queue.find((t) => t.id === trackId);
    if (!item) return;

    const idx = item.upvotes.indexOf(socket.id);
    if (idx === -1) {
      item.upvotes.push(socket.id);
    } else {
      item.upvotes.splice(idx, 1);
    }

    radioState.queue.sort((a, b) => b.upvotes.length - a.upvotes.length);
    broadcastState();
  });

  socket.on('vote_skip', () => {
    const user = radioState.listeners.get(socket.id);
    const isOwner = user && user.tgId && OWNER_IDS.includes(user.tgId);

    if (isOwner) {
      playNextTrack();
      return;
    }

    if (radioState.skipVotes.has(socket.id)) {
      radioState.skipVotes.delete(socket.id);
    } else {
      radioState.skipVotes.add(socket.id);
    }

    const listenerCount = radioState.listeners.size;
    const requiredSkips = Math.max(1, Math.floor(listenerCount / 2) + 1);

    if (radioState.skipVotes.size >= requiredSkips) {
      playNextTrack();
    } else {
      broadcastState();
    }
  });

  socket.on('send_shoutout', (text) => {
    const user = radioState.listeners.get(socket.id);
    pushShoutout(user ? user.name : 'Listener', text);
  });

  socket.on('send_reaction', (emoji) => {
    const cleanEmoji = String(emoji || '').trim();
    if (!ALLOWED_REACTIONS.has(cleanEmoji)) return;

    io.emit('emoji_reaction', {
      emoji: cleanEmoji,
      id: `${socket.id}-${Date.now()}`
    });
  });

  socket.on('disconnect', () => {
    radioState.listeners.delete(socket.id);
    radioState.skipVotes.delete(socket.id);

    const listenerCount = radioState.listeners.size;
    if (listenerCount > 0) {
      const requiredSkips = Math.max(1, Math.floor(listenerCount / 2) + 1);
      if (radioState.skipVotes.size >= requiredSkips) {
        playNextTrack();
        return;
      }
    }

    broadcastState();
  });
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
