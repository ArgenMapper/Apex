"""Tests integrales de Bloque B — Entretenimiento (254+ obras, portadas locales, plataforma legal, estrellas y Ruleta <= 16)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from unittest.mock import patch

from PySide6.QtCore import QByteArray, QBuffer, QIODevice
from PySide6.QtGui import QImage

from core.bridge import AegisBridge
from core.importers.media_importers import (
    apply_media_import,
    build_import_preview,
    download_and_cache_posters,
    parse_anilist_json_bytes,
    parse_mal_xml_bytes,
    repair_existing_media_anilist,
    repair_existing_media_local,
    save_poster_bytes_compressed,
)
from core.paths import AppPaths
from core.storage import LocalJsonBackend


def _make_sample_png_bytes(w: int = 420, h: int = 620) -> bytes:
    img = QImage(w, h, QImage.Format.Format_RGB32)
    img.fill(0xFF4F46E5)
    ba = QByteArray()
    buf = QBuffer(ba)
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    buf.close()
    return bytes(ba)


def test_legal_platform_completed_episodes_and_poster_compression(tmp_path: Path) -> None:
    paths = AppPaths.create(override=tmp_path / "apex_ent")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # 1. AniList JSON con portada y obra COMPLETADA cuyo progress venía en 0
    anilist_payload = {
        "data": {
            "MediaListCollection": {
                "lists": [
                    {
                        "entries": [
                            {
                                "status": "COMPLETED",
                                "score": 9.4,
                                "progress": 0,
                                "media": {
                                    "type": "ANIME",
                                    "episodes": 24,
                                    "genres": ["Drama", "Fantasía"],
                                    "coverImage": {"large": "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.jpg"},
                                    "title": {"userPreferred": "Frieren: Beyond Journey's End"},
                                },
                            },
                            {
                                "status": "COMPLETED",
                                "score": 8.6,
                                "progress": 10,
                                "media": {
                                    "type": "MANGA",
                                    "chapters": 139,
                                    "genres": ["Acción"],
                                    "title": {"userPreferred": "Shingeki no Kyojin Manga"},
                                },
                            },
                        ]
                    }
                ]
            }
        }
    }
    parsed = parse_anilist_json_bytes(json.dumps(anilist_payload).encode("utf-8"))
    assert len(parsed) == 2
    anime_it, manga_it = parsed
    # Nunca guardar "AniList" como plataforma de visualización; autocompletar capítulos en COMPLETADA
    assert anime_it["platform"] == "Crunchyroll"
    assert anime_it["import_source"] == "anilist"
    assert anime_it["current"] == 24 and anime_it["total"] == 24
    assert anime_it["episode"] == 24 and anime_it["totalEpisodes"] == 24
    assert manga_it["platform"] == "Manga Plus / Físico"
    assert manga_it["current"] == 139 and manga_it["total"] == 139

    # 2. Compresión real de portada a tmp_path/posters/<id>.jpg (max 260x380px)
    sample_png = _make_sample_png_bytes(480, 700)
    poster_out = paths.posters_dir / "test_poster.jpg"
    assert save_poster_bytes_compressed(sample_png, poster_out) is True
    assert poster_out.is_file()
    saved_qimg = QImage(str(poster_out))
    assert not saved_qimg.isNull()
    assert saved_qimg.width() <= 260 and saved_qimg.height() <= 380

    # 3. apply_media_import con mock de descarga HTTP -> cachea en posters/ y guarda poster_file
    st = storage.load_command_state()
    with patch("core.importers.media_importers._download_single_poster") as dl_mock:
        def _fake_dl(_url: str, dest: Path, **_kw) -> bool:
            return save_poster_bytes_compressed(sample_png, dest)

        dl_mock.side_effect = _fake_dl
        res = apply_media_import(
            st,
            parsed,
            posters_dir=paths.posters_dir,
            download_posters=True,
        )
    assert res["added_media"] == 2
    assert res["posters_downloaded"] == 1
    first_stored = st["media_tracker"]["items"][0]
    assert first_stored["poster_file"] == f"{first_stored['id']}.jpg"
    assert (paths.posters_dir / first_stored["poster_file"]).is_file()

    # 4. Reparación local + reparación AniList sin duplicados
    # Simular catálogo heredado con platform='AniList' y episodios incompletos
    st["media_tracker"]["items"].append({
        "id": "ent-legacy-mal",
        "title": "Steins;Gate",
        "kind": "anime",
        "status": "completed",
        "rating": 9.3,
        "current": 0,
        "total": 24,
        "episode": 0,
        "totalEpisodes": 24,
        "platform": "MyAnimeList",
        "favorite": False,
        "poster_file": "",
    })
    rep_local = repair_existing_media_local(st, posters_dir=paths.posters_dir)
    assert rep_local["platforms_fixed"] == 1
    assert rep_local["episodes_fixed"] >= 1
    sg = next(x for x in st["media_tracker"]["items"] if x["id"] == "ent-legacy-mal")
    assert sg["platform"] == "Crunchyroll"
    assert sg["import_source"] == "myanimelist"
    assert sg["episode"] == 24 and sg["totalEpisodes"] == 24

    with (
        patch("core.importers.media_importers.fetch_anilist_public_lists") as fetch_mock,
        patch("core.importers.media_importers._download_single_poster") as dl_mock2,
    ):
        fetch_mock.return_value = [
            {
                "target_collection": "media_tracker",
                "title": "Steins;Gate",
                "kind": "anime",
                "status": "completed",
                "current": 24,
                "total": 24,
                "rating": 9.3,
                "platform": "Crunchyroll",
                "poster_url": "https://s4.anilist.co/file/sg.jpg",
            }
        ]
        dl_mock2.side_effect = lambda _u, d, **_kw: save_poster_bytes_compressed(sample_png, d)
        rep_al = repair_existing_media_anilist(st, "demo_user", paths.posters_dir)

    assert rep_al["matched_count"] == 1
    assert rep_al["posters_downloaded"] == 1
    assert len(st["media_tracker"]["items"]) == 3  # cero duplicados


def test_mal_xml_legal_platform_and_300_catalog_performance_and_contracts() -> None:
    mal_xml = b"""<?xml version="1.0" encoding="UTF-8" ?>
    <myanimelist>
      <anime>
        <series_title>Fullmetal Alchemist: Brotherhood</series_title>
        <series_type>TV</series_type>
        <series_episodes>64</series_episodes>
        <my_watched_episodes>0</my_watched_episodes>
        <my_score>10</my_score>
        <my_status>Completed</my_status>
      </anime>
    </myanimelist>"""
    parsed = parse_mal_xml_bytes(mal_xml)
    assert len(parsed) == 1
    assert parsed[0]["platform"] == "Crunchyroll"
    assert parsed[0]["episode"] == 64 and parsed[0]["totalEpisodes"] == 64

    # Simular catálogo de 300 obras en estado backend (sin ralentización ni bloat)
    state: dict = {"media_tracker": {"initialized": True, "items": []}}
    bulk = [
        {
            "target_collection": "media_tracker",
            "title": f"Obra Catalogo {i:03d}",
            "kind": "anime",
            "status": "completed" if i % 3 == 0 else "pending",
            "current": 12 if i % 3 == 0 else 0,
            "total": 12,
            "rating": 9.4 if i < 10 else (8.2 if i < 100 else 6.8),
            "platform": "Crunchyroll",
            "poster_url": f"https://s4.anilist.co/p/{i}.jpg",
        }
        for i in range(300)
    ]
    res = apply_media_import(state, bulk, download_posters=False)
    assert res["added_media"] == 300

    # Verificar contratos estáticos clave en atlas.js y media-roulette.js
    atlas_src = Path("ui/js/modules/atlas.js").read_text(encoding="utf-8")
    roulette_src = Path("ui/js/modules/media-roulette.js").read_text(encoding="utf-8")
    assert "PAGE_SIZE = 24" in atlas_src
    assert "Number(it?.rating || 0) >= 9.1" in atlas_src or "Number(it.rating || 0) >= 9.1" in atlas_src
    assert "data-media-rating-filter" in atlas_src
    assert "entertainment.import.repair_local" in atlas_src
    assert "MAX_WHEEL_SLICES = 16" in roulette_src
    assert "fairFullPoolMode" in roulette_src
    assert re.search(r"capped\s*=\s*entries\.slice\(0,\s*MAX_WHEEL_SLICES\)", roulette_src)


def test_poster_accept_header_alt_titles_cloud_interceptor_and_smooth_search(tmp_path: Path) -> None:
    from PySide6.QtCore import QUrl
    from core.security import LocalOnlyUrlInterceptor

    mi_src = Path("core/importers/media_importers.py").read_text(encoding="utf-8")
    assert "image/avif" not in mi_src
    assert "image/jpeg,image/png,image/webp" in mi_src

    # AniList JSON con alt_titles (romaji / english / native)
    sample_anilist = json.dumps({
        "MediaListCollection": {
            "lists": [{
                "status": "COMPLETED",
                "entries": [{
                    "status": "COMPLETED",
                    "score": 9.0,
                    "progress": 24,
                    "media": {
                        "id": 999,
                        "type": "ANIME",
                        "format": "TV",
                        "episodes": 24,
                        "coverImage": {"extraLarge": "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx999.jpg"},
                        "genres": ["Drama"],
                        "title": {"romaji": "Shingeki no Kyojin", "english": "Attack on Titan", "native": "進撃の巨人"},
                    },
                }],
            }],
        },
    }).encode("utf-8")
    entries = parse_anilist_json_bytes(sample_anilist)
    assert len(entries) == 1
    assert "Attack on Titan" in (entries[0].get("alt_titles") or [])
    assert "Shingeki no Kyojin" in (entries[0].get("alt_titles") or [])

    # repair_existing_media_anilist empareja por alt_titles o descarga poster_url existente
    posters_dir = tmp_path / "posters"
    posters_dir.mkdir(parents=True, exist_ok=True)
    state = {
        "media_tracker": {
            "initialized": True,
            "items": [
                {"id": "it-alt", "title": "Attack on Titan", "kind": "cat_anime", "status": "completed", "episode": 0, "totalEpisodes": 1},
                {"id": "it-pending", "title": "Pending URL Work", "kind": "anime", "status": "watching", "posterUrl": "https://cdn.example.com/p.jpg"},
            ],
        }
    }
    remote_feed = [{
        "target_collection": "media_tracker",
        "title": "Shingeki no Kyojin",
        "alt_titles": ["Shingeki no Kyojin", "Attack on Titan"],
        "kind": "anime",
        "status": "completed",
        "current": 24,
        "total": 24,
        "rating": 9.0,
        "platform": "Crunchyroll",
        "poster_url": "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx999.jpg",
    }]

    def fake_dl(url: str, dest_path: Path, *, timeout: float = 8.0) -> bool:
        dest_path.write_bytes(b"RIFF....WEBP")
        return True

    with patch("core.importers.media_importers.fetch_anilist_public_lists", return_value=remote_feed), patch(
        "core.importers.media_importers._download_single_poster", side_effect=fake_dl
    ):
        rep = repair_existing_media_anilist(state, "demo_user", posters_dir)
    assert rep["matched_count"] >= 1
    assert rep["posters_downloaded"] >= 2
    p0 = str(state["media_tracker"]["items"][0].get("poster_file") or "")
    p1 = str(state["media_tracker"]["items"][1].get("poster_file") or "")
    assert p0 and (posters_dir / p0).is_file()
    assert p1 and (posters_dir / p1).is_file()

    # LocalOnlyUrlInterceptor permite cloud_profiles/<slug>/posters/
    ui_dir = tmp_path / "ui"
    cloud_profiles = tmp_path / "cloud_profiles"
    poster_file = cloud_profiles / "user-123" / "posters" / "cover.webp"
    poster_file.parent.mkdir(parents=True, exist_ok=True)
    poster_file.write_bytes(b"fake")
    ui_dir.mkdir(parents=True, exist_ok=True)

    interceptor = LocalOnlyUrlInterceptor(ui_dir, extra_allowed_dirs=(cloud_profiles,))

    class FakeReqInfo:
        def __init__(self, qurl: QUrl) -> None:
            self._url = qurl
            self.blocked = False

        def requestUrl(self) -> QUrl:
            return self._url

        def block(self, flag: bool) -> None:
            self.blocked = bool(flag)

    req_cloud = FakeReqInfo(QUrl.fromLocalFile(str(poster_file)))
    interceptor.interceptRequest(req_cloud)  # type: ignore[arg-type]
    assert req_cloud.blocked is False

    # Buscador fluido sin destruir <input> en atlas.js
    atlas_src = Path("ui/js/modules/atlas.js").read_text(encoding="utf-8")
    assert "refreshResultsOnly" in atlas_src
    assert "media-catalog-results-host" in atlas_src
    assert "main.py" and (Path("main.py").read_text(encoding="utf-8").find('root_dir / "cloud_profiles"') != -1)
