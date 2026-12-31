"""Tests de JSON Schemas (command_state, codex, config), límites estructurales y pipeline migrate()."""

from __future__ import annotations

import copy
import json
import pytest

from core.paths import DEFAULTS_DIR
from core.schemas import (
    CODEX_SCHEMA,
    SCHEMA_VERSION,
    SchemaMigrationError,
    SchemaValidationError,
    migrate,
    make_sync_fields,
    new_uuid,
    prune_unknown_fields,
    validate_codex,
    validate_command_state,
    validate_config,
)


def test_default_seed_templates_validate_against_schemas() -> None:
    cmd_default = json.loads((DEFAULTS_DIR / "command_state.default.json").read_text(encoding="utf-8"))
    codex_default = json.loads((DEFAULTS_DIR / "codex_default.json").read_text(encoding="utf-8"))

    validate_command_state(cmd_default)
    validate_codex(codex_default)
    assert len(cmd_default["campaigns"]["items"][0]["nodes"]) == 6
    assert len([t for t in cmd_default["tasks"] if t["category"] == "daily"]) == 5
    assert len([t for t in cmd_default["tasks"] if t["category"] == "weekly"]) == 2
    assert len(cmd_default["treasury"]["transactions"]) >= 15
    assert len(codex_default["entities"]) >= 5


def test_codex_migration_v0_and_v1_to_v2() -> None:
    legacy_v0 = {
        "schema_version": 0,
        "slug": "legacy_pack",
        "title": "Archivo Antiguo v0",
        "entities": [
            {
                "name": "Operador Alfa",
                "type": "character",
                "tabs": {"summary": "Resumen histórico"},
            }
        ],
    }

    migrated = migrate(legacy_v0, from_version=0, kind="codex", device_id=new_uuid())
    cleaned = prune_unknown_fields(migrated, CODEX_SCHEMA)
    validate_codex(cleaned)

    assert cleaned["schema_version"] == SCHEMA_VERSION
    assert cleaned["encryption"] == {"enabled": False, "kdf": None, "version": 0}
    assert len(cleaned["entities"]) == 1
    ent = cleaned["entities"][0]
    assert ent["revision"] == 1
    assert ent["deleted_at"] is None
    assert ent["code"] == "ENT-01"


def test_migration_rejects_future_unsupported_schema_version() -> None:
    with pytest.raises(SchemaMigrationError):
        migrate({"schema_version": SCHEMA_VERSION + 10}, kind="codex")


def test_schema_enforces_string_and_unknown_property_limits() -> None:
    codex_default = json.loads((DEFAULTS_DIR / "codex_default.json").read_text(encoding="utf-8"))

    # Propiedad desconocida rechazada si no se pasa por prune_unknown_fields
    bad_extra = copy.deepcopy(codex_default)
    bad_extra["injected_field"] = True
    with pytest.raises(SchemaValidationError):
        validate_codex(bad_extra)

    # Texto de pestaña > 20.000 caracteres permitido hasta 250.000 (artículos largos / Wikipedia)
    ok_long = copy.deepcopy(codex_default)
    ok_long["entities"][0]["tabs"]["summary"] = "A" * 25_000
    validate_codex(ok_long)

    # Texto de pestaña > 250.000 caracteres rechazado
    bad_len = copy.deepcopy(codex_default)
    bad_len["entities"][0]["tabs"]["summary"] = "A" * 250_050
    with pytest.raises(SchemaValidationError):
        validate_codex(bad_len)


def test_command_state_schema_extensions_v2() -> None:
    from core.schemas import ATTRIBUTES_ENUM

    assert ATTRIBUTES_ENUM == [
        "intellect",
        "strategy",
        "finance",
        "discipline",
        "creativity",
        "vitality",
    ]
    cmd = json.loads((DEFAULTS_DIR / "command_state.default.json").read_text(encoding="utf-8"))

    # Operador con avatar/banner base64 offline válido y atributo vitality
    cmd["operator"]["avatar_data_url"] = "data:image/png;base64,iVBORw0KGgo="
    cmd["operator"]["banner_data_url"] = ""
    cmd["sprint"]["attribute"] = "vitality"

    # Árbol EU5: zoom 0.4, linked_wiki_* y auto_goal con ref_id / savings_goal
    camp = cmd["campaigns"]["items"][0]
    camp["zoom"] = 0.4
    node = camp["nodes"][0]
    node["attribute"] = "vitality"
    node["linked_wiki_db_id"] = "aegis_prime"
    node["linked_wiki_entity_id"] = new_uuid()
    node["auto_goal"] = {
        "kind": "savings_goal",
        "target": 150000,
        "label": "Fondo de Emergencia",
        "ref_id": "goal-1",
    }

    # Finanzas Pro: bimonetario, metas, cuotas, inversiones con 3 modalidades
    tr = cmd["treasury"]
    tr["usd_rate"] = 1150.5
    tr["bimonetary_enabled"] = True
    tr["savings_goals"] = [
        {
            "id": "goal-1",
            "title": "Reserva Táctica",
            "target_cents": 500000,
            "saved_cents": 125000,
            "account_id": "acc-bank",
        }
    ]
    tr["installments"] = [
        {
            "id": "inst-1",
            "title": "Monitor 27\"",
            "total_cuotas": 6,
            "paid_cuotas": 2,
            "cuota_cents": 45000,
            "account_id": "acc-bank",
            "start_ym": "2026-10",
        }
    ]
    tr["investments"] = [
        {
            "id": "inv-1",
            "title": "Bono AL30",
            "name": "Bono AL30",
            "mode": "activos",
            "account_id": "acc-bank",
            "capital_cents": 100000,
            "rate_pct": 0,
            "rate_period": "tna",
            "term_days": 30,
            "start_date": "2026-11-01",
            "redeemed": False,
            "credited": False,
            "quantity": 10,
            "buy_price_cents": 10000,
            "current_price_cents": 11500,
        }
    ]

    validate_command_state(cmd)

    # Rechazar URL remota y SVG en avatar_data_url
    bad_avatar = copy.deepcopy(cmd)
    bad_avatar["operator"]["avatar_data_url"] = "https://evil.example.com/a.png"
    with pytest.raises(SchemaValidationError):
        validate_command_state(bad_avatar)

    bad_svg = copy.deepcopy(cmd)
    bad_svg["operator"]["banner_data_url"] = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="
    with pytest.raises(SchemaValidationError):
        validate_command_state(bad_svg)

    # Rechazar usd_rate <= 0
    bad_rate = copy.deepcopy(cmd)
    bad_rate["treasury"]["usd_rate"] = 0
    with pytest.raises(SchemaValidationError):
        validate_command_state(bad_rate)


