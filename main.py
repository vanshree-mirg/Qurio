from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Request
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel
from typing import List, Optional
import asyncio
import os

from firebase_config import init_firebase
from models import (
    create_quiz, get_quiz, list_quizzes, update_quiz, delete_quiz,
    create_session, get_session_by_pin, get_session,
    add_student, list_students, save_response, kick_student,
    advance_question, end_session, get_analytics,
    save_teacher_profile, get_teacher_profile, get_session_results,
)

app = FastAPI(title="Qurio")
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")


@app.on_event("startup")
def startup():
    init_firebase()
    print("✅ Firebase connected")


# ── WebSocket connection manager ──────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.connections: dict[str, list] = {}

    def connect(self, session_id: str, ws: WebSocket, role: str, name: str):
        self.connections.setdefault(session_id, [])
        self.connections[session_id].append({"ws": ws, "role": role, "name": name})

    def disconnect(self, session_id: str, ws: WebSocket):
        if session_id in self.connections:
            self.connections[session_id] = [
                c for c in self.connections[session_id] if c["ws"] != ws
            ]

    async def broadcast(self, session_id: str, message: dict):
        conns = self.connections.get(session_id, [])
        dead = []
        for c in conns:
            try:
                await c["ws"].send_json(message)
            except Exception:
                dead.append(c)
        for d in dead:
            try:
                self.connections[session_id].remove(d)
            except ValueError:
                pass

    async def send_to_ws(self, ws: WebSocket, message: dict):
        try:
            await ws.send_json(message)
        except Exception:
            pass

    async def send_to_student(self, session_id: str, student_name: str, message: dict):
        for c in self.connections.get(session_id, []):
            if c["role"] == "student" and c["name"] == student_name:
                await self.send_to_ws(c["ws"], message)

    def student_count(self, session_id: str) -> int:
        return sum(1 for c in self.connections.get(session_id, []) if c["role"] == "student")

    def get_student_names(self, session_id: str) -> list:
        return [c["name"] for c in self.connections.get(session_id, []) if c["role"] == "student"]


manager = ConnectionManager()


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class QuestionIn(BaseModel):
    text: str
    options: List[str]
    correct_index: int
    topic: str
    time_limit: int = 20

class QuizSettingsIn(BaseModel):
    default_time_limit: int = 20
    points_mode: str = "speed"
    fixed_points: int = 100

class QuizIn(BaseModel):
    title: str
    teacher_name: str
    questions: List[QuestionIn]
    settings: Optional[QuizSettingsIn] = None

class QuizUpdateIn(BaseModel):
    title: str
    questions: List[QuestionIn]
    settings: Optional[QuizSettingsIn] = None

class SessionIn(BaseModel):
    quiz_id: str
    teacher_name: str

class JoinIn(BaseModel):
    pin: str
    student_name: str

class AnswerIn(BaseModel):
    session_id: str
    student_name: str
    question_index: int
    selected_index: int
    time_taken: float
    topic: str
    correct_index: int
    points_mode: str = "speed"
    fixed_points: int = 100
    time_limit: int = 20
    point_multiplier: float = 1.0
    streak_bonus: int = 0
    powerup_used: Optional[str] = None

class KickIn(BaseModel):
    session_id: str
    student_name: str

class TeacherProfileIn(BaseModel):
    name: str
    default_time_limit: int = 20
    points_mode: str = "speed"
    fixed_points: int = 100
    theme: str = "dark"
    accent: str = "aurora"


# ── Pages ─────────────────────────────────────────────────────────────────────

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/teacher", response_class=HTMLResponse)
async def teacher_page(request: Request):
    return templates.TemplateResponse("teacher.html", {"request": request})

@app.get("/student", response_class=HTMLResponse)
async def student_page(request: Request):
    return templates.TemplateResponse("student.html", {"request": request})

@app.get("/analytics/{session_id}", response_class=HTMLResponse)
async def analytics_page(request: Request, session_id: str):
    return templates.TemplateResponse("analytics.html", {"request": request, "session_id": session_id})


