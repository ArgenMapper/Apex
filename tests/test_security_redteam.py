"""Suite automatizada de seguridad Red-Team en sandbox aislado (tmp_path).

Reglas estrictas:
- Ejecuta 100% dentro de directorios temporales `tmp_path`.
- NUNCA toca `%APPDATA%\\Apex`, el registro de Windows ni realiza tráfico de red real.
- Cubre los 6 vectores de ataque exigidos:
  1. Fuga de texto plano (.apexvault, payload nube E2EE, vault_protected.bin — UTF-8 y base64).
  2. Bit-flip / Tampering (ciphertext, tag GCM y cabecera/magic sin corromper datos activos).
  3. Fuerza bruta de PIN (bloqueo progresivo tras 5/6 fallos) + recuperación con Clave de Recuperación.
  4. Path Traversal / Zip Slip (`../../pwned.txt`, `C:\\Windows\\Temp\\evil.txt`).
  5. Inyección XSS / HTML (`<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`).
  6. Bloqueo WebView offline (`LocalOnlyUrlInterceptor` bloquea orígenes externos y escapes de archivo).
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import zipfile
import zlib
from pathlib import Path

import pytest
from PySide6.QtCore import QUrl

from core.cloud_auth import AegisCloudManager, CloudAuthError
from core.paths import AppPaths
from core.security import (
    APEXVAULT_MAGIC,
    E2EE_KDF_ITERATIONS,
    LocalOnlyUrlInterceptor,
    SecurityViolationError,
    encrypt_aes_gcm_envelope,
    pack_apexvault_bytes,
    sanitize_html_text,
    unpack_apexvault_bytes,
)
from core.storage import LocalJsonBackend


def _make_sandbox_backend(tmp_path: Path) -> LocalJsonBackend:
    paths = AppPaths.create(override=tmp_path / "apex_sandbox")
    backend = LocalJsonBackend(paths, clean_seed=True)
    backend.initialize()
    state = backend.load_command_state()
    state["contacts"] = [
        {
            "id": "ct-secret-1",
            "name": "Camila Valenzuela Secreta",
            "kind": "friend",
            "category": "Familia",
            "phone": "+5491155559876",
            "alias_or_cbu": "camila.secreta.cbu.00998877",
            "bank": "BancoGaliciaUltraPrivado",
            "notes": "Clave bancaria ultra confidencial 994422",
        }
    ]
    state["treasury"]["opening_balance_cents"] = 87654321
    backend.save_command_state(state)
    return backend


# =============================================================================
# VECTOR 1: FUGA DE TEXTO PLANO (UTF-8 y BASE64)
# =============================================================================


def test_redteam_01_no_plaintext_leakage_in_vault_and_cloud(tmp_path: Path) -> None:
    backend = _make_sandbox_backend(tmp_path)
    secret_tokens = [
        "Camila Valenzuela Secreta",
        "camila.secreta.cbu.00998877",
        "+5491155559876",
        "BancoGaliciaUltraPrivado",
        "87654321",
        "Clave bancaria ultra confidencial 994422",
    ]

    # 1a. Exportar .apexvault cifrado
    vault_file = tmp_path / "export_test.apexvault"
    backend.export_apexvault(vault_file, "PassphraseSuperFuerte!2026")
    vault_raw = vault_file.read_bytes()
    assert vault_raw.startswith(APEXVAULT_MAGIC)

    # 1b. Construir payload E2EE de nube unificada (sin red real)
    cloud = AegisCloudManager(storage=backend)
    bundle = cloud.build_unified_cloud_bundle(user_id="sandbox-user-1")
    cloud_payload = cloud.build_encrypted_cloud_payload(bundle, "CloudE2EESecret!2026")
    cloud_raw = json.dumps(cloud_payload, ensure_ascii=True).encode("utf-8")

    # 1c. Sellar bóveda local protegida (vault_protected.bin)
    backend.enable_pin_protection("482910", auto_lock="15m")
    protected_raw = (backend.paths.base_dir / "vault_protected.bin").read_bytes()

    for label, blob in [
        (".apexvault", vault_raw),
        ("cloud_e2ee_v2", cloud_raw),
        ("vault_protected.bin", protected_raw),
    ]:
        for tok in secret_tokens:
            utf8_bytes = tok.encode("utf-8")
            b64_bytes = base64.b64encode(utf8_bytes)
            assert utf8_bytes not in blob, f"Fuga UTF-8 detectada en {label}: {tok}"
            assert b64_bytes not in blob, f"Fuga Base64 detectada en {label}: {tok}"

    # Verificar que PBKDF2 cumple >= 310.000 iteraciones
    assert cloud_payload["e2ee"] is True
    assert cloud_payload["envelope"]["iterations"] >= E2EE_KDF_ITERATIONS
    assert cloud_payload["envelope"]["alg"] == "AES-256-GCM"


# =============================================================================
# VECTOR 2: BIT-FLIP / TAMPERING (CIPHERTEXT, TAG GCM Y CABECERA)
# =============================================================================


def test_redteam_02_bitflip_tampering_rejected_without_data_corruption(tmp_path: Path) -> None:
    backend = _make_sandbox_backend(tmp_path)
    passphrase = "VaultIntegrityPassword#1"
    vault_file = tmp_path / "integrity.apexvault"
    backend.export_apexvault(vault_file, passphrase)
    original_bytes = vault_file.read_bytes()
    active_state_before = backend.paths.command_state_file.read_bytes()

    env_json = json.loads(original_bytes[len(APEXVAULT_MAGIC) :].decode("utf-8"))
    ct_bytes = bytearray(base64.b64decode(env_json["ciphertext_b64"]))

    # 2a. Alterar 1 byte en el cuerpo del ciphertext
    ct_body_tampered = bytearray(ct_bytes)
    ct_body_tampered[0] ^= 0x01
    env_body = dict(env_json, ciphertext_b64=base64.b64encode(bytes(ct_body_tampered)).decode("ascii"))
    bad_body_file = tmp_path / "tampered_body.apexvault"
    bad_body_file.write_bytes(APEXVAULT_MAGIC + json.dumps(env_body).encode("utf-8"))
    with pytest.raises(SecurityViolationError) as exc_body:
        backend.restore_apexvault(bad_body_file, passphrase)
    assert exc_body.value.code == "DECRYPT_FAILED"

    # 2b. Alterar 1 byte en el tag GCM (últimos 16 bytes de ciphertext)
    ct_tag_tampered = bytearray(ct_bytes)
    ct_tag_tampered[-1] ^= 0x80
    env_tag = dict(env_json, ciphertext_b64=base64.b64encode(bytes(ct_tag_tampered)).decode("ascii"))
    bad_tag_file = tmp_path / "tampered_tag.apexvault"
    bad_tag_file.write_bytes(APEXVAULT_MAGIC + json.dumps(env_tag).encode("utf-8"))
    with pytest.raises(SecurityViolationError) as exc_tag:
        backend.restore_apexvault(bad_tag_file, passphrase)
    assert exc_tag.value.code == "DECRYPT_FAILED"

    # 2c. Alterar cabecera / magic bytes
    bad_hdr = bytearray(original_bytes)
    bad_hdr[2] ^= 0xFF
    bad_hdr_file = tmp_path / "tampered_hdr.apexvault"
    bad_hdr_file.write_bytes(bytes(bad_hdr))
    with pytest.raises(SecurityViolationError) as exc_hdr:
        backend.restore_apexvault(bad_hdr_file, passphrase)
    assert exc_hdr.value.code == "DECRYPT_FAILED"

    # 2d. Alterar payload E2EE de nube
    cloud = AegisCloudManager(storage=backend)
    bundle = cloud.build_unified_cloud_bundle()
    cloud_payload = cloud.build_encrypted_cloud_payload(bundle, passphrase)
    cloud_ct = bytearray(base64.b64decode(cloud_payload["envelope"]["ciphertext_b64"]))
    cloud_ct[-3] ^= 0x40
    cloud_payload["envelope"]["ciphertext_b64"] = base64.b64encode(bytes(cloud_ct)).decode("ascii")
    with pytest.raises(CloudAuthError) as exc_cloud:
        cloud.decrypt_cloud_payload(cloud_payload, passphrase)
    assert exc_cloud.value.code == "CLOUD_DECRYPT_FAILED"

    # Verificar que los datos activos jamás se corrompieron tras ningún intento fallido
    assert backend.paths.command_state_file.read_bytes() == active_state_before


# =============================================================================
# VECTOR 3: FUERZA BRUTA DE PIN + RECUPERACIÓN CON RECOVERY KEY
# =============================================================================


def test_redteam_03_pin_bruteforce_lockout_and_recovery_key(tmp_path: Path) -> None:
    backend = _make_sandbox_backend(tmp_path)
    setup = backend.enable_pin_protection("739150", auto_lock="5m")
    recovery_key = setup["recovery_key"]
    assert recovery_key.startswith("APEX-")
    backend.lock_session()

    t0 = 1_700_000_000.0
    # Primeros 4 intentos erróneos: rechazados sin lockout aún
    for i in range(1, 5):
        r = backend.verify_pin("000000", now_ts=t0 + i)
        assert r["ok"] is False
        assert r["locked_out"] is False
        assert r["failed_attempts"] == i

    # 5to intento fallido: activa bloqueo progresivo de 5s
    r5 = backend.verify_pin("000000", now_ts=t0 + 10)
    assert r5["ok"] is False
    assert r5["locked_out"] is True
    assert r5["wait_seconds"] == 5

    # Incluso con el PIN correcto durante el cooldown, queda bloqueado
    r_during_lock = backend.verify_pin("739150", now_ts=t0 + 12)
    assert r_during_lock["ok"] is False
    assert r_during_lock["locked_out"] is True

    # 6to intento fallido tras vencer el cooldown inicial: escala a 15s
    r6 = backend.verify_pin("999999", now_ts=t0 + 20)
    assert r6["ok"] is False
    assert r6["locked_out"] is True
    assert r6["wait_seconds"] == 15

    # 7mo intento fallido: escala a 60s
    r7 = backend.verify_pin("111111", now_ts=t0 + 40)
    assert r7["ok"] is False
    assert r7["locked_out"] is True
    assert r7["wait_seconds"] == 60

    # Recuperar acceso con la Clave de Recuperación y establecer nuevo PIN
    rec = backend.recover_pin_with_recovery_key(recovery_key, "246810")
    assert rec["ok"] is True
    assert rec["status"]["unlocked"] is True
    assert rec["status"]["locked_out"] is False

    # Verificar que la bóveda protegida sigue legible intacta con la misma Master Key
    sealed = backend.read_protected_local_vault()
    assert sealed["contacts"][0]["alias_or_cbu"] == "camila.secreta.cbu.00998877"

    # Verificar el nuevo PIN tras bloquear nuevamente
    backend.lock_session()
    ok_new = backend.verify_pin("246810", now_ts=t0 + 100)
    assert ok_new["ok"] is True

    # Verificar bitácora de auditoría local
    audit_events = [e["event"] for e in backend.get_security_audit_log()]
    assert "pin.lockout" in audit_events
    assert "pin.recovered" in audit_events
    assert "pin.unlock" in audit_events


# =============================================================================
# VECTOR 4: PATH TRAVERSAL / ZIP SLIP EN .APEXVAULT
# =============================================================================


def _craft_malicious_apexvault(member_name: str, payload_bytes: bytes, passphrase: str) -> bytes:
    """Construye un .apexvault válido criptográficamente pero con una entrada Zip Slip maliciosa."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(member_name, payload_bytes)
        manifest = {
            "schema": "apex.vault.v1",
            "files": {
                member_name: {
                    "size": len(payload_bytes),
                    "sha256": hashlib.sha256(payload_bytes).hexdigest(),
                }
            },
        }
        zf.writestr("manifest.json", json.dumps(manifest).encode("utf-8"))
    compressed = zlib.compress(buf.getvalue(), level=6)
    envelope = encrypt_aes_gcm_envelope(compressed, passphrase, aad=b"apex.vault.v1")
    return APEXVAULT_MAGIC + json.dumps(envelope).encode("utf-8")


