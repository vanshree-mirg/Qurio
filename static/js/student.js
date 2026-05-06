let sessionId = null;
let quizId = null;
let playerName = null;
let currentQ = null;
let currentQIndex = -1;
let quizData = null;
let hasAnswered = false;
let timerVal = 0;
let timerInterval = null;
let ws = null;
let myScore = 0;
let questionStartTime = null;
let answerReview = [];
let streak = 0;
let bestStreak = 0;
let totalCorrect = 0;
let fastestAnswer = null;
let effectiveTimeLimit = 20;
let activePowerups = {};
let eliminatedOptions = new Set();
let secondChanceArmed = false;
let secondChanceUsedThisQuestion = false;
let doublePointsActive = false;
let powerPoints = 0;

const POWERUPS = {
  freeze: { label: "Freeze Time", icon: "+5s", cost: 120, hint: "Add 5 seconds" },
  double: { label: "Double Points", icon: "2x", cost: 220, hint: "Double this answer" },
  eliminate: { label: "Eliminate Two", icon: "50/50", cost: 160, hint: "Remove two wrong options" },
  second: { label: "Second Chance", icon: "Retry", cost: 180, hint: "Retry one wrong answer" },
};

function showScreen(id) {
  document.querySelectorAll(".student-screen").forEach(s => {
    s.classList.remove("active");
    s.classList.add("hidden");
  });
  const el = document.getElementById(id);
  el.classList.remove("hidden");
  el.classList.add("active", "screen-enter");
  setTimeout(() => el.classList.remove("screen-enter"), 420);
}

function openJoinRoom() {
  const user = typeof getQurioUser === "function" ? getQurioUser() : null;
  const savedName = user?.name || user?.email?.split("@")[0] || "";
  const nameInput = document.getElementById("name-input");
  if (savedName && nameInput && !nameInput.value.trim()) nameInput.value = savedName;
  showScreen("screen-join");
}

function returnToDashboard() {
  clearInterval(timerInterval);
  if (ws) ws.close();
  sessionId = null;
  quizId = null;
  quizData = null;
  currentQ = null;
  currentQIndex = -1;
  renderStudentDashboard();
  showScreen("screen-dashboard");
}

function loadStudentHistory() {
  try {
    return JSON.parse(localStorage.getItem("qurio-student-history")) || [];
  } catch {
    return [];
  }
}

function saveStudentHistory(entry) {
  const history = loadStudentHistory();
  history.unshift(entry);
  localStorage.setItem("qurio-student-history", JSON.stringify(history.slice(0, 12)));
}

function clearStudentHistory() {
  localStorage.removeItem("qurio-student-history");
  renderStudentDashboard();
}

function renderStudentDashboard() {
  const progress = QurioProgression?.load?.() || { xp: 0, rank: "Rookie", badges: [] };
  const history = loadStudentHistory();
  const user = typeof getQurioUser === "function" ? getQurioUser() : null;
  const displayName = user?.name || user?.email || "Player";
  const bestScore = history.reduce((best, item) => Math.max(best, item.score || 0), 0);
  const dashName = document.getElementById("dashboard-name");
  if (dashName) dashName.textContent = `Welcome, ${displayName}`;
  document.getElementById("dash-xp").textContent = progress.xp || 0;
  document.getElementById("dash-rank").textContent = progress.rank || QurioProgression?.rankFor?.(progress.xp || 0) || "Rookie";
  document.getElementById("dash-best-score").textContent = bestScore;
  const list = document.getElementById("points-history");
  if (!list) return;
  if (!history.length) {
    list.innerHTML = `<div class="empty-history">No quiz history yet. Join a room to start scoring.</div>`;
    return;
  }
  list.innerHTML = history.map(item => `
    <div class="history-row">
      <div>
        <strong>${escapeHtml(item.quizTitle || "Live Quiz")}</strong>
        <small>${escapeHtml(item.date || "")} - ${item.accuracy || 0}% accuracy - Best combo x${item.bestStreak || 0}</small>
      </div>
      <span>${item.score || 0}</span>
    </div>
  `).join("");
}

