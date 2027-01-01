"""JSON Schemas estrictos, versionado y pipeline de migración para AEGIS // TERMINAL."""

from __future__ import annotations

import copy
import re
import uuid
from datetime import datetime
from typing import Any
from jsonschema import Draft202012Validator, ValidationError

SCHEMA_VERSION: int = 2

ATTRIBUTES_ENUM = ["intellect", "strategy", "finance", "discipline", "creativity", "vitality"]
TASK_CATEGORIES_ENUM = ["daily", "weekly", "habit"]
DIFFICULTIES_ENUM = ["low", "medium", "high"]
TX_KINDS_ENUM = ["income", "expense", "transfer"]
TX_CATEGORIES_ENUM = [
    "survival",
    "study",
    "leisure",
    "investment",
    "general",
    "salary",
    "variable_work",
    "extraordinary_inc",
    "diezmo",
    "ofrendas",
    "primicias",
    "misiones",
]
INCOME_CLASSES_ENUM = ["fixed_salary", "other_fixed_income", "variable_activity", "extraordinary"]
OBLIGATION_CATEGORIES_ENUM = [
    "luz",
    "agua",
    "gas",
    "internet",
    "seguro",
    "servicio",
    "impuesto",
    "alquiler",
    "suscripcion",
    "educacion",
    "celular",
    "salud",
    "tarjeta",
    "otro",
]
EDUCATION_SUBTYPES_ENUM = ["jardin", "primaria", "secundaria", "universidad", "cursos_posgrado"]
LOAN_AMORTIZATION_ENUM = ["frances", "aleman", "americano", "plan_ahorro", "hipotecario_uva", "directo", "flexible"]
DEFAULT_INCOME_RULES: dict[str, Any] = {
    "fixed_salary": {
        "labor_salary": True,
        "base_budget": True,
        "fixed_coverage": True,
        "tithe": True,
        "tithe_basis": "net",
    },
    "other_fixed_income": {
        "labor_salary": False,
        "base_budget": True,
        "fixed_coverage": True,
        "tithe": True,
        "tithe_basis": "net",
    },
    "variable_activity": {
        "labor_salary": True,
        "base_budget": True,
        "fixed_coverage": True,
        "tithe": True,
        "tithe_basis": "net",
    },
    "extraordinary": {
        "labor_salary": False,
        "base_budget": False,
        "fixed_coverage": False,
        "tithe": False,
        "tithe_basis": "net",
    },
    "category_overrides": {},
}
CODEX_ENTITY_TYPES_ENUM = ["character", "faction", "location", "lore", "event"]
THEMES_ENUM = [
    "theme-night",
    "theme-paper",
    "theme-obsidian",
    "theme-dusk",
    "theme-daylight",
    "theme-sepia",
    "theme-victorian",
    "theme-synthwave",
    "theme-linen",
    "theme-aurora",
    "theme-frosted",
    "theme-midnight-cyan",
    "theme-slate-hybrid",
    "theme-slate-hybrid-dark",
    "theme-arctic-frost",
    "theme-obsidian-gold",
    "theme-sand-mauve",
    "theme-mint-sage",
    "theme-noir-violet",
    "theme-forest-dark",
    "theme-toolnova",
    "theme-nexora",
    "theme-sao-aincrad",
    "theme-rhodes",
    "theme-endfield",
    "theme-cyber",
    "theme-imperial",
]
VALID_THEMES: tuple[str, ...] = tuple(THEMES_ENUM)
ANIMATIONS_ENUM = ["full", "subtle", "reduced"]
VALID_ANIMATIONS: tuple[str, ...] = tuple(ANIMATIONS_ENUM)
EXPERIENCE_LEVELS_ENUM = ["low", "medium", "high"]
TC_SOURCES_ENUM = ["blue", "mep", "oficial", "manual"]
ACCOUNT_VIEW_MODES_ENUM = ["cards", "pills"]
CATEGORY_VIEW_MODES_ENUM = ["visual", "compact"]
FINANCE_LAYOUT_MODES_ENUM = ["bento", "executive", "terminal"]
TREE_BG_STYLES_ENUM = ["aurora", "topography", "custom_image"]
STOCK_MODES_ENUM = ["units", "percent"]
STOCK_KINDS_ENUM = ["consumable", "collection", "durable", "clothing"]
STOCK_VALUATION_MODES_ENUM = ["manual", "usd", "ipc"]
STOCK_STATUS_ENUM = ["active", "sold", "broken", "gifted", "donated", "discarded"]
STOCK_CONDITIONS_ENUM = ["sealed", "like_new", "new", "excellent", "good", "regular", "used", "worn", "donate_sell"]
STOCK_CLOTHING_SEASONS_ENUM = ["summer", "winter", "mid_season", "all_year"]
STOCK_LOG_TYPES_ENUM = ["purchase", "consume", "restock", "discard", "maintenance", "retire"]
CONTACT_KINDS_ENUM = ["friend", "business"]
BOARDGAME_STATUS_ENUM = ["in_collection", "unplayed", "active", "wishlist", "lent"]
BOARDGAME_COMPLEXITY_ENUM = ["Ligero", "Medio-Ligero", "Medio", "Medio-Pesado", "Pesado"]
BOARDGAME_MATCH_MODES_ENUM = ["manual", "points", "truco", "generala"]
CV_TEMPLATES_ENUM = ["modern_editorial", "ats_harvard", "executive_two_col"]
CV_DATE_LAYOUTS_ENUM = ["inline", "right", "stacked"]
CV_SECTIONS_ENUM = ["summary", "experience", "education", "projects", "certifications", "skills", "languages"]
DEFAULT_CV_SECTION_ORDER: list[str] = ["summary", "experience", "education", "projects", "certifications", "skills", "languages"]
VAULT_DOC_CATEGORIES_ENUM: list[str] = [
    "Identidad",
    "Garantía / Factura",
    "Contrato / Alquiler",
    "Seguro / Póliza",
    "Académico / Certificado",
    "Otro",
]
DEFAULT_CV_COLUMN_MAP: dict[str, str] = {
    "summary": "left",
    "experience": "left",
    "projects": "left",
    "certifications": "left",
    "education": "right",
    "skills": "right",
    "languages": "right",
}
DEFAULT_FRIEND_GROUPS: list[str] = ["Amigos", "Familia", "Juegos de mesa", "Trabajo / Facultad", "Otros"]
DEFAULT_BUSINESS_CATEGORIES: list[str] = [
    "Restaurante / Comida",
    "Comercio / Supermercado",
    "Servicio",
    "Alquiler / Inmobiliaria",
    "Proveedor",
    "Salud",
    "Otros",
]
DEFAULT_STOCK_CATEGORIES: list[str] = [
    "Comida / Despensa",
    "Frescos / Heladera",
    "Bebidas / Infusiones",
    "Limpieza",
    "Higiene",
    "Otros",
]
DEFAULT_STOCK_CATEGORIES_BY_KIND: dict[str, list[str]] = {
    "consumable": list(DEFAULT_STOCK_CATEGORIES),
    "collection": [
        "Libros",
        "Mangas / Cómics",
        "Juegos de mesa",
        "Videojuegos físicos",
        "Coleccionables",
    ],
    "durable": [
        "Tecnología / PC",
        "Electrodomésticos",
        "Muebles",
        "Vehículos",
        "Herramientas",
        "Otros bienes",
    ],
    "clothing": [
        "Remera / Camisa",
        "Pantalón / Short",
        "Abrigo / Campera",
        "Calzado",
        "Traje / Formal",
        "Accesorios",
    ],
}

UUID_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
YM_PATTERN = r"^\d{4}-\d{2}$"
OPERATOR_IMAGE_DATA_URL_PATTERN = (
    r"^(?:|data/media/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.(?:png|jpe?g|webp|gif)"
    r"|data:image/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+)$"
)


class SchemaValidationError(Exception):
    """Error de validación contra JSON Schema."""


class SchemaMigrationError(Exception):
    """Error durante la migración entre versiones de esquema."""


def now_local_iso() -> str:
    """Devuelve timestamp ISO 8601 con zona horaria local."""
    return datetime.now().astimezone().isoformat(timespec="seconds")


def today_local_str() -> str:
    """Devuelve la fecha local actual en formato YYYY-MM-DD."""
    return datetime.now().astimezone().strftime("%Y-%m-%d")


def new_uuid() -> str:
    """Genera un identificador UUIDv4 estándar."""
    return str(uuid.uuid4())


def is_valid_uuid(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        parsed = uuid.UUID(value)
        return str(parsed) == value.lower()
    except ValueError:
        return False


def make_encryption_header() -> dict[str, Any]:
    """Encabezado de cifrado reservado (desactivado en v1.0)."""
    return {"enabled": False, "kdf": None, "version": 0}


def make_sync_fields(device_id: str, ts: str | None = None) -> dict[str, Any]:
    stamp = ts or now_local_iso()
    return {
        "created_at": stamp,
        "updated_at": stamp,
        "revision": 1,
        "deleted_at": None,
        "origin_device_id": device_id,
    }


ENCRYPTION_SUBSCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["enabled", "kdf", "version"],
    "additionalProperties": False,
    "properties": {
        "enabled": {"type": "boolean"},
        "kdf": {"type": ["string", "null"], "maxLength": 64},
        "version": {"type": "integer", "minimum": 0, "maximum": 10},
    },
}

CROP_SUBSCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["x", "y", "zoom"],
    "additionalProperties": False,
    "properties": {
        "x": {"type": "number", "minimum": 0, "maximum": 100},
        "y": {"type": "number", "minimum": 0, "maximum": 100},
        "zoom": {"type": "number", "minimum": 1.0, "maximum": 3.0},
    },
}

SYNC_PROPERTIES: dict[str, Any] = {
    "created_at": {"type": "string", "minLength": 10, "maxLength": 64},
    "updated_at": {"type": "string", "minLength": 10, "maxLength": 64},
    "revision": {"type": "integer", "minimum": 1},
    "deleted_at": {"type": ["string", "null"], "maxLength": 64},
    "origin_device_id": {"type": "string", "minLength": 8, "maxLength": 64},
}

CONFIG_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "required": [
        "schema_version",
        "origin_device_id",
        "theme",
        "active_codex_slug",
        "window",
        "encryption",
        "updated_at",
    ],
    "additionalProperties": False,
    "properties": {
        "schema_version": {"type": "integer", "const": SCHEMA_VERSION},
        "origin_device_id": {"type": "string", "pattern": UUID_PATTERN},
        "theme": {"type": "string", "enum": THEMES_ENUM},
        "animations": {"type": "string", "enum": ANIMATIONS_ENUM},
        "active_codex_slug": {"type": "string", "minLength": 1, "maxLength": 80},
        "window": {
            "type": "object",
            "required": ["x", "y", "width", "height", "maximized"],
            "additionalProperties": False,
            "properties": {
                "x": {"type": ["integer", "null"]},
                "y": {"type": ["integer", "null"]},
                "width": {"type": "integer", "minimum": 960, "maximum": 7680},
                "height": {"type": "integer", "minimum": 600, "maximum": 4320},
                "maximized": {"type": "boolean"},
            },
        },
        "encryption": ENCRYPTION_SUBSCHEMA,
        "dev_flags_override": {
            "type": "object",
            "additionalProperties": {"type": "boolean"},
        },
        "regional": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "currency": {"type": "string", "enum": ["ARS", "USD", "EUR"]},
                "salary_day": {"type": "integer", "minimum": 1, "maximum": 31},
                "daily_streak_goal": {"type": "integer", "minimum": 1, "maximum": 20},
            },
        },
        "strata_prefs": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "uiMode": {"type": "string", "enum": ["atelier", "bento", "ribbon"]},
                "paperMode": {"type": "string", "enum": ["theme", "light"]},
                "liveSpell": {"type": "boolean"},
                "paperFont": {"type": "string", "minLength": 1, "maxLength": 64},
                "lineHeight": {"type": "string", "minLength": 1, "maxLength": 16},
                "language": {"type": "string", "enum": ["es", "en"]},
                "defaultPaper": {"type": "string", "enum": ["a4", "letter", "oficio", "book"]},
                "defaultMargin": {"type": "string", "enum": ["narrow", "normal", "apa", "wide"]},
                "autoPagination": {"type": "boolean"},
                "defaultViewMode": {"type": "string", "enum": ["pages", "continuous"]},
                "fontSize": {"type": "integer", "minimum": 12, "maximum": 24},
                "defaultZoom": {"type": "integer", "enum": [80, 90, 100, 110, 125]},
                "showHomeOnStartup": {"type": "boolean"},
                "sanitizePaste": {"type": "boolean"},
                "emDash": {"type": "boolean"},
                "sceneDivider": {"type": "boolean"},
                "autosaveEnabled": {"type": "boolean"},
                "streakGoalWords": {"type": "integer", "minimum": 50, "maximum": 5000},
            },
        },
        "ui_prefs": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "ui_scale": {"type": "integer", "enum": [90, 100, 110]},
                "ui_density": {"type": "string", "enum": ["compact", "balanced", "comfortable"]},
                "corner_style": {"type": "string", "enum": ["sharp", "rounded", "soft"]},
                "bg_effects": {"type": "boolean"},
                "card_fx": {"type": "boolean"},
                "splash_speed": {"type": "string", "enum": ["fast", "normal", "off"]},
                "start_view": {"type": "string", "enum": ["hub", "today", "missions", "treasury", "codex-index", "last"]},
                "confirm_deletes": {"type": "boolean"},
                "language": {"type": "string", "enum": ["es", "en"]},
                "icon_style": {"type": "string", "enum": ["vivid", "translucent"]},
                "tutorial_completed": {"type": "boolean"},
                "onboarding_completed": {"type": "boolean"},
                "onboarding_step": {"type": "integer", "minimum": 0, "maximum": 5},
                "onboarding_profile": {"type": "object", "additionalProperties": True},
                "tour_progress": {"type": "object", "additionalProperties": True},
                "chart_motion": {"type": "boolean"},
                "show_gacha": {"type": "boolean"},
                "ui_layout": {"type": "string", "enum": ["standard", "bento", "dock", "director"]},
                "week_start": {"type": "string", "enum": ["monday", "sunday"]},
                "due_day_mode": {"type": "string", "enum": ["day_of_month", "weekday"]},
                "hub_primary_module": {"type": "string", "enum": ["finance", "growth", "entertainment", "wiki", "strata"]},
                "module_states": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "finance": {"type": "boolean"},
                        "growth": {"type": "boolean"},
                        "entertainment": {"type": "boolean"},
                        "wiki": {"type": "boolean"},
                        "strata": {"type": "boolean"},
                    },
                },
            },
        },
        "desktop_prefs": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "launch_on_startup": {"type": "boolean"},
                "startup_mode": {"type": "string", "enum": ["visible", "minimized"]},
                "minimize_to_tray_on_close": {"type": "boolean"},
                "finance_widget_enabled": {"type": "boolean"},
                "finance_widget_pinned": {"type": "boolean"},
                "widget_mode": {"type": "string", "enum": ["flyout"]},
                "native_notifications_enabled": {"type": "boolean"},
                "quick_capture_enabled": {"type": "boolean"},
                "quick_capture_hotkey": {"type": "string", "minLength": 1, "maxLength": 48},
                "flyout_hotkey": {"type": "string", "maxLength": 48},
                "finance_widget_pos": {
                    "type": ["object", "null"],
                    "additionalProperties": False,
                    "properties": {
                        "x": {"type": "integer", "minimum": -4000, "maximum": 10000},
                        "y": {"type": "integer", "minimum": -4000, "maximum": 10000},
                    },
                },
            },
        },
        "active_cloud_user_id": {"type": ["string", "null"], "maxLength": 128},
        "cloud_last_sync_at": {"type": ["string", "null"], "maxLength": 64},
        "updated_at": {"type": "string", "minLength": 10, "maxLength": 64},
    },
}

