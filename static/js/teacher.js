let questionCount = 0;
let currentSession = null;
let currentQuiz = null;
let ws = null;
let questionIndex = -1;
let timerInterval = null;
let responseCount = 0;
let correctCount = 0;
let teacherName = "";
let profile = {};
let sessionPlayers = [];
let questionResponses = {};
let allQuizzes = [];
let questionRevealed = false;

document.querySelectorAll(".nav-btn[data-tab]").forEach(btn => {
  btn.addEventListener("click", () => showTab(btn.dataset.tab));
});

function showTab(tab) {
  document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active"));
  document.getElementById(`tab-${tab}`).classList.add("active");
  document.querySelectorAll(".nav-btn[data-tab]").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === tab));
  if (tab === "quizzes") loadQuizList();
  if (tab === "host") loadHostQuizList();
  if (tab === "settings") loadProfile();
}

function toast(msg, type = "success") {
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

async function loadProfile() {
  try {
    const res = await fetch("/api/profile");
    profile = await res.json();
    if (profile.name) document.getElementById("pref-name").value = profile.name;
    if (profile.default_time_limit) document.getElementById("pref-time").value = profile.default_time_limit;
    if (profile.points_mode) document.getElementById("pref-points-mode").value = profile.points_mode;
    if (profile.fixed_points) document.getElementById("pref-fixed-pts").value = profile.fixed_points;
    if (profile.theme) setTheme(profile.theme);
    if (profile.accent) setAccentTheme(profile.accent);
    updateSidebarProfile();
    syncThemeControls();
    togglePrefFixed();
  } catch {}
}

async function saveProfile() {
  const data = {
    name: document.getElementById("pref-name").value.trim(),
    default_time_limit: parseInt(document.getElementById("pref-time").value) || 20,
    points_mode: document.getElementById("pref-points-mode").value,
    fixed_points: parseInt(document.getElementById("pref-fixed-pts").value) || 100,
    theme: localStorage.getItem("qurio-theme") || "dark",
    accent: localStorage.getItem("qurio-accent") || "aurora",
  };
  try {
    await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    profile = data;
    updateSidebarProfile();
    toast("Settings saved");
  } catch {
    toast("Error saving settings", "error");
  }
}

function updateSidebarProfile() {
  const user = typeof getQurioUser === "function" ? getQurioUser() : null;
  const name = profile.name || user?.name || user?.email || "Teacher";
  const nameEl = document.getElementById("sidebar-profile-name");
  const avatarEl = document.getElementById("profile-avatar");
  if (nameEl) nameEl.textContent = name;
  if (avatarEl) avatarEl.textContent = name.trim().charAt(0).toUpperCase() || "Q";
}

function setDashboardTheme(theme) {
  setTheme(theme);
  syncThemeControls();
  saveProfile();
}

function setDashboardAccent(accent) {
  setAccentTheme(accent);
  syncThemeControls();
  saveProfile();
}

function syncThemeControls() {
  const theme = localStorage.getItem("qurio-theme") || "dark";
  const accent = localStorage.getItem("qurio-accent") || "aurora";
  document.querySelectorAll(".theme-mode-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mode === theme);
  });
  document.querySelectorAll(".accent-dot").forEach(btn => {
    btn.classList.toggle("active", btn.classList.contains(accent));
  });
}

function togglePrefFixed() {
  document.getElementById("pref-fixed-row").style.display =
    document.getElementById("pref-points-mode").value === "fixed" ? "" : "none";
}

function toggleFixedPoints() {
  document.getElementById("fixed-pts-row").style.display =
    document.getElementById("qs-points-mode").value === "fixed" ? "" : "none";
}

function applyProfileDefaults() {
  const user = typeof getQurioUser === "function" ? getQurioUser() : null;
  if (profile.name || user?.name) document.getElementById("teacher-name").value = profile.name || user.name;
  if (profile.default_time_limit) document.getElementById("qs-time").value = profile.default_time_limit;
  if (profile.points_mode) document.getElementById("qs-points-mode").value = profile.points_mode;
  if (profile.fixed_points) document.getElementById("qs-fixed-pts").value = profile.fixed_points;
  toggleFixedPoints();
}

