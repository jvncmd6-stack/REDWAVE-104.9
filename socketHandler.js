// Handler Socket.io (Antrean, Upvote, Vote Skip, Shoutout & Reactions)
const ALLOWED_REACTIONS = new Set(['🔥', '💔', '🎸', '⚡', '🍷', '💀']);

function registerSocketHandlers({
  io,
  radioState,
  ownerIds,
  getPublicState,
  broadcastState,
  playNextTrack,
  pushShoutout
}) {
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
}

module.exports = { registerSocketHandlers };
