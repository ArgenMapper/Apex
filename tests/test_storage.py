"""Tests de persistencia atómica, backups rotativos, recuperación de corrupción e import/export."""

from __future__ import annotations

import copy
import json
from datetime import datetime, timedelta
from pathlib import Path
import pytest

from core.features import reset_features
from core.paths import AppPaths
from core.schemas import new_uuid, validate_codex
from core.storage import (
    EncryptedVaultUnavailableError,
    LocalJsonBackend,
    atomic_write_json,
)


@pytest.fixture()
def storage_env(tmp_path: Path) -> LocalJsonBackend:
    reset_features()
    paths = AppPaths.create(tmp_path / "AEGIS")
    backend = LocalJsonBackend(paths=paths)
    backend.initialize()
    return backend


def test_atomic_write_preserves_original_on_mid_save_failure(tmp_path: Path) -> None:
    target = tmp_path / "state.json"
    original = {"status": "intact", "value": 42}
    atomic_write_json(target, original)

    def simulate_crash(_tmp_file: Path) -> None:
        raise OSError("Simulated power loss right after fsync before os.replace")

    with pytest.raises(OSError, match="Simulated power loss"):
        atomic_write_json(
            target,
            {"status": "corrupted_partial", "value": 999},
            before_replace_hook=simulate_crash,
        )

    # El archivo original permanece 100% íntegro y no quedan archivos .tmp huérfanos
    loaded = json.loads(target.read_text(encoding="utf-8"))
    assert loaded == original
    assert list(tmp_path.glob("*.tmp")) == []


def test_corrupt_command_state_isolated_and_restored_from_backup(storage_env: LocalJsonBackend) -> None:
    state = storage_env.load_command_state()
    state["operator"]["name"] = "OPERADOR BACKUP VERIFICADO"
    storage_env.save_command_state(state)
    storage_env.create_backup(reason="verified_checkpoint")

    # Corromper deliberadamente command_state.json en disco
    storage_env.paths.command_state_file.write_text("{corrupt_json::: [1, 2", encoding="utf-8")

    restored = storage_env.load_command_state()
    assert restored["operator"]["name"] == "OPERADOR BACKUP VERIFICADO"

    corrupt_files = list(storage_env.paths.base_dir.glob("command_state.json.corrupt-*"))
    assert len(corrupt_files) == 1

    notices = storage_env.pop_recovery_notices()
    assert any("restauró automáticamente" in msg for msg in notices)


def test_corrupt_codex_isolated_and_restored_from_backup(storage_env: LocalJsonBackend) -> None:
    codex = storage_env.load_codex("aegis_prime")
    codex["title"] = "CÓDICE RESPALDADO INTACTO"
    storage_env.save_codex("aegis_prime", codex)
    storage_env.create_backup(reason="codex_checkpoint")

    codex_file = storage_env.paths.codexes_dir / "aegis_prime.codex.json"
    codex_file.write_bytes(b"\x00\xffNOT_VALID_JSON{{{")

    restored = storage_env.load_codex("aegis_prime")
    assert restored["title"] == "CÓDICE RESPALDADO INTACTO"
    corrupt_codex = list(storage_env.paths.codexes_dir.glob("aegis_prime.codex.json.corrupt-*"))
    assert len(corrupt_codex) == 1


def test_backup_rotation_keeps_max_5_auto_and_preserves_named(storage_env: LocalJsonBackend) -> None:
    # Crear 2 copias nombradas protegidas primero
    named_1 = storage_env.create_backup(reason="named", name="Antes de refactorizar")
    named_2 = storage_env.create_backup(reason="named", name="Hito Mensual")
    assert named_1.startswith("aegis_named_")
    assert named_2.startswith("aegis_named_")

    # Crear 12 snapshots automáticos y verificar que solo quedan los 5 más recientes
    for i in range(12):
        storage_env.create_backup(reason=f"step_{i}")

    rolling = list(storage_env.paths.backups_dir.glob("aegis_rolling_*.json"))
    assert len(rolling) == 5

    # Simular archivos diarios heredados y verificar que el total automático nunca supera 5
    today = datetime.now().astimezone().date()
    for offset in range(1, 5):
        old_day = (today - timedelta(days=offset)).strftime("%Y-%m-%d")
        (storage_env.paths.backups_dir / f"aegis_daily_{old_day}.json").write_text("{}", encoding="utf-8")

    storage_env.create_backup(reason="prune_check")
    auto_all = [
        *storage_env.paths.backups_dir.glob("aegis_rolling_*.json"),
        *storage_env.paths.backups_dir.glob("aegis_daily_*.json"),
    ]
    assert len(auto_all) == 5
    # Copias nombradas permanecen intactas
    assert (storage_env.paths.backups_dir / named_1).exists()
    assert (storage_env.paths.backups_dir / named_2).exists()


