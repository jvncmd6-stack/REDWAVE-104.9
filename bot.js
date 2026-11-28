const TelegramBot = require('node-telegram-bot-api');
const yts = require('yt-search');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>');
}

function formatDuration(sec) {
  const clean = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function initTelegramBot({ radioState, broadcastState, getPublicState, playNextTrack, pushShoutout }) {
  const token = (process.env.BOT_TOKEN || '').trim();
  const webAppUrl = (process.env.WEBAPP_URL || '').trim();
  const miniAppLink = (process.env.MINIAPP_LINK || webAppUrl).trim();
  const notifyAutoDj = process.env.NOTIFY_AUTODJ === 'true';

  const groupIds = (process.env.GROUP_ID || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  const ownerIds = (process.env.OWNER_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  if (!token) {
    console.log('[MAS BRIAN BOT] BOT_TOKEN belum diisi, modul bot dilewati.');
    return { notifyNowPlaying: () => {} };
  }

  const bot = new TelegramBot(token, { polling: true });
  console.log(`[MAS BRIAN BOT] Aktif jagain frekuensi REDWAVE 104.9 (${groupIds.length} grup terdaftar).`);

  function isOwner(userId) {
    return userId && ownerIds.includes(String(userId));
  }

  function getSenderLabel(from) {
    if (!from) return 'Warga Tele';
    return from.username ? `@${from.username}` : (from.first_name || 'Warga Tele');
  }

  function buildDeckKeyboard(chatType, includeSkipBtn = false) {
    const rows = [];

    if (chatType === 'private' && webAppUrl) {
      rows.push([{ text: '📻 BUKA DECK REDWAVE 104.9', web_app: { url: webAppUrl } }]);
    } else if (miniAppLink || webAppUrl) {
      rows.push([{ text: '📻 BUKA DECK REDWAVE 104.9', url: miniAppLink || webAppUrl }]);
    }

    if (includeSkipBtn) {
      const state = getPublicState();
      rows.push([
        {
          text: `⏭ VOTE SKIP (${state.skipVotes}/${state.requiredSkips})`,
          callback_data: 'tg_vote_skip'
        }
      ]);
    }

    return rows.length ? { inline_keyboard: rows } : undefined;
  }

  function processSkipVote(userId) {
    if (isOwner(userId)) {
      playNextTrack();
      return { skipped: true, forced: true };
    }

    const voterKey = `tg-${userId}`;
    if (radioState.skipVotes.has(voterKey)) {
      radioState.skipVotes.delete(voterKey);
      broadcastState();
      return { skipped: false, removed: true };
    }

    radioState.skipVotes.add(voterKey);
    const state = getPublicState();

    if (radioState.skipVotes.size >= state.requiredSkips) {
      playNextTrack();
      return { skipped: true, forced: false };
    }

    broadcastState();
    return { skipped: false, removed: false };
  }

  // /start, /radio, /now — Cek siaran yang lagi jalan
  bot.onText(/^\/(start|radio|now)(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    const userName = msg.from?.first_name ? escapeHtml(msg.from.first_name) : 'bro';
    const track = state.currentTrack;

    const nowTitle = track ? escapeHtml(track.title) : 'Belum ada sinyal';
    const nowReq = track ? escapeHtml(track.requestedBy) : '-';
    const elapsed = track ? Math.min(track.duration, (Date.now() - track.startedAt) / 1000) : 0;
    const timeInfo = track ? `${formatDuration(elapsed)} / ${formatDuration(track.duration)}` : '00:00';

    const text =
      `Yo ${userName}! Gua <b>Mas Brian</b>, operator frekuensi <b>REDWAVE 104.9</b> 📻\n\n` +
      `🎵 <b>Lagi Muter:</b> ${nowTitle}\n` +
      `⏱ <b>Durasi:</b> ${timeInfo}\n` +
      `🎙 <b>Request dari:</b> ${nowReq}\n` +
      `🎧 <b>Warga Nyimak:</b> ${state.listenerCount} orang\n` +
      `📋 <b>Antrean:</b> ${state.queue.length} lagu\n\n` +
      `<b>Command Cepat:</b>\n` +
      `• <code>/req judul lagu</code> — masukin lagu ke antrean\n` +
      `• <code>/salam pesan</code> — titip salam (dibacain langsung di web)\n` +
      `• <code>/queue</code> — cek urutan lagu berikutnya\n` +
      `• <code>/skip</code> — vote ganti lagu`;

    bot.sendMessage(msg.chat.id, text, {
      parse_mode: 'HTML',
      reply_markup: buildDeckKeyboard(msg.chat.type, Boolean(track))
    }).catch((err) => console.error('[MAS BRIAN Send Error]:', err.message));
  });

  // /queue — Cek antrean lagu
  bot.onText(/^\/queue(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    if (!state.queue.length) {
      return bot.sendMessage(
        msg.chat.id,
        '📭 Antrean masih kosong nih, bro. Sekarang lagi muter playlist Auto-DJ. Ketik <code>/req judul lagu</code> buat ngisi!',
        { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type, false) }
      ).catch(() => {});
    }

    const lines = state.queue
      .slice(0, 10)
      .map((t, i) => `${i + 1}. <b>${escapeHtml(t.title)}</b> (▲${t.upvotes.length} • ${escapeHtml(t.requestedBy)})`)
      .join('\n');

    bot.sendMessage(
      msg.chat.id,
      `📋 <b>ANTREAN REDWAVE 104.9 (${state.queue.length} lagu):</b>\n\n${lines}\n\n` +
      `Mau lagunya naik ke atas? Buka deck-nya terus kasih ▲ upvote!`,
      { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type, false) }
    ).catch(() => {});
  });

  // /req <judul lagu> — Tambah lagu ke antrean
  bot.onText(/^\/req(?:@\w+)?(?:\s+(.+))?$/i, async (msg, match) => {
    const query = (match[1] || '').trim();
    if (!query) {
      return bot.sendMessage(
        msg.chat.id,
        'Judul lagunya mana bro? Ketik gini:\n<code>/req Hindia Cincin</code>',
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    const senderName = getSenderLabel(msg.from);
    const waitMsg = await bot
      .sendMessage(msg.chat.id, `🔎 Bentar ya, Mas Brian cariin kasetnya: <i>${escapeHtml(query)}</i>...`, {
        parse_mode: 'HTML'
      })
      .catch(() => null);

    try {
      const searchRes = await yts(query);
      const track = (searchRes.videos || []).find((v) => v.seconds > 15 && v.seconds <= 900);

      if (!track) {
        if (waitMsg) {
          return bot.editMessageText(
            '❌ Kasetnya nggak ketemu nih atau durasinya kepanjangan (maks 15 menit). Coba judul lain ya!',
            { chat_id: msg.chat.id, message_id: waitMsg.message_id }
          ).catch(() => {});
        }
        return;
      }

      const duplicate = radioState.queue.some((item) => item.videoId === track.videoId);
      if (duplicate) {
        if (waitMsg) {
          return bot.editMessageText(
            `⚠️ Lagu <b>${escapeHtml(track.title)}</b> udah ada di antrean cuy! Buka deck terus kasih ▲ upvote aja biar cepet muter.`,
            {
              chat_id: msg.chat.id,
              message_id: waitMsg.message_id,
              parse_mode: 'HTML',
              reply_markup: buildDeckKeyboard(msg.chat.type, false)
            }
          ).catch(() => {});
        }
        return;
      }

      radioState.queue.push({
        id: `${track.videoId}-${Date.now()}`,
        videoId: track.videoId,
        title: track.title.slice(0, 100),
        duration: Number(track.seconds) || 180,
        thumbnail: track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
        requestedBy: senderName,
        upvotes: [`tg-${msg.from?.id || Date.now()}`]
      });

      broadcastState();

      const position = radioState.queue.length;
      const doneText =
        `✅ <b>MASUK ANTREAN (#${position})!</b>\n` +
        `🎵 ${escapeHtml(track.title)} (${escapeHtml(track.timestamp)})\n` +
        `🎙 Request dari: ${escapeHtml(senderName)}\n\n` +
        `Mantap, tinggal tunggu giliran muter di deck!`;

      if (waitMsg) {
        await bot.editMessageText(doneText, {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id,
          parse_mode: 'HTML',
          reply_markup: buildDeckKeyboard(msg.chat.type, false)
        }).catch(() => {});
      }
    } catch (err) {
      console.error('[MAS BRIAN /req Error]:', err.message);
      if (waitMsg) {
        bot.editMessageText('⚠️ Sinyal lagi gangguan pas nyari lagu, coba ulang bentar lagi ya bro.', {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id
        }).catch(() => {});
      }
    }
  });

  // /salam <pesan> — Kirim shoutout dari grup/PM langsung ke ticker & TTS web
  bot.onText(/^\/(salam|shoutout)(?:@\w+)?(?:\s+(.+))?$/i, (msg, match) => {
    const text = (match[2] || '').trim();
    if (!text) {
      return bot.sendMessage(
        msg.chat.id,
        'Mau nitip salam apa nih? Ketik gini:\n<code>/salam semangat nugas buat warga bandung!</code>',
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    const senderName = getSenderLabel(msg.from);
    pushShoutout(senderName, text);

    bot.sendMessage(
      msg.chat.id,
      `🎙 <b>Salam masuk ke deck!</b> Pesan dari <b>${escapeHtml(senderName)}</b> langsung ditayangin & dibacain di web REDWAVE 104.9.`,
      { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type, false) }
    ).catch(() => {});
  });

  // /skip — Vote skip dari chat Telegram
  bot.onText(/^\/skip(?:@\w+)?$/i, (msg) => {
    if (!radioState.currentTrack) return;
    const res = processSkipVote(msg.from?.id);

    if (res.skipped) {
      const info = res.forced
        ? '⚡ <b>Owner Force Skip!</b> Langsung ganti kaset berikutnya...'
        : '⏭ <b>Vote Skip tercapai!</b> Kaset diganti ke antrean berikutnya...';
      return bot.sendMessage(msg.chat.id, info, { parse_mode: 'HTML' }).catch(() => {});
    }

    const state = getPublicState();
    const statusText = res.removed
      ? `↩️ Vote skip lo ditarik (${state.skipVotes}/${state.requiredSkips}).`
      : `⏭ Vote skip masuk (${state.skipVotes}/${state.requiredSkips}). Kurang ${state.requiredSkips - state.skipVotes} suara lagi buat ganti lagu.`;

    bot.sendMessage(msg.chat.id, statusText, { parse_mode: 'HTML' }).catch(() => {});
  });

  // Admin Only: /forceskip & /clearqueue
  bot.onText(/^\/forceskip(?:@\w+)?$/i, (msg) => {
    if (!isOwner(msg.from?.id)) {
      return bot.sendMessage(msg.chat.id, '⛔ Khusus operator utama (Owner) aja bro. Pakai /skip buat voting ya.').catch(() => {});
    }
    playNextTrack();
    bot.sendMessage(msg.chat.id, '⚡ <b>Force Skip!</b> Langsung lanjut kaset berikutnya.', { parse_mode: 'HTML' }).catch(() => {});
  });

  bot.onText(/^\/clearqueue(?:@\w+)?$/i, (msg) => {
    if (!isOwner(msg.from?.id)) {
      return bot.sendMessage(msg.chat.id, '⛔ Khusus operator utama (Owner) aja bro.').catch(() => {});
    }
    radioState.queue.length = 0;
    broadcastState();
    bot.sendMessage(msg.chat.id, '🧹 Daftar antrean udah dikosongin bersih.', { parse_mode: 'HTML' }).catch(() => {});
  });

  // Handler tombol inline Vote Skip di pesan grup
  bot.on('callback_query', (query) => {
    if (query.data !== 'tg_vote_skip') return;

    const res = processSkipVote(query.from?.id);
    const state = getPublicState();

    if (res.skipped) {
      bot.answerCallbackQuery(query.id, { text: 'Lagu berhasil di-skip!' }).catch(() => {});
      bot.editMessageReplyMarkup(
        buildDeckKeyboard('supergroup', false) || { inline_keyboard: [] },
        { chat_id: query.message.chat.id, message_id: query.message.message_id }
      ).catch(() => {});
      return;
    }

    const alertMsg = res.removed
      ? `Vote dibatalkan (${state.skipVotes}/${state.requiredSkips})`
      : `Vote skip masuk (${state.skipVotes}/${state.requiredSkips})`;

    bot.answerCallbackQuery(query.id, { text: alertMsg }).catch(() => {});
    bot.editMessageReplyMarkup(
      buildDeckKeyboard('supergroup', true) || { inline_keyboard: [] },
      { chat_id: query.message.chat.id, message_id: query.message.message_id }
    ).catch(() => {});
  });

  bot.on('polling_error', (err) => {
    console.error('[MAS BRIAN Polling]:', err.message);
  });

  // Notif otomatis ke semua grup terdaftar tiap lagu baru mulai diputar
  function notifyNowPlaying(track, queueLength) {
    if (!groupIds.length || !track) return;
    if (!notifyAutoDj && track.requestedBy === 'AUTO-DJ') return;

    const text =
      `🔴 <b>MAS BRIAN ON AIR // REDWAVE 104.9</b>\n\n` +
      `Ganti kaset cuy! Sekarang lagi muter:\n` +
      `🎵 <b>${escapeHtml(track.title)}</b>\n` +
      `🎙 Request dari: <b>${escapeHtml(track.requestedBy)}</b>\n` +
      `📋 Sisa antrean: ${queueLength} lagu\n\n` +
      `Merapat ke deck atau titip salam pakai <code>/salam pesan</code>!`;

    const markup = buildDeckKeyboard('supergroup', true);

    for (const chatId of groupIds) {
      bot.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        reply_markup: markup
      }).catch((err) => console.error(`[MAS BRIAN Group Notif Error (${chatId})]:`, err.message));
    }
  }

  return { notifyNowPlaying };
}

module.exports = { initTelegramBot };
