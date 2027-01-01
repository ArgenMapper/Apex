"""Regression tests verifying the comprehensive bugfix audit across APEX and Strata Studio."""

from __future__ import annotations

import inspect
import json
import re
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from apps.strata.core.clean_export import clean_export_html
from apps.strata.core.exporter import build_export_html_doc
from apps.strata.core.security import sanitize_project
from apps.strata.core.server import start_local_server, start_local_server_with_handle
from apps.strata.core.spellcheck import StrataSpellEngine
from core.bridge import AegisBridge, compute_bi_solvency_metrics
from core.cloud_auth import AegisCloudManager
from core.paths import AppPaths
from core.schemas import ensure_treasury_v7_defaults
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def _make_backend(tmp_path: Path) -> LocalJsonBackend:
    paths = AppPaths.create(tmp_path, skip_legacy_migration=True)
    backend = LocalJsonBackend(paths, clean_seed=True)
    backend.initialize()
    return backend


def _make_bridge(tmp_path: Path) -> tuple[LocalJsonBackend, AegisBridge]:
    backend = _make_backend(tmp_path)
    bridge = AegisBridge(storage=backend, fresh_test_mode=True)
    return backend, bridge


# ---------------------------------------------------------------------------
# 1. Strata dedicated settings end-to-end wiring
# ---------------------------------------------------------------------------

def test_strata_settings_fold_persistence_and_wiring() -> None:
    settings_js = (ROOT / "ui/js/modules/settings.js").read_text(encoding="utf-8")
    assert "_settingsFoldOpenState" in settings_js
    assert "'strata_options'" in settings_js
    assert "openStrata: true" in settings_js

    strata_app_js = (ROOT / "apps/strata/ui/app.js").read_text(encoding="utf-8")
    assert "_fromBoot: true" in strata_app_js
    boot_pos = strata_app_js.index("async function bootApplication")
    boot_chunk = strata_app_js[boot_pos : boot_pos + 3000]
    assert boot_chunk.index("__aegisApplyStrataPrefs") < boot_chunk.index("renderAll(true)")

    adapter_js = (ROOT / "apps/strata/ui/aegis-adapter.js").read_text(encoding="utf-8")
    assert "paperFont" in adapter_js
    assert "lineHeight" in adapter_js
    assert "defaultZoom" in adapter_js
    assert "renderTopChrome" in adapter_js
    assert "prefs._fromBoot" in adapter_js

    main_py = (ROOT / "main.py").read_text(encoding="utf-8")
    assert "apply_host_prefs" in main_py
    assert "_strata_prefs_applied_once" in main_py

    embed_py = (ROOT / "apps/strata/embed.py").read_text(encoding="utf-8")
    assert "DEFAULT_STRATA_PREFS" in embed_py
    assert "setSpellCheckEnabled" in embed_py
    assert "QPageLayout" in embed_py and "QPageSize" in embed_py
    assert "apiToken" in embed_py


# ---------------------------------------------------------------------------
# 2. Backend & Finances fixes
# ---------------------------------------------------------------------------

def test_ensure_treasury_v7_preserves_all_schedule_types() -> None:
    for stype in ("daily", "bimonthly", "quarterly", "yearly"):
        tr = {"obligations": [{"id": f"ob_{stype}", "name": f"Test {stype}", "schedule_type": stype, "amount_cents": 1000}]}
        ensure_treasury_v7_defaults(tr)
        assert tr["obligations"][0]["schedule_type"] == stype


