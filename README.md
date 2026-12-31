# APEX // Sistema Operativo Personal (Desktop + Móvil PWA)

## ¿Para qué funciona?

**Apex** es un sistema operativo personal **local-first y offline-first** para escritorio Windows (con app móvil PWA complementaria) que centraliza tu vida diaria en una sola aplicación sin depender de servicios en la nube ni suscripciones: finanzas personales, tareas y hábitos, objetivos y CV, catálogo de entretenimiento y juegos de mesa, Wiki/Códice relacional y escritura por capas con Strata Studio.

Integra **5 módulos** principales bajo una sola experiencia fluida y minimalista:
- **Finanzas Personales:** cuentas y tarjetas con saldo real acumulativo, **Cupo Diario Seguro**, obligaciones y suscripciones con **período de gracia configurable**, cuotas/préstamos, Vaquita (gastos compartidos), Despensa y Stock con lista de compras, Diezmo, Presupuesto, Inflación/Dólar y BI Personal.
- **Desarrollo Personal:** tareas del día, hábitos, proyectos, metas y temporizador de enfoque.
- **Entretenimiento:** catálogo unificado con emojis por subcategoría (`📚 Catálogo general`, `🍿 Para ver y En curso`, `⭐ Vistas y favoritas`), fechas de consumo, estadísticas por plataforma, ruleta offline, **Juegos de mesa** con sets de reglas numeradas y anotadores (**Truco**, **Generala**, **Puntos**).
- **Strata Studio & Wiki Integrada:** editor por capas `.strata` con Wiki/Códice relacional propio por archivo y vista de grafo.
- **Archivero Anual y Mensual:** resúmenes consolidados año por año y mes por mes, KPIs históricos y cierre mensual sellado.
- **Apex Móvil v2 (PWA):** app móvil offline-first en `mobile_pwa/` enfocada en **Finanzas, Compras, Entretenimiento y Juegos de mesa**, con cola de cambios local y merge bidireccional seguro vía Supabase.

Construida con Python 3.11+, PySide6 (`QtWebEngine` + `QtWebChannel`), HTML5, CSS3 (**23 temas** con transición de onda radial), y JavaScript ES2022 modular sin frameworks pesados.

---

## 1. Instalación y Ejecución

### Arranque directo en Windows (doble clic, sin consola)
- **`AEGIS_Terminal.exe`** *(recomendado en Windows)*: launcher nativo compilado con el logo geométrico **Apex** embebido, `AppUserModelID` propio en barra de tareas y detección automática de `pythonw.exe`.
- **Recompilar y sincronizar el lanzador:**
  ```powershell
  python build_windows.py
  ```
- **Smoke test rápido (aislado, sin tocar datos reales):**
  ```powershell
  & "$env:LOCALAPPDATA\Programs\Apex\AEGIS_Terminal.exe" --fresh-test --smoke-test-ms 3000
  ```

### Desde terminal / desarrollo
```powershell
pip install -r requirements.txt
python -m pytest -q
python main.py
```

- **Atajos de teclado:** `Ctrl+K` paleta global y entrada en lenguaje natural · `Ctrl+Shift+P` Modo Privacidad · `Ctrl+1..6` cambio de módulo y Ajustes · `Ctrl+S` guardado y backup · `Ctrl+Z` / `Ctrl+Y` deshacer/rehacer · `Esc` cierra modales.

---

## 2. Estructura del Proyecto y Almacenamiento

