const QurioAudio = (() => {
  let ctx = null;
  let muted = localStorage.getItem("qurio-muted") === "true";

  function ensureCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  }

  function tone(freq, duration = 0.12, type = "sine", gain = 0.035, delay = 0) {
    if (muted) return;
    try {
      const audio = ensureCtx();
      const osc = audio.createOscillator();
      const node = audio.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      node.gain.value = 0;
      osc.connect(node);
      node.connect(audio.destination);
      const start = audio.currentTime + delay;
      node.gain.linearRampToValueAtTime(gain, start + 0.01);
      node.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    } catch {}
  }

  function play(name) {
    const sounds = {
      correct: () => [523, 659, 784].forEach((f, i) => tone(f, 0.13, "triangle", 0.04, i * 0.07)),
      wrong: () => [180, 130].forEach((f, i) => tone(f, 0.16, "sawtooth", 0.025, i * 0.08)),
      countdown: () => tone(880, 0.055, "square", 0.018),
      streak: () => [440, 660, 990].forEach((f, i) => tone(f, 0.16, "triangle", 0.04, i * 0.055)),
      leaderboard: () => [392, 523].forEach((f, i) => tone(f, 0.1, "sine", 0.03, i * 0.07)),
      achievement: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.16, "triangle", 0.04, i * 0.06)),
      powerup: () => [330, 660].forEach((f, i) => tone(f, 0.1, "square", 0.025, i * 0.06)),
    };
    sounds[name]?.();
  }

  return {
    play,
    isMuted: () => muted,
    setMuted(value) {
      muted = Boolean(value);
      localStorage.setItem("qurio-muted", muted ? "true" : "false");
    },
  };
})();

const QurioProgression = (() => {
  const key = "qurio-player-progress";

  function load() {
    try {
      return JSON.parse(localStorage.getItem(key)) || { xp: 0, badges: [] };
    } catch {
      return { xp: 0, badges: [] };
    }
  }

  function save(progress) {
    localStorage.setItem(key, JSON.stringify(progress));
  }

  function rankFor(xp) {
    if (xp >= 3000) return "Legend";
    if (xp >= 1800) return "Master";
    if (xp >= 900) return "Pro";
    if (xp >= 350) return "Rising Star";
    return "Rookie";
  }

  function award(summary) {
    const progress = load();
    const accuracyXP = Math.round((summary.accuracy || 0) * 4);
    const streakXP = (summary.bestStreak || 0) * 35;
    const speedXP = Math.max(0, Math.round((summary.speedScore || 0) * 120));
    const placementXP = summary.rank === 1 ? 250 : 0;
    const earned = Math.max(50, accuracyXP + streakXP + speedXP + placementXP);
    const unlocked = [];
    const candidates = [
      [summary.bestStreak >= 5, "5 Correct Answers in a Row"],
      [summary.accuracy === 100 && summary.total > 0, "Perfect Score"],
      [summary.fastestAnswer, "Fastest Answer"],
      [summary.rank === 1, "Quiz Winner"],
    ];
    candidates.forEach(([ok, name]) => {
      if (ok && !progress.badges.includes(name)) {
        progress.badges.push(name);
        unlocked.push(name);
      }
    });
    progress.xp += earned;
    progress.rank = rankFor(progress.xp);
    save(progress);
    return { ...progress, earned, unlocked };
  }

  return { award, load, rankFor };
})();

const QurioEffects = (() => {
  function burst(count = 34) {
    const root = document.createElement("div");
    root.className = "confetti-burst";
    document.body.appendChild(root);
    const colors = ["var(--accent)", "var(--green)", "var(--yellow)", "var(--red)", "var(--accent2)"];
    for (let i = 0; i < count; i++) {
      const bit = document.createElement("span");
      bit.style.setProperty("--x", `${(Math.random() - 0.5) * 92}vw`);
      bit.style.setProperty("--r", `${Math.random() * 540}deg`);
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = `${Math.random() * 0.12}s`;
      root.appendChild(bit);
    }
    setTimeout(() => root.remove(), 1800);
  }

  function scoreBump(el, from, to) {
    if (!el) return;
    const start = Number(from) || 0;
    const end = Number(to) || 0;
    const begun = performance.now();
    function tick(now) {
      const progress = Math.min((now - begun) / 700, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(start + (end - start) * eased);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  return { burst, scoreBump };
})();