# ── Quiz API ──────────────────────────────────────────────────────────────────

@app.post("/api/quiz")
def api_create_quiz(data: QuizIn):
    settings = data.settings.dict() if data.settings else None
    quiz_id = create_quiz(data.title, data.teacher_name,
                          [q.dict() for q in data.questions], settings)
    return {"quiz_id": quiz_id}

@app.put("/api/quiz/{quiz_id}")
def api_update_quiz(quiz_id: str, data: QuizUpdateIn):
    settings = data.settings.dict() if data.settings else None
    update_quiz(quiz_id, data.title, [q.dict() for q in data.questions], settings)
    return {"ok": True}

@app.delete("/api/quiz/{quiz_id}")
def api_delete_quiz(quiz_id: str):
    delete_quiz(quiz_id)
    return {"ok": True}

@app.get("/api/quizzes")
def api_list_quizzes():
    return list_quizzes()

@app.get("/api/quiz/{quiz_id}")
def api_get_quiz(quiz_id: str):
    quiz = get_quiz(quiz_id)
    if not quiz:
        raise HTTPException(404, "Quiz not found")
    return quiz


# ── Teacher profile API ───────────────────────────────────────────────────────

@app.get("/api/profile")
def api_get_profile():
    return get_teacher_profile()

@app.post("/api/profile")
def api_save_profile(data: TeacherProfileIn):
    save_teacher_profile(data.dict())
    return {"ok": True}

@app.get("/api/firebase-client-config")
def api_firebase_client_config():
    defaults = {
        "apiKey": "AIzaSyC9nG4d0umEnYrhrF1AE79vqsZbGUeuKq0",
        "authDomain": "qurio-8ba41.firebaseapp.com",
        "projectId": "qurio-8ba41",
        "storageBucket": "qurio-8ba41.firebasestorage.app",
        "messagingSenderId": "930771411823",
        "appId": "1:930771411823:web:82b400c169a5265739fe9a",
        "measurementId": "G-QBX4YV2458",
    }
    env_keys = {
        "apiKey": "FIREBASE_API_KEY",
        "authDomain": "FIREBASE_AUTH_DOMAIN",
        "projectId": "FIREBASE_PROJECT_ID",
        "storageBucket": "FIREBASE_STORAGE_BUCKET",
        "messagingSenderId": "FIREBASE_MESSAGING_SENDER_ID",
        "appId": "FIREBASE_APP_ID",
        "measurementId": "FIREBASE_MEASUREMENT_ID",
    }
    config = {
        client_key: os.getenv(env_key, defaults[client_key])
        for client_key, env_key in env_keys.items()
    }
    return {"configured": all(config[k] for k in ["apiKey", "authDomain", "projectId", "appId"]), "config": config}


# ── Session API ───────────────────────────────────────────────────────────────

@app.post("/api/session")
def api_create_session(data: SessionIn):
    return create_session(data.quiz_id, data.teacher_name)

@app.post("/api/session/join")
async def api_join_session(data: JoinIn):
    session = get_session_by_pin(data.pin)
    if not session:
        raise HTTPException(404, "Invalid PIN or session not found")
    kicked = session.get("kicked_students", [])
    if data.student_name in kicked:
        raise HTTPException(403, "You have been removed from this session")
    student_id = add_student(session["id"], data.student_name)
    await manager.broadcast(session["id"], {
        "type": "student_joined",
        "student_name": data.student_name,
        "student_count": manager.student_count(session["id"]) + 1,
    })
    return {"session_id": session["id"], "student_id": student_id, "quiz_id": session["quiz_id"]}

@app.post("/api/session/kick")
async def api_kick_student(data: KickIn):
    kick_student(data.session_id, data.student_name)
    # Tell the kicked student via WS
    await manager.send_to_student(data.session_id, data.student_name, {
        "type": "kicked"
    })
    # Tell teacher the updated list
    await manager.broadcast(data.session_id, {
        "type": "student_kicked",
        "student_name": data.student_name,
    })
    return {"ok": True}

