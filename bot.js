const TelegramBot = require('node-telegram-bot-api');
const yts = require('yt-search');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function initTelegramBot({ radioState, broadcastState, getPublicState }) {
  const token = (process.env.BOT_TOKEN || '').trim();
  const groupId = (process.env.GROUP_ID || '').trim();
  const webAppUrl = (process.env.WEBAPP_URL || '').trim();
  const miniAppLink = (process.env.MINIAPP_LINK || webAppUrl).trim();
  const notifyAutoDj = process.env.NOTIFY_AUTODJ === 'true';

  if (!token) {
    console.log('[REDWAVE BOT] BOT_TOKEN tidak diatur, modul bot dilewati.');
    return { notifyNowPlaying: () => {} };
  }

  const bot = new TelegramBot(token, { polling: true });
  console.log('[REDWAVE BOT] Bot aktif (polling mode, tanpa string session).');

  // Keyboard otomatis menyesuaikan private chat (WebApp) vs grup (URL/t.me link)
  function buildDeckKeyboard(chatType) {
    if (!webAppUrl && !miniAppLink) return undefined;

    if (chatType === 'private' && webAppUrl) {
      return {
        inline_keyboard: [[{ text: '📻 BUKA DECK REDWAVE 104.9', web_app: { url: webAppUrl } }]]
      };
    }

    const targetUrl = miniAppLink || webAppUrl;
    return {
      inline_keyboard: [[{ text: '📻 BUKA DECK REDWAVE 104.9', url: targetUrl }]]
    };
  }

  // Command /start & /radio
  bot.onText(/^\/(start|radio)(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    const nowTitle = state.currentTrack ? escapeHtml(state.currentTrack.title) : 'Belum ada sinyal';
    const nowReq = state.currentTrack ? escapeHtml(state.currentTrack.requestedBy) : '-';

    const text =
      `<b>REDWAVE 104.9 // PIRATE BROADCAST</b>\n\n` +
      `🎵 <b>Now Playing:</b> ${nowTitle}\n` +
      `🎙 <b>Request by:</b> ${nowReq}\n` +
      `🎧 <b>Pendengar Aktif:</b> ${state.listenerCount} orang\n` +
      `📋 <b>Antrean:</b> ${state.queue.length} lagu\n\n` +
      `Ketik <code>/req judul lagu</code> buat masukin lagu ke antrean.`;

    bot.sendMessage(msg.chat.id, text, {
      parse_mode: 'HTML',
      reply_markup: buildDeckKeyboard(msg.chat.type)
    }).catch((err) => console.error('[BOT Send Error]:', err.message));
  });

  // Command /queue (cek daftar antrean singkat)
  bot.onText(/^\/queue(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    if (!state.queue.length) {
      return bot.sendMessage(
        msg.chat.id,
        '📭 Antrean masih kosong. Ketik <code>/req judul lagu</code> untuk request!',
        { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type) }
      ).catch(() => {});
    }

    const lines = state.queue
      .slice(0, 10)
      .map((t, i) => `${i + 1}. <b>${escapeHtml(t.title)}</b> (▲${t.upvotes.length} • ${escapeHtml(t.requestedBy)})`)
      .join('\n');

    bot.sendMessage(
      msg.chat.id,
      `📋 <b>ANTREAN REDWAVE 104.9 (${state.queue.length} lagu):</b>\n\n${lines}`,
      { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type) }
    ).catch(() => {});
  });

  // Command /req <judul lagu>
  bot.onText(/^\/req(?:@\w+)?(?:\s+(.+))?$/i, async (msg, match) => {
    const query = (match[1] || '').trim();
    if (!query) {
      return bot.sendMessage(
        msg.chat.id,
        'Format: <code>/req judul lagu - artis</code>\nContoh: <code>/req Hindia Cincin</code>',
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    const senderName = msg.from?.username
      ? `@${msg.from.username}`
      : (msg.from?.first_name || 'Warga Tele');

    const waitMsg = await bot
      .sendMessage(msg.chat.id, `🔎 Mencari frekuensi untuk: <i>${escapeHtml(query)}</i>...`, {
        parse_mode: 'HTML'
      })
      .catch(() => null);

    try {
      const searchRes = await yts(query);
      const track = (searchRes.videos || []).find((v) => v.seconds > 15 && v.seconds <= 900);

      if (!track) {
        if (waitMsg) {
          return bot.editMessageText('❌ Lagu tidak ditemukan atau durasi melebihi 15 menit.', {
            chat_id: msg.chat.id,
            message_id: waitMsg.message_id
          }).catch(() => {});
        }
        return;
      }

      const duplicate = radioState.queue.some((item) => item.videoId === track.videoId);
      if (duplicate) {
        if (waitMsg) {
          return bot.editMessageText(`⚠️ <b>${escapeHtml(track.title)}</b> sudah ada di dalam antrean.`, {
            chat_id: msg.chat.id,
            message_id: waitMsg.message_id,
            parse_mode: 'HTML'
          }).catch(() => {});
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
        `✅ <b>MASUK ANTREAN (#${position})</b>\n` +
        `🎵 ${escapeHtml(track.title)} (${escapeHtml(track.timestamp)})\n` +
        `🎙 Request by: ${escapeHtml(senderName)}`;

      if (waitMsg) {
        await bot.editMessageText(doneText, {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id,
          parse_mode: 'HTML',
          reply_markup: buildDeckKeyboard(msg.chat.type)
        }).catch(() => {});
      }
    } catch (err) {
      console.error('[BOT /req Error]:', err.message);
      if (waitMsg) {
        bot.editMessageText('⚠️ Gagal mencari lagu, coba lagi sebentar.', {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id
        }).catch(() => {});
      }
    }
  });

  bot.on('polling_error', (err) => {
    console.error('[REDWAVE BOT Polling]:', err.message);
  });

  // Fungsi dipanggil server.js tiap lagu baru mulai diputar
  function notifyNowPlaying(track, queueLength) {
    if (!groupId || !track) return;
    if (!notifyAutoDj && track.requestedBy === 'AUTO-DJ') return;

    const text =
      `🔴 <b>NOW ON AIR // REDWAVE 104.9</b>\n\n` +
      `🎵 <b>${escapeHtml(track.title)}</b>\n` +
      `🎙 Request by: <b>${escapeHtml(track.requestedBy)}</b>\n` +
      `📋 Sisa antrean: ${queueLength} lagu`;

    bot.sendMessage(groupId, text, {
      parse_mode: 'HTML',
      reply_markup: buildDeckKeyboard('supergroup')
    }).catch((err) => console.error('[BOT Group Notif Error]:', err.message));
  }

  return { notifyNowPlaying };
}

module.exports = { initTelegramBot };
