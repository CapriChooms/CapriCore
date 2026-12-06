import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from integrations.voice_runtime.character_voice import character_voice_directory


class CharacterVoiceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='capri-character-voice-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.folder = self.root / 'Characters/Capri/Voices/capri-en-v1/1.0.0'
        self.folder.mkdir(parents=True)
        pack = {'id': 'capri', 'voiceId': 'capri-en-v1', 'revision': '1.0.0',
                'kind': 'voice', 'language': 'en', 'engineId': 'chatterbox-turbo',
                'voiceProfile': 'voice-profile.json'}
        entries = {
            'pack.json': json.dumps(pack).encode(),
            'voice-profile.json': b'{"id":"capri-en-v1"}',
            'adapter.safetensors': b'pinned test content',
        }
        for filename, content in entries.items():
            (self.folder / filename).write_bytes(content)
        self.inventory = {
            'schemaVersion': 1,
            'files': [{'path': name, 'bytes': len(value),
                       'sha256': hashlib.sha256(value).hexdigest()}
                      for name, value in entries.items()],
        }
        self.environment = self.bind()

    def bind(self):
        contents = json.dumps(self.inventory).encode()
        (self.folder / 'files.manifest.json').write_bytes(contents)
        return {'CAPRI_CHARACTER_EN_VOICE': '1.0.0:' + hashlib.sha256(contents).hexdigest()}

    def test_registered_voice_folders_are_resolved_inside_capri(self):
        self.assertEqual(
            character_voice_directory(self.root, 'capri-en-v1', self.environment), self.folder)
        self.assertIsNone(character_voice_directory(self.root, 'capri-ru-v1', self.environment))

    def test_modified_weights_are_rejected(self):
        (self.folder / 'adapter.safetensors').write_bytes(b'invalid test bytes!')
        with self.assertRaisesRegex(ValueError, 'resource|size'):
            character_voice_directory(self.root, 'capri-en-v1', self.environment)

    def test_traversal_and_arbitrary_revision_paths_are_rejected(self):
        self.inventory['files'][0]['path'] = '../pack.json'
        with self.assertRaisesRegex(ValueError, 'resource'):
            character_voice_directory(self.root, 'capri-en-v1', self.bind())
        with self.assertRaisesRegex(ValueError, 'descriptor'):
            character_voice_directory(
                self.root, 'capri-en-v1', {'CAPRI_CHARACTER_EN_VOICE': '../' + '1'*64})


if __name__ == '__main__':
    unittest.main()