COMMAND_STATE_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "required": [
        "schema_version",
        "encryption",
        "origin_device_id",
        "created_at",
        "updated_at",
        "revision",
        "operator",
        "energy",
        "sprint",
        "tasks",
        "campaigns",
        "treasury",
        "ledger",
    ],
    "additionalProperties": False,
    "properties": {
        "schema_version": {"type": "integer", "const": SCHEMA_VERSION},
        "encryption": ENCRYPTION_SUBSCHEMA,
        "origin_device_id": {"type": "string", "pattern": UUID_PATTERN},
        "created_at": {"type": "string", "minLength": 10, "maxLength": 64},
        "updated_at": {"type": "string", "minLength": 10, "maxLength": 64},
        "revision": {"type": "integer", "minimum": 1},
        "operator": {
            "type": "object",
            "required": [
                "id",
                "name",
                "rank",
                "avatar_code",
                "streak",
                "created_at",
                "updated_at",
                "revision",
                "deleted_at",
                "origin_device_id",
            ],
            "additionalProperties": False,
            "properties": {
                "id": {"type": "string", "pattern": UUID_PATTERN},
                "name": {"type": "string", "minLength": 1, "maxLength": 60},
                "rank": {"type": "string", "minLength": 1, "maxLength": 60},
                "avatar_code": {"type": "string", "minLength": 1, "maxLength": 16},
                "app_mode": {"type": "string", "enum": ["pro", "rpg"]},
                "is_religious": {"type": "boolean"},
                "variable_income_enabled": {"type": "boolean"},
                "finance_profile": {"type": "string", "enum": ["student", "professional"]},
                "equipped_title_id": {"type": ["string", "null"], "maxLength": 64},
                "avatar_data_url": {
                    "type": "string",
                    "pattern": OPERATOR_IMAGE_DATA_URL_PATTERN,
                },
                "banner_data_url": {
                    "type": "string",
                    "pattern": OPERATOR_IMAGE_DATA_URL_PATTERN,
                },
                "avatar_crop": CROP_SUBSCHEMA,
                "banner_crop": CROP_SUBSCHEMA,
                "streak": {
                    "type": "object",
                    "required": [
                        "count",
                        "shields",
                        "shield_progress",
                        "daily_goal",
                        "last_evaluated_date",
                        "history",
                    ],
                    "additionalProperties": False,
                    "properties": {
                        "count": {"type": "integer", "minimum": 0, "maximum": 100000},
                        "shields": {"type": "integer", "minimum": 0, "maximum": 99},
                        "shield_progress": {"type": "integer", "minimum": 0, "maximum": 3},
                        "daily_goal": {"type": "integer", "minimum": 1, "maximum": 20},
                        "last_evaluated_date": {"type": "string", "pattern": DATE_PATTERN},
                        "history": {
                            "type": "object",
                            "additionalProperties": {
                                "type": "string",
                                "enum": ["done", "shield", "missed", "pending"],
                            },
                        },
                    },
                },
                **SYNC_PROPERTIES,
            },
        },
        "energy": {
            "type": "object",
            "required": [
                "current",
                "max",
                "sprint_cost",
                "rest_recovery",
                "daily_reset_amount",
                "last_daily_reset",
                "last_weekly_reset",
            ],
            "additionalProperties": False,
            "properties": {
                "current": {"type": "integer", "minimum": 0, "maximum": 1000},
                "max": {"type": "integer", "minimum": 10, "maximum": 1000},
                "sprint_cost": {"type": "integer", "minimum": 0, "maximum": 200},
                "rest_recovery": {"type": "integer", "minimum": 1, "maximum": 200},
                "daily_reset_amount": {"type": "integer", "minimum": 10, "maximum": 1000},
                "last_daily_reset": {"type": "string", "pattern": DATE_PATTERN},
                "last_weekly_reset": {"type": "string", "pattern": DATE_PATTERN},
            },
        },
        "sprint": {
            "type": "object",
            "required": [
                "duration_minutes",
                "attribute",
                "xp_reward",
                "credits_reward",
                "running",
                "paused_remaining_ms",
                "ends_at_ms",
                "started_id",
            ],
            "additionalProperties": False,
            "properties": {
                "duration_minutes": {"type": "integer", "minimum": 1, "maximum": 180},
                "attribute": {"type": "string", "enum": ATTRIBUTES_ENUM},
                "xp_reward": {"type": "integer", "minimum": 1, "maximum": 500},
                "credits_reward": {"type": "integer", "minimum": 0, "maximum": 500},
                "running": {"type": "boolean"},
                "paused_remaining_ms": {"type": "integer", "minimum": 0, "maximum": 10_800_000},
                "ends_at_ms": {"type": ["integer", "null"]},
                "started_id": {"type": ["string", "null"], "maxLength": 64},
            },
        },
        "tasks": {
            "type": "array",
            "maxItems": 1000,
            "items": {
                "type": "object",
                "required": [
                    "id",
                    "title",
                    "category",
                    "difficulty",
                    "attribute",
                    "completed_cycle",
                    "habit_count",
                    "created_at",
                    "updated_at",
                    "revision",
                    "deleted_at",
                    "origin_device_id",
                ],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "pattern": UUID_PATTERN},
                    "title": {"type": "string", "minLength": 1, "maxLength": 200},
                    "category": {"type": "string", "enum": TASK_CATEGORIES_ENUM},
                    "difficulty": {"type": "string", "enum": DIFFICULTIES_ENUM},
                    "attribute": {"type": "string", "enum": ATTRIBUTES_ENUM},
                    "completed_cycle": {"type": ["string", "null"], "maxLength": 64},
                    "start_date": {"type": ["string", "null"], "pattern": r"^(?:|\d{4}-\d{2}-\d{2})$"},
                    "due_date": {"type": ["string", "null"], "pattern": r"^(?:|\d{4}-\d{2}-\d{2})$"},
                    "due_time": {"type": ["string", "null"], "pattern": r"^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$"},
                    "progress": {"type": "integer", "minimum": 0, "maximum": 100},
                    "campaign_id": {"type": ["string", "null"], "maxLength": 64},
                    "is_milestone": {"type": "boolean"},
                    "blocked": {"type": "boolean"},
                    "depends_on": {
                        "type": "array",
                        "maxItems": 16,
                        "items": {"type": "string", "maxLength": 64},
                    },
                    "notes": {"type": ["string", "null"], "maxLength": 2000},
                    "urgent": {"type": "boolean"},
                    "important": {"type": "boolean"},
                    "academic_tag": {
                        "type": ["string", "null"],
                        "enum": ["", "parcial", "tp", "final", "informe", None],
                    },
                    "habit_count": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
                    "focus_minutes": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
                    "auto_trigger": {
                        "type": ["object", "null"],
                        "additionalProperties": False,
                        "properties": {
                            "enabled": {"type": "boolean"},
                            "source": {"type": "string", "enum": ["entertainment", "pomodoro", "strata"]},
                            "category": {"type": "string", "maxLength": 60},
                            "threshold": {"type": "integer", "minimum": 1, "maximum": 1_000_000},
                        },
                    },
                    "subtasks": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "object",
                            "required": ["id", "text", "done"],
                            "additionalProperties": False,
                            "properties": {
                                "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                "text": {"type": "string", "minLength": 1, "maxLength": 200},
                                "done": {"type": "boolean"},
                            },
                        },
                    },
                    **SYNC_PROPERTIES,
                },
            },
        },
        "campaigns": {
            "type": "object",
            "required": ["active_campaign_id", "items"],
            "additionalProperties": False,
            "properties": {
                "active_campaign_id": {"type": "string", "maxLength": 64},
                "items": {
                    "type": "array",
                    "maxItems": 50,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "name",
                            "description",
                            "pan_x",
                            "pan_y",
                            "zoom",
                            "nodes",
                            "created_at",
                            "updated_at",
                            "revision",
                            "deleted_at",
                            "origin_device_id",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "pattern": UUID_PATTERN},
                            "name": {"type": "string", "minLength": 1, "maxLength": 200},
                            "description": {"type": "string", "maxLength": 2000},
                            "pan_x": {"type": "number", "minimum": -50000, "maximum": 50000},
                            "pan_y": {"type": "number", "minimum": -50000, "maximum": 50000},
                            "zoom": {"type": "number", "minimum": 0.4, "maximum": 1.5},
                            "focus_minutes": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
                            "bg_style": {"type": "string", "enum": TREE_BG_STYLES_ENUM},
                            "bg_image_path": {
                                "type": ["string", "null"],
                                "pattern": r"^(?:|data/media/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.(?:png|jpe?g|webp|gif))$",
                            },
                            "bg_opacity": {"type": "number", "minimum": 0.05, "maximum": 0.5},
                            "tree_orientation": {"type": "string", "enum": ["vertical", "horizontal"]},
                            "phases": {
                                "type": "array",
                                "maxItems": 8,
                                "items": {"type": "string", "minLength": 1, "maxLength": 80},
                            },
                            "branches": {
                                "type": "array",
                                "maxItems": 24,
                                "items": {
                                    "type": "object",
                                    "required": ["id", "name", "color", "icon"],
                                    "additionalProperties": False,
                                    "properties": {
                                        "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                        "name": {"type": "string", "minLength": 1, "maxLength": 80},
                                        "color": {"type": "string", "minLength": 3, "maxLength": 32},
                                        "icon": {"type": "string", "maxLength": 16},
                                    },
                                },
                            },
                            "nodes": {
                                "type": "array",
                                "maxItems": 1000,
                                "items": {
                                    "type": "object",
                                    "required": [
                                        "id",
                                        "title",
                                        "description",
                                        "x",
                                        "y",
                                        "checklist",
                                        "requires",
                                        "reward_xp",
                                        "reward_credits",
                                        "attribute",
                                        "completed",
                                        "completed_at",
                                        "created_at",
                                        "updated_at",
                                        "revision",
                                        "deleted_at",
                                        "origin_device_id",
                                    ],
                                    "additionalProperties": False,
                                    "properties": {
                                        "id": {"type": "string", "pattern": UUID_PATTERN},
                                        "title": {"type": "string", "minLength": 1, "maxLength": 200},
                                        "description": {"type": "string", "maxLength": 5000},
                                        "x": {"type": "number", "minimum": -20000, "maximum": 20000},
                                        "y": {"type": "number", "minimum": -20000, "maximum": 20000},
                                        "checklist": {
                                            "type": "array",
                                            "maxItems": 50,
                                            "items": {
                                                "type": "object",
                                                "required": ["id", "text", "done"],
                                                "additionalProperties": False,
                                                "properties": {
                                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                                    "text": {
                                                        "type": "string",
                                                        "minLength": 1,
                                                        "maxLength": 200,
                                                    },
                                                    "done": {"type": "boolean"},
                                                },
                                            },
                                        },
                                        "requires": {
                                            "type": "array",
                                            "maxItems": 20,
                                            "items": {"type": "string", "pattern": UUID_PATTERN},
                                        },
                                        "reward_xp": {"type": "integer", "minimum": 0, "maximum": 10000},
                                        "focus_minutes": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
                                        "reward_credits": {
                                            "type": "integer",
                                            "minimum": 0,
                                            "maximum": 10000,
                                        },
                                        "attribute": {"type": "string", "enum": ATTRIBUTES_ENUM},
                                        "completed": {"type": "boolean"},
                                        "completed_at": {"type": ["string", "null"], "maxLength": 64},
                                        "due_date": {"type": ["string", "null"], "pattern": r"^(?:|\d{4}-\d{2}-\d{2})$"},
                    "due_time": {"type": ["string", "null"], "pattern": r"^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$"},
                                        "status": {
                                            "type": "string",
                                            "enum": ["available", "investigating", "completed"],
                                        },
                                        "investigating_since": {"type": ["string", "null"], "maxLength": 64},
                                        "branch_id": {"type": ["string", "null"], "maxLength": 64},
                                        "accent_color": {
                                            "type": ["string", "null"],
                                            "pattern": r"^(?:|#[0-9a-fA-F]{6})$",
                                        },
                                        "phase_index": {"type": "integer", "minimum": 0, "maximum": 7},
                                        "order": {"type": ["integer", "null"], "minimum": 0, "maximum": 100000},
                                        "linked_wiki_db_id": {"type": ["string", "null"], "maxLength": 80},
                                        "linked_wiki_entity_id": {"type": ["string", "null"], "maxLength": 64},
                                        "auto_goal": {
                                            "type": ["object", "null"],
                                            "additionalProperties": False,
                                            "properties": {
                                                "kind": {
                                                    "type": "string",
                                                    "enum": [
                                                        "treasury_balance",
                                                        "treasury_savings",
                                                        "codex_count",
                                                        "savings_goal",
                                                        "codex_entity",
                                                    ],
                                                },
                                                "target": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                                "label": {"type": "string", "maxLength": 120},
                                                "ref_id": {"type": ["string", "null"], "maxLength": 64},
                                            },
                                        },
                                        **SYNC_PROPERTIES,
                                    },
                                },
                            },
                            **SYNC_PROPERTIES,
                        },
                    },
                },
            },
        },
        "treasury": {
            "type": "object",
            "required": [
                "opening_balance_cents",
                "monthly_budget_cents",
                "finance_daily_xp_cap",
                "transactions",
                "shop_items",
                "redemptions",
            ],
            "additionalProperties": False,
            "properties": {
                "opening_balance_cents": {
                    "type": "integer",
                    "minimum": -99_999_999_99,
                    "maximum": 99_999_999_99,
                },
                "monthly_budget_cents": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 99_999_999_99,
                },
                "finance_daily_xp_cap": {"type": "integer", "minimum": 10, "maximum": 500},
                "transactions": {
                    "type": "array",
                    "maxItems": 10000,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "kind",
                            "amount_cents",
                            "category",
                            "concept",
                            "date",
                            "created_at",
                            "updated_at",
                            "revision",
                            "deleted_at",
                            "origin_device_id",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "pattern": UUID_PATTERN},
                            "kind": {"type": "string", "enum": TX_KINDS_ENUM},
                            "amount_cents": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 99_999_999_99,
                            },
                            "category": {"type": "string", "minLength": 1, "maxLength": 60},
                            "concept": {"type": "string", "minLength": 1, "maxLength": 200},
                            "date": {"type": "string", "pattern": DATE_PATTERN},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "target_account_id": {"type": ["string", "null"], "maxLength": 64},
                            "custom_category": {"type": ["string", "null"], "maxLength": 60},
                            "contact_id": {"type": ["string", "null"], "maxLength": 64},
                            "fx_usd_cents": {"type": ["integer", "null"], "minimum": 0, "maximum": 99_999_999_99},
                            "fx_rate": {"type": ["number", "null"], "minimum": 0, "maximum": 1_000_000},
                            "fx_tax_pct": {"type": ["number", "null"], "minimum": 0, "maximum": 500},
                            "fx_payment_mode": {"type": ["string", "null"], "maxLength": 40},
                            "recurring_id": {"type": ["string", "null"], "maxLength": 64},
                            "obligation_id": {"type": ["string", "null"], "maxLength": 64},
                            "income_class": {"type": ["string", "null"], "enum": [*INCOME_CLASSES_ENUM, None]},
                            "gross_amount_cents": {
                                "type": ["integer", "null"],
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "is_reimbursement": {"type": "boolean"},
                            "cashflow_log_id": {"type": ["string", "null"], "maxLength": 64},
                            **SYNC_PROPERTIES,
                        },
                    },
                },
                "shop_items": {
                    "type": "array",
                    "maxItems": 200,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "title",
                            "description",
                            "cost_credits",
                            "created_at",
                            "updated_at",
                            "revision",
                            "deleted_at",
                            "origin_device_id",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "pattern": UUID_PATTERN},
                            "title": {"type": "string", "minLength": 1, "maxLength": 200},
                            "description": {"type": "string", "maxLength": 500},
                            "cost_credits": {"type": "integer", "minimum": 1, "maximum": 1_000_000},
                            **SYNC_PROPERTIES,
                        },
                    },
                },
                "redemptions": {
                    "type": "array",
                    "maxItems": 5000,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "shop_item_id",
                            "title",
                            "cost_credits",
                            "redeemed_at",
                            "ledger_event_id",
                            "created_at",
                            "updated_at",
                            "revision",
                            "deleted_at",
                            "origin_device_id",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "pattern": UUID_PATTERN},
                            "shop_item_id": {"type": "string", "pattern": UUID_PATTERN},
                            "title": {"type": "string", "minLength": 1, "maxLength": 200},
                            "cost_credits": {"type": "integer", "minimum": 1, "maximum": 1_000_000},
                            "redeemed_at": {"type": "string", "minLength": 10, "maxLength": 64},
                            "ledger_event_id": {"type": "string", "pattern": UUID_PATTERN},
                            **SYNC_PROPERTIES,
                        },
                    },
                },
                "sub_accounts": {
                    "type": "array",
                    "maxItems": 30,
                    "items": {
                        "type": "object",
                        "required": ["id", "name", "icon", "color", "initial_cents"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 80},
                            "icon": {"type": "string", "maxLength": 16},
                            "color": {"type": "string", "minLength": 3, "maxLength": 32},
                            "initial_cents": {
                                "type": "integer",
                                "minimum": -99_999_999_99,
                                "maximum": 99_999_999_99,
                            },
                            "is_credit_card": {"type": "boolean"},
                            "credit_limit_cents": {
                                "type": "integer",
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "closing_day": {"type": "integer", "minimum": 1, "maximum": 31},
                            "due_day": {"type": "integer", "minimum": 1, "maximum": 31},
                            "yield_enabled": {"type": "boolean"},
                            "yield_tna": {"type": "number", "minimum": 0, "maximum": 1000},
                            "yield_auto_tna": {"type": "boolean"},
                            "yield_tna_updated_at": {"type": ["string", "null"], "maxLength": 32},
                        },
                    },
                },
                "custom_categories": {
                    "type": "array",
                    "maxItems": 50,
                    "items": {
                        "type": "object",
                        "required": ["id", "name", "icon", "color", "kind"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 60},
                            "icon": {"type": "string", "maxLength": 16},
                            "color": {"type": "string", "minLength": 3, "maxLength": 32},
                            "kind": {"type": "string", "enum": ["income", "expense", "both"]},
                            "income_class": {"type": ["string", "null"], "enum": [*INCOME_CLASSES_ENUM, None]},
                        },
                    },
                },
                "categories": {
                    "type": "array",
                    "maxItems": 50,
                    "items": {
                        "type": "object",
                        "required": ["id", "name", "icon", "color", "kind"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 60},
                            "icon": {"type": "string", "maxLength": 16},
                            "color": {"type": "string", "minLength": 3, "maxLength": 32},
                            "kind": {"type": "string", "enum": ["income", "expense", "both"]},
                            "income_class": {"type": ["string", "null"], "enum": [*INCOME_CLASSES_ENUM, None]},
                        },
                    },
                },
                "experience_level": {"type": "string", "enum": EXPERIENCE_LEVELS_ENUM},
                "tc_source": {"type": "string", "enum": TC_SOURCES_ENUM},
                "account_view_mode": {"type": "string", "enum": ACCOUNT_VIEW_MODES_ENUM},
                "category_view_mode": {"type": "string", "enum": CATEGORY_VIEW_MODES_ENUM},
                "layout_mode": {"type": "string", "enum": FINANCE_LAYOUT_MODES_ENUM},
                "category_budgets": {
                    "type": "object",
                    "additionalProperties": {
                        "type": "integer",
                        "minimum": 0,
                        "maximum": 99_999_999_99,
                    },
                },
                "quick_presets": {
                    "type": "array",
                    "maxItems": 24,
                    "items": {
                        "type": "object",
                        "required": ["id", "label", "icon", "kind", "amount_cents", "category", "account_id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "label": {"type": "string", "minLength": 1, "maxLength": 60},
                            "icon": {"type": "string", "maxLength": 16},
                            "kind": {"type": "string", "enum": ["income", "expense"]},
                            "amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "category": {"type": "string", "minLength": 1, "maxLength": 60},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                        },
                    },
                },
                "recurring_items": {
                    "type": "array",
                    "maxItems": 100,
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "kind", "amount_cents", "category", "account_id", "day_of_month"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "kind": {"type": "string", "enum": ["income", "expense"]},
                            "amount_cents": {"type": "integer", "minimum": 1, "maximum": 99_999_999_99},
                            "category": {"type": "string", "minLength": 1, "maxLength": 60},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "day_of_month": {"type": "integer", "minimum": 1, "maximum": 31},
                            "schedule_type": {
                                "type": "string",
                                "enum": [
                                    "daily",
                                    "weekly",
                                    "biweekly",
                                    "day_of_month",
                                    "bimonthly",
                                    "quarterly",
                                    "yearly",
                                    "nth_weekday",
                                    "nth_business_day",
                                    "last_day",
                                    "last_business_day",
                                ],
                            },
                            "business_day_ordinal": {"type": "integer", "enum": [1, 2, 3, 4, 5]},
                            "income_class": {"type": ["string", "null"], "enum": [*INCOME_CLASSES_ENUM, None]},
                            "gross_amount_cents": {
                                "type": ["integer", "null"],
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "weekday": {"type": "integer", "minimum": 0, "maximum": 6},
                            "week_ordinal": {"type": "integer", "enum": [1, 2, 3, 4, -1]},
                            "weekend_adjust": {
                                "type": "string",
                                "enum": ["none", "prev_business", "next_business"],
                            },
                            "last_applied_month": {"type": ["string", "null"], "maxLength": 16},
                            "auto_apply": {"type": "boolean"},
                            "start_date": {"type": ["string", "null"], "maxLength": 16},
                            "last_applied_date": {"type": ["string", "null"], "maxLength": 16},
                            "skipped_dates": {
                                "type": "array",
                                "maxItems": 60,
                                "items": {"type": "string", "pattern": DATE_PATTERN},
                            },
                            "month_overrides": {
                                "type": "object",
                                "maxProperties": 60,
                                "additionalProperties": {"type": "string", "pattern": DATE_PATTERN},
                            },
                            "confirmation_status": {
                                "type": ["string", "null"],
                                "enum": ["scheduled", "pending_confirmation", "confirmed", "skipped", None],
                            },
                            "fx_usd_cents": {"type": ["integer", "null"], "minimum": 0, "maximum": 99_999_999_99},
                            "fx_rate": {"type": ["number", "null"], "minimum": 0, "maximum": 1_000_000},
                            "fx_tax_pct": {"type": ["number", "null"], "minimum": 0, "maximum": 500},
                            "fx_payment_mode": {"type": ["string", "null"], "maxLength": 40},
                            "linked_platform": {"type": ["string", "null"], "maxLength": 80},
                        "platform_id": {"type": ["string", "null"], "maxLength": 64},
                        },
                    },
                },
                "investments": {
                    "type": "array",
                    "maxItems": 100,
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "account_id", "capital_cents", "rate_pct", "rate_period", "term_days", "start_date", "redeemed"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "name": {"type": "string", "minLength": 1, "maxLength": 120},
                            "mode": {"type": "string", "enum": ["plazo_fijo", "remunerada", "activos"]},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "capital_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "rate_pct": {"type": "number", "minimum": 0, "maximum": 10000},
                            "tna": {"type": "number", "minimum": 0, "maximum": 10000},
                            "rate_period": {"type": "string", "enum": ["tna", "monthly"]},
                            "term_days": {"type": "integer", "minimum": 0, "maximum": 3650},
                            "start_date": {"type": "string", "pattern": DATE_PATTERN},
                            "maturity_date": {"type": ["string", "null"], "maxLength": 32},
                            "currency": {"type": "string", "enum": ["ARS", "USD"]},
                            "redeemed": {"type": "boolean"},
                            "credited": {"type": "boolean"},
                            "quantity": {"type": "number", "minimum": 0, "maximum": 1_000_000_000},
                            "buy_price_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "current_price_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "asset_type": {"type": ["string", "null"], "maxLength": 40},
                            "ticker": {"type": ["string", "null"], "maxLength": 32},
                            "units": {"type": "number", "minimum": 0, "maximum": 1_000_000_000},
                            "avg_buy_price": {"type": "number", "minimum": 0, "maximum": 1_000_000_000_000},
                            "last_price": {"type": "number", "minimum": 0, "maximum": 1_000_000_000_000},
                            "change_pct": {"type": "number", "minimum": -100000, "maximum": 100000},
                            "sparkline": {
                                "type": "array",
                                "maxItems": 90,
                                "items": {
                                    "type": "number",
                                    "minimum": -1_000_000_000_000,
                                    "maximum": 1_000_000_000_000,
                                },
                            },
                            "link_wallet_balance": {"type": "boolean"},
                            "auto_tna": {"type": "boolean"},
                            "tna_updated_at": {"type": ["string", "null"], "maxLength": 32},
                        },
                    },
                },
                "usd_rate": {"type": "number", "exclusiveMinimum": 0, "maximum": 1_000_000},
                "bimonetary_enabled": {"type": "boolean"},
                "savings_goals": {
                    "type": "array",
                    "maxItems": 50,
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "target_cents", "saved_cents", "account_id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "target_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "saved_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                        },
                    },
                },
                "installments": {
                    "type": "array",
                    "maxItems": 100,
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "total_cuotas", "paid_cuotas", "cuota_cents", "account_id", "start_ym"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "total_cuotas": {"type": "integer", "minimum": 1, "maximum": 360},
                            "paid_cuotas": {"type": "integer", "minimum": 0, "maximum": 360},
                            "cuota_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "start_ym": {"type": "string", "pattern": YM_PATTERN},
                            "interest_free": {"type": "boolean"},
                            "interest_rate_pct": {"type": "number", "minimum": 0, "maximum": 1000},
                            "base_price_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "total_financed_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "category": {"type": "string", "maxLength": 60},
                            "day_of_month": {"type": "integer", "minimum": 1, "maximum": 31},
                        },
                    },
                },
                "contacts": {
                    "type": "array",
                    "maxItems": 100,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "name",
                            "alias_or_cbu",
                            "bank",
                            "tag",
                            "notes",
                            "color",
                            "total_sent_cents",
                            "send_count",
                            "last_sent_at",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "kind": {"type": "string", "enum": CONTACT_KINDS_ENUM},
                            "name": {"type": "string", "minLength": 1, "maxLength": 100},
                            "alias_or_cbu": {"type": "string", "maxLength": 120},
                            "bank": {"type": "string", "maxLength": 80},
                            "tag": {"type": "string", "maxLength": 40},
                            "notes": {"type": "string", "maxLength": 300},
                            "color": {"type": "string", "minLength": 3, "maxLength": 32},
                            "total_sent_cents": {
                                "type": "integer",
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "send_count": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
                            "last_sent_at": {"type": ["string", "null"], "maxLength": 64},
                        },
                    },
                },
                "obligations": {
                    "type": "array",
                    "maxItems": 120,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "name",
                            "category",
                            "due_day",
                            "due_date",
                            "amount_cents",
                            "prev_amount_cents",
                            "status",
                            "paid_ym",
                            "account_id",
                            "notes",
                            "history",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 120},
                            "category": {
                                "type": "string",
                                "enum": OBLIGATION_CATEGORIES_ENUM,
                            },
                            "education_subtype": {"type": ["string", "null"], "enum": [*EDUCATION_SUBTYPES_ENUM, None]},
                            "current_installment": {"type": ["integer", "null"], "minimum": 0, "maximum": 600},
                            "total_installments": {"type": ["integer", "null"], "minimum": 0, "maximum": 600},
                            "due_schedule_type": {
                                "type": ["string", "null"],
                                "enum": [
                                    "day_of_month",
                                    "fixed_day",
                                    "nth_weekday",
                                    "nth_business_day",
                                    "business_days_before_eom",
                                    "last_business_day",
                                    "last_day",
                                    "exact_date",
                                    "business_day_1",
                                    "business_day_2",
                                    "business_day_3",
                                    "business_day_4",
                                    "business_day_5",
                                    None,
                                ],
                            },
                            "due_rule": {
                                "type": ["string", "null"],
                                "enum": [
                                    "day_of_month",
                                    "fixed_day",
                                    "nth_weekday",
                                    "nth_business_day",
                                    "business_days_before_eom",
                                    "last_business_day",
                                    "last_day",
                                    "exact_date",
                                    "business_day_1",
                                    "business_day_2",
                                    "business_day_3",
                                    "business_day_4",
                                    "business_day_5",
                                    None,
                                ],
                            },
                            "weekday": {"type": ["integer", "null"], "minimum": 0, "maximum": 6},
                            "week_ordinal": {"type": ["integer", "null"], "enum": [1, 2, 3, 4, -1, None]},
                            "business_day_ordinal": {"type": ["integer", "null"], "minimum": 1, "maximum": 22},
                            "due_business_ordinal": {"type": ["integer", "null"], "minimum": 1, "maximum": 22},
                            "weekend_adjust": {
                                "type": ["string", "null"],
                                "enum": ["none", "prev_business", "next_business", "prev_business_day", "next_business_day", None],
                            },
                            "is_overdue_once": {"type": "boolean"},
                            "overdue_period_ym": {"type": ["string", "null"], "maxLength": 16},
                            "card_id": {"type": ["string", "null"], "maxLength": 64},
                            "due_day": {"type": "integer", "minimum": 1, "maximum": 31},
                            "due_date": {"type": ["string", "null"], "maxLength": 16},
                            "grace_days": {"type": ["integer", "null"], "minimum": 0, "maximum": 30},
                            "month_overrides": {
                                "type": "object",
                                "maxProperties": 60,
                                "additionalProperties": {"type": "string", "pattern": DATE_PATTERN},
                            },
                            "skipped_months": {
                                "type": "array",
                                "maxItems": 60,
                                "items": {"type": "string", "maxLength": 16},
                            },
                            "confirmation_status": {
                                "type": ["string", "null"],
                                "enum": ["scheduled", "pending_confirmation", "confirmed", "skipped", None],
                            },
                            "amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "prev_amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "status": {"type": "string", "enum": ["pending", "paid"]},
                            "paid_ym": {"type": ["string", "null"], "maxLength": 16},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "notes": {"type": "string", "maxLength": 300},
                            "base_amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "apply_taxes": {"type": "boolean"},
                            "tax_pct": {"type": "number", "minimum": 0, "maximum": 500},
                            "tax_lines": {
                                "type": "array",
                                "maxItems": 16,
                                "items": {
                                    "type": "object",
                                    "required": ["name", "rate_pct"],
                                    "additionalProperties": False,
                                    "properties": {
                                        "name": {"type": "string", "minLength": 1, "maxLength": 80},
                                        "rate_pct": {"type": "number", "minimum": 0, "maximum": 500},
                                    },
                                },
                            },
                            "include_in_fixed": {"type": "boolean"},
                            "terminated_after_ym": {"type": ["string", "null"], "maxLength": 16},
                            "is_shared": {"type": "boolean"},
                            "shared_people": {"type": "integer", "minimum": 1, "maximum": 50},
                            "shared_payer_mode": {
                                "type": "string",
                                "enum": ["split_only_mine", "i_pay_collect_others"],
                            },
                            "shared_participants": {
                                "type": "array",
                                "maxItems": 30,
                                "items": {
                                    "type": "object",
                                    "required": ["name", "paid"],
                                    "additionalProperties": False,
                                    "properties": {
                                        "name": {"type": "string", "minLength": 1, "maxLength": 60},
                                        "paid": {"type": "boolean"},
                                    },
                                },
                            },
                            "fx_usd_cents": {"type": ["integer", "null"], "minimum": 0, "maximum": 99_999_999_99},
                            "fx_rate": {"type": ["number", "null"], "minimum": 0, "maximum": 1_000_000},
                            "fx_tax_pct": {"type": ["number", "null"], "minimum": 0, "maximum": 500},
                            "fx_payment_mode": {"type": ["string", "null"], "maxLength": 40},
                            "linked_platform": {"type": ["string", "null"], "maxLength": 80},
                        "platform_id": {"type": ["string", "null"], "maxLength": 64},
                            "tx_id": {"type": ["string", "null"], "maxLength": 64},
                            "history": {
                                "type": "array",
                                "maxItems": 36,
                                "items": {
                                    "type": "object",
                                    "required": ["ym", "amount_cents"],
                                    "additionalProperties": False,
                                    "properties": {
                                        "ym": {"type": "string", "pattern": YM_PATTERN},
                                        "amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                        "paid_at": {"type": ["string", "null"], "maxLength": 64},
                                    },
                                },
                            },
                        },
                    },
                },
                "loans": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": [
                            "id",
                            "entity",
                            "principal_cents",
                            "annual_rate_pct",
                            "monthly_payment_cents",
                            "remaining_balance_cents",
                            "total_installments",
                            "remaining_installments",
                        ],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "entity": {"type": "string", "minLength": 1, "maxLength": 120},
                            "principal_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "annual_rate_pct": {"type": "number", "minimum": 0, "maximum": 10000},
                            "monthly_payment_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "remaining_balance_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "total_installments": {"type": "integer", "minimum": 0, "maximum": 600},
                            "remaining_installments": {"type": "integer", "minimum": 0, "maximum": 600},
                            "flexible_no_installments": {"type": "boolean"},
                            "last_paid_ym": {"type": ["string", "null"], "maxLength": 16},
                            "estimated_end_date": {"type": ["string", "null"], "maxLength": 32},
                            "grace_days": {"type": ["integer", "null"], "minimum": 0, "maximum": 30},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "notes": {"type": "string", "maxLength": 300},
                            "amortization_system": {"type": "string", "enum": LOAN_AMORTIZATION_ENUM},
                            "vehicle_mobile_value_cents": {
                                "type": ["integer", "null"],
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "advanced_pure_installments": {"type": "integer", "minimum": 0, "maximum": 600},
                            "uva_initial_value_cents": {
                                "type": ["integer", "null"],
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "uva_current_value_cents": {
                                "type": ["integer", "null"],
                                "minimum": 0,
                                "maximum": 99_999_999_99,
                            },
                            "principal_uvas": {"type": ["number", "null"], "minimum": 0, "maximum": 100_000_000},
                            "installment_uvas": {"type": ["number", "null"], "minimum": 0, "maximum": 10_000_000},
                            "tna_pct": {"type": ["number", "null"], "minimum": 0, "maximum": 1000},
                            "breakdown": {
                                "type": "object",
                                "additionalProperties": False,
                                "properties": {
                                    "pure_installment_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "insurance_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "admin_fees_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "delivery_fees_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "subscription_right_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "iva_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "ley_25413_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "stamps_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    "custom_items": {
                                        "type": "array",
                                        "maxItems": 20,
                                        "items": {
                                            "type": "object",
                                            "required": ["label", "amount_cents"],
                                            "additionalProperties": False,
                                            "properties": {
                                                "label": {"type": "string", "minLength": 1, "maxLength": 80},
                                                "amount_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                "income_rules": {
                    "type": "object",
                    "additionalProperties": True,
                },
                "payslip_template": {
                    "type": ["object", "null"],
                    "additionalProperties": True,
                },
                "payslip_history": {
                    "type": "object",
                    "additionalProperties": {
                        "type": "object",
                        "additionalProperties": True,
                    },
                },
                "daily_cashflow_logs": {
                    "type": "array",
                    "maxItems": 1500,
                    "items": {
                        "type": "object",
                        "required": ["id", "date", "activity", "gross_cents", "costs_cents", "net_cents"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "date": {"type": "string", "pattern": DATE_PATTERN},
                            "activity": {"type": "string", "minLength": 1, "maxLength": 80},
                            "gross_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "costs_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "net_cents": {"type": "integer", "minimum": -99_999_999_99, "maximum": 99_999_999_99},
                            "cost_breakdown": {"type": "string", "maxLength": 240},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "posting_mode": {"type": "string", "enum": ["net_only", "gross_and_cost", "log_only"]},
                            "notes": {"type": "string", "maxLength": 240},
                            "tx_ids": {
                                "type": "array",
                                "maxItems": 4,
                                "items": {"type": "string", "maxLength": 64},
                            },
                        },
                    },
                },
                "annual_provisions": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "annual_cents"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "annual_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "saved_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "due_month": {"type": "integer", "minimum": 1, "maximum": 12},
                            "category": {"type": "string", "maxLength": 60},
                            "notes": {"type": "string", "maxLength": 240},
                        },
                    },
                },
                "sac_planning": {
                    "type": ["object", "null"],
                    "additionalProperties": True,
                },
                "custom_holidays": {
                    "type": "array",
                    "maxItems": 100,
                    "items": {"type": "string", "pattern": DATE_PATTERN},
                },
                "tithe_reserves": {
                    "type": "array",
                    "maxItems": 500,
                    "items": {
                        "type": "object",
                        "required": ["id", "ym", "amount_cents", "kind", "status"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "ym": {"type": "string", "pattern": r"^\d{4}-\d{2}$"},
                            "amount_cents": {"type": "integer", "minimum": 1, "maximum": 99_999_999_99},
                            "kind": {"type": "string", "enum": ["diezmo", "ofrendas", "primicias", "misiones"]},
                            "status": {"type": "string", "enum": ["reserved", "delivered"]},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "source_label": {"type": "string", "maxLength": 80},
                            "note": {"type": "string", "maxLength": 200},
                            "date": {"type": "string", "pattern": DATE_PATTERN},
                            "delivered_tx_id": {"type": ["string", "null"], "maxLength": 64},
                            "created_at": {"type": "string", "maxLength": 64},
                        },
                    },
                },
                "working_hours_config": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "hours_per_day": {"type": "number", "minimum": 1, "maximum": 24},
                        "days_per_week": {"type": "number", "minimum": 1, "maximum": 7},
                        "monthly_hours_override": {"type": "number", "minimum": 0, "maximum": 744},
                    },
                },
                "dashboard_blocks_visibility": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "show_month_formula": {"type": "boolean"},
                        "show_quick_sheet": {"type": "boolean"},
                        "show_exchange_strip": {"type": "boolean"},
                        "show_goals_summary": {"type": "boolean"},
                    },
                },
                "dollar_history_snapshots": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["ym"],
                        "properties": {
                            "ym": {"type": "string", "pattern": r"^\d{4}-\d{2}$"},
                            "blue": {"type": ["number", "null"], "minimum": 0},
                            "mep": {"type": ["number", "null"], "minimum": 0},
                            "oficial": {"type": ["number", "null"], "minimum": 0},
                            "tarjeta": {"type": ["number", "null"], "minimum": 0},
                        },
                    },
                },
                "migrations": {
                    "type": "object",
                    "additionalProperties": {"type": "boolean"},
                },
                "daily_cap_config": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "cycle_mode": {"type": "string", "enum": ["end_of_month", "weekly", "biweekly", "custom_day"]},
                        "custom_pay_day": {"type": "integer", "minimum": 1, "maximum": 31},
                    },
                },
                "last_used_account_id": {"type": ["string", "null"], "maxLength": 64},
                "shared_debts": {
                    "type": "array",
                    "maxItems": 400,
                    "items": {
                        "type": "object",
                        "required": ["id", "direction", "person", "amount_cents", "status"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "direction": {"type": "string", "enum": ["owed_to_me", "i_owe"]},
                            "person": {"type": "string", "minLength": 1, "maxLength": 80},
                            "contact_id": {"type": ["string", "null"], "maxLength": 64},
                            "business_contact_id": {"type": ["string", "null"], "maxLength": 64},
                            "business_name": {"type": ["string", "null"], "maxLength": 100},
                            "concept": {"type": "string", "maxLength": 160},
                            "amount_cents": {"type": "integer", "minimum": 1, "maximum": 99_999_999_99},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "category": {"type": ["string", "null"], "maxLength": 64},
                            "date": {"type": "string", "pattern": DATE_PATTERN},
                            "due_date": {"type": ["string", "null"], "maxLength": 16},
                            "grace_days": {"type": ["integer", "null"], "minimum": 0, "maximum": 30},
                            "status": {"type": "string", "enum": ["pending", "settled"]},
                            "created_tx_id": {"type": ["string", "null"], "maxLength": 64},
                            "settled_tx_id": {"type": ["string", "null"], "maxLength": 64},
                            "split_group_id": {"type": ["string", "null"], "maxLength": 64},
                            "created_at": {"type": "string", "maxLength": 64},
                        },
                    },
                },
                "stock_inventory": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "categories": {
                            "type": "array",
                            "maxItems": 60,
                            "items": {"type": "string", "minLength": 1, "maxLength": 60},
                        },
                        "categories_by_kind": {
                            "type": "object",
                            "additionalProperties": False,
                            "properties": {
                                "consumable": {
                                    "type": "array",
                                    "maxItems": 60,
                                    "items": {"type": "string", "minLength": 1, "maxLength": 60},
                                },
                                "collection": {
                                    "type": "array",
                                    "maxItems": 60,
                                    "items": {"type": "string", "minLength": 1, "maxLength": 60},
                                },
                                "durable": {
                                    "type": "array",
                                    "maxItems": 60,
                                    "items": {"type": "string", "minLength": 1, "maxLength": 60},
                                },
                                "clothing": {
                                    "type": "array",
                                    "maxItems": 60,
                                    "items": {"type": "string", "minLength": 1, "maxLength": 60},
                                },
                            },
                        },
                        "shopping_manual_items": {
                            "type": "array",
                            "maxItems": 100,
                            "items": {
                                "type": "object",
                                "required": ["id", "name"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "name": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "qty": {"type": "number", "minimum": 0.01, "maximum": 10000},
                                    "est_price": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                    "checked": {"type": "boolean"},
                                },
                            },
                        },
                        "items": {
                            "type": "array",
                            "maxItems": 1200,
                            "items": {
                                "type": "object",
                                "required": ["id", "name", "category", "mode", "total_cost"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "name": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "kind": {"type": "string", "enum": STOCK_KINDS_ENUM},
                                    "category": {"type": "string", "minLength": 1, "maxLength": 60},
                                    "mode": {"type": "string", "enum": STOCK_MODES_ENUM},
                                    "unit_label": {"type": "string", "maxLength": 32},
                                    "initial_qty": {"type": "number", "minimum": 0, "maximum": 1_000_000},
                                    "remaining_qty": {"type": "number", "minimum": 0, "maximum": 1_000_000},
                                    "remaining_pct": {"type": "number", "minimum": 0, "maximum": 100},
                                    "sealed_spares": {"type": "integer", "minimum": 0, "maximum": 10000},
                                    "total_cost": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                    "estimated_value": {"type": ["number", "null"], "minimum": 0, "maximum": 999_999_999},
                                    "replacement_unit_cost": {"type": ["number", "null"], "minimum": 0, "maximum": 999_999_999},
                                    "min_threshold": {"type": "number", "minimum": 0, "maximum": 1_000_000},
                                    "expires_at": {"type": ["string", "null"], "maxLength": 32},
                                    "purchase_date": {"type": ["string", "null"], "maxLength": 32},
                                    "condition": {"type": ["string", "null"], "enum": [*STOCK_CONDITIONS_ENUM, None]},
                                    "notes": {"type": "string", "maxLength": 600},
                                    "linked_entertainment_id": {"type": ["string", "null"], "maxLength": 80},
                                    "valuation_mode": {"type": "string", "enum": STOCK_VALUATION_MODES_ENUM},
                                    "valuation_usd_amount": {"type": ["number", "null"], "minimum": 0, "maximum": 99_999_999},
                                    "valuation_usd_source": {"type": "string", "enum": ["blue", "mep", "oficial"]},
                                    "valuation_condition_mult": {"type": "number", "minimum": 0.05, "maximum": 3.0},
                                    "valuation_updated_at": {"type": ["string", "null"], "maxLength": 32},
                                    "insurance": {
                                        "type": ["object", "null"],
                                        "additionalProperties": False,
                                        "properties": {
                                            "enabled": {"type": "boolean"},
                                            "insurer": {"type": "string", "maxLength": 100},
                                            "cost": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                            "period": {"type": "string", "enum": ["monthly", "annual"]},
                                            "expires_at": {"type": ["string", "null"], "maxLength": 32},
                                            "linked_recurring_id": {"type": ["string", "null"], "maxLength": 64},
                                        },
                                    },
                                    "maintenance_log": {
                                        "type": "array",
                                        "maxItems": 300,
                                        "items": {
                                            "type": "object",
                                            "required": ["id", "date", "concept", "cost"],
                                            "additionalProperties": False,
                                            "properties": {
                                                "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                                "date": {"type": "string", "minLength": 10, "maxLength": 32},
                                                "kind": {"type": "string", "maxLength": 32},
                                                "concept": {"type": "string", "minLength": 1, "maxLength": 160},
                                                "cost": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                                "linked_tx_id": {"type": ["string", "null"], "maxLength": 64},
                                            },
                                        },
                                    },
                                    "next_maintenance_at": {"type": ["string", "null"], "maxLength": 32},
                                    "status": {"type": "string", "enum": STOCK_STATUS_ENUM},
                                    "retired_at": {"type": ["string", "null"], "maxLength": 32},
                                    "retired_reason": {"type": ["string", "null"], "maxLength": 32},
                                    "sold_amount": {"type": ["number", "null"], "minimum": 0, "maximum": 999_999_999},
                                    "sold_tx_id": {"type": ["string", "null"], "maxLength": 64},
                                    "lent_to": {"type": ["string", "null"], "maxLength": 100},
                                    "lent_to_contact_id": {"type": ["string", "null"], "maxLength": 64},
                                    "lent_at": {"type": ["string", "null"], "maxLength": 32},
                                    "warranty_until": {"type": ["string", "null"], "maxLength": 32},
                                    "serial_number": {"type": "string", "maxLength": 120},
                                    "size": {"type": ["string", "null"], "maxLength": 32},
                                    "season": {"type": ["string", "null"], "enum": [*STOCK_CLOTHING_SEASONS_ENUM, None]},
                                    "price_history": {
                                        "type": "array",
                                        "maxItems": 240,
                                        "items": {
                                            "type": "object",
                                            "required": ["date", "unit_price"],
                                            "additionalProperties": False,
                                            "properties": {
                                                "date": {"type": "string", "pattern": DATE_PATTERN},
                                                "unit_price": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                                "qty": {"type": "number", "minimum": 0, "maximum": 1_000_000},
                                            },
                                        },
                                    },
                                    "attachments": {
                                        "type": "array",
                                        "maxItems": 20,
                                        "items": {
                                            "type": "object",
                                            "required": ["id", "name", "rel_path"],
                                            "additionalProperties": False,
                                            "properties": {
                                                "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                                "name": {"type": "string", "minLength": 1, "maxLength": 160},
                                                "rel_path": {"type": "string", "minLength": 1, "maxLength": 240},
                                                "added_at": {"type": "string", "maxLength": 64},
                                            },
                                        },
                                    },
                                    "created_at": {"type": "string", "maxLength": 64},
                                    "updated_at": {"type": "string", "maxLength": 64},
                                },
                            },
                        },
                        "consumption_log": {
                            "type": "array",
                            "maxItems": 3000,
                            "items": {
                                "type": "object",
                                "required": ["date", "item_id", "delta_value", "type"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "maxLength": 64},
                                    "date": {"type": "string", "minLength": 10, "maxLength": 64},
                                    "item_id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "item_name": {"type": "string", "maxLength": 120},
                                    "delta_value": {"type": "number", "minimum": 0, "maximum": 999_999_999},
                                    "delta_qty": {"type": ["number", "null"], "minimum": -1_000_000, "maximum": 1_000_000},
                                    "type": {"type": "string", "enum": STOCK_LOG_TYPES_ENUM},
                                },
                            },
                        },
                    },
                },
                "bank_import_templates": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id", "name"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 100},
                            "delimiter": {"type": "string", "maxLength": 8},
                            "date_col": {"type": "string", "maxLength": 80},
                            "desc_col": {"type": "string", "maxLength": 80},
                            "amount_col": {"type": "string", "maxLength": 80},
                            "debit_col": {"type": "string", "maxLength": 80},
                            "credit_col": {"type": "string", "maxLength": 80},
                            "amount_mode": {"type": "string", "enum": ["single", "debit_credit"]},
                            "date_format": {"type": "string", "maxLength": 32},
                            "skip_rows": {"type": "integer", "minimum": 0, "maximum": 50},
                            "account_id": {"type": ["string", "null"], "maxLength": 64},
                            "updated_at": {"type": "string", "maxLength": 64},
                        },
                    },
                },
                "categorization_rules": {
                    "type": "array",
                    "maxItems": 200,
                    "items": {
                        "type": "object",
                        "required": ["id", "pattern", "category"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "pattern": {"type": "string", "minLength": 1, "maxLength": 120},
                            "match_type": {"type": "string", "enum": ["contains", "startswith", "regex"]},
                            "category": {"type": "string", "enum": TX_CATEGORIES_ENUM},
                            "kind": {"type": ["string", "null"], "enum": ["income", "expense", "any", None]},
                            "active": {"type": "boolean"},
                        },
                    },
                },
                "active_month": {"type": ["string", "null"], "maxLength": 10},
                "monthly_archives": {
                    "type": "array",
                    "maxItems": 240,
                    "items": {
                        "type": "object",
                        "required": ["ym", "opening_balance_cents", "closing_balance_cents", "income_cents", "expense_cents", "net_cents"],
                        "additionalProperties": False,
                        "properties": {
                            "ym": {"type": "string", "minLength": 7, "maxLength": 7},
                            "closed_at": {"type": "string", "maxLength": 40},
                            "opening_balance_cents": {"type": "integer", "minimum": -99_999_999_99, "maximum": 99_999_999_99},
                            "closing_balance_cents": {"type": "integer", "minimum": -99_999_999_99, "maximum": 99_999_999_99},
                            "income_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "expense_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                            "net_cents": {"type": "integer", "minimum": -99_999_999_99, "maximum": 99_999_999_99},
                            "savings_rate": {"type": "integer", "minimum": -1000, "maximum": 1000},
                            "tx_count": {"type": "integer", "minimum": 0, "maximum": 10000},
                            "account_opening": {
                                "type": "object",
                                "additionalProperties": {"type": "integer"},
                            },
                            "account_closing": {
                                "type": "object",
                                "additionalProperties": {"type": "integer"},
                            },
                            "top_categories": {
                                "type": "array",
                                "maxItems": 20,
                                "items": {
                                    "type": "object",
                                    "required": ["id", "total_cents"],
                                    "additionalProperties": False,
                                    "properties": {
                                        "id": {"type": "string", "maxLength": 64},
                                        "name": {"type": "string", "maxLength": 80},
                                        "total_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
                                    },
                                },
                            },
                            "notes": {"type": "string", "maxLength": 2000},
                            "auto_archived": {"type": "boolean"},
                        },
                    },
                },
            },
        },
        "student_workspace": {
            "type": "object",
            "required": ["mode", "internship", "weekly_schedule"],
            "additionalProperties": False,
            "properties": {
                "mode": {"type": "string", "enum": ["general", "student"]},
                "internship": {
                    "type": "object",
                    "required": ["goal_hours", "logs", "weekly_journal"],
                    "additionalProperties": False,
                    "properties": {
                        "goal_hours": {"type": "number", "minimum": 1, "maximum": 5000},
                        "deadline": {"type": ["string", "null"], "maxLength": 32},
                        "institution": {"type": "string", "maxLength": 160},
                        "role_title": {"type": "string", "maxLength": 160},
                        "tutor_default": {"type": "string", "maxLength": 120},
                        "logs": {
                            "type": "array",
                            "maxItems": 500,
                            "items": {
                                "type": "object",
                                "required": ["id", "date", "activity", "hours", "modality"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "date": {"type": "string", "pattern": DATE_PATTERN},
                                    "activity": {"type": "string", "minLength": 1, "maxLength": 240},
                                    "hours": {"type": "number", "minimum": 0.1, "maximum": 24},
                                    "modality": {"type": "string", "enum": ["presencial", "remoto", "hibrido"]},
                                    "tutor": {"type": "string", "maxLength": 120},
                                    "notes": {"type": "string", "maxLength": 500},
                                },
                            },
                        },
                        "weekly_journal": {
                            "type": "array",
                            "maxItems": 200,
                            "items": {
                                "type": "object",
                                "required": ["id", "week_label", "what_i_did", "what_i_learned"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "week_label": {"type": "string", "minLength": 1, "maxLength": 80},
                                    "what_i_did": {"type": "string", "maxLength": 800},
                                    "what_i_learned": {"type": "string", "maxLength": 800},
                                    "difficulties": {"type": "string", "maxLength": 800},
                                    "next_steps": {"type": "string", "maxLength": 800},
                                },
                            },
                        },
                    },
                },
                "weekly_schedule": {
                    "type": "array",
                    "maxItems": 150,
                    "items": {
                        "type": "object",
                        "required": ["id", "day", "start_time", "end_time", "title", "tag"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "day": {"type": "string", "enum": ["lun", "mar", "mie", "jue", "vie", "sab", "dom"]},
                            "start_time": {"type": "string", "pattern": r"^(?:[01]\d|2[0-3]):[0-5]\d$"},
                            "end_time": {"type": "string", "pattern": r"^(?:[01]\d|2[0-3]):[0-5]\d$"},
                            "title": {"type": "string", "minLength": 1, "maxLength": 120},
                            "tag": {"type": "string", "enum": ["cursada", "practica", "estudio", "trabajo", "personal", "descanso"]},
                            "room_or_note": {"type": "string", "maxLength": 160},
                        },
                    },
                },
                "professional": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "overtime_logs": {
                            "type": "array",
                            "maxItems": 400,
                            "items": {
                                "type": "object",
                                "required": ["id", "date", "kind", "hours"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "date": {"type": "string", "pattern": DATE_PATTERN},
                                    "kind": {"type": "string", "enum": ["extra", "guardia"]},
                                    "hours": {"type": "number", "minimum": 0.1, "maximum": 48},
                                    "rate_note": {"type": "string", "maxLength": 120},
                                    "notes": {"type": "string", "maxLength": 300},
                                },
                            },
                        },
                        "meetings_log": {
                            "type": "array",
                            "maxItems": 300,
                            "items": {
                                "type": "object",
                                "required": ["id", "date", "person", "topic"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "date": {"type": "string", "pattern": DATE_PATTERN},
                                    "person": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "topic": {"type": "string", "minLength": 1, "maxLength": 200},
                                    "feedback": {"type": "string", "maxLength": 600},
                                    "action_items": {"type": "string", "maxLength": 600},
                                },
                            },
                        },
                        "okrs": {
                            "type": "array",
                            "maxItems": 120,
                            "items": {
                                "type": "object",
                                "required": ["id", "quarter", "objective", "key_result", "progress_pct"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "quarter": {"type": "string", "minLength": 1, "maxLength": 32},
                                    "objective": {"type": "string", "minLength": 1, "maxLength": 200},
                                    "key_result": {"type": "string", "minLength": 1, "maxLength": 240},
                                    "progress_pct": {"type": "number", "minimum": 0, "maximum": 100},
                                },
                            },
                        },
                        "certifications": {
                            "type": "array",
                            "maxItems": 200,
                            "items": {
                                "type": "object",
                                "required": ["id", "title", "done"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "title": {"type": "string", "minLength": 1, "maxLength": 180},
                                    "provider": {"type": "string", "maxLength": 120},
                                    "target_date": {"type": ["string", "null"], "maxLength": 32},
                                    "done": {"type": "boolean"},
                                },
                            },
                        },
                        "work_schedule": {
                            "type": "array",
                            "maxItems": 120,
                            "items": {
                                "type": "object",
                                "required": ["id", "day", "start_time", "end_time", "title", "modality"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "day": {"type": "string", "enum": ["lun", "mar", "mie", "jue", "vie", "sab", "dom"]},
                                    "start_time": {"type": "string", "pattern": r"^(?:[01]\d|2[0-3]):[0-5]\d$"},
                                    "end_time": {"type": "string", "pattern": r"^(?:[01]\d|2[0-3]):[0-5]\d$"},
                                    "title": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "modality": {"type": "string", "enum": ["oficina", "remoto", "hibrido", "guardia"]},
                                    "area": {"type": "string", "maxLength": 140},
                                },
                            },
                        },
                        "work_contacts": {
                            "type": "array",
                            "maxItems": 200,
                            "items": {
                                "type": "object",
                                "required": ["id", "name", "role"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "name": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "role": {"type": "string", "minLength": 1, "maxLength": 120},
                                    "team": {"type": "string", "maxLength": 120},
                                    "contact": {"type": "string", "maxLength": 160},
                                    "hours_note": {"type": "string", "maxLength": 180},
                                },
                            },
                        },
                    },
                },
                "extracurricular": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "goal_hours": {"type": "number", "minimum": 1, "maximum": 5000},
                        "categories": {
                            "type": "array",
                            "maxItems": 40,
                            "items": {
                                "type": "object",
                                "required": ["id", "name", "max_hours"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "name": {"type": "string", "minLength": 1, "maxLength": 100},
                                    "max_hours": {"type": "number", "minimum": 0, "maximum": 5000},
                                    "color": {"type": "string", "maxLength": 32},
                                },
                            },
                        },
                        "logs": {
                            "type": "array",
                            "maxItems": 500,
                            "items": {
                                "type": "object",
                                "required": ["id", "date", "category_id", "title", "hours"],
                                "additionalProperties": False,
                                "properties": {
                                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "date": {"type": "string", "pattern": DATE_PATTERN},
                                    "category_id": {"type": "string", "minLength": 1, "maxLength": 64},
                                    "title": {"type": "string", "minLength": 1, "maxLength": 200},
                                    "hours": {"type": "number", "minimum": 0.1, "maximum": 24},
                                    "notes": {"type": "string", "maxLength": 400},
                                },
                            },
                        },
                    },
                },
                "directory": {
                    "type": "array",
                    "maxItems": 200,
                    "items": {
                        "type": "object",
                        "required": ["id", "name", "role"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "minLength": 1, "maxLength": 120},
                            "role": {"type": "string", "enum": ["tutor", "profesor", "companero"]},
                            "subject": {"type": "string", "maxLength": 140},
                            "contact": {"type": "string", "maxLength": 160},
                            "notes": {"type": "string", "maxLength": 300},
                        },
                    },
                },
            },
        },
        "ledger": {
            "type": "array",
            "maxItems": 50000,
            "items": {
                "type": "object",
                "required": [
                    "id",
                    "ts",
                    "type",
                    "refId",
                    "cycleKey",
                    "xp",
                    "credits",
                    "energy",
                    "attribute",
                    "created_at",
                    "updated_at",
                    "revision",
                    "deleted_at",
                    "origin_device_id",
                ],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "pattern": UUID_PATTERN},
                    "ts": {"type": "string", "minLength": 10, "maxLength": 64},
                    "type": {"type": "string", "minLength": 1, "maxLength": 80},
                    "refId": {"type": "string", "minLength": 1, "maxLength": 120},
                    "cycleKey": {"type": "string", "maxLength": 64},
                    "xp": {"type": "integer", "minimum": -100000, "maximum": 100000},
                    "credits": {"type": "integer", "minimum": -1_000_000, "maximum": 1_000_000},
                    "energy": {"type": "integer", "minimum": -1000, "maximum": 1000},
                    "attribute": {"type": ["string", "null"], "enum": [*ATTRIBUTES_ENUM, None]},
                    **SYNC_PROPERTIES,
                },
            },
        },
    },
}