async function joinSession() {
  const pin = document.getElementById("pin-input").value.trim();
  const name = document.getElementById("name-input").value.trim();
  if (!pin || pin.length !== 6) {
    showError("Enter a valid 6-digit PIN");
    return;
  }
  if (!name) {
    showError("Enter your name");
    return;
  }
  try {
    const res = await fetch("/api/session/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, student_name: name }),
    });
    if (res.status === 403) {
      showError("You have been removed from this session.");
      return;
    }
    if (!res.ok) {
      showError("Invalid PIN. Try again.");
      return;
    }
    const data = await res.json();
    sessionId = data.session_id;
    quizId = data.quiz_id;
    playerName = name;
    const qRes = await fetch(`/api/quiz/${quizId}`);
    quizData = await qRes.json();
    answerReview = new Array(quizData.questions.length);
    resetGameplayState();
    document.getElementById("lobby-player-name").textContent = name;
    showScreen("screen-lobby");
    connectStudentWS(sessionId);
  } catch {
    showError("Connection error. Try again.");
  }
}

function showError(msg) {
  const el = document.getElementById("join-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function connectStudentWS(sid) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/${sid}/student/${encodeURIComponent(playerName)}`);
  ws.onmessage = evt => handleMessage(JSON.parse(evt.data));
}

function handleMessage(msg) {
  if (msg.type === "student_joined") {
    document.getElementById("lobby-count").textContent = msg.student_count;
  }
  if (msg.type === "kicked") {
    clearInterval(timerInterval);
    ws && ws.close();
    showScreen("screen-kicked");
  }
  if (msg.type === "question_start") {
    const q = quizData.questions[msg.question_index];
    if (!q) return;
    currentQ = q;
    currentQIndex = msg.question_index;
    hasAnswered = false;
    questionStartTime = Date.now();
    showQuestion(q, msg.question_index, msg.time_limit);
  }
  if (msg.type === "answer_reveal") {
    revealAnswer(msg.correct_index, msg.scores || {});
  }
  if (msg.type === "quiz_ended") {
    clearInterval(timerInterval);
    showEndScreen(msg.analytics);
  }
}

function showQuestion(q, index, timeLimit) {
  clearInterval(timerInterval);
  effectiveTimeLimit = timeLimit;
  timerVal = effectiveTimeLimit;
  eliminatedOptions = new Set();
  activePowerups = {};
  secondChanceArmed = false;
  secondChanceUsedThisQuestion = false;
  doublePointsActive = false;
  document.querySelector(".q-body")?.classList.remove("timer-alert");
  document.querySelector(".question-screen")?.classList.remove("streak-active");
  document.getElementById("q-num-label").textContent = `Q${index + 1} / ${quizData.questions.length}`;
  document.getElementById("q-text").textContent = q.text;
  document.getElementById("q-timer-num").textContent = effectiveTimeLimit;
  updateStreakChip();
  renderPowerups();
  syncSoundToggle();

  const fill = document.getElementById("q-timer-fill");
  fill.style.width = "100%";
  fill.style.transition = "none";
  fill.classList.remove("danger");

  const colors = ["#7c5cfc", "#22d4a0", "#fbbf24", "#fc5c7d"];
  const labels = ["A", "B", "C", "D"];
  document.getElementById("options-container").innerHTML = q.options.map((opt, i) => `
    <button class="opt-btn" data-i="${i}" onclick="submitAnswer(${i})">
      <span style="background:${colors[i]}22;color:${colors[i]};width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;flex-shrink:0">${labels[i]}</span>
      ${escapeHtml(opt)}
    </button>
  `).join("");

  showScreen("screen-question");
  document.querySelector(".question-screen")?.classList.add("slide-question");
  setTimeout(() => document.querySelector(".question-screen")?.classList.remove("slide-question"), 420);

  setTimeout(() => {
    fill.style.transition = `width ${effectiveTimeLimit}s linear`;
    fill.style.width = "0%";
  }, 50);

  timerInterval = setInterval(() => {
    timerVal--;
    updateTimerVisual();
    if (timerVal <= 5) {
      fill.classList.add("danger");
      document.querySelector(".q-body")?.classList.add("timer-alert");
      QurioAudio?.play("countdown");
    }
    if (timerVal <= 0) {
      clearInterval(timerInterval);
      if (!hasAnswered) {
        answerReview[currentQIndex] = { selected_index: -1, is_correct: false, points: 0 };
        if (streak >= 2) showStreakBreak();
        streak = 0;
        updateStreakChip();
        disableOptions();
        QurioAudio?.play("wrong");
        showResult(false, -1, 0);
      }
    }
  }, 1000);
}

async function submitAnswer(selectedIndex) {
  if (hasAnswered) return;
  const timeTaken = (Date.now() - questionStartTime) / 1000;
  document.querySelectorAll(".opt-btn").forEach(b => {
    if (parseInt(b.dataset.i) === selectedIndex) b.classList.add("selected");
  });
  if (selectedIndex !== currentQ.correct_index && secondChanceArmed && !secondChanceUsedThisQuestion) {
    secondChanceUsedThisQuestion = true;
    secondChanceArmed = false;
    document.querySelector(`.opt-btn[data-i="${selectedIndex}"]`)?.classList.add("wrong", "eliminated");
    document.querySelector(`.opt-btn[data-i="${selectedIndex}"]`)?.setAttribute("disabled", "true");
    showFlyingNotif("Second Chance", "Try again before time runs out", "power");
    QurioAudio?.play("powerup");
    renderPowerups();
    return;
  }
  hasAnswered = true;
  clearInterval(timerInterval);
  disableOptions();
  try {
    const settings = quizData.settings || {};
    const nextStreak = selectedIndex === currentQ.correct_index ? streak + 1 : 0;
    const comboMultiplier = getComboMultiplier(nextStreak);
    const pointMultiplier = comboMultiplier * (doublePointsActive ? 2 : 1);
    const streakBonus = nextStreak >= 3 ? (nextStreak - 2) * 50 : 0;
    const res = await fetch("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: sessionId,
        student_name: playerName,
        question_index: currentQIndex,
        selected_index: selectedIndex,
        time_taken: timeTaken,
        topic: currentQ.topic,
        correct_index: currentQ.correct_index,
        points_mode: settings.points_mode || "speed",
        fixed_points: settings.fixed_points || 100,
        time_limit: effectiveTimeLimit || currentQ.time_limit || 20,
        point_multiplier: pointMultiplier,
        streak_bonus: streakBonus,
        powerup_used: doublePointsActive ? "double" : null,
      }),
    });
    const data = await res.json();
    answerReview[currentQIndex] = {
      selected_index: selectedIndex,
      is_correct: data.is_correct,
      points: data.points || 0,
    };
    if (data.is_correct) {
      myScore += data.points;
      totalCorrect++;
      powerPoints += Math.max(80, Math.round((data.points || 0) * 0.25));
      streak++;
      bestStreak = Math.max(bestStreak, streak);
      fastestAnswer = fastestAnswer === null ? timeTaken : Math.min(fastestAnswer, timeTaken);
      showComboMessages(streak, timeTaken, secondChanceUsedThisQuestion, pointMultiplier);
      QurioAudio?.play(streak >= 3 ? "streak" : "correct");
      if (timeTaken <= Math.max(3, (currentQ.time_limit || 20) * 0.25)) {
        showFlyingNotif("Speed Demon", `Answered in ${timeTaken.toFixed(1)}s`, "badge");
      }
    } else {
      if (streak >= 2) showStreakBreak();
      streak = 0;
      QurioAudio?.play("wrong");
    }
    updateStreakChip();
    showResult(data.is_correct, selectedIndex, data.points || 0);
  } catch {}
}

