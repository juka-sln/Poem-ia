from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pathlib import Path
from pydantic import BaseModel, Field
from transformers import pipeline
import ctypes
import gc
import hashlib
import os
import threading
import torch

# Le tier CPU Basic de HF Spaces offre 2 vCPU. La RAM n'etant plus la
# ressource critique, on utilise les deux coeurs pour reduire la latence.
torch.set_num_threads(int(os.environ.get("TORCH_THREADS", "2")))

app = FastAPI()

# Permet a une page hebergee ailleurs (interface de test) d'appeler /generate.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# bfloat16 divise par deux la taille des poids, mais il est emule, donc environ
# trois fois plus lent, sur un processeur sans instructions dediees.
MODEL_DTYPES = {"bfloat16": torch.bfloat16, "float32": torch.float32}
MODEL_DTYPE = MODEL_DTYPES[os.environ.get("MODEL_DTYPE", "bfloat16")]

generator = pipeline(
    "text-generation",
    model="LeVraiRon/POMY",
    torch_dtype=MODEL_DTYPE,
    # low_cpu_mem_usage doit passer par model_kwargs : en kwarg top-level,
    # pipeline() le transmet aussi a generate() a chaque inference, qui leve
    # "The following `model_kwargs` are not used by the model".
    model_kwargs={"low_cpu_mem_usage": True},
)
generator.model.eval()

# Le chargement alloue et libere beaucoup de blocs temporaires que glibc garde
# dans ses arenes au lieu de les rendre a l'OS. Sur un conteneur plafonne, ces
# quelques dizaines de Mo font la difference entre demarrer et se faire tuer.
def _rendre_memoire():
    """Rend a l'OS les blocs que glibc garde en reserve dans ses arenes."""
    gc.collect()
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError):
        pass


_rendre_memoire()

MAX_PROMPT_CHARS = 500
MAX_NEW_TOKENS = 300
QUEUE_TIMEOUT_SECONDS = 45

# Une generation occupe deja tous les threads alloues : les executer en
# parallele ralentirait tout le monde et multiplierait la memoire utilisee.
_generation_slot = threading.Semaphore(1)

class PromptRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=MAX_PROMPT_CHARS)
    max_new_tokens: int = Field(default=70, ge=1, le=MAX_NEW_TOKENS)

@app.post("/generate")
def generate(req: PromptRequest):
    if not _generation_slot.acquire(timeout=QUEUE_TIMEOUT_SECONDS):
        raise HTTPException(status_code=503, detail="Service occupe, reessayez dans un instant.")
    try:
        # inference_mode evite toute comptabilite autograd et les buffers associes.
        with torch.inference_mode():
            result = generator(
                req.prompt,
                max_new_tokens=req.max_new_tokens,
                do_sample=True,
                temperature=0.75,
                top_p=0.9,
                top_k=50,
                repetition_penalty=1.4,
                no_repeat_ngram_size=3,
                num_return_sequences=1,
            )
    finally:
        _generation_slot.release()
    return {"generated_text": result[0]["generated_text"]}

@app.get("/health")
def health():
    return {"status": "ok"}

def _version_des_fichiers():
    """Change a chaque modification, pour que le navigateur recharge les fichiers."""
    contenu = b"".join((STATIC_DIR / nom).read_bytes() for nom in ("app.js", "animations.js", "styles.css"))
    return hashlib.sha256(contenu).hexdigest()[:12]


def _lire_page(nom):
    page = (STATIC_DIR / nom).read_text(encoding="utf-8")
    return page.replace("__VERSION__", _version_des_fichiers())


STATIC_DIR = Path(__file__).parent / "static"
INDEX_HTML = _lire_page("index.html")
NOT_FOUND_HTML = _lire_page("404.html")

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

@app.get("/", response_class=HTMLResponse)
def index():
    return HTMLResponse(INDEX_HTML, headers={"Cache-Control": "no-cache"})

@app.exception_handler(404)
def introuvable(request: Request, exc: HTTPException):
    if "text/html" in request.headers.get("accept", ""):
        return HTMLResponse(NOT_FOUND_HTML, status_code=404)
    return JSONResponse({"detail": exc.detail}, status_code=404)