def test_obligation_multimonth_toggle_does_not_overwrite_prior_tx(tmp_path: Path) -> None:
    backend, bridge = _make_bridge(tmp_path)
    state = backend.load_command_state()
    tr = state["treasury"]
    tr["sub_accounts"] = [{"id": "acc_main", "name": "Main", "icon": "wallet", "color": "#38BDF8", "initial_cents": 100_000}]
    tr["obligations"] = [
        {
            "id": "ob_rent",
            "name": "Alquiler",
            "category": "servicio",
            "amount_cents": 50_000,
            "prev_amount_cents": 50_000,
            "due_day": 5,
            "due_date": "2026-01-05",
            "account_id": "acc_main",
            "status": "pending",
            "paid_ym": None,
            "notes": "",
            "history": [],
        }
    ]

    bridge._engine.treasury_obligation_toggle(state, {"id": "ob_rent", "ym": "2026-01", "status": "paid"})
    txs_jan = [t for t in tr["transactions"] if t.get("obligation_id") == "ob_rent" and t.get("deleted_at") is None]
    assert len(txs_jan) == 1
    assert txs_jan[0]["date"].startswith("2026-01")
    jan_tx_id = txs_jan[0]["id"]

    # Paying February must create a second transaction, not overwrite January's.
    bridge._engine.treasury_obligation_toggle(state, {"id": "ob_rent", "ym": "2026-02", "status": "paid"})
    txs_both = [t for t in tr["transactions"] if t.get("obligation_id") == "ob_rent" and t.get("deleted_at") is None]
    assert len(txs_both) == 2
    assert any(t["id"] == jan_tx_id and t["date"].startswith("2026-01") for t in txs_both)
    assert any(t["id"] != jan_tx_id and t["date"].startswith("2026-02") for t in txs_both)

    # Toggling February without status must recognize it is already paid for Feb and flip to pending.
    bridge._engine.treasury_obligation_toggle(state, {"id": "ob_rent", "ym": "2026-02"})
    assert tr["obligations"][0]["status"] == "pending"
    active_after = [t for t in tr["transactions"] if t.get("obligation_id") == "ob_rent" and t.get("deleted_at") is None]
    assert len(active_after) == 1
    assert active_after[0]["id"] == jan_tx_id


def test_compute_bi_solvency_real_and_legacy_schemas() -> None:
    real_tr = {
        "sub_accounts": [
            {"id": "a1", "name": "Banco", "type": "bank", "initial_cents": 200_000, "currency": "ARS"},
            {"id": "cc1", "name": "Visa", "type": "credit_card", "is_credit_card": True, "initial_cents": 999_999, "currency": "ARS"},
        ],
        "transactions": [
            {"id": "t1", "kind": "income", "amount_cents": 50_000, "date": "2026-01-10", "account_id": "a1"},
        ],
        "investments": [
            {"id": "inv1", "name": "PF", "mode": "plazo_fijo", "capital_cents": 100_000, "currency": "ARS"},
        ],
        "loans": [
            {"id": "l1", "remaining_balance_cents": 40_000, "paid_off": False},
            {"id": "l2", "remaining_balance_cents": 90_000, "paid_off": True},
        ],
        "obligations": [],
        "shared_debts": [],
    }
    real_metrics = compute_bi_solvency_metrics(real_tr, usd_rates={"blue": 1000.0, "mep": 1000.0})
    assert real_metrics["liquidity_cents"] == 250_000
    assert real_metrics["portfolio_cents"] == 100_000
    assert real_metrics["active_debts_cents"] == 40_000

    legacy_tr = {
        "accounts": [{"id": "a1", "type": "bank", "initial_balance_cents": 100_000, "currency": "ARS"}],
        "transactions": [],
        "investments": [{"id": "inv1", "current_value_cents": 25_000, "currency": "ARS"}],
        "loans": [{"id": "l1", "remaining_cents": 15_000}],
        "obligations": [],
        "shared_debts": [],
    }
    legacy_metrics = compute_bi_solvency_metrics(legacy_tr, usd_rates={"blue": 1000.0, "mep": 1000.0})
    assert legacy_metrics["liquidity_cents"] == 100_000
    assert legacy_metrics["portfolio_cents"] == 25_000
    assert legacy_metrics["active_debts_cents"] == 15_000


def test_merge_duplicate_contacts_cleans_treasury_and_updates_person(tmp_path: Path) -> None:
    backend, bridge = _make_bridge(tmp_path)
    state = backend.load_command_state()
    state["contacts"] = [
        {"id": "c_prim", "name": "Juan Perez", "notes": "A"},
        {"id": "c_sec", "name": "Juan P.", "notes": "B" * 600},
    ]
    tr = state["treasury"]
    tr["contacts"] = [
        {"id": "c_prim", "name": "Juan Perez"},
        {"id": "c_sec", "name": "Juan P."},
    ]
    tr["shared_debts"] = [
        {"id": "sd1", "contact_id": "c_sec", "person": "Juan P.", "concept": "Cena", "amount_cents": 5000, "status": "pending"}
    ]
    bridge._merge_duplicate_contacts(state, "c_prim", "c_sec")
    assert all(c.get("id") != "c_sec" for c in state["contacts"])
    assert all(c.get("id") != "c_sec" for c in tr["contacts"])
    assert tr["shared_debts"][0]["contact_id"] == "c_prim"
    assert tr["shared_debts"][0]["person"] == "Juan Perez"
    assert len(state["contacts"][0]["notes"]) <= 500