async function loadQuizList() {
  const el = document.getElementById("quiz-list");
  el.innerHTML = `<div class="loading-spinner">Loading...</div>`;
  try {
    const res = await fetch("/api/quizzes");
    allQuizzes = await res.json();
    animateCount("total-quizzes-stat", allQuizzes.length);
    renderQuizCards(allQuizzes);
  } catch {
    el.innerHTML = `<div class="loading-spinner" style="color:var(--red)">Error loading quizzes</div>`;
  }
}

function filterQuizzes() {
  const query = document.getElementById("quiz-search")?.value.trim().toLowerCase() || "";
  const filtered = allQuizzes.filter(q => (q.title || "").toLowerCase().includes(query));
  renderQuizCards(filtered);
}

function renderQuizCards(quizzes) {
  const el = document.getElementById("quiz-list");
  if (!quizzes.length) {
    el.innerHTML = `<div class="loading-spinner">No quizzes found. <button class="btn btn-primary" onclick="showTab('create')">Create one</button></div>`;
    return;
  }
  el.innerHTML = quizzes.map((q, index) => `
    <div class="quiz-card reveal-item" style="--delay:${index * 50}ms" onclick="hostQuiz('${q.id}')">
      <div class="quiz-card-top">
        <div class="quiz-thumb">${icon("stack")}</div>
      </div>
      <div class="quiz-card-title">${escapeHtml(q.title)}</div>
      <div class="quiz-card-meta">${escapeHtml(q.teacher_name || "Teacher")}</div>
      <div class="quiz-card-stat">
        ${icon("question")} <span>${q.question_count || 0} questions</span>
      </div>
      <div class="quiz-card-meta topics">${escapeHtml((q.topics || []).join(", ")) || "General"}</div>
      <div class="quiz-card-footer icon-actions">
        <button class="icon-btn primary" onclick="event.stopPropagation(); hostQuiz('${q.id}')" title="Host">${icon("play")}</button>
        <button class="icon-btn" onclick="event.stopPropagation(); editQuiz('${q.id}')" title="Edit">${icon("edit")}</button>
        <button class="icon-btn danger" onclick="event.stopPropagation(); deleteQuiz('${q.id}','${jsSafe(q.title)}')" title="Delete">${icon("trash")}</button>
      </div>
    </div>
  `).join("");
}

async function deleteQuiz(quizId, title) {
  if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
  try {
    await fetch(`/api/quiz/${quizId}`, { method: "DELETE" });
    toast("Quiz deleted");
    loadQuizList();
  } catch {
    toast("Error deleting quiz", "error");
  }
}

async function editQuiz(quizId) {
  try {
    const res = await fetch(`/api/quiz/${quizId}`);
    const quiz = await res.json();
    showTab("create");
    document.getElementById("create-tab-title").textContent = "Edit Quiz";
    document.getElementById("editing-quiz-id").value = quizId;
    document.getElementById("quiz-title").value = quiz.title;
    document.getElementById("teacher-name").value = quiz.teacher_name;
    const s = quiz.settings || {};
    document.getElementById("qs-time").value = s.default_time_limit || 20;
    document.getElementById("qs-points-mode").value = s.points_mode || "speed";
    document.getElementById("qs-fixed-pts").value = s.fixed_points || 100;
    toggleFixedPoints();
    document.getElementById("questions-container").innerHTML = "";
    questionCount = 0;
    quiz.questions.forEach(q => addQuestion(q));
  } catch {
    toast("Error loading quiz", "error");
  }
}

function cancelEdit() {
  document.getElementById("editing-quiz-id").value = "";
  document.getElementById("create-tab-title").textContent = "Create Quiz";
  document.getElementById("quiz-title").value = "";
  document.getElementById("questions-container").innerHTML = "";
  questionCount = 0;
  addQuestion();
  showTab("quizzes");
}