function resetGameplayState() {
  streak = 0;
  bestStreak = 0;
  totalCorrect = 0;
  fastestAnswer = null;
  myScore = 0;
  powerPoints = 0;
  activePowerups = {};
  syncSoundToggle();
}

function renderPowerups() {
  const tray = document.getElementById("powerup-tray");
  if (!tray) return;
  const bank = document.getElementById("power-points");
  if (bank) bank.textContent = powerPoints;
  tray.innerHTML = Object.entries(POWERUPS).map(([key, item]) => {
    const active = activePowerups[key] ? "active" : "";
    const disabled = powerPoints < item.cost || hasAnswered || activePowerups[key] ? "disabled" : "";
    return `
      <button class="powerup-btn ${active}" onclick="usePowerup('${key}')" ${disabled} title="${escapeHtml(item.hint)} - ${item.cost} pts">
        <span>${escapeHtml(item.icon)}</span>
        <small>${escapeHtml(item.label)}</small>
        <b>${item.cost}</b>
      </button>
    `;
  }).join("");
}

function usePowerup(type) {
  const powerup = POWERUPS[type];
  if (hasAnswered || !currentQ || !powerup || activePowerups[type]) return;
  if (powerPoints < powerup.cost) {
    showFlyingNotif("Not Enough Power", `${powerup.cost} power pts needed`, "break");
    QurioAudio?.play("wrong");
    return;
  }
  powerPoints -= powerup.cost;
  activePowerups[type] = true;
  if (type === "freeze") {
    timerVal += 5;
    effectiveTimeLimit += 5;
    updateTimerVisual(true);
    const fill = document.getElementById("q-timer-fill");
    if (fill) {
      fill.style.transition = "width .25s ease";
      fill.style.width = `${Math.min(100, (timerVal / effectiveTimeLimit) * 100)}%`;
      setTimeout(() => {
        fill.style.transition = `width ${Math.max(timerVal, 1)}s linear`;
        fill.style.width = "0%";
      }, 80);
    }
    showFlyingNotif("Freeze Time", "+5 seconds added", "power");
  }
  if (type === "double") {
    doublePointsActive = true;
    showFlyingNotif("Double Points", "Next correct answer is boosted", "power");
  }
  if (type === "eliminate") {
    const wrong = currentQ.options
      .map((_, i) => i)
      .filter(i => i !== currentQ.correct_index && !eliminatedOptions.has(i))
      .sort(() => Math.random() - 0.5)
      .slice(0, 2);
    wrong.forEach(i => {
      eliminatedOptions.add(i);
      const btn = document.querySelector(`.opt-btn[data-i="${i}"]`);
      btn?.classList.add("eliminated");
      if (btn) btn.disabled = true;
    });
    showFlyingNotif("Eliminate Two", "Two wrong options faded out", "power");
  }
  if (type === "second") {
    secondChanceArmed = true;
    showFlyingNotif("Second Chance", "One retry is armed", "power");
  }
  QurioAudio?.play("powerup");
  renderPowerups();
}

