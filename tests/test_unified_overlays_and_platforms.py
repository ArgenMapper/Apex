"""Tests de integración para shared_platforms, consumption_log, schemas y respaldo .apexvault."""

from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge
from core.paths import AppPaths
from core.schemas import validate_command_state
from core.storage import LocalJsonBackend


def test_shared_platforms_bidirectional_and_consumption_log(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_plat", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    # 1. Alta automática desde Entretenimiento (media.sync) -> shared_platforms + platform_id
    r_sync = json.loads(
        bridge.dispatch(
            "media.sync",
            json.dumps(
                {
                    "platforms": ["Cinenube", "Crunchyroll"],
                    "items": [
                        {
                            "id": "m-1",
                            "title": "Frieren",
                            "kind": "series",
                            "platform": "Crunchyroll",
                            "status": "watching",
                            "episode": 4,
                            "totalEpisodes": 28,
                        }
                    ],
                }
            ),
        )
    )
    assert r_sync["ok"] is True
    plats = r_sync["data"]["shared_platforms"]
    ids = {p["id"]: p["name"] for p in plats}
    assert "plat-cinenube" in ids
    assert "plat-crunchyroll" in ids
    assert r_sync["data"]["media_tracker"]["items"][0]["platform_id"] == "plat-crunchyroll"

    # 2. Alta desde Finanzas -> Suscripciones vinculada por platform_id (crea nueva plataforma si no existía)
    r_obl = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "name": "Suscripción MUBI",
                    "category": "Entretenimiento",
                    "amount_cents": 890000,
                    "due_day": 15,
                    "linked_platform": "MUBI",
                    "platform_id": "plat-mubi",
                }
            ),
        )
    )
    assert r_obl["ok"] is True
    saved_state = r_obl["data"]["command_state"]
    assert any(p["id"] == "plat-mubi" and p["name"] == "MUBI" for p in saved_state["shared_platforms"])
    assert "MUBI" in saved_state["media_tracker"]["platforms"]
    saved_ob = saved_state["treasury"]["obligations"][0]
    assert saved_ob["platform_id"] == "plat-mubi"
    assert saved_ob["linked_platform"] == "MUBI"

    # 3. Registro automático de consumo (+1 episodio)
    today_str = date.today().isoformat()
    r_log = json.loads(
        bridge.dispatch(
            "media.log_consumption",
            json.dumps(
                {
                    "date": today_str,
                    "amount": 1,
                    "unit": "ep",
                    "platform_id": "plat-crunchyroll",
                    "platform_name": "Crunchyroll",
                    "media_id": "m-1",
                    "title": "Frieren",
                }
            ),
        )
    )
    assert r_log["ok"] is True
    log_entries = r_log["data"]["command_state"]["media_tracker"]["consumption_log"]
    assert len(log_entries) == 1
    assert log_entries[0]["platform_id"] == "plat-crunchyroll"
    assert log_entries[0]["date"] == today_str
    assert log_entries[0]["amount"] == 1.0

    # Validar contra JSON Schema estricto
    validate_command_state(storage.load_command_state())