@pytest.mark.parametrize(
    "evil_member",
    [
        "../../pwned.txt",
        r"..\..\outside_escape.txt",
        r"C:\Windows\Temp\evil.txt",
        "/etc/passwd",
        "codexes/../../../escape.json",
    ],
)
def test_redteam_04_zip_slip_and_path_traversal_blocked(tmp_path: Path, evil_member: str) -> None:
    backend = _make_sandbox_backend(tmp_path)
    passphrase = "ZipSlipTestPassword!"
    evil_bytes = _craft_malicious_apexvault(evil_member, b"PWNED", passphrase)
    evil_vault_path = tmp_path / "evil.apexvault"
    evil_vault_path.write_bytes(evil_bytes)

    with pytest.raises(SecurityViolationError) as exc:
        backend.restore_apexvault(evil_vault_path, passphrase)
    assert exc.value.code == "ZIP_SLIP_BLOCKED"

    # Garantizar que no se creó ningún archivo fuera del sandbox
    assert not (tmp_path / "pwned.txt").exists()
    assert not (tmp_path.parent / "pwned.txt").exists()
    assert not (tmp_path / "outside_escape.txt").exists()


# =============================================================================
# VECTOR 5: INYECCIÓN XSS / HTML
# =============================================================================


def test_redteam_05_xss_payloads_neutralized_and_zero_innerhtml() -> None:
    payloads = [
        "<script>alert(1)</script>Juan Perez",
        '<img src=x onerror=alert(1)>Alias Malicioso',
        '<a href="javascript:alert(document.cookie)">Click</a>',
        '<svg/onload=alert("xss")>Nota',
    ]
    for raw in payloads:
        safe = sanitize_html_text(raw)
        low = safe.lower()
        assert "<script" not in low
        assert "onerror=" not in low
        assert "onload=" not in low
        assert "javascript:" not in low
        assert "<img" not in low
        assert "<svg" not in low

    # Verificación estática: cero uso de innerHTML en módulos de contactos/seguridad
    repo_root = Path(__file__).resolve().parent.parent
    for rel in (
        "ui/js/modules/security-ui.js",
        "ui/js/modules/contacts.js",
        "ui/js/modules/finances/vnext-overview.js",
    ):
        src = (repo_root / rel).read_text(encoding="utf-8")
        assert ".innerHTML" not in src, f"Uso inseguro de .innerHTML encontrado en {rel}"