function updateTimerVisual(adjustFill = false) {
  const shown = Math.max(0, timerVal);
  const fill = document.getElementById("q-timer-fill");
  document.getElementById("q-timer-num").textContent = shown;
  if (fill && adjustFill) fill.style.width = `${Math.max(0, (shown / Math.max(effectiveTimeLimit, 1)) * 100)}%`;
}

function getComboMultiplier(nextStreak) {
  if (nextStreak >= 5) return 1.5;
  if (nextStreak >= 3) return 1.25;
  return 1;
}

function showComboMessages(currentStreak, timeTaken, usedSecondChance, multiplier) {
  if (currentStreak >= 2) showFlyingNotif("ON FIRE", `${currentStreak} correct in a row`, "fire");
  if (currentStreak >= 3) showFlyingNotif(`COMBO x${currentStreak}`, `${multiplier.toFixed(2)}x score boost`, "combo");
  if (usedSecondChance) showFlyingNotif("Clutch Answer", "Saved it on the retry", "badge");
  if (timeTaken <= Math.max(3, (currentQ.time_limit || 20) * 0.25)) showFlyingNotif("Speed Demon", "Lightning response", "badge");
}

function updateStreakChip() {
  const chip = document.getElementById("streak-chip");
  if (!chip) return;
  chip.textContent = streak > 0 ? `Combo x${streak}` : "Combo x0";
  chip.classList.toggle("active", streak >= 2);
  document.querySelector(".question-screen")?.classList.toggle("streak-active", streak >= 2);
}

