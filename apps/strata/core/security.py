"""Portable authenticated project files. No password or signing secret is persisted.

Plain files have a checksum (accidental corruption detection, not authenticity).
Password files use PBKDF2-SHA256 and Fernet's AES + HMAC-SHA256 authentication.
Pro continues to use server-verified entitlements / public-key Ed25519 licenses.
"""
import base64
import gzip
import hashlib
import hmac
import json
import os
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from html.parser import HTMLParser
from html import escape

ITERATIONS = 1_200_000
MAX_BYTES = 64 * 1024 * 1024


class ProjectSecurityError(ValueError):
    pass


class PasswordRequired(ProjectSecurityError):
    pass


class ManuscriptHTML(HTMLParser):
    """Keep editorial HTML, discard active content from received manuscripts."""
    allowed = set('p div span br hr h1 h2 h3 h4 h5 h6 b strong i em u s strike sup sub blockquote pre code ul ol li table thead tbody tfoot tr td th img a font section figure figcaption'.split())
    void = {'br', 'hr', 'img'}
    blocked = {'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'textarea'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.output = []
        self.suppressed = []

    def handle_starttag(self, tag, attrs):
        if self.suppressed:
            if tag in self.blocked and tag not in {'input', 'embed'}:
                self.suppressed.append(tag)
            return
        if tag in self.blocked:
            if tag not in {'input', 'embed'}:
                self.suppressed.append(tag)
            return
        if tag not in self.allowed:
            return
        safe = []
        for key, value in attrs:
            value = value or ''
            if key in {'class', 'id', 'title', 'alt', 'width', 'height', 'colspan', 'rowspan', 'face', 'size', 'color', 'contenteditable'} or key.startswith('data-'):
                safe.append((key, value))
            elif key == 'style':
                import re
                if not re.search(r'url\s*\(|expression\s*\(|@import|\\', value, re.I):
                    safe.append((key, value))
            elif key == 'href' and (value.startswith('#') or value.lower().startswith(('https://', 'http://', 'mailto:'))):
                safe.append((key, value))
            elif key == 'src' and tag == 'img' and value.lower().startswith(('data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/webp;base64,', 'data:image/gif;base64,')):
                safe.append((key, value))
        self.output.append('<' + tag + ''.join(' '+k+'="'+escape(v, quote=True)+'"' for k, v in safe) + '>')

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.void:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.suppressed:
            if tag == self.suppressed[-1]:
                self.suppressed.pop()
        elif tag in self.allowed and tag not in self.void:
            self.output.append('</' + tag + '>')

    def handle_data(self, data):
        if not self.suppressed:
            self.output.append(escape(data, quote=False))


def sanitize_project(project):
    def clean(raw):
        parser = ManuscriptHTML()
        parser.feed(str(raw))
        return ''.join(parser.output)

    def clean_text(raw):
        return escape(str(raw), quote=True)

    doc = project.get('document', {}) if isinstance(project, dict) else {}
    for sheet in doc.get('sheets', []):
        if isinstance(sheet, dict) and isinstance(sheet.get('pages'), list):
            sheet['pages'] = [clean(page) for page in sheet['pages']]
        if isinstance(sheet, dict) and isinstance(sheet.get('layers'), list):
            for layer in sheet['layers']:
                if not isinstance(layer, dict):
                    continue
                if isinstance(layer.get('overlay_html'), str):
                    layer['overlay_html'] = clean(layer['overlay_html'])
                if isinstance(layer.get('name'), str):
                    layer['name'] = clean_text(layer['name'])
                if isinstance(layer.get('description'), str):
                    layer['description'] = clean_text(layer['description'])
                if isinstance(layer.get('annotations'), list):
                    for ann in layer['annotations']:
                        if isinstance(ann, dict) and isinstance(ann.get('quote'), str):
                            ann['quote'] = clean_text(ann['quote'])
    if isinstance(doc.get('layers'), list):
        for layer in doc['layers']:
            if not isinstance(layer, dict):
                continue
            if isinstance(layer.get('overlay_html'), str):
                layer['overlay_html'] = clean(layer['overlay_html'])
            if isinstance(layer.get('name'), str):
                layer['name'] = clean_text(layer['name'])
            if isinstance(layer.get('description'), str):
                layer['description'] = clean_text(layer['description'])
            if isinstance(layer.get('annotations'), list):
                for ann in layer['annotations']:
                    if isinstance(ann, dict) and isinstance(ann.get('quote'), str):
                        ann['quote'] = clean_text(ann['quote'])
    if isinstance(doc.get('scenes'), list):
        for sc in doc['scenes']:
            if isinstance(sc, dict) and isinstance(sc.get('source_layer'), str):
                sc['source_layer'] = clean_text(sc['source_layer'])
    if isinstance(doc.get('base_html'), str):
        doc['base_html'] = clean(doc['base_html'])
    return project


def canonical(project):
    return json.dumps({k: v for k, v in project.items() if not k.startswith('_')},
                      ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def protection(password, salt=None):
    if not isinstance(password, str) or len(password) < 8:
        raise ProjectSecurityError('Usa una contraseña de al menos 8 caracteres.')
    salt = salt or os.urandom(16)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt,
                     iterations=ITERATIONS).derive(password.encode('utf-8'))
    return {'salt': base64.b64encode(salt).decode('ascii'), 'key': base64.urlsafe_b64encode(key)}


def encode_project(project, context=None):
    raw = canonical(project)
    if len(raw) > MAX_BYTES:
        raise ProjectSecurityError('El proyecto supera el límite de 64 MB.')
    if context:
        return {'strata_secure': 1, 'kdf': 'pbkdf2-sha256', 'iterations': ITERATIONS,
                'salt': context['salt'], 'token': Fernet(context['key']).encrypt(raw).decode('ascii')}
    result = json.loads(raw)
    result['_strata_integrity'] = hashlib.sha256(raw).hexdigest()
    return result


def decode_project(raw, context=None, password=None):
    if len(raw) > MAX_BYTES * 2:
        raise ProjectSecurityError('Archivo demasiado grande.')
    if raw[:2] == b'\x1f\x8b':
        import io
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
                raw = stream.read(MAX_BYTES + 1)
        except (OSError, EOFError) as exc:
            raise ProjectSecurityError('Paquete comprimido dañado.') from exc
        if len(raw) > MAX_BYTES:
            raise ProjectSecurityError('Paquete descomprimido demasiado grande.')
    try:
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError()
        if data.get('strata_secure'):
            if data.get('strata_secure') != 1 or data.get('kdf') != 'pbkdf2-sha256' or data.get('iterations') != ITERATIONS:
                raise ProjectSecurityError('Formato de cifrado no compatible.')
            salt = base64.b64decode(data['salt'], validate=True)
            if len(salt) != 16:
                raise ValueError()
            if password is not None:
                context = protection(password, salt)
            if not context or context['salt'] != data['salt']:
                raise PasswordRequired('Este proyecto necesita su contraseña.')
            data = json.loads(Fernet(context['key']).decrypt(data['token'].encode('ascii')))
        checksum = data.pop('_strata_integrity', None)
        if checksum is not None and not hmac.compare_digest(str(checksum), hashlib.sha256(canonical(data)).hexdigest()):
            raise ProjectSecurityError('El checksum no coincide. El archivo fue modificado o está dañado.')
        if not isinstance(data.get('document'), dict):
            raise ValueError()
        return sanitize_project(data), context
    except PasswordRequired:
        raise
    except InvalidToken as exc:
        raise ProjectSecurityError('Contraseña incorrecta o archivo protegido alterado.') from exc
    except (KeyError, TypeError, ValueError, UnicodeError) as exc:
        if isinstance(exc, ProjectSecurityError):
            raise
        raise ProjectSecurityError('El archivo no es un proyecto Strata válido.') from exc


def read_project(path, context=None, password=None):
    with open(path, 'rb') as stream:
        return decode_project(stream.read(MAX_BYTES * 2 + 1), context=context, password=password)


def require_pro(auth):
    result = auth.dispatch('status', {})
    if not result.get('ok') or not result.get('entitlements', {}).get('pro'):
        raise ProjectSecurityError('Esta función necesita una licencia Strata Pro verificada.')


def share_package(project):
    """Offline collaboration: a new copy, never a write link to the original."""
    clean = json.loads(canonical(project))
    clean['collaboration'] = {'mode': 'beta-reader', 'version': 1}
    raw = json.dumps(encode_project(clean), ensure_ascii=False).encode('utf-8')
    if len(raw) > MAX_BYTES:
        raise ProjectSecurityError('El paquete supera el límite de 64 MB.')
    return gzip.compress(raw, mtime=0)
