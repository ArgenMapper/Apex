"""Licencias Ed25519: sólo la clave pública se distribuye con la aplicación."""
import base64
import hashlib
import json
import time
from pathlib import Path
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from .secrets import read_secret, write_secret
PUBLIC_KEY_FILE=Path(__file__).with_name('license_public.json')

def subject(email):
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()

def encode(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip('=')

def decode(raw):
    return base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4))

def verify_license(serial, email, public_path=None):
    try:
        if not isinstance(serial, str) or len(serial)>4096 or not serial.startswith('STRATA-PRO-'):
            raise ValueError()
        payload, signature = serial.removeprefix('STRATA-PRO-').split('.')
        raw = decode(payload)
        key = json.loads(Path(public_path or PUBLIC_KEY_FILE).read_text())
        Ed25519PublicKey.from_public_bytes(decode(key['public_key'])).verify(decode(signature), raw)
        claims = json.loads(raw)
        if not isinstance(claims,dict): raise ValueError()
        if claims.get('v')!=1 or claims.get('plan')!='pro' or claims.get('subject')!=subject(email) or not claims.get('id'):
            raise ValueError()
        if claims.get('expires') is not None and (not isinstance(claims['expires'], int) or claims['expires']<=time.time()):
            raise ValueError('La licencia ha vencido.')
        return claims
    except (InvalidSignature, OSError, KeyError, TypeError, UnicodeError, ValueError) as exc:
        raise ValueError('Licencia inválida, vencida o emitida para otro correo.') from exc

def license_path(directory, user):
    return Path(directory) / ('licencia_' + subject(user['email']) + '.json')

def apply_license(directory, user):
    """El plan Pro se valida exclusivamente en la nube; no se aplican licencias locales."""
    if not user:
        return None
    out = dict(user)
    if out.get("plan_source") == "license":
        out["plan"] = "free"
        out.pop("plan_source", None)
    return out


def activate_license(directory, user, serial):
    raise ValueError("El plan Pro se valida únicamente desde tu cuenta en la nube (sin activación local).")
