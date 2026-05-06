const AUTH_KEY = "qurio-user";

function getQurioUser() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
  } catch {
    return null;
  }
}

function setQurioUser(user) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(user));
}

function clearQurioUser() {
  localStorage.removeItem(AUTH_KEY);
}

function requireAuth() {
  if (!getQurioUser()) {
    location.href = "/";
  }
}

function signOutQurio() {
  clearQurioUser();
  location.href = "/";
}

function fillAuthName(targetId) {
  const user = getQurioUser();
  const el = document.getElementById(targetId);
  if (user && el && !el.value) el.value = user.name || user.email || "";
}