```text
Apex/                          # Raíz del proyecto Apex
├── build_windows.py           # Compila y sincroniza el ejecutable AEGIS_Terminal.exe en %LOCALAPPDATA%\Programs\Apex
├── main.py                    # Ventana frameless High-DPI, Aero Snap, tray/widget de escritorio, WebEngine endurecido
├── requirements.txt           # Dependencias fijadas
├── README.md
├── docs/                      # Documentación completa (APEX_DOCUMENTACION_COMPLETA.txt, MOBILE_READONLY_PLAN.md, supabase_cloud_snapshots.sql)
├── core/
│   ├── bridge.py              # QWebChannel + CommandEngine (finanzas, obligaciones con gracia, ocio, desarrollo, archivero)
│   ├── cloud_auth.py          # Auth Supabase, sync E2EE, snapshot `apex.mobile.v2` y merge de cola móvil
│   ├── storage.py             # LocalJsonBackend, escritura atómica, backups rotativos
│   ├── security.py            # Validadores, PIN local E2EE, bitácora y protección de rutas
│   ├── schemas.py             # JSON Schemas (Draft 2020-12) retrocompatibles + migrate()
│   ├── paths.py               # Resolución de rutas en %APPDATA%\Apex
│   └── icon_gen.py            # Generación vectorial .ico / .png del emblema geométrico Apex
├── apps/strata/               # Strata Studio (.strata) + adaptador integrado a Apex
├── mobile_pwa/                # Apex Móvil v2 PWA (Finanzas, Compras, Entretenimiento, Juegos de mesa)
├── ui/
│   ├── index.html             # Layout principal + CSP estricta
│   ├── styles.css + vnext.css # Sistema visual Apex vNext (23 temas, Hub Carbon, Ajustes Untitled UI)
│   └── js/
│       ├── app.js             # Router, Hub rail, Quick Add (+), atajos, topbar unificada
│       ├── core/              # motion.js (cascada 3D), theme-transition.js (onda radial)
│       └── modules/           # hub-bento.js, treasury.js, atlas.js, boardgames.js, settings.js, archive.js, tour.js…
└── tests/                     # Suite pytest (esquemas, storage, tray widget, mobile v2, plataformas, período de gracia)
```

**Datos del usuario:** se almacenan fuera del repositorio en `%APPDATA%\Apex` (con migración segura desde `%APPDATA%\AEGIS`), estructurados en `command_state.json`, `config.json`, `codexes/`, `backups/` y `logs/`.

---

## 3. Esquema `.codex.json` (`schema_version: 2`)

Cada archivo `.codex.json` es un documento JSON autónomo validado con Draft 2020-12:

```json
{
  "schema_version": 2,
  "encryption": { "enabled": false, "kdf": null, "version": 0 },
  "id": "f0000000-0000-4000-8000-000000000001",
  "slug": "aegis_prime",
  "title": "ARCHIVO CENTRAL // SECTOR VESPERA",
  "description": "Descripción general del códice.",
  "eras": ["ERA-01 // Fundación Orbital"],
  "created_at": "2026-11-07T09:00:00-03:00",
  "updated_at": "2026-11-07T09:00:00-03:00",
  "revision": 1,
  "deleted_at": null,
  "origin_device_id": "11111111-2222-4333-8444-555555555555",
  "entities": [
    {
      "id": "f1000000-0000-4000-8000-000000000003",
      "code": "OP-01",
      "type": "character",
      "name": "Kaelen Vance",
      "subtitle": "Directora de Estrategia Cuántica",
      "era": "ERA-01 // Fundación Orbital",
      "faction_id": "f1000000-0000-4000-8000-000000000001",
      "portrait": "data:image/png;base64,...",
      "tabs": {
        "summary": "Texto con **negritas** y [[WikiLinks]].",
        "history": "Historia y trasfondo.",
        "classified": "Notas internas."
      },
      "attributes": [{ "key": "Rango", "value": "Directora Nivel V" }],
      "stats": [{ "label": "Estrategia", "value": 96 }],
      "relations": [
        {
          "target_id": "f1000000-0000-4000-8000-000000000001",
          "type": "Aliado",
          "note": "Mando ejecutivo"
        }
      ],
      "created_at": "2026-11-07T09:00:00-03:00",
      "updated_at": "2026-11-07T09:00:00-03:00",
      "revision": 1,
      "deleted_at": null,
      "origin_device_id": "11111111-2222-4333-8444-555555555555"
    }
  ]
}
```

- **Tipos de ficha (`type`):** `character`, `faction`, `location`, `lore`, `event`.
- **Importación segura:** valida JSON Schema, bloquea `__proto__`/`constructor`/`prototype`, ignora propiedades desconocidas, revalida retratos por magic bytes y soporta **Reemplazar** o **Fusionar** (remapeando IDs y códigos en conflicto sin perder relaciones).

---

## 4. Seguridad y Privacidad

