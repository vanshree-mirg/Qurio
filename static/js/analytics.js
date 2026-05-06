// SESSION_ID is injected by Jinja2 in analytics.html

async function loadAnalytics() {
  try {
    const res = await fetch(`/api/analytics/${SESSION_ID}`);
    const data = await res.json();
    render(data);
  } catch (e) {
    document.querySelector(".analytics-wrap").innerHTML += `<p style="color:var(--red)">Error loading analytics.</p>`;
  }
}

function render(data) {
  document.getElementById("session-id-badge").textContent = `Session: ${SESSION_ID.slice(0,12)}...`;

  // Summary stats
  const lb = data.leaderboard || [];
  document.getElementById("stat-players").textContent  = lb.length;
  document.getElementById("stat-top-score").textContent = lb.length ? lb[0].score : 0;

  const topicStats = data.topic_stats || {};
  const allAcc = Object.values(topicStats).map(v => v.accuracy);
  const avgAcc = allAcc.length ? Math.round(allAcc.reduce((a,b) => a+b, 0) / allAcc.length) : 0;
  document.getElementById("stat-avg-acc").textContent = avgAcc + "%";

  const weak = data.weak_topics || [];
  document.getElementById("stat-weak").textContent = weak.length;

  // Leaderboard
  const medals = ["🥇", "🥈", "🥉"];
  document.getElementById("leaderboard-list").innerHTML = lb.slice(0, 10).map((r, i) => `
    <div class="lb-row">
      <span class="lb-rank ${i===0?'gold':i===1?'silver':i===2?'bronze':''}">${medals[i] || i+1}</span>
      <span class="lb-name">${r.name}</span>
      <span class="lb-score">${r.score}</span>
    </div>
  `).join("");

  // Chart defaults
  const chartDefaults = {
    font: { family: "'DM Sans', sans-serif", size: 13 },
    color: "#8884a8",
  };
  Chart.defaults.font = chartDefaults.font;
  Chart.defaults.color = chartDefaults.color;

  // Topic accuracy bar chart
  const topicLabels = Object.keys(topicStats);
  const topicAccs   = topicLabels.map(t => topicStats[t].accuracy);
  const topicColors = topicAccs.map(a => a >= 75 ? "#22d4a0" : a >= 50 ? "#fbbf24" : "#fc5c7d");

  new Chart(document.getElementById("topicChart"), {
    type: "bar",
    data: {
      labels: topicLabels,
      datasets: [{
        label: "Accuracy %",
        data: topicAccs,
        backgroundColor: topicColors,
        borderRadius: 6,
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true, max: 100,
          grid: { color: "#2a2a38" },
          ticks: { callback: v => v + "%" }
        },
        x: { grid: { display: false } }
      }
    }
  });

  // Per-question accuracy line chart
  const qStats  = data.question_stats || {};
  const qKeys   = Object.keys(qStats).map(Number).sort((a,b) => a-b);
  const qAccs   = qKeys.map(k => qStats[k].accuracy);

  new Chart(document.getElementById("questionChart"), {
    type: "line",
    data: {
      labels: qKeys.map(k => `Q${parseInt(k)+1}`),
      datasets: [{
        label: "Accuracy %",
        data: qAccs,
        borderColor: "#7c5cfc",
        backgroundColor: "rgba(124,92,252,0.12)",
        pointBackgroundColor: "#7c5cfc",
        tension: 0.35,
        fill: true,
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true, max: 100,
          grid: { color: "#2a2a38" },
          ticks: { callback: v => v + "%" }
        },
        x: { grid: { display: false } }
      }
    }
  });

  // Weak topics
  if (weak.length) {
    document.getElementById("weak-list").innerHTML = weak.map(t => `
      <div class="weak-chip">⚠️ ${t}</div>
    `).join("");
  } else {
    document.getElementById("weak-card").innerHTML += `<p style="color:var(--green);margin-top:8px">✅ All topics above 60% — great job!</p>`;
  }
}

loadAnalytics();
