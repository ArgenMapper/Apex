"""Motor ortográfico offline de alta cobertura basado en los diccionarios BDIC Hunspell de Strata.

Extrae las raíces, reglas AF/PFX/SFX y pares REP directamente desde
``qtwebengine_dictionaries/es-ES.bdic`` y ``en-US.bdic`` sin dependencias externas,
generando vocabularios completos (600k+ formas en español y 100k+ en inglés) y
sugerencias ordenadas por distancia de edición, acentuación y sustituciones fonéticas.
"""

from __future__ import annotations

import gzip
import json
import re
import struct
import threading
import unicodedata
from pathlib import Path
from typing import Any

from apps.strata.core.storage import resource_path, writable_app_dir

_CACHE_VERSION = 1
_SPANISH_LETTERS = "abcdefghijklmnñopqrstuvwxyzáéíóúü"
_ENGLISH_LETTERS = "abcdefghijklmnopqrstuvwxyz"

# Pares de confusión ortográfica frecuentes en español (usados para priorizar sugerencias)
_ES_PHONETIC_SWAPS: tuple[tuple[str, str], ...] = (
    ("r", "rr"),
    ("rr", "r"),
    ("l", "ll"),
    ("ll", "l"),
    ("c", "cc"),
    ("n", "nn"),
    ("b", "v"),
    ("v", "b"),
    ("c", "s"),
    ("s", "c"),
    ("c", "z"),
    ("z", "c"),
    ("s", "z"),
    ("z", "s"),
    ("g", "j"),
    ("j", "g"),
    ("ll", "y"),
    ("y", "ll"),
    ("qu", "k"),
    ("k", "qu"),
    ("k", "c"),
    ("mb", "nb"),
    ("mp", "np"),
    ("nv", "mb"),
    ("y", "c"),  # proyeto -> proyecto (y -> y? handled via inserts)
)

_EN_PHONETIC_SWAPS: tuple[tuple[str, str], ...] = (
    ("n", "nn"),
    ("s", "ss"),
    ("l", "ll"),
    ("t", "tt"),
    ("r", "rr"),
    ("m", "mm"),
    ("p", "pp"),
    ("ll", "l"),
    ("ss", "s"),
    ("ie", "ei"),
    ("ei", "ie"),
    ("ph", "f"),
    ("f", "ph"),
)

# Palabras cortas o técnicas/siglas comunes válidas en textos editoriales
_EXTRA_VALID_ES = {
    "aegis", "strata", "wiki", "bento", "atelier", "cinta",
    "apa", "mla", "ieee", "vancouver", "pdf", "docx", "rtf", "html", "css", "js",
    "ok", "vs", "etc", "ej", "pág", "págs", "cap", "caps", "vol", "núm",
    "online", "offline", "software", "hardware", "email", "web", "app", "apps",
}

_EXTRA_VALID_EN = {
    "aegis", "strata", "wiki", "bento", "atelier", "kairos",
    "apa", "mla", "ieee", "vancouver", "pdf", "docx", "rtf", "html", "css", "js",
    "ok", "vs", "etc", "eg", "ie", "online", "offline", "software", "hardware",
}


_ACCENT_TRANS = str.maketrans(
    "áéíóúüñàèìòùâêîôûãõçÁÉÍÓÚÜÑÀÈÌÒÙÂÊÎÔÛÃÕÇ",
    "aeiouunaeiouaeiouaocAEIOUUNAEIOUAEIOUAOC",
)


def _strip_accents(word: str) -> str:
    if word.isascii():
        return word
    translated = word.translate(_ACCENT_TRANS)
    if translated.isascii():
        return translated
    nfd = unicodedata.normalize("NFD", word)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