def test_apexvault_backup_and_restore_preserves_shared_platforms_and_consumption(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths1 = AppPaths.create(override=tmp_path / "apex_src", skip_legacy_migration=True)
    st1 = LocalJsonBackend(paths1, clean_seed=True)
    st1.initialize()
    b1 = AegisBridge(st1, window=None, fresh_test_mode=True)

    b1.dispatch("platforms.save", json.dumps({"name": "Cinenube"}))
    b1.dispatch(
        "media.log_consumption",
        json.dumps(
            {
                "date": date.today().isoformat(),
                "amount": 2,
                "unit": "ep",
                "platform_name": "Cinenube",
                "title": "Obra de prueba",
            }
        ),
    )
    b1.dispatch(
        "treasury.obligation.save",
        json.dumps(
            {
                "name": "Cinenube Mensual",
                "category": "Entretenimiento",
                "amount_cents": 500000,
                "due_day": 10,
                "linked_platform": "Cinenube",
                "platform_id": "plat-cinenube",
            }
        ),
    )
    st1.flush_pending_writes()

    vault_file = tmp_path / "backup_test.apexvault"
    st1.export_apexvault(vault_file, "ClaveSegura2026!")
    assert vault_file.is_file()

    # Restaurar en un perfil nuevo aislado y verificar integridad 100%
    paths2 = AppPaths.create(override=tmp_path / "apex_dst", skip_legacy_migration=True)
    st2 = LocalJsonBackend(paths2, clean_seed=True)
    st2.initialize()
    st2.restore_apexvault(vault_file, "ClaveSegura2026!")

    restored = st2.load_command_state()
    validate_command_state(restored)
    assert any(p["id"] == "plat-cinenube" for p in restored.get("shared_platforms", []))
    assert len(restored.get("media_tracker", {}).get("consumption_log", [])) == 1
    assert restored["treasury"]["obligations"][0]["platform_id"] == "plat-cinenube"


def test_recurring_extended_frequencies_and_literal_weekday_pref(tmp_path: Path) -> None:
    from core.calendar_math import resolve_obligation_due_date_for_ym
    from core.schemas import validate_config

    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_freq", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    # 1. Preferencia global due_day_mode = "weekday"
    r_pref = json.loads(
        bridge.dispatch("settings.update", json.dumps({"ui_prefs": {"due_day_mode": "weekday"}}))
    )
    assert r_pref["ok"] is True
    cfg = storage.load_config()
    validate_config(cfg)
    assert cfg["ui_prefs"]["due_day_mode"] == "weekday"

    # 2. Frecuencias extendidas en recurring_items (daily, weekly, biweekly, bimonthly, quarterly, yearly)
    recs = [
        {"id": "rec-daily", "title": "Café diario", "kind": "expense", "amount_cents": 250000, "category": "gustos", "account_id": None, "day_of_month": 1, "schedule_type": "daily"},
        {"id": "rec-weekly", "title": "Feria semanal", "kind": "expense", "amount_cents": 1500000, "category": "super", "account_id": None, "day_of_month": 1, "schedule_type": "weekly", "weekday": 5},
        {"id": "rec-bimonthly", "title": "ABL bimestral", "kind": "expense", "amount_cents": 3200000, "category": "servicios", "account_id": None, "day_of_month": 10, "schedule_type": "bimonthly"},
        {"id": "rec-quarterly", "title": "Seguro trimestral", "kind": "expense", "amount_cents": 8500000, "category": "servicios", "account_id": None, "day_of_month": 15, "schedule_type": "quarterly"},
        {"id": "rec-yearly", "title": "Dominio anual", "kind": "expense", "amount_cents": 1800000, "category": "servicios", "account_id": None, "day_of_month": 20, "schedule_type": "yearly"},
    ]
    r_rec = json.loads(bridge.dispatch("treasury.config", json.dumps({"recurring_items": recs})))
    assert r_rec["ok"] is True
    validate_command_state(storage.load_command_state())

    # 3. Obligación con día literal de la semana (nth_weekday -> 2do miércoles)
    r_obl = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "name": "Gimnasio",
                    "category": "servicios",
                    "amount_cents": 4000000,
                    "due_day": 1,
                    "due_schedule_type": "nth_weekday",
                    "due_rule": "nth_weekday",
                    "weekday": 2,
                    "week_ordinal": 2,
                }
            ),
        )
    )
    assert r_obl["ok"] is True
    st = storage.load_command_state()
    validate_command_state(st)
    obl = st["treasury"]["obligations"][0]
    assert obl["due_rule"] == "nth_weekday"
    assert obl["weekday"] == 2
    assert obl["week_ordinal"] == 2
    # En diciembre 2026, el 2do miércoles (weekday=2) es 2026-12-09
    assert resolve_obligation_due_date_for_ym(obl, "2026-12") == "2026-12-09"


