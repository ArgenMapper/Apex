"""Compilador de APK nativo para AEGIS Móvil (envuelve mobile_pwa/ en WebView solo lectura)."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ANDROID_APP_DIR = ROOT / "android_app"
MOBILE_PWA_DIR = ROOT / "mobile_pwa"
DIST_DIR = ROOT / "dist"
OUTPUT_APK = DIST_DIR / "AEGIS_Mobile.apk"


def find_java_tool(name: str) -> Path:
    candidates: list[Path] = []
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidates.append(Path(java_home) / "bin" / f"{name}.exe")
    for p in sorted(Path(r"C:\Program Files\Java").glob("jdk-*"), reverse=True):
        candidates.append(p / "bin" / f"{name}.exe")
    which = shutil.which(name)
    if which:
        candidates.append(Path(which))
    for c in candidates:
        if c.is_file():
            return c
    raise FileNotFoundError(f"No se encontró herramienta JDK '{name}'.")


def find_android_sdk() -> tuple[Path, Path, Path]:
    sdk_candidates = [
        os.environ.get("ANDROID_HOME"),
        os.environ.get("ANDROID_SDK_ROOT"),
        str(Path(os.environ.get("LOCALAPPDATA", "")) / "Android" / "Sdk"),
    ]
    for raw in sdk_candidates:
        if not raw:
            continue
        sdk = Path(raw)
        if not sdk.is_dir():
            continue
        platforms = sorted((sdk / "platforms").glob("android-*"), reverse=True)
        build_tools = sorted((sdk / "build-tools").glob("*"), reverse=True)
        for plat in platforms:
            ajar = plat / "android.jar"
            if not ajar.is_file():
                continue
            for bt in build_tools:
                if (bt / "aapt2.exe").is_file() and (bt / "d8.bat").is_file() and (bt / "apksigner.bat").is_file():
                    return sdk, ajar, bt
    raise FileNotFoundError("No se encontró Android SDK completo (platforms/android-* y build-tools).")


def run_step(cmd: list[str], cwd: Path | None = None, env: dict[str, str] | None = None) -> None:
    res = subprocess.run(cmd, cwd=str(cwd) if cwd else None, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        detail = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(f"Falló comando {' '.join(cmd[:3])} (code={res.returncode}):\n{detail}")


def ensure_debug_keystore(keytool: Path, env: dict[str, str]) -> tuple[Path, str, str, str]:
    custom_ks = os.environ.get("APEX_ANDROID_KEYSTORE", "").strip()
    store_pass = os.environ.get("APEX_ANDROID_KEYSTORE_PASS", "").strip() or "aegis_mobile_keystore_2026"
    key_pass = os.environ.get("APEX_ANDROID_KEY_PASS", "").strip() or store_pass
    alias = os.environ.get("APEX_ANDROID_KEY_ALIAS", "").strip() or "aegismobile"
    if custom_ks and Path(custom_ks).is_file():
        return Path(custom_ks), alias, store_pass, key_pass
    ks_dir = Path(os.environ.get("LOCALAPPDATA", str(tempfile.gettempdir()))) / "AEGIS_Android"
    ks_dir.mkdir(parents=True, exist_ok=True)
    ks_path = ks_dir / "aegis_mobile_release.keystore"
    if not ks_path.is_file():
        run_step(
            [
                str(keytool),
                "-genkeypair",
                "-v",
                "-keystore",
                str(ks_path),
                "-alias",
                alias,
                "-keyalg",
                "RSA",
                "-keysize",
                "2048",
                "-validity",
                "10000",
                "-storepass",
                store_pass,
                "-keypass",
                key_pass,
                "-dname",
                "CN=AEGIS Mobile, OU=Studio, O=AEGIS, L=AR, S=AR, C=AR",
            ],
            env=env,
        )
    return ks_path, alias, store_pass, key_pass


def build_apk() -> Path:
    javac = find_java_tool("javac")
    keytool = find_java_tool("keytool")
    sdk, android_jar, build_tools = find_android_sdk()

    aapt2 = build_tools / "aapt2.exe"
    d8 = build_tools / "d8.bat"
    zipalign = build_tools / "zipalign.exe"
    apksigner = build_tools / "apksigner.bat"

    env = os.environ.copy()
    env["JAVA_HOME"] = str(javac.parent.parent)
    env["ANDROID_HOME"] = str(sdk)
    env["PATH"] = f"{javac.parent};{build_tools};{env.get('PATH', '')}"

    if not MOBILE_PWA_DIR.is_dir():
        raise FileNotFoundError(f"No existe carpeta móvil: {MOBILE_PWA_DIR}")

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aegis_apk_build_") as td:
        work = Path(td)
        res_stage = work / "res"
        assets_www = work / "assets" / "www"
        compiled_res = work / "compiled_res"
        gen_java = work / "gen"
        classes_dir = work / "classes"
        dex_dir = work / "dex"
        for d in (res_stage, assets_www, compiled_res, gen_java, classes_dir, dex_dir):
            d.mkdir(parents=True, exist_ok=True)

        # Copiar recursos Android y assets PWA (solo lectura)
        shutil.copytree(ANDROID_APP_DIR / "res", res_stage, dirs_exist_ok=True)
        (res_stage / "mipmap-xhdpi").mkdir(parents=True, exist_ok=True)
        (res_stage / "mipmap-xxxhdpi").mkdir(parents=True, exist_ok=True)
        shutil.copy2(MOBILE_PWA_DIR / "icon-192.png", res_stage / "mipmap-xhdpi" / "ic_launcher.png")
        shutil.copy2(MOBILE_PWA_DIR / "icon-512.png", res_stage / "mipmap-xxxhdpi" / "ic_launcher.png")

        for item in MOBILE_PWA_DIR.iterdir():
            if item.is_file():
                shutil.copy2(item, assets_www / item.name)

        # 1. Compilar recursos con aapt2
        run_step(
            [str(aapt2), "compile", "--dir", str(res_stage), "-o", str(compiled_res / "resources.zip")],
            env=env,
        )

        # 2. Enlazar APK base sin dex + generar R.java si aplica
        unaligned_apk = work / "base-unaligned.apk"
        run_step(
            [
                str(aapt2),
                "link",
                "-o",
                str(unaligned_apk),
                "-I",
                str(android_jar),
                "--manifest",
                str(ANDROID_APP_DIR / "AndroidManifest.xml"),
                "-A",
                str(work / "assets"),
                "--java",
                str(gen_java),
                "--min-sdk-version",
                "24",
                "--target-sdk-version",
                "34",
                "--version-code",
                "2",
                "--version-name",
                "2.0.0",
                str(compiled_res / "resources.zip"),
            ],
            env=env,
        )

        # 3. Compilar fuentes Java a bytecode Java 8 compatible con d8
        java_files = [str(p) for p in (ANDROID_APP_DIR / "src").rglob("*.java")] + [str(p) for p in gen_java.rglob("*.java")]
        run_step(
            [
                str(javac),
                "-source",
                "8",
                "-target",
                "8",
                "-bootclasspath",
                str(android_jar),
                "-d",
                str(classes_dir),
                *java_files,
            ],
            env=env,
        )

        # 4. Convertir .class a classes.dex con d8
        class_files = [str(p) for p in classes_dir.rglob("*.class")]
        run_step(
            ["cmd", "/c", str(d8), "--release", "--min-api", "24", "--lib", str(android_jar), "--output", str(dex_dir), *class_files],
            env=env,
        )

        dex_file = dex_dir / "classes.dex"
        if not dex_file.is_file():
            raise FileNotFoundError("d8 no generó classes.dex")

        # 5. Inyectar classes.dex en el APK base
        with zipfile.ZipFile(unaligned_apk, "a", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(dex_file, "classes.dex")

        # 6. Zipalign y firma v2/v3 oficial con apksigner
        aligned_apk = work / "base-aligned.apk"
        run_step([str(zipalign), "-p", "-f", "4", str(unaligned_apk), str(aligned_apk)], env=env)

        ks_path, ks_alias, ks_store_pass, ks_key_pass = ensure_debug_keystore(keytool, env)
        signed_tmp = work / "AEGIS_Mobile.apk"
        run_step(
            [
                "cmd",
                "/c",
                str(apksigner),
                "sign",
                "--ks",
                str(ks_path),
                "--ks-key-alias",
                ks_alias,
                "--ks-pass",
                f"pass:{ks_store_pass}",
                "--key-pass",
                f"pass:{ks_key_pass}",
                "--out",
                str(signed_tmp),
                str(aligned_apk),
            ],
            env=env,
        )

        run_step(["cmd", "/c", str(apksigner), "verify", "--verbose", str(signed_tmp)], env=env)
        shutil.copy2(signed_tmp, OUTPUT_APK)
        apex_alias = DIST_DIR / "Apex_Mobile.apk"
        shutil.copy2(signed_tmp, apex_alias)

    print(f"APK generado y verificado: {OUTPUT_APK} + {DIST_DIR / 'Apex_Mobile.apk'} ({OUTPUT_APK.stat().st_size} bytes)")
    return OUTPUT_APK


if __name__ == "__main__":
    try:
        build_apk()
    except Exception as exc:
        print(f"ERROR compilando APK: {exc}", file=sys.stderr)
        sys.exit(1)