def _extract_bdic_vocab(bdic_path: Path) -> tuple[set[str], list[tuple[str, str]]]:
    """Decodifica un archivo Chromium ``.bdic`` (v2) y expande sus reglas PFX/SFX."""
    bdic = bdic_path.read_bytes()
    if bdic[:4] != b"BDic":
        return set(), []

    _magic, _ver, aff_off, dic_off = struct.unpack_from("<4sIII", bdic, 0)
    aff_hdr = struct.unpack_from("<4I", bdic, aff_off)

    af_entries = bdic[0x30:aff_hdr[1]].decode("latin1", "replace").split("\x00")
    af_map = [""] + [s[3:] for s in af_entries if s.startswith("AF ") and not s[3:].isdigit()]

    rules_raw = bdic[aff_hdr[1]:aff_hdr[2]].split(b"\x00")
    pfx_rules: dict[str, tuple[bool, list[tuple[str, str, str]]]] = {}
    sfx_rules: dict[str, tuple[bool, list[tuple[str, str, str]]]] = {}
    cur: tuple[str, str] | None = None

    for raw in rules_raw:
        if not raw.strip():
            continue
        parts = raw.split()
        if len(parts) >= 4 and parts[0] in (b"PFX", b"SFX") and parts[2] in (b"Y", b"N") and parts[3].isdigit():
            kind = parts[0].decode("ascii")
            flag = parts[1].decode("latin1")
            cross = parts[2] == b"Y"
            cur = (kind, flag)
            target = pfx_rules if kind == "PFX" else sfx_rules
            if flag not in target:
                target[flag] = (cross, [])
            else:
                target[flag] = (cross, target[flag][1])
        elif len(parts) >= 4 and cur and parts[0].decode("ascii", "ignore") == cur[0] and parts[1].decode("latin1") == cur[1]:
            strip = "" if parts[2] == b"0" else parts[2].decode("utf-8", "replace")
            add_base = parts[3].split(b"/")[0]
            add = "" if add_base == b"0" else add_base.decode("utf-8", "replace")
            cond = parts[4].decode("utf-8", "replace") if len(parts) >= 5 else "."
            target = pfx_rules if cur[0] == "PFX" else sfx_rules
            target[cur[1]][1].append((strip, add, cond))

    sfx_compiled: dict[str, tuple[bool, list[tuple[str, str, re.Pattern[str] | None]]]] = {}
    for flag, (cross, entries) in sfx_rules.items():
        compiled_entries = []
        for strip, add, cond in entries:
            try:
                pat = None if cond == "." else re.compile(cond + "$")
            except re.error:
                pat = None
            compiled_entries.append((strip, add, pat))
        sfx_compiled[flag] = (cross, compiled_entries)

    pfx_compiled: dict[str, tuple[bool, list[tuple[str, str, re.Pattern[str] | None]]]] = {}
    for flag, (cross, entries) in pfx_rules.items():
        compiled_entries = []
        for strip, add, cond in entries:
            try:
                pat = None if cond == "." else re.compile("^" + cond)
            except re.error:
                pat = None
            compiled_entries.append((strip, add, pat))
        pfx_compiled[flag] = (cross, compiled_entries)

    # Parse REP pairs in affix_rule_offset..dic_off if present
    rep_pairs: list[tuple[str, str]] = []
    other_tokens = [x.decode("utf-8", "replace") for x in bdic[aff_hdr[2]:dic_off].split(b"\x00") if x]
    # Note: other_tokens stores pairs or config directives (`TRY ...`, `MAP ...`)
    i = 0
    while i + 1 < len(other_tokens):
        a, b = other_tokens[i], other_tokens[i + 1]
        if (
            not a.startswith(("TRY ", "MAP ", "KEY ", "WORDCHARS ", "ICONV ", "OCONV ", "SET ", "FLAG "))
            and not b.startswith(("TRY ", "MAP ", "KEY ", "WORDCHARS ", "ICONV ", "OCONV ", "SET ", "FLAG "))
            and 1 <= len(a) <= 10
            and 1 <= len(b) <= 10
            and not any(c.isdigit() for c in a + b)
        ):
            rep_pairs.append((a.lower(), b.lower()))
            i += 2
        else:
            i += 1

    stems: list[tuple[str, int]] = []
    n_bytes = len(bdic)

    def walk(pos: int, prefix: bytes, depth: int = 0) -> None:
        if pos >= n_bytes or depth > 64:
            return
        b = bdic[pos]
        if (b & 0xC0) == 0x00:
            aff = ((b & 0x1F) << 8) | bdic[pos + 1]
            if prefix:
                stems.append((prefix.decode("utf-8", "replace"), aff))
        elif (b & 0xC0) == 0x40:
            aff = ((b & 0x1F) << 8) | bdic[pos + 1]
            nul = bdic.find(b"\x00", pos + 2)
            if nul != -1:
                stems.append(((prefix + bdic[pos + 2:nul]).decode("utf-8", "replace"), aff))
        elif (b & 0xF0) == 0xC0:
            first, count = bdic[pos + 1], bdic[pos + 2]
            has_leaf = b & 0x01
            if (b & 0x02) != 0:
                tp = pos + 3
                if has_leaf:
                    c0 = struct.unpack_from("<I", bdic, tp)[0]
                    if c0 not in (0, 0xFFFFFFFF):
                        walk(c0, prefix, depth + 1)
                    tp += 4
                for idx in range(count):
                    c = struct.unpack_from("<I", bdic, tp + idx * 4)[0]
                    if c not in (0, 0xFFFFFFFF):
                        walk(c, prefix + bytes([first + idx]), depth + 1)
            else:
                tp = pos + 3
                if has_leaf:
                    d0 = struct.unpack_from("<H", bdic, tp)[0]
                    if d0 != 0:
                        walk(pos + d0, prefix, depth + 1)
                    tp += 2
                for idx in range(count):
                    d = struct.unpack_from("<H", bdic, tp + idx * 2)[0]
                    if d != 0:
                        walk(pos + d, prefix + bytes([first + idx]), depth + 1)
        elif (b & 0xF0) == 0xE0:
            cnt = b & 0x0F
            base = pos + 1 + cnt * 2
            for idx in range(cnt):
                ch = bdic[pos + 1 + idx * 2]
                delta = bdic[pos + 1 + idx * 2 + 1]
                walk(base + delta, prefix if ch == 0 else prefix + bytes([ch]), depth + 1)
        elif (b & 0xF0) == 0xF0:
            cnt = b & 0x0F
            base = pos + 1 + cnt * 3
            for idx in range(cnt):
                ch = bdic[pos + 1 + idx * 3]
                delta = struct.unpack_from("<H", bdic, pos + 1 + idx * 3 + 1)[0]
                walk(base + delta, prefix if ch == 0 else prefix + bytes([ch]), depth + 1)

    walk(dic_off, b"")

    vocab: set[str] = set()
    has_af = len(af_map) > 1
    for word, aff_id in stems:
        w_low = word.lower()
        vocab.add(w_low)
        if not has_af:
            # English bdic may omit AF table or encode raw flag indices differently; keep stems cleanly
            continue
        flags = af_map[aff_id] if 0 < aff_id < len(af_map) else ""
        if not flags:
            continue
        cross_suf: list[str] = []
        cross_pfx: list[tuple[str, re.Pattern[str] | None]] = []
        for f in flags:
            if f in sfx_compiled:
                cross, entries = sfx_compiled[f]
                for strip, add, pat in entries:
                    if pat is None or pat.search(word):
                        if not strip or word.endswith(strip):
                            w2 = (word[:-len(strip)] if strip else word) + add
                            vocab.add(w2.lower())
                            if cross:
                                cross_suf.append(w2)
            if f in pfx_compiled:
                cross, entries = pfx_compiled[f]
                for strip, add, pat in entries:
                    if pat is None or pat.search(word):
                        if not strip or word.startswith(strip):
                            w2 = add + (word[len(strip):] if strip else word)
                            vocab.add(w2.lower())
                            if cross:
                                cross_pfx.append((add, pat))
        for w_suf in cross_suf:
            for add, pat in cross_pfx:
                if pat is None or pat.search(w_suf):
                    vocab.add((add + w_suf).lower())

    return vocab, rep_pairs