CODEX_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "required": [
        "schema_version",
        "encryption",
        "id",
        "slug",
        "title",
        "description",
        "eras",
        "entities",
        "created_at",
        "updated_at",
        "revision",
        "deleted_at",
        "origin_device_id",
    ],
    "additionalProperties": False,
    "properties": {
        "schema_version": {"type": "integer", "const": SCHEMA_VERSION},
        "encryption": ENCRYPTION_SUBSCHEMA,
        "id": {"type": "string", "pattern": UUID_PATTERN},
        "slug": {"type": "string", "minLength": 1, "maxLength": 80},
        "title": {"type": "string", "minLength": 1, "maxLength": 200},
        "description": {"type": "string", "maxLength": 2000},
        "eras": {
            "type": "array",
            "maxItems": 50,
            "items": {"type": "string", "minLength": 1, "maxLength": 100},
        },
        "schema_preset": {"type": ["string", "null"], "maxLength": 60},
        "categories": {
            "type": "array",
            "maxItems": 30,
            "items": {"type": "string", "minLength": 1, "maxLength": 60},
        },
        "custom_fields": {
            "type": "array",
            "maxItems": 30,
            "items": {
                "type": "object",
                "required": ["key", "label", "default_value"],
                "additionalProperties": False,
                "properties": {
                    "key": {"type": "string", "minLength": 1, "maxLength": 80},
                    "label": {"type": "string", "minLength": 1, "maxLength": 80},
                    "default_value": {"type": "string", "maxLength": 200},
                },
            },
        },
        "node_positions": {
            "type": "object",
            "additionalProperties": {
                "type": "object",
                "required": ["x", "y"],
                "additionalProperties": False,
                "properties": {
                    "x": {"type": "number", "minimum": -20000, "maximum": 20000},
                    "y": {"type": "number", "minimum": -20000, "maximum": 20000},
                },
            },
        },
        "entities": {
            "type": "array",
            "maxItems": 5000,
            "items": {
                "type": "object",
                "required": [
                    "id",
                    "code",
                    "type",
                    "name",
                    "subtitle",
                    "era",
                    "faction_id",
                    "portrait",
                    "tabs",
                    "attributes",
                    "stats",
                    "relations",
                    "created_at",
                    "updated_at",
                    "revision",
                    "deleted_at",
                    "origin_device_id",
                ],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "pattern": UUID_PATTERN},
                    "code": {"type": "string", "minLength": 1, "maxLength": 32},
                    "type": {"type": "string", "enum": CODEX_ENTITY_TYPES_ENUM},
                    "category": {"type": ["string", "null"], "maxLength": 60},
                    "name": {"type": "string", "minLength": 1, "maxLength": 200},
                    "subtitle": {"type": "string", "maxLength": 200},
                    "era": {"type": "string", "maxLength": 100},
                    "faction_id": {"type": ["string", "null"], "maxLength": 64},
                    "portrait": {"type": "string"},
                    "tabs": {
                        "type": "object",
                        "required": ["summary", "history", "classified"],
                        "additionalProperties": False,
                        "properties": {
                            "summary": {"type": "string", "maxLength": 250000},
                            "history": {"type": "string", "maxLength": 250000},
                            "classified": {"type": "string", "maxLength": 250000},
                        },
                    },
                    "attributes": {
                        "type": "array",
                        "maxItems": 60,
                        "items": {
                            "type": "object",
                            "required": ["key", "value"],
                            "additionalProperties": False,
                            "properties": {
                                "key": {"type": "string", "minLength": 1, "maxLength": 80},
                                "value": {"type": "string", "maxLength": 200},
                            },
                        },
                    },
                    "stats": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "object",
                            "required": ["label", "value"],
                            "additionalProperties": False,
                            "properties": {
                                "label": {"type": "string", "minLength": 1, "maxLength": 60},
                                "value": {"type": "integer", "minimum": 0, "maximum": 100},
                            },
                        },
                    },
                    "relations": {
                        "type": "array",
                        "maxItems": 100,
                        "items": {
                            "type": "object",
                            "required": ["target_id", "type", "note"],
                            "additionalProperties": False,
                            "properties": {
                                "target_id": {"type": "string", "pattern": UUID_PATTERN},
                                "type": {"type": "string", "minLength": 1, "maxLength": 60},
                                "note": {"type": "string", "maxLength": 200},
                            },
                        },
                    },
                    **SYNC_PROPERTIES,
                },
            },
        },
        **SYNC_PROPERTIES,
    },
}