function syncSoundToggle() {
  const btn = document.getElementById("mute-toggle");
  if (btn) btn.textContent = QurioAudio?.isMuted() ? "Muted" : "Sound On";
}

function toggleSound() {
  QurioAudio?.setMuted(!QurioAudio.isMuted());
  syncSoundToggle();
}

function showStreakBreak() {
  const node = document.createElement("div");
  node.className = "heart-break";
  node.innerHTML = `<span></span>`;
  document.body.appendChild(node);
  setTimeout(() => node.remove(), 1600);
}

function disableOptions() {
  document.querySelectorAll(".opt-btn").forEach(b => b.disabled = true);
  renderPowerups();
}

function revealAnswer(correctIndex, scores) {
  document.querySelectorAll(".opt-btn").forEach(b => {
    const i = parseInt(b.dataset.i);
    if (i === correctIndex) b.classList.add("correct");
    else if (b.classList.contains("selected")) b.classList.add("wrong");
  });
  renderMiniLeaderboard(scores);
}

function showResult(isCorrect, selectedIndex, points) {
  document.getElementById("result-icon").innerHTML = isCorrect
    ? `<span class="result-mega-icon correct"><span class="mega-symbol">100</span><i></i><i></i><i></i></span>`
    : `<span class="result-mega-icon wrong"><span class="mega-symbol">X</span><i></i><i></i><i></i></span>`;
  document.getElementById("result-text").textContent = isCorrect ? "Correct!" : "Not quite!";
  document.getElementById("result-points").textContent = isCorrect
    ? `+${points} points - Total: ${myScore} - Power pts: ${powerPoints}`
    : `No points - Total: ${myScore} - Power pts: ${powerPoints}`;
  renderPowerups();
  document.getElementById("mini-leaderboard").innerHTML = "";
  showScreen("screen-result");
  const card = document.querySelector(".result-card");
  card?.classList.add(isCorrect ? "pop-correct" : "pop-wrong");
  setTimeout(() => card?.classList.remove("pop-correct", "pop-wrong"), 650);
}

function renderMiniLeaderboard(scores) {
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const myRank = sorted.findIndex(([name]) => name === playerName);
  if (myRank === 0 && sorted.length > 1) {
    showFlyingNotif("Leaderboard", "You are on top", "trophy");
    QurioAudio?.play("leaderboard");
  }
  if (myRank >= 0 && myRank < 3) showFlyingNotif("Top Performer", `Rank #${myRank + 1}`, "badge");
  document.getElementById("mini-leaderboard").innerHTML = `
    <h4 style="font-size:13px;color:var(--text-muted);margin-bottom:8px">Leaderboard</h4>
    ${sorted.map(([name, score], i) => `
      <div class="lb-row" style="${name === playerName ? "border-color:var(--accent)" : ""}">
        <span class="lb-rank ${i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : ""}">${i + 1}</span>
        <span class="lb-name" style="${name === playerName ? "color:var(--accent);font-weight:700" : ""}">${escapeHtml(name)}${name === playerName ? " (you)" : ""}</span>
        <span class="lb-score">${score}</span>
      </div>
    `).join("")}`;
}

