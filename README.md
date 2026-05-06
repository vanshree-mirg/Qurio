# QuizBlitz — Kahoot-style Quiz App

## Project Structure

```
quizapp/
├── main.py                 ← FastAPI app + WebSocket endpoints
├── firebase_config.py      ← Firebase initialization
├── models.py               ← All Firestore DB operations
├── requirements.txt
├── serviceAccountKey.json  ← (YOU ADD THIS — from Firebase Console)
├── templates/
│   ├── index.html          ← Landing page
│   ├── teacher.html        ← Teacher dashboard
│   ├── student.html        ← Student join + quiz interface
│   └── analytics.html      ← Post-quiz analytics
└── static/
    ├── css/style.css       ← All styles
    └── js/
        ├── teacher.js      ← Quiz creation + session hosting
        ├── student.js      ← Join + answer flow
        └── analytics.js    ← Charts and stats
```

## Setup

### 1. Add your Firebase credentials
Copy your `serviceAccountKey.json` into the `quizapp/` folder.

### 2. Install dependencies
```bash
pip install -r requirements.txt
```

### 3. Run the server
```bash
cd quizapp
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### Google sign-in setup
The server still uses `serviceAccountKey.json` for Firestore, but the browser also needs your Firebase Web App config for Google/email login. Set these environment variables before starting the app:

```bash
FIREBASE_API_KEY=...
FIREBASE_AUTH_DOMAIN=...
FIREBASE_PROJECT_ID=...
FIREBASE_APP_ID=...
FIREBASE_STORAGE_BUCKET=...
FIREBASE_MESSAGING_SENDER_ID=...
```

Get them from Firebase Console -> Project settings -> Your apps -> Web app config. In Firebase Console -> Authentication -> Sign-in method, keep Google enabled and add your local/dev domain, such as `localhost`, to Authorized domains if it is not already there.

### 4. Open in browser
- **Home:** http://localhost:8000
- **Teacher:** http://localhost:8000/teacher
- **Student:** http://localhost:8000/student

---

## How to Use

### Teacher Flow
1. Go to `/teacher` → **Create Quiz** tab
2. Add questions with 4 options, mark the correct one, set topic + timer
3. Save the quiz
4. Go to **Host Session** → pick your quiz → share the 6-digit PIN
5. Start the quiz when students join
6. Advance through questions — timer auto-reveals the answer
7. View full analytics after the quiz

### Student Flow
1. Go to `/student`
2. Enter the PIN + your name
3. Wait for teacher to start
4. Answer each question before the timer runs out
5. See your score and leaderboard after each question

---

## Firestore Collections

| Collection | Purpose |
|---|---|
| `quizzes` | Quiz metadata |
| `quizzes/{id}/questions` | Questions per quiz |
| `sessions` | Live session state + scores |
| `sessions/{id}/students` | Joined students |
| `sessions/{id}/responses` | All answers (for analytics) |

---

## Scoring

- Correct answer: up to **1000 points** (max at 0s, minus 20 per second)
- Wrong/unanswered: **0 points**
- Leaderboard updates after each question

## Analytics

After the quiz, the teacher sees:
- 🏆 Full leaderboard
- 📚 Per-topic accuracy (bar chart, color-coded: green ≥75%, yellow ≥50%, red <50%)
- 📝 Per-question accuracy (line chart)
- ⚠️ Weak topics (below 60% accuracy)
