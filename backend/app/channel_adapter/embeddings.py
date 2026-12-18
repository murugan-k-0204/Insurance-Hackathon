"""Knowledge-graph + text embeddings for schema matching.

* Graph: canonical PAS concepts, domain-token thesaurus, partner fields and product-rule nodes
  (networkx). Node vectors via NetMF (closed-form DeepWalk matrix factorisation, numpy SVD).
* Text: character-trigram TF-IDF over field names, parents and descriptions.
* Type: structural compatibility of JSON types / formats / enums.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

import networkx as nx
import numpy as np

STOP = {"the", "of", "in", "a", "an", "to", "for", "and", "or", "by", "on", "with", "is", "id_", "inr", "yrs"}

THESAURUS: list[set[str]] = [
    {"dob", "birth", "born", "birthdate"},
    {"sex", "gender"},
    {"tobacco", "smoker", "smoking", "nicotine", "smokes"},
    {"cover", "protection", "assured", "insured", "sum", "coverage"},
    {"tenure", "term", "duration"},
    {"frequency", "mode", "cycle", "billing"},
    {"pension", "annuity", "retirement", "vesting", "payout"},
    {"fund", "portfolio", "strategy"},
    {"income", "earnings", "salary"},
    {"mobile", "phone"},
    {"pan", "taxid"},
    {"nominee", "beneficiary"},
    {"relation", "relationship", "rel"},
    {"proposal", "application"},
    {"offer", "quote"},
    {"net", "base"},
    {"gross", "total"},
    {"gst", "tax"},
    {"remarks", "note", "message", "msg"},
    {"status", "state", "resp"},
    {"decision", "uw", "underwriting", "risk"},
    {"paying", "pay", "payment", "prem", "premium"},
    {"investment", "contribution"},
    {"ckyc", "kyc"},
    {"consent", "artefact"},
    {"validity", "valid", "expires", "expiry", "till", "until"},
    {"issue", "issuance", "effective"},
    {"collected", "received", "paid"},
    {"lead", "reference", "ref", "request"},
    {"plan", "product", "prod"},
    {"low", "4", "four"},
    {"high", "8", "eight"},
    {"maturity", "projection", "illustration"},
    {"category", "type", "cd"},
    {"name", "nm", "fullname"},
    {"email", "mail"},
    {"amount", "amt", "value", "val"},
]
TOKEN_ALIASES = {"dateofbirth": ["date", "birth"], "fullname": ["full", "name"], "taxid": ["tax", "pan"], "amt": ["amount"], "prem": ["premium"],
                 "nm": ["name"], "rel": ["relationship"], "cd": ["code"], "no": ["number"], "dt": ["date"], "val": ["value"], "uw": ["underwriting"]}


def tokens(text: str) -> list[str]:
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "")
    text = re.sub(r"([A-Za-z])(\d)", r"\1 \2", text)
    raw = re.split(r"[^A-Za-z0-9%]+", text.lower())
    out: list[str] = []
    for t in raw:
        if not t or t in STOP:
            continue
        t = t.replace("%", "")
        if not t:
            continue
        out.append(t)
        out.extend(TOKEN_ALIASES.get(t, []))
    return out


def field_doc(name_path: str, description: str = "") -> str:
    leaf = name_path.split(".")[-1]
    parent = " ".join(name_path.split(".")[:-1])
    return f"{' '.join(tokens(leaf))} {' '.join(tokens(leaf))} {' '.join(tokens(parent))} {' '.join(tokens(description))}"


# ----------------------------- text vectors -----------------------------

def _trigrams(doc: str) -> Counter[str]:
    c: Counter[str] = Counter()
    for w in doc.split():
        w = f"#{w}#"
        for i in range(len(w) - 2):
            c[w[i: i + 3]] += 1
    return c


class TextSpace:
    def __init__(self, docs: dict[str, str]):
        grams = {k: _trigrams(v) for k, v in docs.items()}
        df: Counter[str] = Counter()
        for g in grams.values():
            df.update(set(g))
        n = max(1, len(grams))
        self.vecs: dict[str, dict[str, float]] = {}
        for k, g in grams.items():
            v = {t: (1 + math.log(c)) * math.log(1 + n / df[t]) for t, c in g.items()}
            norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
            self.vecs[k] = {t: x / norm for t, x in v.items()}

    def sim(self, a: str, b: str) -> float:
        va, vb = self.vecs.get(a, {}), self.vecs.get(b, {})
        if len(va) > len(vb):
            va, vb = vb, va
        return float(sum(x * vb.get(t, 0.0) for t, x in va.items()))


# ----------------------------- graph embedding -----------------------------

def netmf(G: nx.Graph, dim: int = 32, window: int = 3) -> tuple[list[str], np.ndarray]:
    nodes = list(G.nodes())
    A = nx.to_numpy_array(G, nodelist=nodes, weight="weight")
    deg = A.sum(axis=1)
    deg[deg == 0] = 1.0
    vol = A.sum()
    Dinv = np.diag(1.0 / deg)
    P = Dinv @ A
    S = np.zeros_like(P)
    Pr = np.eye(len(nodes))
    for _ in range(window):
        Pr = Pr @ P
        S += Pr
    M = (vol / window) * S @ Dinv
    logM = np.log(np.maximum(M, 1.0))
    k = min(dim, len(nodes) - 1)
    U, s, _ = np.linalg.svd(logM)
    emb = U[:, :k] * np.sqrt(s[:k])
    norms = np.linalg.norm(emb, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return nodes, emb / norms


class KnowledgeGraph:
    def __init__(self) -> None:
        self.G = nx.Graph()

    def add_doc_node(self, node: str, name_path: str, description: str = "", synonyms: list[str] | None = None, kind: str = "field") -> None:
        self.G.add_node(node, kind=kind)
        leaf = name_path.split(".")[-1]
        parent = name_path.split(".")[:-1]
        weighted: list[tuple[str, float]] = [(t, 2.0) for t in tokens(leaf)]
        weighted += [(t, 0.7) for p in parent for t in tokens(p)]
        weighted += [(t, 0.5) for t in tokens(description)]
        for s in synonyms or []:
            weighted += [(t, 1.5) for t in tokens(s)]
        for t, w in weighted:
            tok = f"tok:{t}"
            self.G.add_node(tok, kind="token")
            prev = self.G.get_edge_data(node, tok, {}).get("weight", 0.0)
            self.G.add_edge(node, tok, weight=prev + w)

    def add_thesaurus(self) -> None:
        for group in THESAURUS:
            present = [g for g in group if self.G.has_node(f"tok:{g}")]
            for i, a in enumerate(present):
                for b in present[i + 1:]:
                    self.G.add_edge(f"tok:{a}", f"tok:{b}", weight=1.2)

    def embed(self, dim: int = 32, window: int = 3) -> dict[str, np.ndarray]:
        nodes, emb = netmf(self.G, dim, window)
        return {n: emb[i] for i, n in enumerate(nodes)}


def cosine(a: np.ndarray | None, b: np.ndarray | None) -> float:
    if a is None or b is None:
        return 0.0
    return float(max(0.0, min(1.0, float(np.dot(a, b)))))


def type_compat(canonical: dict[str, Any], field: dict[str, Any]) -> float:
    ct = canonical["type"]
    ft = field.get("type", "string")
    fmt = field.get("format")
    enum = field.get("enum")
    if ct == "date":
        return 1.0 if fmt in ("date", "date-time") else (0.4 if ft == "string" else 0.05)
    if ct == "enum":
        if enum:
            return 0.95
        return 0.5 if ft == "string" else 0.15
    if ct == "boolean":
        if ft == "boolean":
            return 1.0
        if enum and len(enum) == 2:
            return 0.9
        return 0.15
    if ct == "number":
        return {"number": 1.0, "integer": 0.75}.get(ft, 0.2)
    if ct == "integer":
        return {"integer": 1.0, "number": 0.75}.get(ft, 0.2)
    # string
    if fmt in ("date", "date-time"):
        return 0.2
    if ft == "string":
        return 0.85 if not enum else 0.6
    return 0.3


def pca_2d(vectors: np.ndarray) -> np.ndarray:
    if len(vectors) < 2:
        return np.zeros((len(vectors), 2))
    X = vectors - vectors.mean(axis=0)
    U, s, _ = np.linalg.svd(X, full_matrices=False)
    pts = U[:, :2] * s[:2]
    m = np.abs(pts).max() or 1.0
    return pts / m
