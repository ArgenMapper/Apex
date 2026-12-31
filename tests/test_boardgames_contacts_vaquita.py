"""Tests de Compuerta 1: Juegos de Mesa Propios, Anotadores (Puntos/Truco/Generala),
Base Unificada de Contactos (friend vs business + Ficha cruzada) y Vaquita conectada.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from core.bridge import AegisBridge
from core.paths import AppPaths
from core.storage import LocalJsonBackend


def _dispatch(bridge: AegisBridge, action: str, payload: dict | None = None) -> dict:
    raw = bridge.dispatch(action, json.dumps(payload or {}))
    res = json.loads(raw)
    assert res["ok"] is True, f"Action {action} failed: {res}"
    return res["data"]


def _dispatch_raw(bridge: AegisBridge, action: str, payload: dict | None = None) -> dict:
    return json.loads(bridge.dispatch(action, json.dumps(payload or {})))


def test_boardgames_separated_from_videogames_and_linked_to_finance(tmp_path: Path) -> None:
    """Juegos de mesa persisten en `board_games` 100% separados de videojuegos (`media_tracker`),
    con campos nativos y sincronización bidireccional con Colección y Ocio + Préstamo a amigo.
    """
    paths = AppPaths.create(tmp_path / "bg_sep")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Crear contacto amistoso y contacto comercial
    friend = _dispatch(
        bridge,
        "contacts.save",
        {"kind": "friend", "name": "Lucas Gómez", "nickname": "Luqui", "alias_or_cbu": "lucas.mp"},
    )["contact"]
    business = _dispatch(
        bridge,
        "contacts.save",
        {"kind": "business", "name": "Pizzería Don Mario", "category": "Restaurante / Comida"},
    )["contact"]

    # Guardar un videojuego digital en media_tracker
    _dispatch(
        bridge,
        "media.sync",
        {
            "media_tracker": {
                "initialized": True,
                "items": [
                    {
                        "id": "vid-1",
                        "title": "Hades II",
                        "kind": "game",
                        "status": "watching",
                        "platform": "PC / Steam",
                    }
                ],
            }
        },
    )

    # Guardar un juego de mesa nativo vinculado a Finanzas -> Colección y Ocio
    saved = _dispatch(
        bridge,
        "boardgames.save",
        {
            "name": "Catan",
            "status": "in_collection",
            "min_players": 3,
            "max_players": 4,
            "duration_min": 75,
            "complexity": "Medio",
            "mechanic": "Negociación, Gestión de recursos",
            "expansions": "Navegantes",
            "rating": 9.0,
            "house_rules": "Primer turno sin ladrón",
            "link_to_finance": True,
            "paid_price": 48000,
        },
    )
    game = saved["game"]
    assert game["name"] == "Catan"
    assert game["linked_stock_id"] is not None
    assert saved["linked_stock_item"]["kind"] == "collection"
    assert saved["linked_stock_item"]["category"] == "Juegos de mesa"

    # Prestar a un contacto COMERCIAL debe rechazarse estrictamente
    bad_lend = _dispatch_raw(
        bridge,
        "boardgames.save",
        {"id": game["id"], "status": "lent", "lent_to_contact_id": business["id"]},
    )
    assert bad_lend["ok"] is False
    assert bad_lend["error"]["code"] == "INVALID_LEND_CONTACT"

    # Prestar al contacto AMISTOSO debe sincronizarse también en Colección y Ocio
    lent_res = _dispatch(
        bridge,
        "boardgames.save",
        {"id": game["id"], "status": "lent", "lent_to_contact_id": friend["id"], "lent_at": "2026-11-20"},
    )
    assert lent_res["game"]["status"] == "lent"
    assert lent_res["game"]["lent_to"] == "Lucas Gómez"
    assert lent_res["game"]["lent_to_contact_id"] == friend["id"]

    # Recargar desde disco y comprobar separación estricta
    reloaded = LocalJsonBackend(paths).load_command_state()
    bg_items = reloaded["board_games"]["items"]
    mt_items = reloaded["media_tracker"]["items"]
    assert len(bg_items) == 1
    assert bg_items[0]["name"] == "Catan"
    assert len(mt_items) == 1
    assert mt_items[0]["kind"] == "game"
    assert mt_items[0]["title"] == "Hades II"

    stk = next(s for s in reloaded["treasury"]["stock_inventory"]["items"] if s["id"] == game["linked_stock_id"])
    assert stk["lent_to"] == "Lucas Gómez"
    assert stk["lent_to_contact_id"] == friend["id"]


def test_scorers_save_matches_points_truco_generala_and_block_business_players(tmp_path: Path) -> None:
    """Los 3 anotadores (Puntos, Truco, Generala) guardan partidas en Historial, incrementan plays_count
    y bloquean contactos comerciales como jugadores.
    """
    paths = AppPaths.create(tmp_path / "bg_scorers")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    friend = _dispatch(bridge, "contacts.save", {"kind": "friend", "name": "Sofi"})["contact"]
    business = _dispatch(bridge, "contacts.save", {"kind": "business", "name": "Edesur", "category": "Servicio"})["contact"]
    game = _dispatch(bridge, "boardgames.save", {"name": "Azul", "status": "unplayed", "min_players": 2, "max_players": 4})["game"]

    # 1) Anotador de Puntos (gana menor puntaje)
    r_pts = _dispatch(
        bridge,
        "boardgames.match.save",
        {
            "game_id": game["id"],
            "game_name": "Azul",
            "date": "2026-11-21",
            "mode": "points",
            "win_condition": "lowest",
            "players": [
                {"name": "Yo", "score": 42},
                {"contact_id": friend["id"], "name": "Sofi", "score": 31},
            ],
            "notes": "Modo menor gana",
        },
    )
    assert r_pts["match"]["mode"] == "points"
    winners_pts = [p["name"] for p in r_pts["match"]["players"] if p["is_winner"]]
    assert winners_pts == ["Sofi"]
    assert r_pts["game"]["plays_count"] == 1
    assert r_pts["game"]["status"] == "active"

    # 2) Anotador de Truco
    r_truco = _dispatch(
        bridge,
        "boardgames.match.save",
        {
            "game_name": "Truco",
            "date": "2026-11-22",
            "mode": "truco",
            "players": [
                {"name": "Nosotros", "score": 30, "is_winner": True},
                {"contact_id": friend["id"], "name": "Sofi", "score": 24, "is_winner": False},
            ],
            "notes": "Truco a 30",
        },
    )
    assert r_truco["match"]["mode"] == "truco"

    # 3) Anotador de Generala
    r_gen = _dispatch(
        bridge,
        "boardgames.match.save",
        {
            "game_name": "Generala",
            "date": "2026-11-23",
            "mode": "generala",
            "players": [
                {"name": "Yo", "score": 185},
                {"contact_id": friend["id"], "name": "Sofi", "score": 220},
            ],
        },
    )
    assert r_gen["match"]["mode"] == "generala"
    assert [p["name"] for p in r_gen["match"]["players"] if p["is_winner"]] == ["Sofi"]

    # 4) Rechazar contacto comercial como jugador
    bad_match = _dispatch_raw(
        bridge,
        "boardgames.match.save",
        {
            "game_name": "Truco",
            "date": "2026-11-23",
            "mode": "truco",
            "players": [{"contact_id": business["id"], "name": "Edesur", "score": 10}],
        },
    )
    assert bad_match["ok"] is False
    assert bad_match["error"]["code"] == "INVALID_PLAYER_CONTACT"

    # Recargar y verificar 3 partidas persistidas
    reloaded = LocalJsonBackend(paths).load_command_state()
    modes = {m["mode"] for m in reloaded["board_games"]["matches"]}
    assert modes == {"points", "truco", "generala"}


def test_unified_contacts_migration_cross_profile_and_connected_vaquita(tmp_path: Path) -> None:
    """Migra contactos legacy sin pérdida, separa friend vs business, calcula ficha cruzada real
    (saldo + prestados + partidas) y valida Vaquita creando gasto propio + Me deben con contact_id.
    """
    paths = AppPaths.create(tmp_path / "contacts_vaquita")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()

    # Inyectar contacto legacy en treasury.contacts (1 comercial + 1 amigo) antes de cargar
    raw = json.loads(paths.command_state_file.read_text(encoding="utf-8"))
    raw["treasury"]["contacts"] = [
        {
            "id": "cnt-legacy-rent",
            "name": "Inmobiliaria Norte",
            "alias_or_cbu": "inmo.norte",
            "bank": "Galicia",
            "tag": "Alquiler",
            "notes": "Pago mensual",
            "color": "#F59E0B",
            "total_sent_cents": 0,
            "send_count": 0,
            "last_sent_at": None,
        },
        {
            "id": "cnt-legacy-friend",
            "name": "Nico Pérez",
            "alias_or_cbu": "nico.mp",
            "bank": "MercadoPago",
            "tag": "Amigos",
            "notes": "",
            "color": "#38BDF8",
            "total_sent_cents": 0,
            "send_count": 0,
            "last_sent_at": None,
        },
    ]
    paths.command_state_file.write_text(json.dumps(raw), encoding="utf-8")

    migrated_state = LocalJsonBackend(paths).load_command_state()
    by_id = {c["id"]: c for c in migrated_state["contacts"]}
    assert by_id["cnt-legacy-rent"]["kind"] == "business"
    assert by_id["cnt-legacy-friend"]["kind"] == "friend"

    bridge = AegisBridge(LocalJsonBackend(paths))
    nico_id = "cnt-legacy-friend"
    pizzeria = _dispatch(
        bridge,
        "contacts.save",
        {"kind": "business", "name": "Pizzería Central", "category": "Restaurante / Comida"},
    )["contact"]

    # 1) Vaquita pagada por mí: total $30.000 entre 3 ($10.000 mi parte + $10.000 Nico + $10.000 Invitado)
    vaq = _dispatch(
        bridge,
        "treasury.shared_debt.add",
        {
            "split_mode": True,
            "concept": "Pizza noche de juegos",
            "own_share_cents": 1000000,
            "category": "leisure",
            "business_contact_id": pizzeria["id"],
            "business_name": pizzeria["name"],
            "participants": [
                {"person": "Nico Pérez", "contact_id": nico_id, "amount_cents": 1000000},
                {"person": "Invitado Juan", "amount_cents": 1000000},
            ],
        },
    )
    assert vaq["own_tx_id"] is not None
    assert len(vaq["items"]) == 2
    nico_debt = next(i for i in vaq["items"] if i["person"] == "Nico Pérez")
    assert nico_debt["contact_id"] == nico_id
    assert nico_debt["direction"] == "owed_to_me"
    assert nico_debt["business_name"] == "Pizzería Central"

    # 2) Prestar un ítem de Colección y Ocio a Nico + un Juego de mesa NO vinculado
    _dispatch(
        bridge,
        "treasury.stock.save",
        {
            "name": "Dune Tomo 1",
            "kind": "collection",
            "category": "Libros",
            "total_cost": 18000,
            "lent_to": "Nico Pérez",
            "lent_to_contact_id": nico_id,
            "lent_at": "2026-11-18",
        },
    )
    _dispatch(
        bridge,
        "boardgames.save",
        {
            "name": "Dixit",
            "status": "lent",
            "lent_to_contact_id": nico_id,
            "lent_at": "2026-11-20",
        },
    )

    # 3) Registrar 2 partidas compartidas con Nico (ganó las 2 -> racha 2)
    for d in ("2026-11-21", "2026-11-22"):
        _dispatch(
            bridge,
            "boardgames.match.save",
            {
                "game_name": "Dixit",
                "date": d,
                "mode": "points",
                "players": [
                    {"name": "Yo", "score": 25},
                    {"contact_id": nico_id, "name": "Nico Pérez", "score": 32},
                ],
            },
        )

    # 4) Consultar Ficha Unificada de Nico (contacts.profile)
    prof = _dispatch(bridge, "contacts.profile", {"id": nico_id})["profile"]
    assert prof["debts"]["owed_to_me_cents"] == 1000000
    assert prof["debts"]["net_cents"] == 1000000
    assert len(prof["lent_items"]) == 2
    assert {x["name"] for x in prof["lent_items"]} == {"Dune Tomo 1", "Dixit"}
    assert prof["matches"]["total"] == 2
    assert prof["matches"]["wins"] == 2
    assert prof["matches"]["current_streak"] == 2