def test_treasury_stock_save_partial_edit_preserves_name_and_price_history(tmp_path: Path) -> None:
    backend, bridge = _make_bridge(tmp_path)
    state = backend.load_command_state()
    created = bridge._engine.treasury_stock_save(
        state,
        {
            "name": "Cafe Molido",
            "kind": "consumable",
            "category": "Alacena",
            "total_cost": 8500,
            "quantity": 1,
        },
    )
    item = created["item"] if "item" in created else created
    item_id = item["id"]
    hist_entry = {"date": "2026-01-01", "unit_price": 7900}
    item_in_state = next(i for i in state["treasury"]["stock_inventory"]["items"] if i["id"] == item_id)
    item_in_state["price_history"] = [hist_entry]

    updated = bridge._engine.treasury_stock_save(state, {"id": item_id, "quantity": 2})
    upd_item = updated["item"] if "item" in updated else updated
    assert upd_item["name"] == "Cafe Molido"
    assert hist_entry in upd_item.get("price_history", [])


def test_stock_attachment_uses_base_dir_not_data_dir() -> None:
    src = inspect.getsource(AegisBridge.pick_stock_attachment) + "\n" + inspect.getsource(AegisBridge.open_stock_attachment)
    assert "self._storage.paths.data_dir" not in src
    assert "base_dir" in src


def test_adopt_local_guest_progress_merges_entities_and_collections(tmp_path: Path) -> None:
    import uuid as _uuid

    backend = _make_backend(tmp_path)
    now_iso = "2026-06-01T12:00:00-03:00"
    guest_task_id = str(_uuid.uuid4())
    guest_entity_id = str(_uuid.uuid4())
    guest_cmd = backend.load_command_state()
    guest_cmd["tasks"] = [
        {
            "id": guest_task_id,
            "title": "Guest task",
            "category": "daily",
            "difficulty": "low",
            "attribute": "discipline",
            "completed_cycle": None,
            "habit_count": 0,
            "created_at": now_iso,
            "updated_at": now_iso,
            "revision": 1,
            "deleted_at": None,
            "origin_device_id": guest_cmd["origin_device_id"],
        }
    ]
    guest_cmd["contacts"] = [{"id": "ct_guest_1", "kind": "friend", "name": "Guest Contact"}]
    backend.save_command_state(guest_cmd)
    codex_list = backend.list_codexes()
    assert codex_list, "Se esperaba al menos un códice semilla"
    codex_slug = codex_list[0]["slug"]
    guest_codex = backend.load_codex(codex_slug)
    guest_codex["entities"] = [
        {
            "id": guest_entity_id,
            "code": "ENT-01",
            "type": "character",
            "name": "Heroe",
            "subtitle": "",
            "era": "",
            "faction_id": None,
            "portrait": "",
            "tabs": {"summary": "Resumen", "history": "", "classified": ""},
            "attributes": [],
            "stats": [],
            "relations": [],
            "created_at": now_iso,
            "updated_at": now_iso,
            "revision": 1,
            "deleted_at": None,
            "origin_device_id": guest_codex["origin_device_id"],
        }
    ]
    backend.save_codex(codex_slug, guest_codex)

    # Switch to a cloud profile workspace and adopt guest progress.
    backend.switch_account_workspace("user-123")
    res = backend.adopt_local_guest_progress_into_active_account()
    assert res.get("migrated") is True
    adopted_cmd = backend.load_command_state()
    adopted_codex = backend.load_codex(codex_slug)
    assert any(t.get("id") == guest_task_id for t in adopted_cmd.get("tasks", []))
    assert any(c.get("id") == "ct_guest_1" for c in adopted_cmd.get("contacts", []))
    assert any(e.get("id") == guest_entity_id for e in adopted_codex.get("entities", []))


