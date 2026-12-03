import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

model = joblib.load("asl_model.pkl")      # the file saved from your notebook
CLASSES = list(model.classes_)

app = FastAPI(title="SignSlam ML API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],   # Vite dev server
    allow_methods=["*"],
    allow_headers=["*"],
)

class PredictRequest(BaseModel):
    landmarks: list[float] = Field(min_length=63, max_length=63)  # already normalized
    target: str | None = None                                     # letter being drilled

@app.get("/health")
def health():
    return {"ok": True, "classes": CLASSES}

@app.post("/predict")
def predict(req: PredictRequest):
    x = np.asarray(req.landmarks, dtype=np.float32).reshape(1, -1)
    proba = model.predict_proba(x)[0]
    best = int(proba.argmax())
    out = {"letter": CLASSES[best], "confidence": float(proba[best])}
    if req.target:
        t = req.target.lower()
        if t not in CLASSES:
            raise HTTPException(400, f"Unknown target '{t}'")
        out["target_probability"] = float(proba[CLASSES.index(t)])
    return out