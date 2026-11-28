// Modul Sapaan Suara Mas Brian (Welcome Greeting & /salam) + Floating Reactions
window.RedwaveFX = (() => {
  let ttsEnabled = true;
  let hasTunedIn = false;
  let lastReactionAt = 0;

  const fxLayer = document.getElementById('vinyl-fx-layer');
  const volumeSlider = document.getElementById('volume-slider');
  const djBadge = document.getElementById('dj-speaking-badge');

  function getCurrentBaseVolume() {
    return volumeSlider ? Number(volumeSlider.value) : 85;
  }

  function setDjSpeakingState(isSpeaking) {
    const baseVol = getCurrentBaseVolume();
    if (isSpeaking) {
      window.RedwavePlayer?.setVolume(Math.min(20, baseVol));
      djBadge?.classList.remove('hidden');
    } else {
      window.RedwavePlayer?.setVolume(baseVol);
      djBadge?.classList.add('hidden');
    }
  }

  function speakLine(scriptText) {
    if (!ttsEnabled || !hasTunedIn || !scriptText || !('speechSynthesis' in window)) return;

    try {
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(scriptText);
      utterance.lang = 'id-ID';
      utterance.rate = 1.04;
      utterance.pitch = 0.94;
      utterance.volume = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const idVoice = voices.find((v) => v.lang.toLowerCase().includes('id'));
      if (idVoice) utterance.voice = idVoice;

      utterance.onstart = () => setDjSpeakingState(true);
      utterance.onend = () => setDjSpeakingState(false);
      utterance.onerror = () => setDjSpeakingState(false);

      window.speechSynthesis.speak(utterance);
    } catch {
      setDjSpeakingState(false);
    }
  }

  function greetListenerJoin(userName) {
    const cleanName = String(userName || 'bro').replace(/^@/, '');
    speakLine(`Yo ${cleanName}, selamat datang di REDWAVE 104.9!`);
  }

  function speakOfficialSalam(entry) {
    if (!entry) return;
    const cleanSender = String(entry.sender || 'Warga').replace(/^@/, '');
    const cleanText = String(entry.text || '').replace(/https?:\/\/\S+/g, 'tautan');
    speakLine(`Ada titipan salam dari ${cleanSender}. ${cleanText}`);
  }

  function spawnFloatingEmoji(emoji) {
    if (!fxLayer) return;

    const el = document.createElement('span');
    el.className = 'floating-emoji';
    el.textContent = emoji;

    const leftPct = 18 + Math.random() * 64;
    const driftPx = (Math.random() - 0.5) * 44;
    const tiltDeg = (Math.random() - 0.5) * 28;

    el.style.left = `${leftPct}%`;
    el.style.setProperty('--drift-x', `${driftPx}px`);
    el.style.setProperty('--tilt-deg', `${tiltDeg}deg`);

    fxLayer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 1850);
  }

  if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
  }

  return {
    enableAudioFX() {
      hasTunedIn = true;
    },
    toggleTTS() {
      ttsEnabled = !ttsEnabled;
      if (!ttsEnabled && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        setDjSpeakingState(false);
      }
      return ttsEnabled;
    },
    greetListenerJoin,
    speakOfficialSalam,
    spawnFloatingEmoji,
    canSendReaction() {
      const now = Date.now();
      if (now - lastReactionAt < 250) return false;
      lastReactionAt = now;
      return true;
    }
  };
})();