# ---------------------------------------------------------------------------
# 3. Cloud sync & Mobile PWA
# ---------------------------------------------------------------------------

def test_cloud_config_bucket_is_aegis_cloud() -> None:
    cfg = json.loads((ROOT / "core/conexion_nube.json").read_text(encoding="utf-8"))
    assert cfg.get("storage_bucket") == "aegis-cloud"


def test_mobile_sync_queue_idempotency_and_portable_e2ee(tmp_path: Path) -> None:
    from datetime import datetime as _dt

    backend = _make_backend(tmp_path)
    today = _dt.now().astimezone()
    cmd = backend.load_command_state()
    tr = cmd["treasury"]
    tr["sub_accounts"] = [{"id": "a1", "name": "Efectivo", "icon": "wallet", "color": "#38BDF8", "initial_cents": 10000}]
    tr["obligations"] = [
        {
            "id": "ob_old",
            "name": "Luz",
            "category": "luz",
            "amount_cents": 4000,
            "prev_amount_cents": 4000,
            "due_day": today.day,
            "due_date": today.strftime("%Y-%m-%d"),
            "account_id": "a1",
            "status": "paid",
            "paid_ym": "2020-01",
            "notes": "",
            "history": [],
        }
    ]
    tr["stock_inventory"] = {
        "items": [
            {
                "id": "st1",
                "name": "Arroz",
                "kind": "consumable",
                "category": "Alimentos",
                "mode": "units",
                "total_cost": 1500,
                "remaining_qty": 0,
                "min_threshold": 1,
                "price_history": [],
            }
        ],
        "shopping_manual_items": [],
        "consumption_log": [],
    }
    cmd["media_tracker"] = {"items": [{"id": "m1", "title": "Dune", "status": "planned", "type": "book"}]}
    backend.save_command_state(cmd)

    mgr = AegisCloudManager(backend)
    snap = mgr.build_mobile_snapshot()
    ob_snap = next(o for o in snap["finance"]["obligations_7d"] if o["id"] == "ob_old")
    assert ob_snap["status"] == "pending"  # Paid in 2020-01, NOT current month!

    ops = [
        {
            "op_id": "op_shop_1",
            "type": "shopping.confirm_purchase",
            "payload": {
                "items": [{"stock_item_id": "st1", "name": "Arroz", "qty": 2, "actual_cents": 3000}],
                "total_cents": 3000,
                "account_id": "a1",
            },
            "updated_at": "2026-06-01T10:00:00",
        },
        {
            "op_id": "op_media_1",
            "type": "entertainment.media.update",
            "payload": {"id": "m1", "status": "completed"},
            "updated_at": "2026-06-01T10:05:00",
        },
    ]
    r1 = mgr.apply_mobile_sync_queue(ops)
    r2 = mgr.apply_mobile_sync_queue(ops)
    assert r1["applied"] == 2
    assert r2["applied"] == 0
    assert r2["skipped"] == 2

    final_cmd = backend.load_command_state()
    st_after = next(i for i in final_cmd["treasury"]["stock_inventory"]["items"] if i["id"] == "st1")
    assert st_after["remaining_qty"] == 2.0  # NOT double-incremented!
    m_after = next(m for m in final_cmd["media_tracker"]["items"] if m["id"] == "m1")
    assert m_after["status"] == "completed"

    sess = {"user": {"id": "uid-abc"}, "access_token": "tok-1"}
    k1 = mgr._portable_cloud_e2ee_key(sess)
    k2 = mgr._portable_cloud_e2ee_key({"user": {"id": "uid-abc"}, "access_token": "tok-different"})
    assert k1 == k2
    assert len(k1) == 32
    assert k1 in mgr._candidate_cloud_e2ee_secrets(sess, passphrase=None)


# ---------------------------------------------------------------------------
# 4. Strata server security, spellcheck JSON cache, and XSS sanitization
# ---------------------------------------------------------------------------

