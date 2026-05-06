(function () {
  const saved = localStorage.getItem("qurio-theme") || "dark";
  const accent = localStorage.getItem("qurio-accent") || "aurora";
  document.documentElement.dataset.theme = saved;
  document.documentElement.dataset.accent = accent;
})();

function setTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  localStorage.setItem("qurio-theme", next);
  document.documentElement.dataset.theme = next;
}

function setAccentTheme(accent) {
  const allowed = ["aurora", "ocean", "sunset", "candy", "forest"];
  const next = allowed.includes(accent) ? accent : "aurora";
  localStorage.setItem("qurio-accent", next);
  document.documentElement.dataset.accent = next;
}

function toggleTheme() {
  const current = localStorage.getItem("qurio-theme") || "dark";
  setTheme(current === "dark" ? "light" : "dark");
}