# =============================================================================
# VECTOR 6: BLOQUEO WEBVIEW OFFLINE (LocalOnlyUrlInterceptor)
# =============================================================================


class _FakeUrlRequestInfo:
    def __init__(self, url_str: str) -> None:
        self._url = QUrl(url_str)
        self.blocked = False

    def requestUrl(self) -> QUrl:
        return self._url

    def block(self, should_block: bool) -> None:
        self.blocked = bool(should_block)


def test_redteam_06_offline_webview_blocks_external_and_escaped_file_urls(tmp_path: Path) -> None:
    ui_dir = tmp_path / "ui_sandbox"
    ui_dir.mkdir(parents=True, exist_ok=True)
    allowed_file = ui_dir / "index.html"
    allowed_file.write_text("<html></html>", encoding="utf-8")

    outside_file = tmp_path / "secret_outside.txt"
    outside_file.write_text("TOP SECRET", encoding="utf-8")

    interceptor = LocalOnlyUrlInterceptor(ui_dir=ui_dir)

    blocked_urls = [
        "https://evil.example.com/steal?cbu=123",
        "http://tracker.local/pixel.gif",
        "ws://attacker.tld/socket",
        "wss://attacker.tld/socket",
        "ftp://malicious.host/drop.exe",
        QUrl.fromLocalFile(str(outside_file)).toString(),
    ]
    for url in blocked_urls:
        info = _FakeUrlRequestInfo(url)
        interceptor.interceptRequest(info)  # type: ignore[arg-type]
        assert info.blocked is True, f"El interceptor debió bloquear: {url}"

    # Recurso legítimo dentro de ui_dir debe permitirse
    ok_info = _FakeUrlRequestInfo(QUrl.fromLocalFile(str(allowed_file)).toString())
    interceptor.interceptRequest(ok_info)  # type: ignore[arg-type]
    assert ok_info.blocked is False


