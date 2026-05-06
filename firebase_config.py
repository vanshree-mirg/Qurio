import firebase_admin
from firebase_admin import credentials, firestore
import os

_db = None

def init_firebase():
    global _db
    if not firebase_admin._apps:
        cred = credentials.Certificate("serviceAccountKey.json")
        firebase_admin.initialize_app(cred)
    _db = firestore.client()
    return _db

def get_db():
    global _db
    if _db is None:
        _db = init_firebase()
    return _db
