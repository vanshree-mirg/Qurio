from firebase_config import db

# create a test document
doc_ref = db.collection("test").document("first_doc")

doc_ref.set({
    "message": "hello vani",
    "status": "working"
})

print("Data sent successfully!")