# =============================================================================
# EXTRAS SANDBOX: ESPEJO EXTERNO ROTATIVO (7 DÍAS) + RESTORE .APEXVAULT
# =============================================================================


def test_redteam_extra_external_mirror_rotation_and_vault_roundtrip(tmp_path: Path) -> None:
    backend = _make_sandbox_backend(tmp_path)
    mirror_dir = tmp_path / "Documentos_Apex_Respaldos"
    backend.set_mirror_folder(str(mirror_dir), passphrase="MirrorSecretKey!2026")

    # Simular 9 días consecutivos -> conserva exactamente los últimos 7 .apexvault
    for day in range(1, 10):
        res = backend.sync_external_mirror(date_key=f"2026-11-0{day}", max_files=7)
        assert res["ok"] is True

    files = sorted(p.name for p in mirror_dir.glob("apex_backup_*.apexvault"))
    assert len(files) == 7
    assert files[0] == "apex_backup_2026-11-03.apexvault"
    assert files[-1] == "apex_backup_2026-11-09.apexvault"

    # Mutar estado activo y restaurar desde el último .apexvault del espejo
    st = backend.load_command_state()
    st["contacts"] = []
    backend.save_command_state(st)
    assert backend.load_command_state()["contacts"] == []

    restored = backend.restore_apexvault(mirror_dir / files[-1], "MirrorSecretKey!2026")
    assert restored["command_state"]["contacts"][0]["name"] == "Camila Valenzuela Secreta"
    assert restored["pre_restore_folder"].startswith("pre_restore_")