def test_codex_import_replace_and_merge_resolves_conflicts_and_ignores_unknown_fields(
    storage_env: LocalJsonBackend,
) -> None:
    base_codex = storage_env.load_codex("aegis_prime")
    orig_count = len(base_codex["entities"])
    colliding_entity = copy.deepcopy(base_codex["entities"][0])
    second_entity = copy.deepcopy(base_codex["entities"][1])
    second_id_orig = second_entity["id"]
    colliding_entity["relations"] = [{"target_id": second_id_orig, "type": "Aliado", "note": "Interna"}]

    incoming = {
        "schema_version": 2,
        "encryption": {"enabled": False, "kdf": None, "version": 0},
        "id": new_uuid(),
        "slug": "external_pack",
        "title": "Paquete Externo",
        "description": "Importado con campo desconocido",
        "unknown_root_field": "MUST_BE_IGNORED",
        "eras": ["ERA-99 // Externa"],
        "entities": [
            {**colliding_entity, "extra_unknown": 12345},
            second_entity,
        ],
        "created_at": base_codex["created_at"],
        "updated_at": base_codex["updated_at"],
        "revision": 1,
        "deleted_at": None,
        "origin_device_id": base_codex["origin_device_id"],
    }

    merged = storage_env.import_codex_bytes(
        json.dumps(incoming).encode("utf-8"),
        mode="merge",
        target_slug="aegis_prime",
    )
    validate_codex(merged)
    assert "unknown_root_field" not in merged
    assert len(merged["entities"]) == orig_count + 2
    assert len({e["id"] for e in merged["entities"]}) == len(merged["entities"])
    assert "ERA-99 // Externa" in merged["eras"]

    # Modo replace crea/reemplaza códice limpio
    replaced = storage_env.import_codex_bytes(
        json.dumps(incoming).encode("utf-8"),
        mode="replace",
        target_slug="nuevo_codice",
    )
    assert replaced["slug"] == "nuevo_codice"
    assert len(replaced["entities"]) == 2


def test_encrypted_file_is_not_touched_when_feature_disabled(storage_env: LocalJsonBackend) -> None:
    state = storage_env.load_command_state()
    state["encryption"] = {"enabled": True, "kdf": "argon2id", "version": 1}
    raw_encrypted = json.dumps(state)
    storage_env.paths.command_state_file.write_text(raw_encrypted, encoding="utf-8")

    with pytest.raises(EncryptedVaultUnavailableError):
        storage_env.load_command_state()

    # Verificar que el archivo no fue movido a .corrupt ni sobrescrito
    assert storage_env.paths.command_state_file.exists()
    assert storage_env.paths.command_state_file.read_text(encoding="utf-8") == raw_encrypted
    assert list(storage_env.paths.base_dir.glob("*.corrupt-*")) == []


def test_delete_backup_prune_and_startup_cap(storage_env: LocalJsonBackend) -> None:
    for _ in range(8):
        storage_env.create_backup(reason="startup")
    rolling_after_startup = list(storage_env.paths.backups_dir.glob("aegis_rolling_*.json"))
    assert len(rolling_after_startup) == 5

    # Añadir copia con nombre protegida + podar automáticas a 3 (la nombrada sobrevive)
    named = storage_env.create_backup(reason="named", name="Punto seguro")
    removed = storage_env.prune_backups(keep_latest=3)
    assert removed == 2
    remaining = sorted(p.name for p in storage_env.paths.backups_dir.glob("aegis_rolling_*.json"))
    assert len(remaining) == 3
    assert (storage_env.paths.backups_dir / named).exists()

    listed = storage_env.list_backups()
    named_entry = next(b for b in listed if b["filename"] == named)
    assert named_entry["kind"] == "named"
    assert named_entry["protected"] is True
    assert named_entry["label"] == "Punto seguro"

    # Eliminar manualmente tanto una automática como la nombrada
    storage_env.delete_backup(remaining[0])
    assert not (storage_env.paths.backups_dir / remaining[0]).exists()
    storage_env.delete_backup(named)
    assert not (storage_env.paths.backups_dir / named).exists()


def test_delete_backups_batch_validates_traversal_and_deletes_selected(storage_env: LocalJsonBackend) -> None:
    from core.security import SecurityViolationError

    for _ in range(4):
        storage_env.create_backup(reason="batch")

    rolling = sorted(p.name for p in storage_env.paths.backups_dir.glob("aegis_rolling_*.json"))
    assert len(rolling) >= 3

    # Si un elemento de la lista intenta path traversal, se rechaza todo el lote sin borrar nada
    with pytest.raises(SecurityViolationError):
        storage_env.delete_backups_batch([rolling[0], "../command_state.json"])
    assert (storage_env.paths.backups_dir / rolling[0]).exists()

    with pytest.raises(SecurityViolationError):
        storage_env.delete_backups_batch(["..\\config.json"])

    # Borrado en lote válido + deduplicado + tolerancia a inexistentes válidos
    to_delete = [rolling[0], rolling[1], rolling[0], "aegis_rolling_99999999_000000_999_missing.json"]
    removed = storage_env.delete_backups_batch(to_delete)
    assert removed == 2
    assert not (storage_env.paths.backups_dir / rolling[0]).exists()
    assert not (storage_env.paths.backups_dir / rolling[1]).exists()
    assert (storage_env.paths.backups_dir / rolling[2]).exists()
