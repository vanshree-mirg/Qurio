from firebase_config import get_db
from firebase_admin import firestore
from google.cloud.firestore_v1 import SERVER_TIMESTAMP
import random
from datetime import datetime


# ── Quiz helpers ──────────────────────────────────────────────────────────────

def create_quiz(title: str, teacher_name: str, questions: list,
                settings: dict = None) -> str:
    db = get_db()
    quiz_ref = db.collection("quizzes").document()
    quiz_ref.set({
        "title": title,
        "teacher_name": teacher_name,
        "created_at": SERVER_TIMESTAMP,
        "question_count": len(questions),
        "topics": list({q["topic"] for q in questions}),
        "settings": settings or {
            "default_time_limit": 20,
            "points_mode": "speed",
            "fixed_points": 100,
        },
    })
    for i, q in enumerate(questions):
        quiz_ref.collection("questions").document(str(i)).set({
            "index": i,
            "text": q["text"],
            "options": q["options"],
            "correct_index": q["correct_index"],
            "topic": q.get("topic", "General"),
            "time_limit": q.get("time_limit", 20),
        })
    return quiz_ref.id


def update_quiz(quiz_id: str, title: str, questions: list, settings: dict = None):
    db = get_db()
    quiz_ref = db.collection("quizzes").document(quiz_id)
    quiz_ref.update({
        "title": title,
        "question_count": len(questions),
        "topics": list({q["topic"] for q in questions}),
        "settings": settings or {},
        "updated_at": SERVER_TIMESTAMP,
    })
    for q in quiz_ref.collection("questions").get():
        q.reference.delete()
    for i, q in enumerate(questions):
        quiz_ref.collection("questions").document(str(i)).set({
            "index": i,
            "text": q["text"],
            "options": q["options"],
            "correct_index": q["correct_index"],
            "topic": q.get("topic", "General"),
            "time_limit": q.get("time_limit", 20),
        })


def delete_quiz(quiz_id: str):
    db = get_db()
    quiz_ref = db.collection("quizzes").document(quiz_id)
    for q in quiz_ref.collection("questions").get():
        q.reference.delete()
    quiz_ref.delete()