class StrataSpellEngine:
    """Corrector ortográfico en memoria con carga diferida y sugerencias rápidas."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ready = False
        self._loading = False
        self._es_vocab: set[str] = set()
        self._en_vocab: set[str] = set()
        self._es_rep: list[tuple[str, str]] = []
        self._en_rep: list[tuple[str, str]] = []
        self._es_unaccented: dict[str, list[str]] = {}
        self._word_cache: dict[tuple[str, str], list[str] | None] = {}

    def start_background_load(self) -> None:
        with self._lock:
            if self._ready or self._loading:
                return
            self._loading = True
        t = threading.Thread(target=self._load_all, name="strata-spell-loader", daemon=True)
        t.start()

    def ensure_ready(self, wait_timeout: float = 5.0) -> bool:
        if self._ready:
            return True
        self.start_background_load()
        import time
        deadline = time.monotonic() + max(0.1, wait_timeout)
        while not self._ready and time.monotonic() < deadline:
            time.sleep(0.02)
        return self._ready

    def _cache_file(self) -> Path:
        return writable_app_dir() / f"spell_vocab_v{_CACHE_VERSION}.json.gz"

    def _build_indexes(self) -> None:
        self._es_vocab.update(_EXTRA_VALID_ES)
        self._en_vocab.update(_EXTRA_VALID_EN)
        unacc: dict[str, list[str]] = {}
        for w in self._es_vocab:
            stripped = _strip_accents(w)
            if stripped != w and stripped not in self._es_vocab:
                lst = unacc.get(stripped)
                if lst is None:
                    unacc[stripped] = [w]
                elif len(lst) < 4 and w not in lst:
                    lst.append(w)
        # Ordenar formas más comunes primero (más cortas / con una sola tilde)
        for lst in unacc.values():
            lst.sort(key=lambda s: (len(s), s))
        self._es_unaccented = unacc

    def _load_all(self) -> None:
        import gc
        gc_was_enabled = gc.isenabled()
        if gc_was_enabled:
            # Evita que el GC cíclico de Python corra en el hilo secundario mientras Qt WebEngine vive en el hilo principal
            gc.disable()
        try:
            cache_path = self._cache_file()
            es_bdic = resource_path("qtwebengine_dictionaries/es-ES.bdic")
            en_bdic = resource_path("qtwebengine_dictionaries/en-US.bdic")

            if cache_path.is_file():
                try:
                    with gzip.open(cache_path, "rt", encoding="utf-8") as fh:
                        payload = json.load(fh)
                    if (
                        isinstance(payload, dict)
                        and payload.get("version") == _CACHE_VERSION
                        and payload.get("es_mtime") == (es_bdic.stat().st_mtime if es_bdic.is_file() else 0)
                        and payload.get("en_mtime") == (en_bdic.stat().st_mtime if en_bdic.is_file() else 0)
                    ):
                        self._es_vocab = set(payload["es_vocab"])
                        self._en_vocab = set(payload["en_vocab"])
                        self._es_rep = [tuple(p) for p in (payload.get("es_rep") or []) if isinstance(p, (list, tuple)) and len(p) == 2]
                        self._en_rep = [tuple(p) for p in (payload.get("en_rep") or []) if isinstance(p, (list, tuple)) and len(p) == 2]
                        self._build_indexes()
                        self._ready = True
                        return
                except Exception:
                    pass

            if es_bdic.is_file():
                self._es_vocab, self._es_rep = _extract_bdic_vocab(es_bdic)
            if en_bdic.is_file():
                self._en_vocab, self._en_rep = _extract_bdic_vocab(en_bdic)

            self._build_indexes()
            self._ready = True

            try:
                cache_path.parent.mkdir(parents=True, exist_ok=True)
                with gzip.open(cache_path, "wt", encoding="utf-8", compresslevel=4) as fh:
                    json.dump(
                        {
                            "version": _CACHE_VERSION,
                            "es_mtime": es_bdic.stat().st_mtime if es_bdic.is_file() else 0,
                            "en_mtime": en_bdic.stat().st_mtime if en_bdic.is_file() else 0,
                            "es_vocab": sorted(self._es_vocab),
                            "en_vocab": sorted(self._en_vocab),
                            "es_rep": [list(p) for p in self._es_rep],
                            "en_rep": [list(p) for p in self._en_rep],
                        },
                        fh,
                        ensure_ascii=False,
                    )
            except Exception:
                pass
        finally:
            self._loading = False
            if gc_was_enabled:
                gc.enable()

    def stats(self) -> dict[str, Any]:
        return {
            "ready": self._ready,
            "es_words": len(self._es_vocab),
            "en_words": len(self._en_vocab),
        }

    def _edits1(self, word: str, letters: str) -> set[str]:
        splits = [(word[:i], word[i:]) for i in range(len(word) + 1)]
        deletes = [L + R[1:] for L, R in splits if R]
        transposes = [L + R[1] + R[0] + R[2:] for L, R in splits if len(R) > 1]
        replaces = [L + c + R[1:] for L, R in splits if R for c in letters]
        inserts = [L + c + R for L, R in splits for c in letters]
        return set(deletes + transposes + replaces + inserts)

    def _suggest_for_token(self, token_low: str, lang: str) -> list[str]:
        cache_key = (token_low, lang)
        if cache_key in self._word_cache:
            cached = self._word_cache[cache_key]
            return list(cached) if cached is not None else []

        vocab = self._en_vocab if lang == "en" else self._es_vocab
        letters = _ENGLISH_LETTERS if lang == "en" else _SPANISH_LETTERS
        rep_pairs = self._en_rep if lang == "en" else self._es_rep

        candidates: list[str] = []
        seen: set[str] = set()

        def add_cand(w: str) -> None:
            if w in vocab and w not in seen and w != token_low:
                seen.add(w)
                candidates.append(w)

        # 1. Exact accent recovery (highest priority in Spanish)
        if lang != "en" and token_low in self._es_unaccented:
            for c in self._es_unaccented[token_low]:
                add_cand(c)

        # 2. Transposiciones exactas y pares REP/fonéticos del idioma
        trans_hits = [
            token_low[:i] + token_low[i + 1] + token_low[i] + token_low[i + 2:]
            for i in range(len(token_low) - 1)
        ]
        for cand in trans_hits:
            add_cand(cand)

        swaps = (list(_ES_PHONETIC_SWAPS) + list(rep_pairs[:160])) if lang != "en" else (list(_EN_PHONETIC_SWAPS) + list(rep_pairs[:120]))
        for wrong_sub, right_sub in swaps:
            start = 0
            while True:
                idx = token_low.find(wrong_sub, start)
                if idx == -1:
                    break
                cand = token_low[:idx] + right_sub + token_low[idx + len(wrong_sub):]
                add_cand(cand)
                if lang != "en" and cand in self._es_unaccented:
                    for ac in self._es_unaccented[cand]:
                        add_cand(ac)
                start = idx + 1

        # 3. Distance-1 edits against vocabulary (priorizar inserciones/omisiones de letra antes que sustituciones)
        splits = [(token_low[:i], token_low[i:]) for i in range(len(token_low) + 1)]
        inserts = [L + c + R for L, R in splits for c in letters]
        deletes = [L + R[1:] for L, R in splits if R]
        replaces = [L + c + R[1:] for L, R in splits if R for c in letters]

        def score_cand(c: str) -> tuple[int, int, int, str]:
            return (
                0 if _strip_accents(c) == _strip_accents(token_low) else 1,
                0 if c[:1] == token_low[:1] else 1,
                abs(len(c) - len(token_low)),
                c,
            )

        def collect_bucket(bucket: list[str]) -> list[str]:
            hits: list[str] = []
            for e in bucket:
                if e in vocab:
                    hits.append(e)
                elif lang != "en" and e in self._es_unaccented:
                    hits.extend(self._es_unaccented[e])
            hits.sort(key=score_cand)
            return hits

        for bucket in (inserts, deletes, replaces):
            for h in collect_bucket(bucket):
                add_cand(h)
                if len(candidates) >= 8:
                    break
            if len(candidates) >= 8:
                break

        # 4. Prefix/Distance-2 only if needed and token is reasonably long (<= 11 chars to keep fast)
        if not candidates and 4 <= len(token_low) <= 11:
            ed2_hits: list[str] = []
            # Limit second-order edits to top subset for sub-millisecond speed
            for e1 in (deletes + trans_hits + inserts)[:70]:
                for e2 in self._edits1(e1, letters):
                    if e2 in vocab:
                        ed2_hits.append(e2)
            ed2_hits.sort(key=score_cand)
            for h in ed2_hits[:5]:
                add_cand(h)

        top = candidates[:5]
        if len(self._word_cache) > 12000:
            self._word_cache.clear()
        self._word_cache[cache_key] = list(top)
        return top

    def check_words(
        self,
        words: list[str],
        lang: str = "es",
        ignored: list[str] | None = None,
    ) -> dict[str, Any]:
        if not self._ready:
            self.start_background_load()
            return {"ok": True, "ready": False, "stats": self.stats(), "issues": {}}

        ign_set = {str(w).strip().lower() for w in (ignored or []) if str(w).strip()}
        target_lang = "en" if str(lang).lower().startswith("en") else "es"
        primary_vocab = self._en_vocab if target_lang == "en" else self._es_vocab
        secondary_vocab = self._es_vocab if target_lang == "en" else self._en_vocab

        issues: dict[str, dict[str, Any]] = {}
        for raw in words[:1500]:
            token = str(raw or "").strip()
            if len(token) < 2:
                continue
            low = token.lower()
            if low in ign_set:
                continue
            # Evitar falsos positivos en nombres propios / siglas con mayúscula inicial salvo si les falta tilde obvia
            is_title_or_upper = token[0].isupper()
            if low in primary_vocab:
                continue
            # En documentos bilingües aceptar préstamos válidos del diccionario secundario si no tienen equivalente tildado faltante
            if low in secondary_vocab and not (target_lang == "es" and low in self._es_unaccented):
                continue

            if is_title_or_upper:
                # Para palabras capitalizadas (nombres propios posibles), solo señalar si coincide exactamente por falta de tilde
                if target_lang == "es" and low in self._es_unaccented:
                    suggs = self._es_unaccented[low][:4]
                    issues[token] = {
                        "suggestion": suggs[0],
                        "suggestions": suggs,
                        "rule": "bdic-accent",
                        "reason": "Acentuación (Diccionario ES)",
                    }
                continue

            suggs = self._suggest_for_token(low, target_lang)
            if suggs:
                reason = (
                    "Acentuación (Diccionario ES)"
                    if (target_lang == "es" and _strip_accents(suggs[0]) == _strip_accents(low))
                    else ("Ortografía (Diccionario EN)" if target_lang == "en" else "Ortografía (Diccionario ES)")
                )
                rule = "bdic-accent" if "Acentuación" in reason else f"bdic-{target_lang}"
                issues[token] = {
                    "suggestion": suggs[0],
                    "suggestions": suggs,
                    "rule": rule,
                    "reason": reason,
                }
            else:
                issues[token] = {
                    "suggestion": token,
                    "suggestions": [],
                    "rule": f"bdic-unknown-{target_lang}",
                    "reason": "Palabra no reconocida en diccionario",
                }

        return {
            "ok": True,
            "ready": True,
            "stats": self.stats(),
            "issues": issues,
        }


spell_engine = StrataSpellEngine()