@app.post("/api/answer")
async def api_submit_answer(data: AnswerIn):
    is_correct = data.selected_index == data.correct_index
    result = save_response(
        data.session_id, data.student_name,
        data.question_index, data.selected_index,
        is_correct, data.time_taken, data.topic,
        data.points_mode, data.fixed_points, data.time_limit,
        data.point_multiplier, data.streak_bonus, data.powerup_used,
    )
    points = result["points"]
    # Get updated scores to broadcast live leaderboard
    session = get_session(data.session_id)
    scores = session.get("scores", {}) if session else {}
    await manager.broadcast(data.session_id, {
        "type": "answer_received",
        "student_name": data.student_name,
        "question_index": data.question_index,
        "selected_index": data.selected_index,
        "is_correct": is_correct,
        "points": points,
        "time_taken": data.time_taken,
        "duplicate": result["duplicate"],
        "scores": scores,
    })
    return {"is_correct": is_correct, "points": points, "duplicate": result["duplicate"]}

@app.get("/api/analytics/{session_id}")
def api_get_analytics(session_id: str):
    return get_analytics(session_id)

@app.get("/api/session/{session_id}/results.pdf")
def api_download_results_pdf(session_id: str):
    results = get_session_results(session_id)
    if not results:
        raise HTTPException(404, "Session not found")
    lines = ["Qurio Quiz Results", f"Session: {session_id}", "", "Student Name - Marks"]
    lines.extend([f"{row['name']} - {row['marks']}" for row in results["rows"]])
    pdf = _simple_pdf(lines)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="qurio-results-{session_id}.pdf"'},
    )

def _pdf_escape(text: str) -> str:
    return str(text).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

def _simple_pdf(lines: list[str]) -> bytes:
    content_lines = ["BT", "/F1 18 Tf", "72 760 Td", "24 TL"]
    for idx, line in enumerate(lines):
        if idx == 1:
            content_lines.append("/F1 10 Tf")
        if idx == 3:
            content_lines.append("/F1 13 Tf")
        content_lines.append(f"({_pdf_escape(line)}) Tj")
        content_lines.append("T*")
    content_lines.append("ET")
    stream = "\n".join(content_lines).encode("latin-1", "replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(f"{i} 0 obj\n".encode())
        pdf.extend(obj)
        pdf.extend(b"\nendobj\n")
    xref_at = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode())
    pdf.extend(f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF".encode())
    return bytes(pdf)


# ── WebSocket ─────────────────────────────────────────────────────────────────

@app.websocket("/ws/{session_id}/{role}/{name}")
async def websocket_endpoint(websocket: WebSocket, session_id: str, role: str, name: str):
    await websocket.accept()
    manager.connect(session_id, websocket, role, name)

    try:
        session = get_session(session_id)
        if session:
            await manager.send_to_ws(websocket, {
                "type": "session_state",
                "status": session["status"],
                "current_question_index": session.get("current_question_index", -1),
                "scores": session.get("scores", {}),
            })

        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type")

            if msg_type == "next_question" and role == "teacher":
                idx = data["question_index"]
                advance_question(session_id, idx)
                await manager.broadcast(session_id, {
                    "type": "question_start",
                    "question_index": idx,
                    "time_limit": data.get("time_limit", 20),
                })

            elif msg_type == "end_quiz" and role == "teacher":
                end_session(session_id)
                analytics = get_analytics(session_id)
                await manager.broadcast(session_id, {
                    "type": "quiz_ended",
                    "analytics": analytics,
                })

            elif msg_type == "reveal_answer" and role == "teacher":
                session = get_session(session_id)
                scores = session.get("scores", {}) if session else {}
                await manager.broadcast(session_id, {
                    "type": "answer_reveal",
                    "correct_index": data["correct_index"],
                    "scores": scores,
                })

    except WebSocketDisconnect:
        manager.disconnect(session_id, websocket)
        if role == "student":
            await manager.broadcast(session_id, {
                "type": "student_left",
                "student_name": name,
            })
