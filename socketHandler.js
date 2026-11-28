// Handler Socket.io (Antrean, Upvote, Vote Skip, Live Chat, Sapaan Mas Brian & Auto-Skip Unplayable)
const ALLOWED_REACTIONS = new Set(['🔥', '💔', '🎸', '⚡', '🍷', '💀']);

const BRIAN_GREETINGS = [
  (name) => `Yo ${name}, selamat datang di REDWAVE 104.9! Duduk santai, nikmatin frekuensinya.`,
  (name) => `Masuk frekuensi! Halo ${name}, Mas Brian di sini. Mau request lagu tinggal cari di sebelah ya.`,
  (name) => `Sip, ${name} baru aja merapat ke 104.9 FM. Selamat menikmati siaran bareng warga!`
];

function registerSocketHandlers({
  io,
  radioState,
  ownerIds,
  getPublicState,
  broadcastState,
  playNextTrack,
  reportUnplayableVideo
}) {
  const greetedSockets = new Set();

  function appendChatEntry(sender, text, isDj = false) {
    const cleanText = String(text || '').trim().slice(0, 160);
    if (!cleanText) return null;

    const entry = {
      id: Date.now() + Math.random(),
      sender: String(sender || 'Warga').trim().slice(0, 28),
      text: cleanText,
      isDj: Boolean(isDj),
      time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    };

    radioState.shoutouts.push(entry);
    if (radioState.shoutouts.length > 40) {
      radioState.shoutouts.shift();
    }

    broadcastState();
    return entry;
  }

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

    socket.on('join_broadcast', (payload = {}) => {
      if (greetedSockets.has(socket.id)) return;
      greetedSockets.add(socket.id);

      const user = radioState.listeners.get(socket.id);
      const displayName = String(payload.name || user?.name || 'Warga').trim().slice(0, 24);
      const template = BRIAN_GREETINGS[Math.floor(Math.random() * BRIAN_GREETINGS.length)];
      const replyText = template(displayName);

      appendChatEntry('Mas Brian (DJ)', replyText, true);
      socket.emit('brian_greeting', { name: displayName, text: replyText });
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
      const isOwner = user && user.tgId && ownerIds.includes(user.tgId);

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

    // Laporan otomatis jika video YouTube kena blokir embed di browser
    socket.on('report_unplayable', (videoId) => {
      if (typeof reportUnplayableVideo === 'function') {
        reportUnplayableVideo(String(videoId || '').trim());
      }
    });

    socket.on('send_shoutout', (text) => {
      const user = radioState.listeners.get(socket.id);
      appendChatEntry(user ? user.name : 'Listener', text, false);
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
      greetedSockets.delete(socket.id);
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
}

module.exports = { registerSocketHandlers };