# =============================================================================
# VECTOR 7: ATAQUE XXE Y BILLION LAUGHS EN IMPORTADOR MAL (.XML / .XML.GZ)
# =============================================================================


def test_redteam_07_xxe_and_billion_laughs_blocked_in_mal_importer(tmp_path: Path) -> None:
    import gzip
    from core.importers.media_importers import parse_mal_xml_bytes

    # Archivo señuelo local en tmp_path que el ataque XXE intenta exfiltrar
    secret_file = tmp_path / "secret_target.txt"
    secret_file.write_text("TOP_SECRET_XXE_SHOULD_NEVER_BE_READ", encoding="utf-8")
    file_uri = secret_file.as_uri()

    xxe_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE myanimelist [
  <!ENTITY xxe SYSTEM "{file_uri}">
]>
<myanimelist>
  <anime>
    <series_title>&xxe;</series_title>
    <my_status>Completed</my_status>
    <my_watched_episodes>12</my_watched_episodes>
    <series_episodes>12</series_episodes>
    <my_score>9</my_score>
  </anime>
</myanimelist>
""".encode("utf-8")

    with pytest.raises(SecurityViolationError) as exc_xxe:
        parse_mal_xml_bytes(xxe_xml)
    assert exc_xxe.value.code == "XXE_BLOCKED"

    # También debe rechazarse comprimido en .xml.gz
    xxe_gz = gzip.compress(xxe_xml)
    with pytest.raises(SecurityViolationError) as exc_gz:
        parse_mal_xml_bytes(xxe_gz)
    assert exc_gz.value.code == "XXE_BLOCKED"

    # Bomba Billion Laughs (expansión exponencial de entidades XML)
    billion_laughs_xml = b"""<?xml version="1.0"?>
