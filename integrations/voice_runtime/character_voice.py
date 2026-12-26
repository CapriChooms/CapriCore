"""Resolve official voice files from a validated character pack revision."""
import hashlib
import json
import re

from integrations.model_download import _regular_path

VOICES = {
    'capri-en-v1': ('Capri', 'en', 'chatterbox-turbo', 'CAPRI_CHARACTER_EN_VOICE'),
    'capri-ru-v1': ('Capri', 'ru', 'qwen3-tts', 'CAPRI_CHARACTER_RU_VOICE'),
    'johnny-en-v1': ('Johnny', 'en', 'chatterbox-turbo', 'CAPRI_JOHNNY_EN_VOICE'),
    'johnny-ru-v1': ('Johnny', 'ru', 'qwen3-tts', 'CAPRI_JOHNNY_RU_VOICE'),
}
REVISION = r'(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[a-z0-9]+(?:\.[a-z0-9-]+)*)?'
RELATIVE = re.compile(r'(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*')
DIGEST = re.compile(r'[a-f0-9]{64}')


def _digest(file, limit, expected_size=None):
    _regular_path(file)
    info = file.stat()
    if not file.is_file() or info.st_nlink != 1 or not 0 < info.st_size <= limit:
        raise ValueError('Invalid installed character voice file')
    if expected_size is not None and info.st_size != expected_size:
        raise ValueError('Installed character voice size mismatch')
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def character_voice_directory(root, voice_id, environment):
    directory, language, engine, variable = VOICES[voice_id]
    descriptor = environment.get(variable)
    if not descriptor:
        return None
    if not re.fullmatch(REVISION + r':[a-f0-9]{64}', descriptor):
        raise ValueError('Invalid character voice launch descriptor')
    revision, expected = descriptor.split(':', 1)
    folder = root / 'Characters' / directory / 'Voices' / voice_id / revision
    inventory = folder / 'files.manifest.json'
    if _digest(inventory, 1024 * 1024) != expected:
        raise ValueError('Character voice inventory checksum mismatch')
    manifest = json.loads(inventory.read_text(encoding='utf-8'))
    files = manifest.get('files')
    if manifest.get('schemaVersion') != 1 or not isinstance(files, list) or not 1 <= len(files) <= 128:
        raise ValueError('Invalid installed character voice inventory')
    names = set()
    for entry in files:
        name, size, checksum = entry['path'], entry['bytes'], entry['sha256']
        if (not RELATIVE.fullmatch(name) or name.lower() in names or type(size) is not int
                or not DIGEST.fullmatch(checksum)
                or _digest(folder / name, 64 * 1024 ** 2, size) != checksum):
            raise ValueError('Invalid installed character voice resource')
        names.add(name.lower())
    if not {'pack.json', 'voice-profile.json'} <= names:
        raise ValueError('Installed character voice profile is missing')
    pack = json.loads((folder / 'pack.json').read_text(encoding='utf-8'))
    if (pack.get('id'), pack.get('voiceId'), pack.get('revision'), pack.get('kind'),
            pack.get('language'), pack.get('engineId'), pack.get('voiceProfile')) != (
            directory.lower(), voice_id, revision, 'voice', language, engine, 'voice-profile.json'):
        raise ValueError('Installed character voice does not match the launch binding')
    return folder