function addQuestion(data = null) {
  const tmpl = document.getElementById("q-template").content.cloneNode(true);
  const card = tmpl.querySelector(".question-card");
  const idx = questionCount;
  card.dataset.index = idx;
  card.querySelector(".q-num").textContent = `Q${idx + 1}`;
  card.querySelectorAll(".correct-radio").forEach(r => r.name = `correct-${idx}`);
  if (data) {
    card.querySelector(".q-text").value = data.text || "";
    card.querySelectorAll(".opt-input").forEach((input, i) => input.value = data.options?.[i] || "");
    const radios = card.querySelectorAll(".correct-radio");
    if (radios[data.correct_index]) radios[data.correct_index].checked = true;
    card.querySelector(".q-topic").value = data.topic || "";
    card.querySelector(".q-time").value = data.time_limit || 20;
  }
  document.getElementById("questions-container").appendChild(card);
  questionCount++;
}

function removeQuestion(btn) {
  btn.closest(".question-card").remove();
  renumberQuestions();
}

function moveQuestion(btn, dir) {
  const card = btn.closest(".question-card");
  const container = document.getElementById("questions-container");
  const cards = [...container.querySelectorAll(".question-card")];
  const idx = cards.indexOf(card);
  const target = cards[idx + dir];
  if (!target) return;
  if (dir === -1) container.insertBefore(card, target);
  else container.insertBefore(target, card);
  renumberQuestions();
}

function renumberQuestions() {
  document.querySelectorAll(".question-card").forEach((card, i) => {
    card.dataset.index = i;
    card.querySelector(".q-num").textContent = `Q${i + 1}`;
    card.querySelectorAll(".correct-radio").forEach(r => r.name = `correct-${i}`);
  });
  questionCount = document.querySelectorAll(".question-card").length;
}

async function saveQuiz() {
  const title = document.getElementById("quiz-title").value.trim();
  const teacher = document.getElementById("teacher-name").value.trim();
  const editId = document.getElementById("editing-quiz-id").value;
  if (!title || !teacher) {
    toast("Enter quiz title and your name", "error");
    return;
  }
  const settings = {
    default_time_limit: parseInt(document.getElementById("qs-time").value) || 20,
    points_mode: document.getElementById("qs-points-mode").value,
    fixed_points: parseInt(document.getElementById("qs-fixed-pts").value) || 100,
  };
  const cards = document.querySelectorAll(".question-card");
  if (!cards.length) {
    toast("Add at least one question", "error");
    return;
  }
  const questions = [];
  for (const [i, card] of [...cards].entries()) {
    const text = card.querySelector(".q-text").value.trim();
    const options = [...card.querySelectorAll(".opt-input")].map(o => o.value.trim());
    const correct_index = [...card.querySelectorAll(".correct-radio")].findIndex(r => r.checked);
    const topic = card.querySelector(".q-topic").value.trim() || "General";
    const time_limit = parseInt(card.querySelector(".q-time").value) || settings.default_time_limit;
    if (!text || options.some(o => !o)) {
      toast(`Q${i + 1}: fill in question and all options`, "error");
      return;
    }
    if (correct_index < 0) {
      toast(`Q${i + 1}: select the correct answer`, "error");
      return;
    }
    questions.push({ text, options, correct_index, topic, time_limit });
  }
  try {
    const url = editId ? `/api/quiz/${editId}` : "/api/quiz";
    const method = editId ? "PUT" : "POST";
    const body = editId
      ? { title, questions, settings }
      : { title, teacher_name: teacher, questions, settings };
    await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    toast(editId ? "Quiz updated" : "Quiz saved");
    cancelEdit();
  } catch {
    toast("Error saving quiz", "error");
  }
}

async function loadHostQuizList() {
  const el = document.getElementById("host-quiz-list");
  el.innerHTML = `<div class="loading-spinner">Loading...</div>`;
  try {
    const res = await fetch("/api/quizzes");
    const quizzes = await res.json();
    el.innerHTML = quizzes.map(q => `
      <div class="quiz-card" onclick="hostQuiz('${q.id}')">
        <div class="quiz-card-title">${escapeHtml(q.title)}</div>
        <div class="quiz-card-meta">${q.question_count} questions</div>
        <div class="quiz-card-meta">${escapeHtml((q.topics || []).join(", "))}</div>
      </div>
    `).join("");
  } catch {}
}