def test_boardgames_multiple_rule_sets_and_backward_compat(tmp_path: Path) -> None:
    """Juegos de mesa persisten múltiples sets de reglas (Reglas 1, Reglas 2, ...) validando contra schemas.py."""
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_bg_rules", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    res = json.loads(
        bridge.dispatch(
            "boardgames.save",
            json.dumps(
                {
                    "name": "UNO",
                    "min_players": 2,
                    "max_players": 10,
                    "duration_min": 30,
                    "rule_sets": [
                        {"id": "rs-1", "name": "Reglas 1 (Clásicas)", "text": "Se puede acumular +2 sobre +2."},
                        {"id": "rs-2", "name": "Reglas 2 (Caos)", "text": "El 7 cambia manos y el 0 rota todas las manos."},
                    ],
                }
            ),
        )
    )
    assert res["ok"] is True
    saved = res["data"]["game"]
    assert len(saved["rule_sets"]) == 2
    assert saved["rule_sets"][0]["name"] == "Reglas 1 (Clásicas)"
    assert saved["rule_sets"][1]["name"] == "Reglas 2 (Caos)"
    assert saved["house_rules"] == "Se puede acumular +2 sobre +2."

    st = storage.load_command_state()
    validate_command_state(st)
    assert len(st["board_games"]["items"]) == 1
    assert len(st["board_games"]["items"][0]["rule_sets"]) == 2


def test_strata_each_file_has_independent_wiki(tmp_path: Path) -> None:
    """Cada archivo .strata se vincula 1:1 a su propia Wiki independiente sin mezclar fichas."""
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_strata_wiki", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    # Crear 2 archivos .strata temporales aislados
    f_a = tmp_path / "Novela_Alpha.strata"
    f_b = tmp_path / "Ensayo_Beta.strata"
    base_doc = lambda title: {
        "version": "12.8",
        "document": {"title": title, "sheets": [{"id": "s1", "title": "Cap 1", "pages": ["<p>Hola</p>"], "layers": []}]},
        "fichas": [],
    }
    f_a.write_text(json.dumps(base_doc("Novela Alpha")), encoding="utf-8")
    f_b.write_text(json.dumps(base_doc("Ensayo Beta")), encoding="utf-8")

    # 1. Vincular .strata A -> crea su propia Wiki y guardar una ficha exclusiva
    r_a = json.loads(bridge.dispatch("strata.wiki.bind", json.dumps({"file_path": str(f_a)})))
    assert r_a["ok"] is True
    slug_a = r_a["data"]["slug"]
    assert slug_a.startswith("strata_")
    r_ent = json.loads(
        bridge.dispatch(
            "codex.entity.save",
            json.dumps({"slug": slug_a, "entity": {"name": "Capitana Lyra", "type": "character", "code": "CHR-001"}}),
        )
    )
    assert r_ent["ok"] is True

    # 2. Vincular .strata B -> crea una Wiki distinta y vacía
    r_b = json.loads(bridge.dispatch("strata.wiki.bind", json.dumps({"file_path": str(f_b)})))
    assert r_b["ok"] is True
    slug_b = r_b["data"]["slug"]
    assert slug_b != slug_a
    assert len(r_b["data"]["codex"]["entities"]) == 0

    # 3. Volver a .strata A -> conserva su ficha exclusiva "Capitana Lyra"
    r_a2 = json.loads(bridge.dispatch("strata.wiki.bind", json.dumps({"file_path": str(f_a)})))
    assert r_a2["ok"] is True
    assert r_a2["data"]["slug"] == slug_a
    assert [e["name"] for e in r_a2["data"]["codex"]["entities"]] == ["Capitana Lyra"]
    assert "projects" not in r_a2["data"]

    # 4. Meta personalizada por proyecto .strata
    r_target = json.loads(
        bridge.dispatch("strata.project.set_target", json.dumps({"file_path": str(f_a), "target_words": 15000}))
    )
    assert r_target["ok"] is True
    assert r_target["data"]["target_words"] == 15000
    saved_doc_a = json.loads(f_a.read_text(encoding="utf-8"))
    assert saved_doc_a["document"]["target_words"] == 15000

    # 5. Selección rápida de proyecto sin re-escaneo de disco por defecto
    r_sel = json.loads(bridge.dispatch("strata.project.select", json.dumps({"file_path": str(f_a)})))
    assert r_sel["ok"] is True
    assert r_sel["data"]["slug"] == slug_a
    assert "projects" not in r_sel["data"]