def test_strata_server_path_traversal_and_token_auth() -> None:
    # Backwards-compat: start_local_server() still returns an int.
    port_compat = start_local_server(lambda _a, _p: {"ok": True})
    assert isinstance(port_compat, int) and port_compat > 0

    server, port = start_local_server_with_handle(lambda _a, _p: {"ok": True}, auth_token="secret-tok-123")
    try:
        # Path traversal blocked (403 or 404).
        with pytest.raises(urllib.error.HTTPError) as exc_trav:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/..%2F..%2Fcore%2Fserver.py", timeout=3)
        assert exc_trav.value.code in (403, 404)

        # Missing token rejected on GET /api/projects.
        with pytest.raises(urllib.error.HTTPError) as exc_no_tok:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/api/projects", timeout=3)
        assert exc_no_tok.value.code == 403

        # Valid token succeeds.
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/projects",
            headers={"X-Strata-Token": "secret-tok-123"},
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            assert resp.status == 200
            data = json.loads(resp.read().decode("utf-8"))
            assert data.get("ok") is True
    finally:
        server.shutdown()
        server.server_close()


def test_strata_spellcheck_uses_json_cache_not_pickle() -> None:
    eng = StrataSpellEngine()
    assert eng._cache_file().name.endswith(".json.gz")
    src = (ROOT / "apps/strata/core/spellcheck.py").read_text(encoding="utf-8")
    assert "import pickle" not in src
    assert "pickle.load" not in src


def test_strata_sanitize_project_and_exporters_strip_xss() -> None:
    dirty = {
        "document": {
            "base_html": '<p>Hola</p><script>alert(1)</script><img src="data:image/svg+xml;base64,PHN2Zz4=">',
            "sheets": [
                {
                    "pages": ['<div>Ok</div><iframe src="https://evil.example"></iframe>'],
                    "layers": [
                        {
                            "name": '<img src=x onerror=alert(1)>',
                            "description": '<b>desc</b>',
                            "overlay_html": '<p>note</p><script>evil()</script>',
                            "annotations": [{"quote": '<script>q()</script>'}],
                        }
                    ],
                }
            ],
            "scenes": [{"source_layer": '<svg onload=alert(1)>'}],
        }
    }
    clean = sanitize_project(dirty)
    doc = clean["document"]
    assert "<script" not in doc["base_html"].lower()
    assert "image/svg+xml" not in doc["base_html"].lower()
    assert "<iframe" not in doc["sheets"][0]["pages"][0].lower()
    layer = doc["sheets"][0]["layers"][0]
    assert "<script" not in layer["overlay_html"].lower()
    assert "<img" not in layer["name"]
    assert "<script" not in layer["annotations"][0]["quote"]
    assert "<svg" not in doc["scenes"][0]["source_layer"]

    exported = clean_export_html('<p>Safe</p><iframe src="https://x"></iframe><a href="javascript:alert(1)">Link</a>')
    assert "<iframe" not in exported.lower()
    assert "javascript:" not in exported.lower()

    doc_html = build_export_html_doc("<p>Hola</p>", "Titulo", "Georgia'; background:url(x)//", 16, 1.5, {})
    assert "Georgia'; background" not in doc_html


# ---------------------------------------------------------------------------
# 5. Static frontend integrity checks
# ---------------------------------------------------------------------------

def test_ui_js_has_no_broken_imports_or_unmatched_dispatch_actions() -> None:
    js_files = sorted((ROOT / "ui/js").rglob("*.js"))
    bridge_text = (ROOT / "core/bridge.py").read_text(encoding="utf-8", errors="ignore")
    main_text = (ROOT / "main.py").read_text(encoding="utf-8", errors="ignore")

    registered = set(re.findall(r'["\']([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)["\']', bridge_text))
    registered.update(re.findall(r'["\']([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)["\']', main_text))

    broken_imports: list[tuple[str, str]] = []
    missing_actions: list[tuple[str, str]] = []
    for f in js_files:
        txt = f.read_text(encoding="utf-8", errors="ignore")
        for m in re.finditer(r"""(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]""", txt):
            spec = m.group(1).split("?")[0]
            if not (f.parent / spec).resolve().is_file():
                broken_imports.append((str(f.relative_to(ROOT)), spec))
        for m in re.finditer(r"""dispatchAction\(\s*['"]([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)['"]""", txt):
            act = m.group(1)
            if act not in registered:
                missing_actions.append((str(f.relative_to(ROOT)), act))

    assert broken_imports == [], f"Broken ES imports: {broken_imports}"
    assert missing_actions == [], f"Unmatched dispatchAction calls: {missing_actions}"