<!DOCTYPE lolz [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
  <!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
  <!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;">
  <!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;">
]>
<myanimelist><anime><series_title>&lol5;</series_title></anime></myanimelist>
"""
    with pytest.raises(SecurityViolationError) as exc_bl:
        parse_mal_xml_bytes(billion_laughs_xml)
    assert exc_bl.value.code == "XXE_BLOCKED"


# =============================================================================
# VECTOR 8: ATAQUE XSS Y CSV FORMULA INJECTION EN IMPORTADORES Y RE-EXPORTACIÓN
# =============================================================================


def test_redteam_08_xss_and_csv_formula_injection_neutralized(tmp_path: Path) -> None:
    from core.importers.media_importers import (
        apply_media_import,
        build_import_preview,
        parse_bgg_csv_bytes,
        parse_goodreads_csv_bytes,
        parse_letterboxd_csv_bytes,
        sanitize_csv_export_cell,
    )

    evil_letterboxd = (
        "Date,Name,Year,Letterboxd URI,Rating\n"
        "2026-11-01,\"<script>alert(1)</script>Inception\",2010,https://boxd.it/1,4.5\n"
        "2026-11-02,\"=CMD|'/C calc'!A0\",2024,https://boxd.it/2,4.0\n"
        "2026-11-03,\"<img src=x onerror=alert(1)>Interstellar\",2014,https://boxd.it/3,5.0\n"
    ).encode("utf-8")
    lb_items = parse_letterboxd_csv_bytes(evil_letterboxd, filename_hint="watched.csv")
    assert len(lb_items) == 3
    for it in lb_items:
        t = it["title"]
        assert "<script" not in t.lower()
        assert "onerror=" not in t.lower()
        assert not t.startswith(("=", "+", "-", "@"))
    assert lb_items[0]["title"] == "Inception"
    assert lb_items[2]["title"] == "Interstellar"

    evil_bgg = (
        "objectname,numplays,rating,own,wishlist,minplayers,maxplayers,playingtime\n"
        "\"=HYPERLINK(\"\"http://evil\"\",\"\"Catan\"\")\",5,8.5,1,0,3,4,75\n"
        "\"<b>Wingspan</b>\",3,9.0,1,0,1,5,60\n"
    ).encode("utf-8")
    bgg_items = parse_bgg_csv_bytes(evil_bgg)
    assert len(bgg_items) == 2
    assert all(it["target_collection"] == "board_games" for it in bgg_items)
    assert all(not it["name"].startswith(("=", "+", "-", "@")) for it in bgg_items)
    assert bgg_items[1]["name"] == "Wingspan"

    evil_gr = (
        "Title,Author,Exclusive Shelf,My Rating,Number of Pages\n"
        "\"+2+3<script>x</script>Dune\",Frank Herbert,read,5,412\n"
    ).encode("utf-8")
    gr_items = parse_goodreads_csv_bytes(evil_gr)
    assert len(gr_items) == 1
    assert "<script" not in gr_items[0]["title"].lower()
    assert not gr_items[0]["title"].startswith("+")

    # Neutralización de fórmulas al re-exportar celdas CSV
    for dangerous in ("=CMD|'/C calc'!A0", "+1+1", "-2+3", "@SUM(A1:A2)"):
        safe_cell = sanitize_csv_export_cell(dangerous)
        assert safe_cell.startswith("'"), f"Fórmula CSV no neutralizada: {dangerous}"

    # Preview + duplicados + apply (skip vs update_progress) en sandbox
    backend = _make_sandbox_backend(tmp_path)
    state = backend.load_command_state()
    prev1 = build_import_preview(state, lb_items + bgg_items, source="mixed")
    assert prev1["new_count"] == 5 and prev1["duplicate_count"] == 0
    res1 = apply_media_import(state, prev1["items"], duplicate_mode="skip")
    assert res1["added_media"] == 3 and res1["added_boardgames"] == 2

    # Segunda pasada detecta 5 duplicados y los salta limpiamente
    prev2 = build_import_preview(state, lb_items + bgg_items, source="mixed")
    assert prev2["new_count"] == 0 and prev2["duplicate_count"] == 5
    res2 = apply_media_import(state, prev2["items"], duplicate_mode="skip")
    assert res2["added_total"] == 0 and res2["skipped_count"] == 5


def test_redteam_extra_clothing_wealth_and_audit_merge(tmp_path: Path) -> None:
    from core.bridge import AegisBridge, compute_stock_metrics

    backend = _make_sandbox_backend(tmp_path)
    bridge = AegisBridge(backend)

    # 1. Ropa y Calzado suma a stock_valuated_total / clothing_total sin tocar liquidez
    res_save = json.loads(
        bridge.dispatch(
            "treasury.stock.save",
            json.dumps({
                "name": "Campera de Cuero Negra",
                "kind": "clothing",
                "category": "Abrigo / Campera",
                "size": "L",
                "season": "winter",
                "condition": "new",
                "total_cost": 180000,
                "estimated_value": 180000,
                "valuation_mode": "manual",
            }),
        )
    )
    assert res_save["ok"] is True
    sm = compute_stock_metrics(backend.load_command_state()["treasury"])
    assert sm["clothing_count"] == 1
    assert sm["clothing_total"] == 180000.0
    assert sm["stock_valuated_total"] >= 180000.0

    # 2. Auditoría detecta contacto duplicado por alias y fusiona en 1 clic
    st = backend.load_command_state()
    st["contacts"].append({
        "id": "ct-dup-2",
        "name": "Cami Valenzuela",
        "kind": "friend",
        "category": "Familia",
        "alias_or_cbu": "camila.secreta.cbu.00998877",
        "bank": "BancoGaliciaUltraPrivado",
    })
    backend.save_command_state(st)
    # Crear archivo huérfano en attachments/ dentro del sandbox
    att_dir = backend.paths.base_dir / "attachments"
    att_dir.mkdir(parents=True, exist_ok=True)
    orphan = att_dir / "recibo_huerfano_viejo.pdf"
    orphan.write_bytes(b"%PDF-1.4 dummy")

    scan_res = json.loads(bridge.dispatch("data.audit.scan", "{}"))
    assert scan_res["ok"] is True
    audit = scan_res["data"]["audit"]
    assert len(audit["duplicate_contacts"]) == 1
    assert len(audit["orphan_attachments"]) == 1

    merge_res = json.loads(
        bridge.dispatch(
            "data.audit.merge_contacts",
            json.dumps({"primary_id": "ct-secret-1", "secondary_id": "ct-dup-2"}),
        )
    )
    assert merge_res["ok"] is True
    assert len(merge_res["data"]["audit"]["duplicate_contacts"]) == 0

    clean_res = json.loads(bridge.dispatch("data.audit.cleanup_orphans", "{}"))
    assert clean_res["ok"] is True
    assert clean_res["data"]["cleaned"]["removed_count"] == 1
    assert not orphan.exists()


# =============================================================================
# VECTOR 9: SEGURIDAD CONSTRUCTOR DE CV (XSS EN VISTA/PDF + CIFRADO E2EE/VAULT)
# =============================================================================


def test_redteam_09_cv_xss_escaped_and_encrypted_in_vault_and_cloud(tmp_path: Path) -> None:
    from core.cv_export import build_cv_print_html, resolve_cv_version_data

    backend = _make_sandbox_backend(tmp_path)
    st = backend.load_command_state()
    st["cv_studio"] = {
        "active_version_id": "cv-sec",
        "master_profile": {
            "full_name": "<script>alert('xss')</script>Sofía Privada CV",
            "headline": '<img src=x onerror=alert(1)>Arquitecta Cloud',
            "email": "sofia.privada.cv@secreto.example",
            "phone": "+5491199887766",
            "location": "Córdoba Secreta 442",
            "links": [{"id": "l1", "label": "Portfolio", "url": "javascript:alert(1)"}],
            "photo_b64": "javascript:alert(1)",
            "summary": "<script>document.cookie</script>Especialista en seguridad con 8 años de experiencia.",
            "education": [],
            "experience": [
                {
                    "id": "exp-1",
                    "company": "EmpresaUltraConfidencialSA",
                    "role": "<svg onload=alert(1)>Tech Lead",
                    "start_date": "2022-01",
                    "end_date": "Actualidad",
                    "location": "Remoto",
                    "bullets": "<img src=x onerror=alert(9)>Reduje incidentes un 65%.",
                }
            ],
            "projects": [],
            "certifications": [],
            "skills": [],
            "languages": [],
        },
        "versions": [
            {
                "id": "cv-sec",
                "name": "CV Seguridad",
                "template": "ats_harvard",
                "accent_color": "#1E3A5F",
                "show_photo": True,
                "show_location": True,
                "section_order": ["summary", "experience"],
                "selected_ids": {
                    "education": [],
                    "experience": ["exp-1"],
                    "projects": [],
                    "certifications": [],
                    "skills": [],
                    "languages": [],
                },
                "custom_headline": "",
                "custom_summary": "",
                "updated_at": "2026-11-23T12:00:00Z",
            }
        ],
    }
    backend.save_command_state(st)

    # 9a. Verificar escape XSS 100% en HTML generado para vista previa / printToPdf
    resolved = resolve_cv_version_data(st["cv_studio"], version_id="cv-sec")
    html_out = build_cv_print_html(resolved)
    low_html = html_out.lower()
    assert "<script" not in low_html
    assert "onerror=" not in low_html
    assert "onload=" not in low_html
    assert "javascript:" not in low_html
    assert "<img" not in low_html  # photo_b64 inválido rechazado y <img> malicioso escapado
    assert "Sofía Privada CV" in html_out
    assert "EmpresaUltraConfidencialSA" in html_out

    # 9b. Verificar cero fugas de texto plano del CV en .apexvault y en snapshot nube E2EE
    vault_file = tmp_path / "cv_encrypted.apexvault"
    backend.export_apexvault(vault_file, "CvVaultPassphrase!2026")
    vault_bytes = vault_file.read_bytes()

    cloud = AegisCloudManager(storage=backend)
    bundle = cloud.build_unified_cloud_bundle(user_id="cv-sandbox-user")
    cloud_payload = cloud.build_encrypted_cloud_payload(bundle, "CvCloudPassphrase!2026")
    cloud_bytes = json.dumps(cloud_payload, ensure_ascii=True).encode("utf-8")

    cv_secrets = [
        "sofia.privada.cv@secreto.example",
        "+5491199887766",
        "EmpresaUltraConfidencialSA",
        "Córdoba Secreta 442",
    ]
    for label, blob in [(".apexvault", vault_bytes), ("cloud_e2ee_v2", cloud_bytes)]:
        for tok in cv_secrets:
            assert tok.encode("utf-8") not in blob, f"Fuga UTF-8 de CV en {label}: {tok}"
            assert base64.b64encode(tok.encode("utf-8")) not in blob, f"Fuga Base64 de CV en {label}: {tok}"

    # 9c. Verificar estáticamente que cv-builder.js no usa .innerHTML
    repo_root = Path(__file__).resolve().parent.parent
    cv_js = (repo_root / "ui" / "js" / "modules" / "growth" / "cv-builder.js").read_text(encoding="utf-8")
    assert ".innerHTML" not in cv_js
