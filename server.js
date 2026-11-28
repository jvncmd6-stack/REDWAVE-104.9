const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const yts = require('yt-search');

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

// Parse OWNER_IDS dari Railway env (pisah koma jika lebih dari satu)
const OWNER_IDS = (process.env.OWNER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

// Auto-DJ playlist cadangan kalau antrean kosong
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
  listeners: new Map(), // socket.id -> { id, name }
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

function playNextTrack() {
  if (trackTimer) {
    clearTimeout(trackTimer);
    trackTimer = null;
  }

  radioState.skipVotes.clear();

  let next = null;
  if (radioState.queue.length > 0) {
    // Urutkan berdasarkan upvotes terbanyak, lalu urutan masuk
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

  // Jadwalkan perpindahan lagu otomatis (+1.5 detik buffer transisi)
  const durationMs = (radioState.currentTrack.duration + 1.5) * 1000;
  trackTimer = setTimeout(() => {
    playNextTrack();
  }, durationMs);
}

// Endpoint pencarian lagu via yt-search (tanpa API key)
app.get('/api/search', async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ results: [] });

  try {
    const searchRes = await yts(q);
    const videos = (searchRes.videos || [])
      .filter((v) => v.seconds > 15 && v.seconds <= 900) // Maksimal 15 menit, hindari live stream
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

io.on('connection', (socket) => {
  radioState.listeners.set(socket.id, {
    id: socket.id,
    tgId: null,
    name: `Anon-${socket.id.slice(0, 4)}`
  });

  // Nyalakan radio otomatis jika belum ada lagu jalan
  if (!radioState.currentTrack) {
    playNextTrack();
  } else {
    socket.emit('state_update', getPublicState());
  }

  broadcastState();

  // Registrasi identitas user (dari Telegram WebApp atau input manual)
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

  // Tambah lagu ke antrean
  socket.on('add_track', (track) => {
    if (!track || !track.videoId || !track.title) return;

    const alreadyQueued = radioState.queue.some((t) => t.videoId === track.videoId);
    if (alreadyQueued) return;

    const user = radioState.listeners.get(socket.id);
    const newItem = {
      id: `${track.videoId}-${Date.now()}`,
      videoId: String(track.videoId),
      title: String(track.title).slice(0, 100),
      duration: Number(track.duration) || 180,
      thumbnail: track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
      requestedBy: user ? user.name : 'Listener',
      upvotes: [socket.id]
    };

    radioState.queue.push(newItem);
    broadcastState();
  });

  // Upvote lagu di antrean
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

  // Vote Skip atau Force Skip (jika OWNER_IDS cocok)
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

  // Kirim pesan titip salam / live shoutout
  socket.on('send_shoutout', (text) => {
    const cleanText = String(text || '').trim().slice(0, 140);
    if (!cleanText) return;

    const user = radioState.listeners.get(socket.id);
    radioState.shoutouts.push({
      id: Date.now(),
      sender: user ? user.name : 'Listener',
      text: cleanText,
      time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    });

    if (radioState.shoutouts.length > 30) {
      radioState.shoutouts.shift();
    }

    broadcastState();
  });

  socket.on('disconnect', () => {
    radioState.listeners.delete(socket.id);
    radioState.skipVotes.delete(socket.id);

    // Cek ulang threshold skip saat ada pendengar keluar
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

// Heartbeat tiap 10 detik untuk menjaga sinkronisasi waktu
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
  console.log(`[PIRATE RADIO] Broadcasting on port ${PORT}`);
});
