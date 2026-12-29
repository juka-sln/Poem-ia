"""Smoke tests de l'API.

L'import d'`app` charge reellement le modele (le pipeline est construit au
niveau module), donc ces tests valident aussi le chargement en bfloat16 avec
low_cpu_mem_usage -- c'est-a-dire exactement ce qui cassait en production.
"""
import re

import pytest
from fastapi.testclient import TestClient

import app as app_module

client = TestClient(app_module.app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_index_est_servi():
    r = client.get("/")
    assert r.status_code == 200
    assert "Poemia" in r.text


def test_bienvenue_mene_a_l_ecriture():
    page = client.get("/").text
    assert re.search(r'<a class="bouton" href="#ecrire"[^>]*>Start<', page)
    for ecran in ("bienvenue", "ecrire", "a-propos"):
        assert f'id="ecran-{ecran}"' in page


def test_fichiers_de_l_interface_sont_servis():
    page = client.get("/").text
    assert "__VERSION__" not in page
    fichiers = re.findall(r'(?:href|src)="(/static/[^"]+)"', page)
    assert fichiers
    for fichier in fichiers:
        assert client.get(fichier).status_code == 200, fichier


def test_chaque_icone_utilisee_est_definie():
    page = client.get("/").text
    utilisees = set(re.findall(r'<use href="#(i-[a-z]+)"', page))
    definies = set(re.findall(r'<symbol id="(i-[a-z]+)"', page))
    assert utilisees and utilisees <= definies


def test_page_inconnue_lisible_dans_un_navigateur():
    r = client.get("/inconnue", headers={"accept": "text/html"})
    assert r.status_code == 404
    assert "Cette page n’existe pas" in r.text


def test_page_inconnue_reste_en_json_pour_l_api():
    r = client.get("/inconnue")
    assert r.status_code == 404
    assert r.json() == {"detail": "Not Found"}


def test_modele_charge_en_bfloat16():
    assert app_module.generator.model.dtype.__str__() == "torch.bfloat16"


def test_generation():
    r = client.post("/generate", json={"prompt": "La mer", "max_new_tokens": 8})
    assert r.status_code == 200
    texte = r.json()["generated_text"]
    assert isinstance(texte, str)
    assert texte.strip()


def test_generation_prompt_vide_ne_casse_pas():
    r = client.post("/generate", json={"prompt": "a", "max_new_tokens": 5})
    assert r.status_code == 200


@pytest.mark.parametrize(
    "corps",
    [
        {"prompt": ""},
        {"prompt": "a" * (app_module.MAX_PROMPT_CHARS + 1)},
        {"prompt": "La mer", "max_new_tokens": 0},
        {"prompt": "La mer", "max_new_tokens": app_module.MAX_NEW_TOKENS + 1},
    ],
)
def test_requete_hors_limites_refusee(corps):
    assert client.post("/generate", json=corps).status_code == 422


def test_service_occupe_renvoie_503(monkeypatch):
    monkeypatch.setattr(app_module, "QUEUE_TIMEOUT_SECONDS", 0.01)
    with app_module._generation_slot:
        r = client.post("/generate", json={"prompt": "La mer", "max_new_tokens": 5})
    assert r.status_code == 503


def test_generation_libere_le_service_apres_une_erreur(monkeypatch):
    def echouer(*args, **kwargs):
        raise RuntimeError("panne simulee")

    with monkeypatch.context() as m:
        m.setattr(app_module, "generator", echouer)
        with pytest.raises(RuntimeError):
            client.post("/generate", json={"prompt": "La mer"})
    r = client.post("/generate", json={"prompt": "La mer", "max_new_tokens": 5})
    assert r.status_code == 200