- **100% Privado y Offline:** cero telemetría, cero cuentas, cero analíticas y cero peticiones externas. `LocalOnlyUrlInterceptor` y `LockedWebEnginePage` bloquean todo tráfico `http/https/ftp/ws/wss` y toda navegación fuera de `ui/`.
- **CSP Estricta y DOM Seguro:** sin `innerHTML` ni `eval`; construcción de interfaz mediante `createElement`/`createElementNS` (`h()` y `svg()`) y tokenización segura de `[[WikiLinks]]`.
- **Integridad de Datos:** escritura atómica (`*.tmp` → `flush` + `os.fsync` → `os.replace`), backups rotativos automáticos (últimos 10 snapshots + 1 diario por 7 días) y aislamiento automático de archivos corruptos (`*.corrupt-<timestamp>`) con restauración desde el último backup válido.
- **Imágenes Seguras:** validación estricta por magic bytes (`PNG`, `JPEG`, `WebP` ≤ 2 MB), bloqueo explícito de `SVG` de usuario, decodificación raster con `QImage` y re-codificación limpia escalada a máx. `512×512`.

### Decisiones Técnicas Documentadas
- Se extrae `qwebchannel.js` desde el recurso interno de PySide6 hacia `ui/js/qwebchannel.js` para cumplir `script-src 'self'` sin abrir el esquema `qrc:` en la CSP.
- La instancia única combina `QLockFile` con `QLocalServer`/`QLocalSocket` local para enfocar la ventana existente de forma inmediata al abrir una segunda instancia.
- Al intentar desmarcar un encargo o misión cuyos créditos ya fueron gastados en la Tienda, el backend rechaza la reversión si dejaría el saldo total en negativo, impidiendo cualquier exploit económico.
- El registro diario de movimientos de tesorería otorga `+10 XP` a Finanzas hasta un tope configurable (`50 XP/día` por defecto) verificado en el ledger para evitar farmeo.

---

## 5. Roadmap Técnico Pro (Arquitectura Lista, Desactivada en v1.0)

En v1.0 todas las banderas de `core/features.py` devuelven `False` mediante `is_enabled(feature)` y el componente `<ProGate>` no renderiza ningún elemento ni marcador visual:

| Feature Flag | Interfaz / Punto de Extensión a Implementar |
| :--- | :--- |
| `CLOUD_SYNC` | Implementar una subclase de `StorageBackend` (en `core/storage.py`) que sincronice entidades usando los metadatos ya presentes (`id` UUIDv4, `revision`, `updated_at`, `deleted_at` tombstones y `origin_device_id`) y se suscriba a `event_bus`. |
| `ENCRYPTED_VAULT` | Implementar un decorador o subclase de `StorageBackend` que cifre/descifre payloads con Argon2id + AES-GCM leyendo el encabezado reservado `encryption: {enabled, kdf, version}` ya respetado por el lector actual. |
| `UNLIMITED_CODEX` | Reservado para políticas futuras de catálogos masivos; en v1.0 no aplica ninguna restricción artificial al usuario. |
| `ADVANCED_ANALYTICS` | Suscribirse al `ledger` e historial en un panel envuelto por `ProGate('advanced_analytics', ...)` usando `is_enabled(Feature.ADVANCED_ANALYTICS)`. |
| `CUSTOM_THEMES_EDITOR` | Añadir editor de tokens CSS personalizados persistidos en `config.json` bajo consulta `is_enabled(Feature.CUSTOM_THEMES_EDITOR)`. |
| `PLUGINS` | Conectar cargador de extensiones desacoplado sobre `core.features.event_bus` (Python) y `bus` (`ui/js/state.js`). |
| `AI_ASSISTANT` | Integrar proveedor local/remoto aislado detrás de `ProGate('ai_assistant', ...)` previa autorización explícita de red si aplicara. |
| `EXPORT_PDF_WIKI` | Añadir acción en `dialog_action` que renderice expedientes de códice a PDF cuando `is_enabled(Feature.EXPORT_PDF_WIKI)` sea `True`. |
| `MULTI_PROFILE` | Parametrizar `AppPaths.create()` por perfil de operador inyectado al inicializar `LocalJsonBackend`. |

Para activar licencias en el futuro sin reescribir módulos, basta implementar una subclase de `LicenseProvider` (`core/licensing.py`) e inyectarla en `run_app(license_provider=...)` dentro de `main.py`.
