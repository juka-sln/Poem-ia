from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from transformers import pipeline
import ctypes
import gc
import os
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

@app.get("/health")
def health():
    return {"status": "ok"}