COMMAND_STATE_SCHEMA["properties"]["treasury_profiles"] = {
    "type": "object",
    "required": ["active_id", "items"],
    "additionalProperties": False,
    "properties": {
        "active_id": {"type": "string", "minLength": 1, "maxLength": 64},
        "items": {
            "type": "array",
            "minItems": 1,
            "maxItems": 20,
            "items": {
                "type": "object",
                "required": ["id", "name", "icon", "color", "is_default", "data"],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                    "name": {"type": "string", "minLength": 1, "maxLength": 60},
                    "icon": {"type": "string", "maxLength": 24},
                    "color": {"type": "string", "minLength": 3, "maxLength": 32},
                    "is_default": {"type": "boolean"},
                    "data": copy.deepcopy(COMMAND_STATE_SCHEMA["properties"]["treasury"]),
                },
            },
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["media_tracker"] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "initialized": {"type": "boolean"},
        "items": {
            "type": "array",
            "maxItems": 2000,
            "items": {"type": "object"},
        },
        "platforms": {
            "type": "array",
            "maxItems": 200,
            "items": {"type": "string", "maxLength": 120},
        },
        "genres": {
            "type": "array",
            "maxItems": 200,
            "items": {"type": "string", "maxLength": 120},
        },
        "custom_kinds": {"type": "object"},
        "roulette_lists": {
            "type": "array",
            "maxItems": 100,
            "items": {"type": "object"},
        },
        "roulette_history": {
            "type": "array",
            "maxItems": 50,
            "items": {"type": "object"},
        },
        "consumption_log": {
            "type": "array",
            "maxItems": 4000,
            "items": {
                "type": "object",
                "required": ["date", "amount"],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "maxLength": 64},
                    "date": {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"},
                    "amount": {"type": "number", "minimum": 0.1, "maximum": 10000},
                    "unit": {"type": "string", "maxLength": 32},
                    "platform_id": {"type": ["string", "null"], "maxLength": 64},
                    "platform_name": {"type": ["string", "null"], "maxLength": 100},
                    "media_id": {"type": ["string", "null"], "maxLength": 64},
                    "title": {"type": ["string", "null"], "maxLength": 160},
                },
            },
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["shared_platforms"] = {
    "type": "array",
    "maxItems": 200,
    "items": {
        "type": "object",
        "required": ["id", "name"],
        "additionalProperties": False,
        "properties": {
            "id": {"type": "string", "minLength": 1, "maxLength": 64},
            "name": {"type": "string", "minLength": 1, "maxLength": 100},
            "kind": {"type": "string", "maxLength": 40},
            "color": {"type": "string", "maxLength": 32},
            "created_at": {"type": "string", "maxLength": 64},
            "updated_at": {"type": "string", "maxLength": 64},
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["contacts"] = {
    "type": "array",
    "maxItems": 400,
    "items": {
        "type": "object",
        "required": ["id", "kind", "name"],
        "additionalProperties": False,
        "properties": {
            "id": {"type": "string", "minLength": 1, "maxLength": 64},
            "kind": {"type": "string", "enum": CONTACT_KINDS_ENUM},
            "name": {"type": "string", "minLength": 1, "maxLength": 100},
            "nickname": {"type": "string", "maxLength": 60},
            "category": {"type": "string", "maxLength": 60},
            "phone": {"type": "string", "maxLength": 80},
            "birthday": {"type": "string", "maxLength": 32},
            "alias_or_cbu": {"type": "string", "maxLength": 120},
            "bank": {"type": "string", "maxLength": 80},
            "address": {"type": "string", "maxLength": 160},
            "role": {"type": "string", "maxLength": 80},
            "company": {"type": "string", "maxLength": 100},
            "agreements": {"type": "string", "maxLength": 400},
            "joint_projects": {"type": "string", "maxLength": 200},
            "notes": {"type": "string", "maxLength": 500},
            "color": {"type": "string", "minLength": 3, "maxLength": 32},
            "total_sent_cents": {"type": "integer", "minimum": 0, "maximum": 99_999_999_99},
            "send_count": {"type": "integer", "minimum": 0, "maximum": 1_000_000},
            "last_sent_at": {"type": ["string", "null"], "maxLength": 64},
            "created_at": {"type": "string", "maxLength": 64},
            "updated_at": {"type": "string", "maxLength": 64},
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["board_games"] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "items": {
            "type": "array",
            "maxItems": 500,
            "items": {
                "type": "object",
                "required": ["id", "name", "status"],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                    "name": {"type": "string", "minLength": 1, "maxLength": 120},
                    "status": {"type": "string", "enum": BOARDGAME_STATUS_ENUM},
                    "min_players": {"type": "integer", "minimum": 1, "maximum": 50},
                    "max_players": {"type": "integer", "minimum": 1, "maximum": 50},
                    "duration_min": {"type": "integer", "minimum": 1, "maximum": 1440},
                    "complexity": {"type": "string", "maxLength": 40},
                    "mechanic": {"type": "string", "maxLength": 120},
                    "expansions": {"type": "string", "maxLength": 400},
                    "box_image": {"type": "string", "maxLength": 500_000},
                    "rating": {"type": "number", "minimum": 0, "maximum": 10},
                    "house_rules": {"type": "string", "maxLength": 2000},
                    "rule_sets": {
                        "type": "array",
                        "maxItems": 20,
                        "items": {
                            "type": "object",
                            "required": ["id", "name", "text"],
                            "additionalProperties": False,
                            "properties": {
                                "id": {"type": "string", "minLength": 1, "maxLength": 64},
                                "name": {"type": "string", "minLength": 1, "maxLength": 80},
                                "text": {"type": "string", "maxLength": 4000},
                            },
                        },
                    },
                    "lent_to_contact_id": {"type": ["string", "null"], "maxLength": 64},
                    "lent_to": {"type": ["string", "null"], "maxLength": 100},
                    "lent_at": {"type": ["string", "null"], "maxLength": 32},
                    "linked_stock_id": {"type": ["string", "null"], "maxLength": 64},
                    "paid_price": {"type": ["number", "null"], "minimum": 0, "maximum": 999_999_999},
                    "plays_count": {"type": "integer", "minimum": 0, "maximum": 100_000},
                    "created_at": {"type": "string", "maxLength": 64},
                    "updated_at": {"type": "string", "maxLength": 64},
                },
            },
        },
        "matches": {
            "type": "array",
            "maxItems": 2000,
            "items": {
                "type": "object",
                "required": ["id", "game_name", "date", "mode", "players"],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                    "game_id": {"type": ["string", "null"], "maxLength": 64},
                    "game_name": {"type": "string", "minLength": 1, "maxLength": 120},
                    "date": {"type": "string", "pattern": DATE_PATTERN},
                    "mode": {"type": "string", "enum": BOARDGAME_MATCH_MODES_ENUM},
                    "win_condition": {"type": "string", "enum": ["highest", "lowest"]},
                    "players": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 30,
                        "items": {
                            "type": "object",
                            "required": ["name"],
                            "additionalProperties": False,
                            "properties": {
                                "contact_id": {"type": ["string", "null"], "maxLength": 64},
                                "name": {"type": "string", "minLength": 1, "maxLength": 80},
                                "score": {"type": ["number", "null"], "minimum": -1_000_000, "maximum": 1_000_000},
                                "is_winner": {"type": "boolean"},
                            },
                        },
                    },
                    "notes": {"type": "string", "maxLength": 600},
                    "duration_min": {"type": ["integer", "null"], "minimum": 0, "maximum": 1440},
                    "created_at": {"type": "string", "maxLength": 64},
                },
            },
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["cv_studio"] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "active_version_id": {"type": ["string", "null"], "maxLength": 64},
        "master_profile": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "full_name": {"type": "string", "maxLength": 120},
                "headline": {"type": "string", "maxLength": 180},
                "email": {"type": "string", "maxLength": 140},
                "phone": {"type": "string", "maxLength": 60},
                "location": {"type": "string", "maxLength": 120},
                "links": {
                    "type": "array",
                    "maxItems": 12,
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "maxLength": 64},
                            "label": {"type": "string", "maxLength": 60},
                            "url": {"type": "string", "maxLength": 300},
                        },
                    },
                },
                "photo_b64": {"type": "string", "maxLength": 1_200_000},
                "summary": {"type": "string", "maxLength": 2000},
                "education": {
                    "type": "array",
                    "maxItems": 40,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "institution": {"type": "string", "maxLength": 140},
                            "degree": {"type": "string", "maxLength": 160},
                            "start_date": {"type": "string", "maxLength": 32},
                            "end_date": {"type": "string", "maxLength": 32},
                            "is_current": {"type": "boolean"},
                            "location": {"type": "string", "maxLength": 100},
                            "details": {"type": "string", "maxLength": 1200},
                        },
                    },
                },
                "experience": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "company": {"type": "string", "maxLength": 140},
                            "role": {"type": "string", "maxLength": 160},
                            "start_date": {"type": "string", "maxLength": 32},
                            "end_date": {"type": "string", "maxLength": 32},
                            "is_current": {"type": "boolean"},
                            "location": {"type": "string", "maxLength": 100},
                            "bullets": {"type": "string", "maxLength": 2500},
                        },
                    },
                },
                "projects": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "maxLength": 160},
                            "role": {"type": "string", "maxLength": 120},
                            "date": {"type": "string", "maxLength": 40},
                            "is_current": {"type": "boolean"},
                            "url": {"type": "string", "maxLength": 300},
                            "description": {"type": "string", "maxLength": 1600},
                        },
                    },
                },
                "certifications": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "maxLength": 160},
                            "issuer": {"type": "string", "maxLength": 120},
                            "date": {"type": "string", "maxLength": 40},
                            "credential": {"type": "string", "maxLength": 200},
                        },
                    },
                },
                "skills": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "category": {"type": "string", "maxLength": 80},
                            "items": {"type": "string", "maxLength": 600},
                        },
                    },
                },
                "languages": {
                    "type": "array",
                    "maxItems": 20,
                    "items": {
                        "type": "object",
                        "required": ["id"],
                        "additionalProperties": False,
                        "properties": {
                            "id": {"type": "string", "minLength": 1, "maxLength": 64},
                            "name": {"type": "string", "maxLength": 60},
                            "level": {"type": "string", "maxLength": 60},
                        },
                    },
                },
            },
        },
        "versions": {
            "type": "array",
            "maxItems": 30,
            "items": {
                "type": "object",
                "required": ["id", "name", "template"],
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "minLength": 1, "maxLength": 64},
                    "name": {"type": "string", "minLength": 1, "maxLength": 120},
                    "template": {"type": "string", "enum": CV_TEMPLATES_ENUM},
                    "accent_color": {"type": "string", "maxLength": 24},
                    "show_photo": {"type": "boolean"},
                    "photo_grayscale": {"type": "boolean"},
                    "show_location": {"type": "boolean"},
                    "date_layout": {"type": "string", "enum": CV_DATE_LAYOUTS_ENUM},
                    "column_map": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": {s: {"type": "string", "enum": ["left", "right"]} for s in CV_SECTIONS_ENUM},
                    },
                    "section_order": {
                        "type": "array",
                        "maxItems": 10,
                        "items": {"type": "string", "enum": CV_SECTIONS_ENUM},
                    },
                    "selected_ids": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": {
                            "education": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                            "experience": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                            "projects": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                            "certifications": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                            "skills": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                            "languages": {"type": "array", "items": {"type": "string", "maxLength": 64}},
                        },
                    },
                    "custom_headline": {"type": "string", "maxLength": 180},
                    "custom_summary": {"type": "string", "maxLength": 2000},
                    "updated_at": {"type": "string", "maxLength": 64},
                },
            },
        },
    },
}