async function hostQuiz(quizId) {
  const user = typeof getQurioUser === "function" ? getQurioUser() : null;
  const name = profile.name || user?.name || prompt("Your name (for the session):");
  if (!name) return;
  teacherName = name;
  try {
    const [sessionRes, quizRes] = await Promise.all([
      fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quiz_id: quizId, teacher_name: name }),
      }),
      fetch(`/api/quiz/${quizId}`),
    ]);
    currentSession = await sessionRes.json();
    currentQuiz = await quizRes.json();
    sessionPlayers = [];
    questionResponses = {};
    showTab("host");
    showHostStep(2);
    document.getElementById("session-pin").textContent = currentSession.pin;
    document.getElementById("player-list").innerHTML = "";
    document.getElementById("player-count").textContent = "0";
    document.getElementById("start-btn").disabled = true;
    connectTeacherWS(currentSession.session_id);
  } catch {
    toast("Failed to create session", "error");
  }
}

function showHostStep(n) {
  document.querySelectorAll(".host-step").forEach(s => s.classList.add("hidden"));
  document.getElementById(`host-step-${n}`).classList.remove("hidden");
}

function connectTeacherWS(sessionId) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/${sessionId}/teacher/${encodeURIComponent(teacherName)}`);
  ws.onmessage = evt => handleTeacherMessage(JSON.parse(evt.data));
  ws.onerror = () => toast("WebSocket error", "error");
}

function handleTeacherMessage(msg) {
  if (msg.type === "student_joined") {
    if (!sessionPlayers.includes(msg.student_name)) sessionPlayers.push(msg.student_name);
    document.getElementById("player-count").textContent = sessionPlayers.length;
    renderLobbyPlayers();
    renderLivePlayers();
    document.getElementById("start-btn").disabled = sessionPlayers.length === 0;
  }
  if (msg.type === "student_kicked") {
    sessionPlayers = sessionPlayers.filter(name => name !== msg.student_name);
    document.getElementById("player-count").textContent = sessionPlayers.length;
    renderLobbyPlayers();
    renderLivePlayers();
    document.getElementById("start-btn").disabled = sessionPlayers.length === 0;
    toast(`${msg.student_name} was kicked`);
  }
  if (msg.type === "answer_received") {
    if (msg.question_index === questionIndex && !msg.duplicate) {
      questionResponses[msg.student_name] = msg;
      responseCount = Object.keys(questionResponses).length;
      correctCount = Object.values(questionResponses).filter(r => r.is_correct).length;
    }
    document.getElementById("response-count").textContent = responseCount;
    document.getElementById("correct-count").textContent = correctCount;
    renderLivePlayers();
    if (msg.scores) renderLiveLeaderboard(msg.scores);
  }
  if (msg.type === "quiz_ended") {
    clearInterval(timerInterval);
    showHostStep(4);
    renderFinalLeaderboard(msg.analytics.leaderboard || []);
    document.getElementById("analytics-link").href = `/analytics/${currentSession.session_id}`;
    document.getElementById("results-download-link").href = `/api/session/${currentSession.session_id}/results.pdf`;
  }
}

function renderLobbyPlayers() {
  document.getElementById("player-list").innerHTML = sessionPlayers.map(name => `
    <li>${escapeHtml(name)} <button class="btn-icon danger-text" onclick="kickStudent('${jsSafe(name)}')">x kick</button></li>
  `).join("");
}

async function kickStudent(name) {
  if (!window.confirm(`Kick "${name}" from the session?`)) return;
  try {
    await fetch("/api/session/kick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: currentSession.session_id, student_name: name }),
    });
  } catch {
    toast("Error kicking student", "error");
  }
}

function startQuiz() {
  document.getElementById("start-btn").disabled = true;
  questionIndex = -1;
  showHostStep(3);
  renderLivePlayers();
  renderLiveLeaderboard(Object.fromEntries(sessionPlayers.map(name => [name, 0])));
  nextQuestion();
}

function handleNextButton(event) {
  event?.preventDefault();
  event?.stopPropagation();
  const question = currentQuiz?.questions?.[questionIndex];
  const reveal = document.getElementById("reveal-bar");
  const revealVisible = reveal && !reveal.classList.contains("hidden");
  if (questionIndex >= 0 && question && !questionRevealed && !revealVisible) {
    revealAnswer(question);
    return;
  }
  nextQuestion();
}

function nextQuestion() {
  questionIndex++;
  if (questionIndex >= currentQuiz.questions.length) {
    ws.send(JSON.stringify({ type: "end_quiz" }));
    return;
  }
  const q = currentQuiz.questions[questionIndex];
  responseCount = 0;
  correctCount = 0;
  questionResponses = {};
  document.getElementById("response-count").textContent = "0";
  document.getElementById("correct-count").textContent = "0";
  document.getElementById("q-progress").textContent = `Question ${questionIndex + 1} / ${currentQuiz.questions.length}`;
  document.getElementById("current-q-display").textContent = q.text;
  const optColors = ["opt-a", "opt-b", "opt-c", "opt-d"];
  const optLabels = ["A", "B", "C", "D"];
  document.getElementById("current-opts-display").innerHTML = q.options.map((o, i) => `
    <div class="opt-chip ${optColors[i]}"><span style="font-weight:700">${optLabels[i]}</span> ${escapeHtml(o)}</div>
  `).join("");
  document.getElementById("reveal-bar").classList.add("hidden");
  questionRevealed = false;
  document.getElementById("next-btn").disabled = false;
  document.getElementById("next-btn").textContent = "End Question ->";
  renderLivePlayers();
  ws.send(JSON.stringify({ type: "next_question", question_index: questionIndex, time_limit: q.time_limit }));
  startTimer(q.time_limit, q);
}

function startTimer(seconds, question) {
  clearInterval(timerInterval);
  const circ = document.getElementById("timer-ring");
  const total = 150.8;
  let remaining = seconds;
  document.getElementById("timer-text").textContent = remaining;
  circ.style.strokeDashoffset = 0;
  timerInterval = setInterval(() => {
    remaining--;
    document.getElementById("timer-text").textContent = Math.max(0, remaining);
    circ.style.strokeDashoffset = ((seconds - remaining) / seconds) * total;
    if (remaining <= 0) {
      clearInterval(timerInterval);
      revealAnswer(question);
    }
  }, 1000);
}

function revealAnswer(question) {
  if (!question) return;
  if (questionRevealed) {
    document.getElementById("next-btn").disabled = false;
    document.getElementById("next-btn").textContent = "Next ->";
    return;
  }
  questionRevealed = true;
  clearInterval(timerInterval);
  const reveal = document.getElementById("reveal-bar");
  reveal.classList.remove("hidden");
  reveal.innerHTML = `Correct answer: <strong>${escapeHtml(question.options[question.correct_index])}</strong>`;
  ws.send(JSON.stringify({ type: "reveal_answer", correct_index: question.correct_index }));
  document.getElementById("next-btn").disabled = false;
  document.getElementById("next-btn").textContent = "Next ->";
}

function bindNextButton() {
  const btn = document.getElementById("next-btn");
  if (!btn) return;
  btn.onclick = handleNextButton;
}

function renderLivePlayers() {
  const labels = ["A", "B", "C", "D"];
  document.getElementById("live-players").innerHTML = sessionPlayers.map(name => {
    const answer = questionResponses[name];
    const status = answer
      ? `<span class="answer-pill ${answer.is_correct ? "correct" : "wrong"}">${answer.is_correct ? "Correct" : "Wrong"} - ${labels[answer.selected_index] || "?"} - +${answer.points}</span>`
      : `<span class="answer-pill waiting">Waiting</span>`;
    return `
      <div class="live-player-row">
        <div><strong>${escapeHtml(name)}</strong>${status}</div>
        <button class="btn-icon danger-text" onclick="kickStudent('${jsSafe(name)}')">x</button>
      </div>
    `;
  }).join("");
}

function renderLiveLeaderboard(scores) {
  sessionPlayers = [...new Set([...sessionPlayers, ...Object.keys(scores)])];
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const medals = ["1", "2", "3"];
  document.getElementById("live-leaderboard").innerHTML = sorted.map(([name, score], i) => `
    <div class="lb-row">
      <span class="lb-rank ${i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : ""}">${medals[i] || i + 1}</span>
      <span class="lb-name">${escapeHtml(name)}</span>
      <span class="lb-score">${score}</span>
    </div>
  `).join("");
  renderLivePlayers();
}

function renderFinalLeaderboard(lb) {
  const medals = ["1st", "2nd", "3rd"];
  document.getElementById("winner-podium").innerHTML = lb.slice(0, 3).map((r, i) => `
    <div class="winner winner-${i + 1}">
      <span>${medals[i]}</span>
      <strong>${escapeHtml(r.name)}</strong>
      <small>${r.score} pts</small>
    </div>
  `).join("");
  document.getElementById("final-leaderboard").innerHTML = lb.slice(0, 10).map((r, i) => `
    <div class="lb-row">
      <span class="lb-rank ${i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : ""}">${medals[i] || i + 1}</span>
      <span class="lb-name">${escapeHtml(r.name)}</span>
      <span class="lb-score">${r.score}</span>
    </div>
  `).join("");
}

function animateCount(id, target) {
  const el = document.getElementById(id);
  if (!el) return;
  const end = Number(target) || 0;
  const start = Number(el.textContent) || 0;
  const duration = 650;
  const started = performance.now();
  function tick(now) {
    const progress = Math.min((now - started) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(start + (end - start) * eased);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function openLogoutModal() {
  document.getElementById("logout-modal")?.classList.remove("hidden");
}

function closeLogoutModal() {
  document.getElementById("logout-modal")?.classList.add("hidden");
}

function confirmLogout() {
  closeLogoutModal();
  signOutQurio();
}

function addRipple(event) {
  const target = event.currentTarget;
  const rect = target.getBoundingClientRect();
  const ripple = document.createElement("span");
  ripple.className = "ripple";
  const size = Math.max(rect.width, rect.height);
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
  target.appendChild(ripple);
  setTimeout(() => ripple.remove(), 520);
}

function bindInteractiveEffects() {
  document.addEventListener("click", event => {
    const clickable = event.target.closest(".btn, .icon-btn, .nav-btn");
    if (clickable && !clickable.disabled) addRipple({ currentTarget: clickable, clientX: event.clientX, clientY: event.clientY });
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeLogoutModal();
    }
  });
}

function hydrateStaticIcons() {
  document.querySelectorAll("[data-icon]").forEach(el => {
    el.innerHTML = icon(el.dataset.icon);
  });
}

function icon(name) {
  const icons = {
    stack: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z"/><path d="m3 12 9 4.5L21 12"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>`,
    search: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
    play: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7L8 5Z"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>`,
    dots: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
    question: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 18h.01"/><path d="M9.2 9a3 3 0 1 1 4.7 2.5c-1 .7-1.9 1.3-1.9 2.8"/></svg>`,
    moon: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15.5A8.5 8.5 0 0 1 8.5 4a7 7 0 1 0 11.5 11.5Z"/></svg>`,
    sun: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`,
    settings: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.8 1.8 0 0 0 .36 2l.05.05-2 3.46-.07-.02a1.8 1.8 0 0 0-2.1.74l-.04.07h-4l-.04-.07a1.8 1.8 0 0 0-2.1-.74l-.07.02-2-3.46.05-.05a1.8 1.8 0 0 0 .36-2L7.76 15l-2.16-1.25v-3.5L7.76 9l.04-.08a1.8 1.8 0 0 0-.36-2l-.05-.05 2-3.46.07.02a1.8 1.8 0 0 0 2.1-.74l.04-.07h4l.04.07a1.8 1.8 0 0 0 2.1.74l.07-.02 2 3.46-.05.05a1.8 1.8 0 0 0-.36 2l.04.08 2.16 1.25v3.5L19.44 15Z"/></svg>`,
    logout: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4"/><path d="M18 12H9"/></svg>`,
  };
  return icons[name] || "";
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

function jsSafe(value) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

(async () => {
  hydrateStaticIcons();
  bindInteractiveEffects();
  bindNextButton();
  await loadProfile();
  loadQuizList();
  applyProfileDefaults();
  updateSidebarProfile();
  addQuestion();
})();