def test_mobile_snapshot_v2_and_bidirectional_queue_merge(tmp_path: Path) -> None:
    """Snapshot móvil v2 contiene solo Finanzas+Ocio (cero RPG/Growth/Wiki/Strata) y fusiona cola offline sin pisar escritorio."""
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_mobile_e2e", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    # Sembrar datos de escritorio (despensa baja + serie en curso)
    st = storage.load_command_state()
    st["treasury"]["stock_inventory"]["items"].append(
        {
            "id": "st-milk-1",
            "name": "Leche entera",
            "kind": "consumable",
            "category": "Alimentos",
            "mode": "units",
            "unit_label": "L",
            "initial_qty": 4,
            "remaining_qty": 1,
            "remaining_pct": 25,
            "sealed_spares": 0,
            "total_cost": 1800,
            "replacement_unit_cost": 1800,
            "min_threshold": 2,
            "status": "active",
            "price_history": [],
        }
    )
    st["media_tracker"] = {
        "initialized": True,
        "items": [
            {
                "id": "med-1",
                "title": "Frieren",
                "kind": "anime",
                "status": "watching",
                "episode": 4,
                "totalEpisodes": 28,
                "season": 1,
                "rating": 9.5,
                "favorite": True,
                "platform": "Crunchyroll",
                "watchedDate": "2026-12-01",
                "updatedAt": "2026-12-01",
            }
        ],
    }
    validate_command_state(st)
    storage.save_command_state(st)

    # 1. Generar snapshot móvil desde Desktop
    snap_res = json.loads(bridge.dispatch("cloud.mobile.snapshot", "{}"))
    assert snap_res["ok"] is True
    snap = snap_res["data"]["mobile_snapshot"]
    assert snap["schema"] == "apex.mobile.v2"
    assert "growth" not in snap
    assert "strata_documents" not in snap
    assert "xp_total" not in snap["operator"]
    assert len(snap["finance"]["shopping_list"]) >= 1
    assert snap["entertainment"]["media"][0]["title"] == "Frieren"

    # 2. Simular cola offline del celular (gasto + compra supermercado + +1 episodio + partida Truco)
    ops = [
        {
            "op_id": "11111111-1111-4111-8111-111111111111",
            "type": "finance.tx.add",
            "ts": "2026-12-03T18:00:00Z",
            "payload": {
                "id": "22222222-2222-4222-8222-222222222222",
                "kind": "expense",
                "amount_cents": 450000,
                "category": "Alimentación",
                "concept": "Café en la calle",
                "date": "2026-12-03",
            },
        },
        {
            "op_id": "33333333-3333-4333-8333-333333333333",
            "type": "shopping.confirm_purchase",
            "ts": "2026-12-03T18:05:00Z",
            "payload": {
                "tx_id": "44444444-4444-4444-8444-444444444444",
                "total_cents": 380000,
                "date": "2026-12-03",
                "items": [{"id": "stock:st-milk-1", "stock_item_id": "st-milk-1", "name": "Leche entera", "qty": 2, "actual_cents": 380000}],
            },
        },
        {
            "op_id": "55555555-5555-4555-8555-555555555555",
            "type": "entertainment.media.update",
            "ts": "2026-12-03T18:10:00Z",
            "payload": {
                "id": "med-1",
                "episode": 5,
                "status": "watching",
                "watchedDate": "2026-12-03",
                "updatedAt": "2026-12-03T18:10:00Z",
                "delta_ep": 1,
            },
        },
        {
            "op_id": "66666666-6666-4666-8666-666666666666",
            "type": "boardgames.match.add",
            "ts": "2026-12-03T18:15:00Z",
            "payload": {
                "id": "bgm_truco_e2e",
                "game_name": "Truco a 30",
                "date": "2026-12-03",
                "mode": "truco",
                "players": [
                    {"name": "Nosotros", "score": 30, "is_winner": True},
                    {"name": "Ellos", "score": 24, "is_winner": False},
                ],
            },
        },
    ]

    m_res = json.loads(bridge.dispatch("cloud.mobile.merge_queue", json.dumps({"ops": ops})))
    assert m_res["ok"] is True
    assert m_res["data"]["applied"] == 4

    after = storage.load_command_state()
    validate_command_state(after)
    tx_concepts = [t["concept"] for t in after["treasury"]["transactions"]]
    assert "Café en la calle" in tx_concepts
    assert any("Compra supermercado" in c for c in tx_concepts)
    milk = next(i for i in after["treasury"]["stock_inventory"]["items"] if i["id"] == "st-milk-1")
    assert milk["remaining_qty"] == 3.0
    assert len(milk["price_history"]) == 1
    frieren = next(m for m in after["media_tracker"]["items"] if m["id"] == "med-1")
    assert frieren["episode"] == 5
    assert frieren["watchedDate"] == "2026-12-03"
    assert any(m["id"] == "bgm_truco_e2e" for m in after["board_games"]["matches"])

    # Idempotencia: re-aplicar misma cola no duplica transacciones ni partidas
    m_res2 = json.loads(bridge.dispatch("cloud.mobile.merge_queue", json.dumps({"ops": ops})))
    assert m_res2["ok"] is True
    assert len(storage.load_command_state()["board_games"]["matches"]) == 1