COMMAND_STATE_SCHEMA["properties"]["vault_documents"] = {
    "type": "array",
    "maxItems": 500,
    "items": {
        "type": "object",
        "required": ["id", "title", "category"],
        "additionalProperties": False,
        "properties": {
            "id": {"type": "string", "minLength": 1, "maxLength": 64},
            "title": {"type": "string", "minLength": 1, "maxLength": 160},
            "category": {"type": "string", "enum": VAULT_DOC_CATEGORIES_ENUM},
            "doc_number": {"type": "string", "maxLength": 120},
            "issued_at": {"type": ["string", "null"], "pattern": r"^(?:|\d{4}-\d{2}-\d{2})$"},
            "expires_at": {"type": ["string", "null"], "pattern": r"^(?:|\d{4}-\d{2}-\d{2})$"},
            "notes": {"type": "string", "maxLength": 2000},
            "attachment_rel": {"type": ["string", "null"], "maxLength": 240},
            "attachment_name": {"type": ["string", "null"], "maxLength": 180},
            "attachment_mime": {"type": ["string", "null"], "maxLength": 60},
            "linked_stock_id": {"type": ["string", "null"], "maxLength": 64},
            "linked_cv_item_id": {"type": ["string", "null"], "maxLength": 64},
            "created_at": {"type": "string", "maxLength": 64},
            "updated_at": {"type": "string", "maxLength": 64},
        },
    },
}