def get_quiz(quiz_id: str) -> dict:
    db = get_db()
    doc = db.collection("quizzes").document(quiz_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict()
    data["id"] = doc.id
    questions = db.collection("quizzes").document(quiz_id)\
                  .collection("questions").order_by("index").get()
    data["questions"] = [dict(q.to_dict(), id=q.id) for q in questions]
    if hasattr(data.get("created_at"), "isoformat"):
        data["created_at"] = data["created_at"].isoformat()
    return data


def list_quizzes() -> list:
    db = get_db()
    docs = db.collection("quizzes").order_by("created_at", direction="DESCENDING").get()
    result = []
    for d in docs:
        item = d.to_dict()
        item["id"] = d.id
        if hasattr(item.get("created_at"), "isoformat"):
            item["created_at"] = item["created_at"].isoformat()
        result.append(item)
    return result


# ── Teacher profile ───────────────────────────────────────────────────────────

def save_teacher_profile(profile: dict):
    db = get_db()
    db.collection("teacher_profile").document("default").set(profile, merge=True)


def get_teacher_profile() -> dict:
    db = get_db()
    doc = db.collection("teacher_profile").document("default").get()
    if not doc.exists:
        return {
            "name": "",
            "default_time_limit": 20,
            "points_mode": "speed",
            "fixed_points": 100,
            "theme": "dark",
            "accent": "aurora",
        }
    data = doc.to_dict()
    data.setdefault("theme", "dark")
    data.setdefault("default_time_limit", 20)
    data.setdefault("points_mode", "speed")
    data.setdefault("fixed_points", 100)
    data.setdefault("accent", "aurora")
    return data


# ── Session helpers ───────────────────────────────────────────────────────────

def _generate_pin() -> str:
    db = get_db()
    while True:
        pin = str(random.randint(100000, 999999))
        existing = db.collection("sessions")\
                     .where("pin", "==", pin)\
                     .where("status", "in", ["waiting", "active"])\
                     .get()
        if not existing:
            return pin


def create_session(quiz_id: str, teacher_name: str) -> dict:
    db = get_db()
    pin = _generate_pin()
    session_ref = db.collection("sessions").document()
    session_ref.set({
        "quiz_id": quiz_id,
        "pin": pin,
        "teacher_name": teacher_name,
        "status": "waiting",
        "current_question_index": -1,
        "started_at": None,
        "ended_at": None,
        "scores": {},
        "kicked_students": [],
        "created_at": SERVER_TIMESTAMP,
    })
    return {"session_id": session_ref.id, "pin": pin}


def get_session_by_pin(pin: str) -> dict | None:
    db = get_db()
    docs = db.collection("sessions")\
             .where("pin", "==", pin)\
             .where("status", "in", ["waiting", "active"])\
             .limit(1).get()
    if not docs:
        return None
    d = docs[0]
    data = d.to_dict()
    data["id"] = d.id
    return data


def get_session(session_id: str) -> dict | None:
    db = get_db()
    doc = db.collection("sessions").document(session_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict()
    data["id"] = doc.id
    return data


def add_student(session_id: str, student_name: str) -> str:
    db = get_db()
    ref = db.collection("sessions").document(session_id)\
            .collection("students").document()
    ref.set({"name": student_name, "joined_at": SERVER_TIMESTAMP, "kicked": False})
    db.collection("sessions").document(session_id).update({
        f"scores.{student_name}": 0
    })
    return ref.id


def kick_student(session_id: str, student_name: str):
    db = get_db()
    docs = db.collection("sessions").document(session_id)\
             .collection("students")\
             .where("name", "==", student_name).get()
    for d in docs:
        d.reference.update({"kicked": True})
    db.collection("sessions").document(session_id).update({
        "kicked_students": firestore.ArrayUnion([student_name])
    })


def list_students(session_id: str) -> list:
    db = get_db()
    docs = db.collection("sessions").document(session_id)\
             .collection("students")\
             .where("kicked", "==", False).get()
    return [d.to_dict()["name"] for d in docs]


def save_response(session_id: str, student_name: str,
                  question_index: int, selected_index: int,
                  is_correct: bool, time_taken: float, topic: str,
                  points_mode: str = "speed", fixed_points: int = 100,
                  time_limit: int = 20, point_multiplier: float = 1.0,
                  streak_bonus: int = 0, powerup_used: str = None):
    db = get_db()
    response_ref = db.collection("sessions").document(session_id)\
      .collection("responses").document(f"{question_index}_{student_name}")
    if response_ref.get().exists:
        existing = response_ref.get().to_dict()
        return {
            "points": existing.get("points", 0),
            "duplicate": True,
        }

    if is_correct:
        if points_mode == "speed":
            base_points = max(100, int(1000 - (time_taken / max(time_limit, 1)) * 900))
        else:
            base_points = fixed_points
        safe_multiplier = min(max(float(point_multiplier or 1), 1), 3)
        points = int(base_points * safe_multiplier) + max(int(streak_bonus or 0), 0)
        db.collection("sessions").document(session_id).update({
            f"scores.{student_name}": firestore.Increment(points)
        })
    else:
        points = 0

    response_ref.set({
        "student_name": student_name,
        "question_index": question_index,
        "selected_index": selected_index,
        "is_correct": is_correct,
        "time_taken": time_taken,
        "topic": topic,
        "points": points,
        "point_multiplier": point_multiplier,
        "streak_bonus": streak_bonus,
        "powerup_used": powerup_used,
        "answered_at": SERVER_TIMESTAMP,
    })
    return {
        "points": points,
        "duplicate": False,
    }


def advance_question(session_id: str, new_index: int):
    db = get_db()
    update = {"current_question_index": new_index}
    if new_index == 0:
        update["status"] = "active"
        update["started_at"] = SERVER_TIMESTAMP
    db.collection("sessions").document(session_id).update(update)


def end_session(session_id: str):
    db = get_db()
    db.collection("sessions").document(session_id).update({
        "status": "ended",
        "ended_at": SERVER_TIMESTAMP,
    })


# ── Analytics helpers ─────────────────────────────────────────────────────────

def get_analytics(session_id: str) -> dict:
    db = get_db()
    session = get_session(session_id)
    if not session:
        return {}

    responses = db.collection("sessions").document(session_id)\
                  .collection("responses").get()

    topic_stats = {}
    student_stats = {}
    question_stats = {}

    for r in responses:
        d = r.to_dict()
        topic = d.get("topic", "General")
        student = d["student_name"]
        q_idx = d["question_index"]

        ts = topic_stats.setdefault(topic, {"correct": 0, "total": 0})
        ts["total"] += 1
        if d["is_correct"]:
            ts["correct"] += 1

        ss = student_stats.setdefault(student, {"correct": 0, "total": 0})
        ss["total"] += 1
        if d["is_correct"]:
            ss["correct"] += 1

        qs = question_stats.setdefault(q_idx, {"correct": 0, "total": 0})
        qs["total"] += 1
        if d["is_correct"]:
            qs["correct"] += 1

    def pct(stats):
        return {
            k: {**v, "accuracy": round(v["correct"] / v["total"] * 100, 1) if v["total"] else 0}
            for k, v in stats.items()
        }

    scores = session.get("scores", {})
    leaderboard = sorted(scores.items(), key=lambda x: x[1], reverse=True)

    return {
        "session_id": session_id,
        "quiz_id": session["quiz_id"],
        "leaderboard": [{"name": n, "score": s} for n, s in leaderboard],
        "topic_stats": pct(topic_stats),
        "student_stats": pct(student_stats),
        "question_stats": pct(question_stats),
        "weak_topics": [
            t for t, v in pct(topic_stats).items() if v["accuracy"] < 60
        ],
    }


def get_session_results(session_id: str) -> dict:
    db = get_db()
    session = get_session(session_id)
    if not session:
        return {}
    students = list_students(session_id)
    responses = db.collection("sessions").document(session_id)\
                  .collection("responses").get()
    marks = {name: 0 for name in students}
    for response in responses:
        data = response.to_dict()
        name = data.get("student_name")
        if name not in marks:
            marks[name] = 0
        if data.get("is_correct"):
            marks[name] += 1
    return {
        "session_id": session_id,
        "quiz_id": session.get("quiz_id"),
        "rows": [{"name": name, "marks": score} for name, score in sorted(marks.items())],
    }