def test_v11_schema_accepts_fx_weekly_obligations_taxes_and_tree_orientation() -> None:
    cmd = json.loads((DEFAULTS_DIR / "command_state.default.json").read_text(encoding="utf-8"))
    cmd["campaigns"]["items"][0]["tree_orientation"] = "horizontal"
    cmd["treasury"]["transactions"].append(
        {
            "id": new_uuid(),
            "kind": "expense",
            "amount_cents": 2360000,
            "category": "general",
            "concept": "Google Gemini (Arq 0%)",
            "date": "2026-11-14",
            "account_id": "Banco",
            "target_account_id": None,
            "recurring_id": "rec-weekly-1",
            "fx_usd_cents": 2000,
            "fx_rate": 1180.0,
            "fx_tax_pct": 0.0,
            "fx_payment_mode": "arq_0tax",
            **make_sync_fields(cmd["origin_device_id"]),
        }
    )
    cmd["treasury"].setdefault("recurring_items", []).append(
        {
            "id": "rec-weekly-1",
            "kind": "income",
            "title": "Ingreso semanal",
            "amount_cents": 15000000,
            "category": "general",
            "account_id": "Banco",
            "schedule_type": "weekly",
            "day_of_month": 1,
            "weekday": 4,
            "auto_apply": True,
            "start_date": "2026-11-06",
            "last_applied_date": "2026-11-13",
            "fx_usd_cents": None,
            "fx_rate": None,
            "fx_tax_pct": None,
            "fx_payment_mode": None,
        }
    )
    cmd["treasury"].setdefault("obligations", []).append(
        {
            "id": "obl-luz-1",
            "name": "Edenor Luz",
            "category": "luz",
            "due_day": 10,
            "due_date": None,
            "amount_cents": 121000,
            "prev_amount_cents": 0,
            "status": "pending",
            "paid_ym": None,
            "account_id": "Banco",
            "notes": "",
            "history": [],
            "base_amount_cents": 100000,
            "apply_taxes": True,
            "tax_pct": 21.0,
            "tax_lines": [{"name": "IVA", "rate_pct": 21.0}],
            "include_in_fixed": True,
            "terminated_after_ym": "2026-11",
            "fx_usd_cents": 2000,
            "fx_rate": 1200.0,
            "fx_tax_pct": 0.0,
            "fx_payment_mode": "arq_0pct",
            "tx_id": None,
        }
    )
    cmd["treasury"]["recurring_items"][-1]["skipped_dates"] = ["2026-11-20"]
    validate_command_state(cmd)

    bad_ori = copy.deepcopy(cmd)
    bad_ori["campaigns"]["items"][0]["tree_orientation"] = "diagonal"
    with pytest.raises(SchemaValidationError):
        validate_command_state(bad_ori)

    from core.bridge import DEFAULT_STRATA_PREFS, DEFAULT_UI_PREFS
    cfg = {
        "schema_version": SCHEMA_VERSION,
        "origin_device_id": cmd["origin_device_id"],
        "theme": "theme-obsidian",
        "active_codex_slug": "codex_default",
        "window": {"width": 1280, "height": 800, "x": None, "y": None, "maximized": False},
        "encryption": {"enabled": False, "kdf": None, "version": 0},
        "updated_at": "2026-11-15T00:00:00Z",
        "animations": "subtle",
        "ui_prefs": dict(DEFAULT_UI_PREFS),
        "strata_prefs": dict(DEFAULT_STRATA_PREFS),
    }
    validate_config(cfg)
    assert cfg["ui_prefs"]["tutorial_completed"] is False
    cfg["ui_prefs"]["tutorial_completed"] = True
    validate_config(cfg)