_CONFIG_VALIDATOR = Draft202012Validator(CONFIG_SCHEMA)
_COMMAND_VALIDATOR = Draft202012Validator(COMMAND_STATE_SCHEMA)
_CODEX_VALIDATOR = Draft202012Validator(CODEX_SCHEMA)


def _run_validator(validator: Draft202012Validator, data: Any, label: str) -> None:
    errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))
    if errors:
        first: ValidationError = errors[0]
        loc = ".".join(str(p) for p in first.path) or "<root>"
        raise SchemaValidationError(f"{label} inválido en '{loc}': {first.message}")


def validate_config(data: Any) -> None:
    _run_validator(_CONFIG_VALIDATOR, data, "Config")


def validate_command_state(data: Any) -> None:
    _run_validator(_COMMAND_VALIDATOR, data, "CommandState")
    if isinstance(data, dict):
        tr = data.get("treasury")
        if isinstance(tr, dict) and isinstance(tr.get("obligations"), list):
            curr_ym = datetime.now().astimezone().strftime("%Y-%m")
            for idx, ob in enumerate(tr["obligations"]):
                if isinstance(ob, dict) and ob.get("is_overdue_once") is True:
                    period = str(ob.get("overdue_period_ym") or "").strip()
                    if not re.match(r"^\d{4}-\d{2}$", period) or period >= curr_ym:
                        raise SchemaValidationError(
                            f"CommandState inválido en 'treasury.obligations.{idx}.overdue_period_ym': "
                            f"una boleta Adeudada debe indicar un período YYYY-MM estrictamente anterior al mes actual ({curr_ym})."
                        )


def validate_codex(data: Any) -> None:
    _run_validator(_CODEX_VALIDATOR, data, "Codex")


def prune_unknown_fields(data: Any, schema: dict[str, Any]) -> Any:
    """Elimina recursivamente campos desconocidos según las propiedades permitidas del esquema."""
    if isinstance(data, dict) and schema.get("type") == "object":
        props = schema.get("properties")
        add_props = schema.get("additionalProperties", True)
        if isinstance(props, dict) and add_props is False:
            cleaned: dict[str, Any] = {}
            for k, v in data.items():
                if k in props:
                    cleaned[k] = prune_unknown_fields(v, props[k])
            return cleaned
        if isinstance(add_props, dict):
            cleaned_map: dict[str, Any] = {}
            for k, v in data.items():
                if isinstance(props, dict) and k in props:
                    cleaned_map[k] = prune_unknown_fields(v, props[k])
                else:
                    cleaned_map[k] = prune_unknown_fields(v, add_props)
            return cleaned_map
    elif isinstance(data, list) and schema.get("type") == "array":
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            return [prune_unknown_fields(item, item_schema) for item in data]
    return data


def _ensure_sync_entity(entity: dict[str, Any], device_id: str, stamp: str) -> None:
    if not is_valid_uuid(entity.get("id")):
        entity["id"] = new_uuid()
    entity.setdefault("created_at", stamp)
    entity.setdefault("updated_at", stamp)
    if not isinstance(entity.get("revision"), int) or entity["revision"] < 1:
        entity["revision"] = 1
    if "deleted_at" not in entity:
        entity["deleted_at"] = None
    entity.setdefault("origin_device_id", device_id)


