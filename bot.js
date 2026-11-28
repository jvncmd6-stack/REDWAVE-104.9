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
    console.log('[MAS BRIAN BOT] BOT_TOKEN belum diisi, modul bot dilewati.');
    return { notifyNowPlaying: () => {} };
  }

  const bot = new TelegramBot(token, { polling: true });
  console.log('[MAS BRIAN BOT] Siap jagain frekuensi REDWAVE 104.9.');

  function buildDeckKeyboard(chatType) {
    if (!webAppUrl && !miniAppLink) return undefined;

    if (chatType === 'private' && webAppUrl) {
      return {
        inline_keyboard: [[{ text: '📻 GAS MASUK DECK REDWAVE 104.9', web_app: { url: webAppUrl } }]]
      };
    }

    const targetUrl = miniAppLink || webAppUrl;
    return {
      inline_keyboard: [[{ text: '📻 GAS MASUK DECK REDWAVE 104.9', url: targetUrl }]]
    };
  }

  // Opening /start & cek status /radio
  bot.onText(/^\/(start|radio)(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    const userName = msg.from?.first_name ? escapeHtml(msg.from.first_name) : 'bro';
    const nowTitle = state.currentTrack ? escapeHtml(state.currentTrack.title) : 'Belum ada sinyal';
    const nowReq = state.currentTrack ? escapeHtml(state.currentTrack.requestedBy) : '-';

    const text =
      `Yo ${userName}, masuk frekuensi! Gua <b>Mas Brian</b>, yang jagain deck <b>REDWAVE 104.9</b> 📻\n\n` +
      `Lagi mengudara sekarang:\n` +
      `🎵 <b>Now On Air:</b> ${nowTitle}\n` +
      `🎙 <b>Request dari:</b> ${nowReq}\n` +
      `🎧 <b>Warga Nyimak:</b> ${state.listenerCount} orang\n` +
      `📋 <b>Antrean:</b> ${state.queue.length} lagu\n\n` +
      `Langsung buka deck di bawah biar dengerin bareng di detik yang sama, atau ketik <code>/req judul lagu</code> buat nitip kaset!`;

    bot.sendMessage(msg.chat.id, text, {
      parse_mode: 'HTML',
      reply_markup: buildDeckKeyboard(msg.chat.type)
    }).catch((err) => console.error('[MAS BRIAN Send Error]:', err.message));
  });

  // Cek daftar antrean /queue
  bot.onText(/^\/queue(?:@\w+)?$/i, (msg) => {
    const state = getPublicState();
    if (!state.queue.length) {
      return bot.sendMessage(
        msg.chat.id,
        '📭 Antrean masih kosong melompong nih, bro. Sekarang lagi diputerin lagu cadangan dari Auto-DJ. Ketik <code>/req judul lagu</code> kalau mau isi!',
        { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type) }
      ).catch(() => {});
    }

    const lines = state.queue
      .slice(0, 10)
      .map((t, i) => `${i + 1}. <b>${escapeHtml(t.title)}</b> (▲${t.upvotes.length} • ${escapeHtml(t.requestedBy)})`)
      .join('\n');

    bot.sendMessage(
      msg.chat.id,
      `📋 <b>LIST ANTREAN REDWAVE 104.9 (${state.queue.length} lagu):</b>\n\n${lines}\n\n` +
      `Mau lagunya cepet naik? Buka deck-nya terus kasih ▲ upvote!`,
      { parse_mode: 'HTML', reply_markup: buildDeckKeyboard(msg.chat.type) }
    ).catch(() => {});
  });

  // Request lagu /req <judul lagu>
  bot.onText(/^\/req(?:@\w+)?(?:\s+(.+))?$/i, async (msg, match) => {
    const query = (match[1] || '').trim();
    if (!query) {
      return bot.sendMessage(
        msg.chat.id,
        'Kasih judul lagunya dong bro! Formatnya gini:\n<code>/req judul lagu - artis</code>\nContoh: <code>/req Hindia Cincin</code>',
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    const senderName = msg.from?.username
      ? `@${msg.from.username}`
      : (msg.from?.first_name || 'Warga Tele');

    const waitMsg = await bot
      .sendMessage(msg.chat.id, `🔎 Bentar ya, Mas Brian cariin dulu kasetnya: <i>${escapeHtml(query)}</i>...`, {
        parse_mode: 'HTML'
      })
      .catch(() => null);

    try {
      const searchRes = await yts(query);
      const track = (searchRes.videos || []).find((v) => v.seconds > 15 && v.seconds <= 900);

      if (!track) {
        if (waitMsg) {
          return bot.editMessageText(
            '❌ Waduh, kasetnya nggak ketemu nih atau durasinya kepanjangan (maks 15 menit). Coba judul lain ya bro!',
            {
              chat_id: msg.chat.id,
              message_id: waitMsg.message_id
            }
          ).catch(() => {});
        }
        return;
      }

      const duplicate = radioState.queue.some((item) => item.videoId === track.videoId);
      if (duplicate) {
        if (waitMsg) {
          return bot.editMessageText(
            `⚠️ Lagu <b>${escapeHtml(track.title)}</b> udah ada di antrean cuy! Buka deck-nya terus kasih ▲ upvote aja biar cepet muter.`,
            {
              chat_id: msg.chat.id,
              message_id: waitMsg.message_id,
              parse_mode: 'HTML',
              reply_markup: buildDeckKeyboard(msg.chat.type)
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
        `✅ <b>SIP, MASUK ANTREAN (#${position})!</b>\n` +
        `🎵 ${escapeHtml(track.title)} (${escapeHtml(track.timestamp)})\n` +
        `🎙 Request dari: ${escapeHtml(senderName)}\n\n` +
        `Mantap, tinggal tunggu giliran mengudara ya!`;

      if (waitMsg) {
        await bot.editMessageText(doneText, {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id,
          parse_mode: 'HTML',
          reply_markup: buildDeckKeyboard(msg.chat.type)
        }).catch(() => {});
      }
    } catch (err) {
      console.error('[MAS BRIAN /req Error]:', err.message);
      if (waitMsg) {
        bot.editMessageText('⚠️ Sinyal lagi gangguan nih pas nyari lagu, coba ulang bentar lagi ya bro.', {
          chat_id: msg.chat.id,
          message_id: waitMsg.message_id
        }).catch(() => {});
      }
    }
  });

  bot.on('polling_error', (err) => {
    console.error('[MAS BRIAN Polling]:', err.message);
  });

  // Notif ke grup tiap lagu baru mulai diputar
  function notifyNowPlaying(track, queueLength) {
    if (!groupId || !track) return;
    if (!notifyAutoDj && track.requestedBy === 'AUTO-DJ') return;

    const text =
      `🔴 <b>MAS BRIAN ON AIR // REDWAVE 104.9</b>\n\n` +
      `Ganti kaset cuy! Sekarang lagi muter:\n` +
      `🎵 <b>${escapeHtml(track.title)}</b>\n` +
      `🎙 Request dari: <b>${escapeHtml(track.requestedBy)}</b>\n` +
      `📋 Sisa antrean: ${queueLength} lagu\n\n` +
      `Merapat ke frekuensi bawah!`;

    bot.sendMessage(groupId, text, {
      parse_mode: 'HTML',
      reply_markup: buildDeckKeyboard('supergroup')
    }).catch((err) => console.error('[MAS BRIAN Group Notif Error]:', err.message));
  }

  return { notifyNowPlaying };
}

module.exports = { initTelegramBot };