function showEndScreen(analytics) {
  const lb = analytics.leaderboard || [];
  const myEntry = lb.find(r => r.name === playerName);
  const finalScore = myEntry ? myEntry.score : myScore;
  const myRank = lb.findIndex(r => r.name === playerName) + 1;
  const total = quizData.questions.length || answerReview.length || 0;
  const accuracy = total ? Math.round((totalCorrect / total) * 100) : 0;
  const avgFast = fastestAnswer !== null ? Math.max(0, 1 - fastestAnswer / 10) : 0;
  const progression = QurioProgression?.award({
    accuracy,
    total,
    bestStreak,
    speedScore: avgFast,
    fastestAnswer: fastestAnswer !== null && fastestAnswer <= 3,
    rank: myRank,
  });
  saveStudentHistory({
    quizTitle: quizData?.title || "Live Quiz",
    score: finalScore,
    rank: myRank || 0,
    accuracy,
    bestStreak,
    xpEarned: progression.earned,
    date: new Date().toLocaleDateString(),
  });
  document.getElementById("end-player-name").textContent = `Playing as ${playerName}`;
  QurioEffects?.scoreBump(document.getElementById("end-score"), 0, finalScore);
  document.getElementById("end-rank").textContent = myRank ? `#${myRank} out of ${lb.length}` : "";
  document.getElementById("xp-earned").textContent = `+${progression.earned} XP`;
  document.getElementById("rank-label").textContent = progression.rank;
  document.getElementById("xp-fill").style.width = `${Math.min(100, progression.xp % 1000 / 10)}%`;
  document.getElementById("badge-list").innerHTML = progression.badges.slice(-6).map(b => `<span>${escapeHtml(b)}</span>`).join("");
  document.getElementById("student-winners").innerHTML = lb.slice(0, 3).map((r, i) => `
    <div class="winner winner-${i + 1}">
      <span>${["1st", "2nd", "3rd"][i]}</span>
      <strong>${escapeHtml(r.name)}</strong>
      <small>${r.score} pts</small>
    </div>
  `).join("");
  document.getElementById("end-leaderboard").innerHTML = lb.slice(0, 10).map((r, i) => `
    <div class="lb-row" style="${r.name === playerName ? "border-color:var(--accent)" : ""}">
      <span class="lb-rank ${i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : ""}">${i + 1}</span>
      <span class="lb-name" style="${r.name === playerName ? "color:var(--accent);font-weight:700" : ""}">${escapeHtml(r.name)}</span>
      <span class="lb-score">${r.score}</span>
    </div>
  `).join("");
  if (bestStreak >= 3) showFlyingNotif("Streak Master", `${bestStreak} best streak`, "fire");
  if (myRank === 1) QurioEffects?.burst(46);
  progression.unlocked.forEach((badge, i) => {
    setTimeout(() => {
      showFlyingNotif("Achievement Unlocked", badge, "trophy");
      QurioAudio?.play("achievement");
    }, i * 650);
  });
  showScreen("screen-end");
}

function showReview() {
  const labels = ["A", "B", "C", "D"];
  document.getElementById("review-list").innerHTML = quizData.questions.map((q, i) => {
    const review = answerReview[i] || { selected_index: -1, is_correct: false, points: 0 };
    const selected = review.selected_index >= 0 ? `${labels[review.selected_index]} - ${q.options[review.selected_index]}` : "Not answered";
    const correct = `${labels[q.correct_index]} - ${q.options[q.correct_index]}`;
    return `
      <div class="review-item ${review.is_correct ? "correct" : "wrong"}">
        <div class="review-q">Q${i + 1}. ${escapeHtml(q.text)}</div>
        <div>Your answer: <strong>${escapeHtml(selected)}</strong></div>
        ${review.is_correct ? "" : `<div>Correct answer: <strong>${escapeHtml(correct)}</strong></div>`}
        <div class="review-points">${review.points} points</div>
      </div>
    `;
  }).join("");
  showScreen("screen-review");
}

function showFlyingNotif(title, text, type = "badge") {
  const wrap = document.getElementById("flying-notifs");
  if (!wrap) return;
  const node = document.createElement("div");
  node.className = `flying-notif ${type}`;
  node.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span>`;
  wrap.appendChild(node);
  setTimeout(() => node.remove(), 4800);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[ch]));
}

document.getElementById("pin-input").addEventListener("keydown", e => {
  if (e.key === "Enter") document.getElementById("name-input").focus();
});
document.getElementById("name-input").addEventListener("keydown", e => {
  if (e.key === "Enter") joinSession();
});

fillAuthName("name-input");
renderStudentDashboard();