def ensure_treasury_v7_defaults(treasury: dict[str, Any]) -> bool:
    """Completa defaults v7 en treasury (contacts e installments) de forma idempotente."""
    changed = False
    if treasury.get("layout_mode") not in FINANCE_LAYOUT_MODES_ENUM:
        treasury["layout_mode"] = "bento"
        changed = True
    if not isinstance(treasury.get("contacts"), list):
        treasury["contacts"] = []
        changed = True
    else:
        for contact in treasury["contacts"]:
            if not isinstance(contact, dict):
                continue
            for key, default_val in (
                ("alias_or_cbu", ""),
                ("bank", ""),
                ("tag", ""),
                ("notes", ""),
                ("color", "#38BDF8"),
                ("total_sent_cents", 0),
                ("send_count", 0),
                ("last_sent_at", None),
            ):
                if key not in contact:
                    contact[key] = default_val
                    changed = True

    installments = treasury.get("installments")
    if isinstance(installments, list):
        for inst in installments:
            if not isinstance(inst, dict):
                continue
            cuota_cents = max(0, int(inst.get("cuota_cents", 0) or 0))
            total_cuotas = max(1, int(inst.get("total_cuotas", 1) or 1))
            total_default = min(99_999_999_99, cuota_cents * total_cuotas)
            if "interest_free" not in inst:
                inst["interest_free"] = True
                changed = True
            if "interest_rate_pct" not in inst:
                inst["interest_rate_pct"] = 0.0
                changed = True
            if "base_price_cents" not in inst:
                inst["base_price_cents"] = total_default
                changed = True
            if "total_financed_cents" not in inst:
                inst["total_financed_cents"] = total_default
                changed = True
            if "category" not in inst:
                inst["category"] = "general"
                changed = True
            if "day_of_month" not in inst:
                inst["day_of_month"] = 10
                changed = True

    recurring = treasury.get("recurring_items")
    if isinstance(recurring, list):
        for rec in recurring:
            if not isinstance(rec, dict):
                continue
            if rec.get("schedule_type") not in {
                "daily",
                "weekly",
                "biweekly",
                "day_of_month",
                "nth_weekday",
                "nth_business_day",
                "last_day",
                "last_business_day",
                "bimonthly",
                "quarterly",
                "yearly",
            }:
                rec["schedule_type"] = "day_of_month"
                changed = True
            if not isinstance(rec.get("weekday"), int) or isinstance(rec.get("weekday"), bool) or not (0 <= rec["weekday"] <= 6):
                rec["weekday"] = 0
                changed = True
            if rec.get("week_ordinal") not in {1, 2, 3, 4, -1} or isinstance(rec.get("week_ordinal"), bool):
                rec["week_ordinal"] = 1
                changed = True
            if rec.get("weekend_adjust") not in {"none", "prev_business", "next_business"}:
                rec["weekend_adjust"] = "none"
                changed = True

    if not isinstance(treasury.get("obligations"), list):
        treasury["obligations"] = []
        changed = True
    else:
        for ob in treasury["obligations"]:
            if not isinstance(ob, dict):
                continue
            if ob.get("category") not in set(OBLIGATION_CATEGORIES_ENUM):
                ob["category"] = "servicio"
                changed = True
            if ob.get("status") not in {"pending", "paid"}:
                ob["status"] = "pending"
                changed = True
            for key, default_val in (
                ("due_day", 10),
                ("due_date", None),
                ("amount_cents", 0),
                ("prev_amount_cents", 0),
                ("paid_ym", None),
                ("account_id", None),
                ("notes", ""),
                ("history", []),
            ):
                if key not in ob:
                    ob[key] = default_val
                    changed = True
    if not isinstance(treasury.get("loans"), list):
        treasury["loans"] = []
        changed = True
    if not isinstance(treasury.get("income_rules"), dict):
        treasury["income_rules"] = copy.deepcopy(DEFAULT_INCOME_RULES)
        changed = True
    else:
        for cls_key, cls_def in DEFAULT_INCOME_RULES.items():
            if cls_key not in treasury["income_rules"]:
                treasury["income_rules"][cls_key] = copy.deepcopy(cls_def)
                changed = True
            elif isinstance(treasury["income_rules"].get(cls_key), dict) and isinstance(cls_def, dict):
                if "tithe_basis" in cls_def and treasury["income_rules"][cls_key].get("tithe_basis") not in ("net", "gross"):
                    treasury["income_rules"][cls_key]["tithe_basis"] = cls_def["tithe_basis"]
                    changed = True
    if not isinstance(treasury.get("payslip_history"), dict):
        treasury["payslip_history"] = {}
        changed = True
    if not isinstance(treasury.get("daily_cashflow_logs"), list):
        treasury["daily_cashflow_logs"] = []
        changed = True
    if not isinstance(treasury.get("annual_provisions"), list):
        treasury["annual_provisions"] = []
        changed = True
    if not isinstance(treasury.get("custom_holidays"), list):
        treasury["custom_holidays"] = []
        changed = True
    if not isinstance(treasury.get("tithe_reserves"), list):
        treasury["tithe_reserves"] = []
        changed = True
    if not isinstance(treasury.get("working_hours_config"), dict):
        treasury["working_hours_config"] = {
            "hours_per_day": 8.0,
            "days_per_week": 5.0,
            "monthly_hours_override": 0.0,
        }
        changed = True
    if not isinstance(treasury.get("dashboard_blocks_visibility"), dict):
        treasury["dashboard_blocks_visibility"] = {
            "show_month_formula": True,
            "show_quick_sheet": False,
            "show_exchange_strip": True,
            "show_goals_summary": True,
        }
        changed = True
    else:
        for vis_k, vis_def in (
            ("show_month_formula", True),
            ("show_quick_sheet", False),
            ("show_exchange_strip", True),
            ("show_goals_summary", True),
        ):
            if not isinstance(treasury["dashboard_blocks_visibility"].get(vis_k), bool):
                treasury["dashboard_blocks_visibility"][vis_k] = vis_def
                changed = True
    if not isinstance(treasury.get("dollar_history_snapshots"), list):
        treasury["dollar_history_snapshots"] = []
        changed = True
    if not isinstance(treasury.get("migrations"), dict):
        treasury["migrations"] = {}
        changed = True
    # Normalizar layout_mode heredado (Diseño A/B/C eliminados -> único estándar Bento limpio tipo Dólar)
    if treasury.get("layout_mode") != "bento":
        treasury["layout_mode"] = "bento"
        changed = True
    if not isinstance(treasury.get("daily_cap_config"), dict):
        treasury["daily_cap_config"] = {"cycle_mode": "end_of_month", "custom_pay_day": 1}
        changed = True
    else:
        if treasury["daily_cap_config"].get("cycle_mode") not in {"end_of_month", "weekly", "biweekly", "custom_day"}:
            treasury["daily_cap_config"]["cycle_mode"] = "end_of_month"
            changed = True
        cpd = treasury["daily_cap_config"].get("custom_pay_day")
        if not isinstance(cpd, int) or not (1 <= cpd <= 31):
            treasury["daily_cap_config"]["custom_pay_day"] = 1
            changed = True
    if not isinstance(treasury.get("shared_debts"), list):
        treasury["shared_debts"] = []
        changed = True
    if "last_used_account_id" not in treasury:
        treasury["last_used_account_id"] = None
        changed = True
    if not isinstance(treasury.get("stock_inventory"), dict):
        treasury["stock_inventory"] = {
            "items": [],
            "consumption_log": [],
            "categories": list(DEFAULT_STOCK_CATEGORIES),
            "categories_by_kind": copy.deepcopy(DEFAULT_STOCK_CATEGORIES_BY_KIND),
        }
        changed = True
    else:
        sinv = treasury["stock_inventory"]
        if not isinstance(sinv.get("items"), list):
            sinv["items"] = []
            changed = True
        if not isinstance(sinv.get("consumption_log"), list):
            sinv["consumption_log"] = []
            changed = True
        if not isinstance(sinv.get("categories"), list) or len(sinv["categories"]) == 0:
            sinv["categories"] = list(DEFAULT_STOCK_CATEGORIES)
            changed = True
        if not isinstance(sinv.get("categories_by_kind"), dict):
            sinv["categories_by_kind"] = copy.deepcopy(DEFAULT_STOCK_CATEGORIES_BY_KIND)
            changed = True
        else:
            for k_sub, def_list in DEFAULT_STOCK_CATEGORIES_BY_KIND.items():
                if not isinstance(sinv["categories_by_kind"].get(k_sub), list) or len(sinv["categories_by_kind"][k_sub]) == 0:
                    sinv["categories_by_kind"][k_sub] = list(def_list)
                    changed = True

        # Migración retrocompatible v2: clasificar ítems heredados sin `kind` (ej. Libro / Juegos de mesa -> collection)
        col_kw = (
            "libro", "libros", "manga", "cómic", "comic", "juego de mesa", "juegos de mesa",
            "videojuego", "videojuegos", "coleccion", "colección", "boardgame", "tomo", "vol ", "vol.",
            "novela", "kaguya", "edición", "figura",
        )
        dur_kw = (
            "tecnolog", "electrodom", "mueble", "vehíc", "vehic", "herramienta", "notebook", "laptop",
            "monitor", "celular", "teléfono", "heladera", "lavarropas", "silla", "escritorio", "pc ",
            "bicicleta", "moto", "auto",
        )
        for it in sinv["items"]:
            if not isinstance(it, dict):
                continue
            if it.get("kind") not in STOCK_KINDS_ENUM:
                cat_l = str(it.get("category") or "").strip().lower()
                name_l = str(it.get("name") or "").strip().lower()
                hay = f"{cat_l} {name_l}"
                if any(kw in hay for kw in col_kw):
                    it["kind"] = "collection"
                    if "libro" in cat_l and it.get("category") not in sinv["categories_by_kind"]["collection"]:
                        it["category"] = "Libros"
                    elif ("manga" in hay or "cómic" in hay or "comic" in hay or "vol" in hay) and it.get("category") not in sinv["categories_by_kind"]["collection"]:
                        it["category"] = "Mangas / Cómics"
                    elif "juego de mesa" in hay or "boardgame" in hay:
                        it["category"] = "Juegos de mesa"
                    elif "videojuego" in hay:
                        it["category"] = "Videojuegos físicos"
                    if it.get("estimated_value") is None:
                        it["estimated_value"] = float(it.get("total_cost") or 0.0)
                    it.setdefault("condition", "like_new")
                elif any(kw in hay for kw in dur_kw):
                    it["kind"] = "durable"
                    if it.get("estimated_value") is None:
                        it["estimated_value"] = float(it.get("total_cost") or 0.0)
                    it.setdefault("condition", "good")
                else:
                    it["kind"] = "consumable"
                changed = True
            if it.get("status") not in STOCK_STATUS_ENUM:
                it["status"] = "active"
                changed = True
            if "sealed_spares" not in it:
                it["sealed_spares"] = 0
                changed = True
            if "valuation_mode" not in it:
                it["valuation_mode"] = "manual"
                changed = True
            if "valuation_condition_mult" not in it:
                it["valuation_condition_mult"] = 1.0
                changed = True
            if "maintenance_log" not in it or not isinstance(it.get("maintenance_log"), list):
                it["maintenance_log"] = []
                changed = True
            if "attachments" not in it or not isinstance(it.get("attachments"), list):
                it["attachments"] = []
                changed = True
            if "notes" not in it:
                it["notes"] = ""
                changed = True
            if "serial_number" not in it:
                it["serial_number"] = ""
                changed = True

    # Migración única v2: corregir perfiles donde other_fixed_income quedó con base_budget/fixed_coverage en False
    # sin sobrescribir cambios manuales futuros del usuario.
    if not treasury["migrations"].get("income_rules_v2"):
        ir = treasury["income_rules"]
        ofi = ir.setdefault("other_fixed_income", copy.deepcopy(DEFAULT_INCOME_RULES["other_fixed_income"]))
        if isinstance(ofi, dict):
            ofi["base_budget"] = True
            ofi["fixed_coverage"] = True
        for k_fix in ("fixed_salary", "variable_activity"):
            blk = ir.setdefault(k_fix, copy.deepcopy(DEFAULT_INCOME_RULES[k_fix]))
            if isinstance(blk, dict):
                blk.setdefault("base_budget", True)
                blk.setdefault("fixed_coverage", True)
        treasury["migrations"]["income_rules_v2"] = True
        changed = True

    # Migración retrocompatible: asignar income_class válido a ingresos históricos sin clasificar
    # para que ningún usuario pierda su base de Diezmo o Cobertura tras actualizar.
    valid_inc_classes = set(INCOME_CLASSES_ENUM)
    for tx in treasury.get("transactions") or []:
        if not isinstance(tx, dict) or tx.get("kind") != "income":
            continue
        cur_ic = tx.get("income_class")
        if cur_ic in valid_inc_classes:
            continue
        cat_l = str(tx.get("category") or "").strip().lower()
        concept_l = str(tx.get("concept") or "").strip().lower()
        if tx.get("is_reimbursement") or cat_l == "extraordinary_inc" or any(
            kw in concept_l for kw in ("reintegro", "devolucion", "devolución", "aguinaldo", "sac", "regalo")
        ):
            tx["income_class"] = "extraordinary"
        elif cat_l == "salary" or any(kw in concept_l for kw in ("sueldo", "salario", "haberes", "recibo")):
            tx["income_class"] = "fixed_salary"
        elif cat_l == "variable_work" or any(
            kw in concept_l for kw in ("uber", "kiosco", "freelance", "hora extra", "horas extra", "comercio", "caja diaria")
        ):
            tx["income_class"] = "variable_activity"
        else:
            tx["income_class"] = "other_fixed_income"
        changed = True

    if "bank_import_templates" in treasury and not isinstance(treasury.get("bank_import_templates"), list):
        treasury.pop("bank_import_templates", None)
        changed = True
    if "categorization_rules" in treasury and not isinstance(treasury.get("categorization_rules"), list):
        treasury.pop("categorization_rules", None)
        changed = True
    if "monthly_archives" in treasury and not isinstance(treasury.get("monthly_archives"), list):
        treasury.pop("monthly_archives", None)
        changed = True
    if "active_month" in treasury and treasury.get("active_month") is not None and not isinstance(treasury.get("active_month"), str):
        treasury.pop("active_month", None)
        changed = True

    return changed


def migrate(
    data: dict[str, Any],
    from_version: int | None = None,
    *,
    kind: str = "codex",
    device_id: str | None = None,
) -> dict[str, Any]:
    """Pipeline determinista de migraciones de esquemas (v0/v1 -> SCHEMA_VERSION=2)."""
    if not isinstance(data, dict):
        raise SchemaMigrationError("El documento raíz debe ser un objeto JSON.")

    ver = from_version if from_version is not None else data.get("schema_version", 1)
    if not isinstance(ver, int) or isinstance(ver, bool):
        raise SchemaMigrationError("schema_version debe ser un entero válido.")
    if ver < 0:
        raise SchemaMigrationError(f"schema_version no soportada: {ver}")
    if ver > SCHEMA_VERSION:
        raise SchemaMigrationError(
            f"Versión de archivo más reciente ({ver}) que la soportada por v1.0 ({SCHEMA_VERSION})."
        )

    out = copy.deepcopy(data)
    dev_id = device_id if (device_id and is_valid_uuid(device_id)) else new_uuid()
    stamp = now_local_iso()

    # Paso 0 -> 1: normalización estructural inicial
    if ver == 0:
        out["schema_version"] = 1
        ver = 1

    # Paso 1 -> 2: cabeceras de cifrado reservado + metadatos multi-dispositivo y tombstones
    if ver == 1:
        out.setdefault("encryption", make_encryption_header())
        if not isinstance(out["encryption"], dict):
            out["encryption"] = make_encryption_header()
        out["encryption"].setdefault("enabled", False)
        out["encryption"].setdefault("kdf", None)
        out["encryption"].setdefault("version", 0)

        if kind == "codex":
            _ensure_sync_entity(out, dev_id, stamp)
            out.setdefault("slug", "imported_codex")
            out.setdefault("title", "Códice Importado")
            out.setdefault("description", "")
            out.setdefault("eras", [])
            entities = out.get("entities", [])
            if isinstance(entities, list):
                for idx, ent in enumerate(entities, start=1):
                    if isinstance(ent, dict):
                        _ensure_sync_entity(ent, dev_id, stamp)
                        ent.setdefault("code", f"ENT-{idx:02d}")
                        ent.setdefault("type", "lore")
                        ent.setdefault("name", f"Entidad {idx}")
                        ent.setdefault("subtitle", "")
                        ent.setdefault("era", "")
                        ent.setdefault("faction_id", None)
                        ent.setdefault("portrait", "")
                        tabs = ent.setdefault("tabs", {})
                        if isinstance(tabs, dict):
                            tabs.setdefault("summary", "")
                            tabs.setdefault("history", "")
                            tabs.setdefault("classified", "")
                        ent.setdefault("attributes", [])
                        ent.setdefault("stats", [])
                        ent.setdefault("relations", [])
        elif kind == "command_state":
            if not is_valid_uuid(out.get("origin_device_id")):
                out["origin_device_id"] = dev_id
            out.setdefault("created_at", stamp)
            out.setdefault("updated_at", stamp)
            if not isinstance(out.get("revision"), int) or out["revision"] < 1:
                out["revision"] = 1
            op = out.get("operator")
            if isinstance(op, dict):
                _ensure_sync_entity(op, dev_id, stamp)
                op.setdefault("app_mode", "rpg")
                op.setdefault("equipped_title_id", None)
                op.setdefault("avatar_crop", {"x": 50.0, "y": 50.0, "zoom": 1.0})
                op.setdefault("banner_crop", {"x": 50.0, "y": 50.0, "zoom": 1.0})
                streak = op.setdefault("streak", {})
                if isinstance(streak, dict):
                    streak.setdefault("count", 0)
                    streak.setdefault("shields", 0)
                    streak.setdefault("shield_progress", 0)
                    streak.setdefault("daily_goal", 2)
                    streak.setdefault("last_evaluated_date", today_local_str())
                    streak.setdefault("history", {})
            for task in out.get("tasks", []):
                if isinstance(task, dict):
                    _ensure_sync_entity(task, dev_id, stamp)
                    task.setdefault("habit_count", 0)
                    task.setdefault("completed_cycle", None)
            campaigns = out.get("campaigns", {})
            if isinstance(campaigns, dict):
                for camp in campaigns.get("items", []):
                    if isinstance(camp, dict):
                        _ensure_sync_entity(camp, dev_id, stamp)
                        for node in camp.get("nodes", []):
                            if isinstance(node, dict):
                                _ensure_sync_entity(node, dev_id, stamp)
            treasury = out.get("treasury", {})
            if isinstance(treasury, dict):
                treasury.setdefault("finance_daily_xp_cap", 50)
                treasury.setdefault("experience_level", "medium")
                treasury.setdefault("tc_source", "blue")
                treasury.setdefault("account_view_mode", "cards")
                treasury.setdefault("category_view_mode", "visual")
                treasury.setdefault("layout_mode", "bento")
                ensure_treasury_v7_defaults(treasury)
                for col in ("transactions", "shop_items", "redemptions"):
                    for item in treasury.get(col, []):
                        if isinstance(item, dict):
                            _ensure_sync_entity(item, dev_id, stamp)
            for entry in out.get("ledger", []):
                if isinstance(entry, dict):
                    _ensure_sync_entity(entry, dev_id, stamp)
                    entry.setdefault("cycleKey", "")
                    entry.setdefault("energy", 0)
        elif kind == "config":
            if not is_valid_uuid(out.get("origin_device_id")):
                out["origin_device_id"] = dev_id
            out.setdefault("theme", "theme-rhodes")
            out.setdefault("animations", "full")
            out.setdefault("active_codex_slug", "aegis_prime")
            out.setdefault(
                "window",
                {"x": None, "y": None, "width": 1440, "height": 860, "maximized": True},
            )
            out.setdefault("updated_at", stamp)

        out["schema_version"] = 2
        ver = 2

    if kind == "command_state" and isinstance(out.get("treasury"), dict):
        ensure_treasury_v7_defaults(out["treasury"])
        ensure_unified_state_defaults(out)
        op_post = out.get("operator")
        if isinstance(op_post, dict):
            if "variable_income_enabled" not in op_post:
                tr_post = out["treasury"]
                has_var = bool(tr_post.get("daily_cashflow_logs")) or any(
                    isinstance(tx, dict) and not tx.get("deleted_at") and tx.get("income_class") == "variable_activity"
                    for tx in (tr_post.get("transactions") or [])
                )
                op_post["variable_income_enabled"] = has_var
            if op_post.get("finance_profile") not in {"student", "professional"}:
                op_post["finance_profile"] = "professional"

    return out


_BUSINESS_HINT_KEYWORDS = (
    "alquiler", "inmobiliaria", "servicio", "comercio", "restaurante", "bar", "café", "cafe",
    "super", "mercado", "proveedor", "empresa", "negocio", "tienda", "local", "impuesto",
    "luz", "gas", "internet", "agua", "expensa", "banco", "tarjeta", "seguro", "clínica",
    "clinica", "farmacia", "gimnasio", "gym", "pizzer", "helader", "delivery", "panader",
    "ferreter", "kiosco", "librer", "veterinar", "taller", "cliente", "estudio", "sa", "srl",
)


def _infer_contact_kind(raw: dict[str, Any]) -> str:
    explicit = str(raw.get("kind") or "").strip().lower()
    if explicit in CONTACT_KINDS_ENUM:
        return explicit
    hay = " ".join(
        str(raw.get(k) or "")
        for k in ("tag", "category", "role", "company", "name", "notes")
    ).lower()
    if any(kw in hay for kw in _BUSINESS_HINT_KEYWORDS):
        return "business"
    return "friend"