def test_obligation_grace_days_persistence_and_mobile_snapshot(tmp_path: Path) -> None:
    """Verifica persistencia, clamping (0..30) y exposición en snapshot móvil del período de gracia."""
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_grace_test", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage, window=None, fresh_test_mode=True)

    from datetime import date, timedelta

    yesterday = (date.today() - timedelta(days=1)).isoformat()
    r1 = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps({
                "name": "Netflix Familiar",
                "category": "suscripcion",
                "amount_cents": 1200000,
                "due_day": int(yesterday.split("-")[2]),
                "due_date": yesterday,
                "grace_days": 5,
            }),
        )
    )
    assert r1["ok"] is True
    st = storage.load_command_state()
    validate_command_state(st)
    obl = next(o for o in st["treasury"]["obligations"] if o["name"] == "Netflix Familiar")
    assert obl["grace_days"] == 5

    # Clamping superior (99 -> 30)
    r2 = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps({
                "id": obl["id"],
                "name": "Netflix Familiar",
                "category": "suscripcion",
                "amount_cents": 1200000,
                "due_day": int(yesterday.split("-")[2]),
                "due_date": yesterday,
                "grace_days": 99,
            }),
        )
    )
    assert r2["ok"] is True
    st2 = storage.load_command_state()
    obl2 = next(o for o in st2["treasury"]["obligations"] if o["id"] == obl["id"])
    assert obl2["grace_days"] == 30

    # El snapshot móvil debe reflejar in_grace_period=True para la boleta vencida ayer
    snap_res = json.loads(bridge.dispatch("cloud.mobile.snapshot", json.dumps({})))
    assert snap_res["ok"] is True
    ob_mob = next(o for o in snap_res["data"]["mobile_readonly"]["finance"]["obligations_7d"] if o["id"] == obl["id"])
    assert ob_mob["grace_days"] == 30
    assert ob_mob["in_grace_period"] is True