def ensure_unified_state_defaults(state: dict[str, Any]) -> bool:
    """Inicializa y migra de forma idempotente:
    1) Base unificada `contacts` (`friend` vs `business`) desde `treasury.contacts` y `student_workspace.general_contacts`.
    2) Colección propia `board_games` (`items` + `matches`) migrando ítems `kind=='boardgame'` desde `media_tracker.items`.
    """
    if not isinstance(state, dict):
        return False
    changed = False
    stamp = now_local_iso()

    # 1. Base unificada de contactos
    if not isinstance(state.get("contacts"), list):
        state["contacts"] = []
        changed = True
    unified: list[dict[str, Any]] = state["contacts"]
    seen_ids: set[str] = {str(c.get("id")) for c in unified if isinstance(c, dict) and c.get("id")}
    seen_names: set[str] = {
        str(c.get("name") or "").strip().lower()
        for c in unified
        if isinstance(c, dict) and str(c.get("name") or "").strip()
    }

    # Normalizar entradas existentes en `state["contacts"]`
    for c in unified:
        if not isinstance(c, dict):
            continue
        if c.get("kind") not in CONTACT_KINDS_ENUM:
            c["kind"] = _infer_contact_kind(c)
            changed = True
        for key, default_val in (
            ("nickname", ""),
            ("category", ""),
            ("phone", ""),
            ("birthday", ""),
            ("alias_or_cbu", ""),
            ("bank", ""),
            ("address", ""),
            ("role", ""),
            ("company", ""),
            ("agreements", ""),
            ("joint_projects", ""),
            ("notes", ""),
            ("color", "#38BDF8"),
            ("total_sent_cents", 0),
            ("send_count", 0),
            ("last_sent_at", None),
            ("created_at", stamp),
            ("updated_at", stamp),
        ):
            if key not in c:
                c[key] = default_val
                changed = True

    # Migrar `treasury.contacts` si faltan en `state["contacts"]`
    tr = state.get("treasury")
    if isinstance(tr, dict) and isinstance(tr.get("contacts"), list):
        for tc in tr["contacts"]:
            if not isinstance(tc, dict):
                continue
            cid = str(tc.get("id") or "").strip()
            cname = str(tc.get("name") or "").strip()
            if not cname:
                continue
            inferred_kind = _infer_contact_kind(tc)
            if tc.get("kind") not in CONTACT_KINDS_ENUM:
                tc["kind"] = inferred_kind
                changed = True
            if (cid and cid in seen_ids) or cname.lower() in seen_names:
                continue
            if len(unified) >= 400:
                break
            entry = {
                "id": cid or f"cnt-{new_uuid()[:8]}",
                "kind": inferred_kind,
                "name": cname[:100],
                "nickname": "",
                "category": str(tc.get("tag") or "").strip()[:60],
                "phone": "",
                "birthday": "",
                "alias_or_cbu": str(tc.get("alias_or_cbu") or "").strip()[:120],
                "bank": str(tc.get("bank") or "").strip()[:80],
                "address": "",
                "role": "",
                "company": "",
                "agreements": "",
                "joint_projects": "",
                "notes": str(tc.get("notes") or "").strip()[:500],
                "color": str(tc.get("color") or "#38BDF8")[:32] or "#38BDF8",
                "total_sent_cents": max(0, int(tc.get("total_sent_cents") or 0)),
                "send_count": max(0, int(tc.get("send_count") or 0)),
                "last_sent_at": tc.get("last_sent_at"),
                "created_at": stamp,
                "updated_at": stamp,
            }
            unified.append(entry)
            seen_ids.add(entry["id"])
            seen_names.add(cname.lower())
            changed = True

    # Migrar `student_workspace.general_contacts` (Desarrollo -> Contactos legacy en backend)
    sw = state.get("student_workspace")
    if isinstance(sw, dict) and isinstance(sw.get("general_contacts"), list):
        for gc in sw["general_contacts"]:
            if not isinstance(gc, dict):
                continue
            cname = str(gc.get("name") or "").strip()
            cid = str(gc.get("id") or "").strip()
            if not cname or (cid and cid in seen_ids) or cname.lower() in seen_names:
                continue
            if len(unified) >= 400:
                break
            entry = {
                "id": cid or f"cnt-{new_uuid()[:8]}",
                "kind": _infer_contact_kind(gc),
                "name": cname[:100],
                "nickname": "",
                "category": str(gc.get("category") or "").strip()[:60],
                "phone": str(gc.get("phone") or gc.get("email") or gc.get("handle") or "").strip()[:80],
                "birthday": str(gc.get("birthday") or "").strip()[:32],
                "alias_or_cbu": "",
                "bank": "",
                "address": "",
                "role": str(gc.get("role") or "").strip()[:80],
                "company": str(gc.get("company") or "").strip()[:100],
                "agreements": str(gc.get("agreements") or "").strip()[:400],
                "joint_projects": str(gc.get("projects") or gc.get("jointProjects") or "").strip()[:200],
                "notes": str(gc.get("notes") or "").strip()[:500],
                "color": "#38BDF8",
                "total_sent_cents": 0,
                "send_count": 0,
                "last_sent_at": None,
                "created_at": stamp,
                "updated_at": stamp,
            }
            unified.append(entry)
            seen_ids.add(entry["id"])
            seen_names.add(cname.lower())
            changed = True

    # 2. Colección dedicada de Juegos de Mesa (`board_games`)
    if not isinstance(state.get("board_games"), dict):
        state["board_games"] = {"items": [], "matches": []}
        changed = True
    bg = state["board_games"]
    if not isinstance(bg.get("items"), list):
        bg["items"] = []
        changed = True
    if not isinstance(bg.get("matches"), list):
        bg["matches"] = []
        changed = True

    # Migrar juegos de mesa heredados desde `media_tracker.items` (kind == "boardgame")
    mt = state.get("media_tracker")
    if isinstance(mt, dict) and isinstance(mt.get("items"), list):
        existing_bg_ids = {str(x.get("id")) for x in bg["items"] if isinstance(x, dict) and x.get("id")}
        existing_bg_names = {
            str(x.get("name") or "").strip().lower()
            for x in bg["items"]
            if isinstance(x, dict) and str(x.get("name") or "").strip()
        }
        stock_items = (tr.get("stock_inventory") or {}).get("items", []) if isinstance(tr, dict) else []
        for mit in mt["items"]:
            if not isinstance(mit, dict):
                continue
            if str(mit.get("kind") or "").strip().lower() == "boardgame":
                m_id = str(mit.get("id") or f"bg-{new_uuid()[:8]}")[:64]
                m_name = str(mit.get("title") or mit.get("name") or "Juego de mesa").strip()[:120]
                if m_id not in existing_bg_ids and m_name.lower() not in existing_bg_names and len(bg["items"]) < 500:
                    linked_stk = next(
                        (
                            s
                            for s in stock_items
                            if isinstance(s, dict)
                            and (s.get("linked_entertainment_id") == m_id or str(s.get("name") or "").strip().lower() == m_name.lower())
                            and s.get("kind") == "collection"
                        ),
                        None,
                    )
                    raw_status = str(mit.get("status") or "").strip().lower()
                    if linked_stk and linked_stk.get("lent_to"):
                        bg_status = "lent"
                    elif raw_status in {"pending", "planned"}:
                        bg_status = "wishlist"
                    elif int(mit.get("playsCount") or 0) > 0:
                        bg_status = "active"
                    else:
                        bg_status = "in_collection"
                    min_p = max(1, min(50, int(mit.get("minPlayers") or 2)))
                    max_p = max(min_p, min(50, int(mit.get("maxPlayers") or max(4, min_p))))
                    dur_m = max(1, min(1440, int(mit.get("avgMinutes") or mit.get("durationMin") or 45)))
                    genres_val = mit.get("genres")
                    if isinstance(genres_val, list):
                        mech = ", ".join(str(g).strip() for g in genres_val if str(g).strip())[:120]
                    else:
                        mech = str(mit.get("genre") or "").strip()[:120]
                    bg_item = {
                        "id": m_id,
                        "name": m_name,
                        "status": bg_status,
                        "min_players": min_p,
                        "max_players": max_p,
                        "duration_min": dur_m,
                        "complexity": str(mit.get("complexity") or "Medio").strip()[:40] or "Medio",
                        "mechanic": mech,
                        "expansions": "",
                        "box_image": str(mit.get("cover") or "")[:500_000],
                        "rating": max(0.0, min(10.0, float(mit.get("rating") or 0))),
                        "house_rules": str(mit.get("notes") or "")[:2000],
                        "lent_to_contact_id": linked_stk.get("lent_to_contact_id") if linked_stk else None,
                        "lent_to": linked_stk.get("lent_to") if linked_stk else None,
                        "lent_at": linked_stk.get("lent_at") if linked_stk else None,
                        "linked_stock_id": linked_stk.get("id") if linked_stk else None,
                        "paid_price": float(linked_stk.get("total_cost")) if (linked_stk and linked_stk.get("total_cost") is not None) else None,
                        "plays_count": max(0, int(mit.get("playsCount") or 0)),
                        "created_at": str(mit.get("createdAt") or stamp)[:64],
                        "updated_at": str(mit.get("updatedAt") or stamp)[:64],
                    }
                    bg["items"].append(bg_item)
                    existing_bg_ids.add(m_id)
                    existing_bg_names.add(m_name.lower())
                    changed = True

    # 3. Constructor de CV (`cv_studio`) retrocompatible
    if not isinstance(state.get("cv_studio"), dict):
        op = state.get("operator") if isinstance(state.get("operator"), dict) else {}
        default_ver_id = "cv-main"
        state["cv_studio"] = {
            "active_version_id": default_ver_id,
            "master_profile": {
                "full_name": str(op.get("name") or "")[:120],
                "headline": "",
                "email": "",
                "phone": "",
                "location": "",
                "links": [],
                "photo_b64": "",
                "summary": "",
                "education": [],
                "experience": [],
                "projects": [],
                "certifications": [],
                "skills": [],
                "languages": [],
            },
            "versions": [
                {
                    "id": default_ver_id,
                    "name": "CV Principal",
                    "template": "modern_editorial",
                    "accent_color": "#111827",
                    "show_photo": False,
                    "photo_grayscale": True,
                    "show_location": True,
                    "date_layout": "inline",
                    "column_map": dict(DEFAULT_CV_COLUMN_MAP),
                    "section_order": list(DEFAULT_CV_SECTION_ORDER),
                    "selected_ids": {
                        "education": [],
                        "experience": [],
                        "projects": [],
                        "certifications": [],
                        "skills": [],
                        "languages": [],
                    },
                    "custom_headline": "",
                    "custom_summary": "",
                    "updated_at": stamp,
                }
            ],
        }
        changed = True
    else:
        cvs = state["cv_studio"]
        if not isinstance(cvs.get("master_profile"), dict):
            cvs["master_profile"] = {
                "full_name": "", "headline": "", "email": "", "phone": "", "location": "",
                "links": [], "photo_b64": "", "summary": "",
                "education": [], "experience": [], "projects": [], "certifications": [], "skills": [], "languages": [],
            }
            changed = True
        else:
            mp = cvs["master_profile"]
            for sk in ("full_name", "headline", "email", "phone", "location", "photo_b64", "summary"):
                if sk not in mp or mp[sk] is None:
                    mp[sk] = ""
                    changed = True
            for lk in ("links", "education", "experience", "projects", "certifications", "skills", "languages"):
                if not isinstance(mp.get(lk), list):
                    mp[lk] = []
                    changed = True
        if not isinstance(cvs.get("versions"), list) or len(cvs["versions"]) == 0:
            cvs["versions"] = [
                {
                    "id": "cv-main",
                    "name": "CV Principal",
                    "template": "modern_editorial",
                    "accent_color": "#111827",
                    "show_photo": False,
                    "photo_grayscale": True,
                    "show_location": True,
                    "date_layout": "inline",
                    "column_map": dict(DEFAULT_CV_COLUMN_MAP),
                    "section_order": list(DEFAULT_CV_SECTION_ORDER),
                    "selected_ids": {"education": [], "experience": [], "projects": [], "certifications": [], "skills": [], "languages": []},
                    "custom_headline": "",
                    "custom_summary": "",
                    "updated_at": stamp,
                }
            ]
            cvs["active_version_id"] = "cv-main"
            changed = True
        else:
            for ver in cvs["versions"]:
                if isinstance(ver, dict):
                    if "photo_grayscale" not in ver:
                        ver["photo_grayscale"] = True
                        changed = True
                    if ver.get("date_layout") not in CV_DATE_LAYOUTS_ENUM:
                        ver["date_layout"] = "inline"
                        changed = True
                    if not isinstance(ver.get("column_map"), dict):
                        ver["column_map"] = dict(DEFAULT_CV_COLUMN_MAP)
                        changed = True
                    else:
                        for sec_k, def_col in DEFAULT_CV_COLUMN_MAP.items():
                            if ver["column_map"].get(sec_k) not in ("left", "right"):
                                ver["column_map"][sec_k] = def_col
                                changed = True
            if not cvs.get("active_version_id"):
                cvs["active_version_id"] = cvs["versions"][0].get("id") or "cv-main"
                changed = True

    if "vault_documents" in state and not isinstance(state.get("vault_documents"), list):
        state.pop("vault_documents", None)
        changed = True

    # Normalización retrocompatible de shared_platforms (puente por ID entre Entretenimiento y Finanzas)
    if "shared_platforms" in state and not isinstance(state.get("shared_platforms"), list):
        state.pop("shared_platforms", None)
        changed = True
    if isinstance(state.get("shared_platforms"), list):
        clean_plats: list[dict[str, Any]] = []
        seen_pids: set[str] = set()
        for raw_p in state["shared_platforms"][:200]:
            if not isinstance(raw_p, dict):
                changed = True
                continue
            p_name = str(raw_p.get("name") or "").strip()[:100]
            if not p_name:
                changed = True
                continue
            p_slug = re.sub(r"[^a-z0-9]+", "-", p_name.lower()).strip("-")[:48] or "platform"
            p_id = str(raw_p.get("id") or f"plat-{p_slug}").strip()[:64]
            if p_id in seen_pids:
                changed = True
                continue
            seen_pids.add(p_id)
            clean_plats.append(
                {
                    "id": p_id,
                    "name": p_name,
                    **({"kind": str(raw_p["kind"]).strip()[:40]} if str(raw_p.get("kind") or "").strip() else {}),
                    **({"color": str(raw_p["color"]).strip()[:32]} if str(raw_p.get("color") or "").strip() else {}),
                    **({"created_at": str(raw_p["created_at"])[:64]} if raw_p.get("created_at") else {}),
                    **({"updated_at": str(raw_p["updated_at"])[:64]} if raw_p.get("updated_at") else {}),
                }
            )
        state["shared_platforms"] = clean_plats

    return changed


def strip_empty_optional_fields(state: dict[str, Any]) -> None:
    """Omite claves opcionales nuevas cuando están vacías para máxima retro/pro-compatibilidad con backups."""
    if not isinstance(state, dict):
        return
    if isinstance(state.get("vault_documents"), list) and len(state["vault_documents"]) == 0:
        state.pop("vault_documents", None)
    if isinstance(state.get("shared_platforms"), list) and len(state["shared_platforms"]) == 0:
        state.pop("shared_platforms", None)
    mt = state.get("media_tracker")
    if isinstance(mt, dict) and isinstance(mt.get("consumption_log"), list) and len(mt["consumption_log"]) == 0:
        mt.pop("consumption_log", None)
    for t in state.get("tasks") or []:
        if isinstance(t, dict) and t.get("auto_trigger") is None:
            t.pop("auto_trigger", None)
    tr = state.get("treasury")
    if isinstance(tr, dict):
        for k in ("bank_import_templates", "categorization_rules", "monthly_archives"):
            if isinstance(tr.get(k), list) and len(tr[k]) == 0:
                tr.pop(k, None)
        if tr.get("active_month") in (None, ""):
            tr.pop("active_month", None)
        for col in ("recurring_items", "obligations"):
            for it in tr.get(col) or []:
                if not isinstance(it, dict):
                    continue
                if it.get("linked_platform") in (None, ""):
                    it.pop("linked_platform", None)
                if it.get("platform_id") in (None, ""):
                    it.pop("platform_id", None)
                if it.get("confirmation_status") is None:
                    it.pop("confirmation_status", None)
                if isinstance(it.get("month_overrides"), dict) and len(it["month_overrides"]) == 0:
                    it.pop("month_overrides", None)
                if isinstance(it.get("skipped_months"), list) and len(it["skipped_months"]) == 0:
                    it.pop("skipped_months", None)
        si = tr.get("stock_inventory")
        if isinstance(si, dict):
            if isinstance(si.get("shopping_manual"), list) and len(si["shopping_manual"]) == 0:
                si.pop("shopping_manual", None)
            for item in si.get("items") or []:
                if isinstance(item, dict) and isinstance(item.get("price_history"), list) and len(item["price_history"]) == 0:
                    item.pop("price_history", None)
