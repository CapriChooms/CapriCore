// SPDX-License-Identifier: GPL-3.0-only
import { prepareCharacterMesh } from './character-mesh-payload.mjs';

self.onmessage = async ({ data: body }) => {
  try {
    const mesh = await prepareCharacterMesh(body);
    self.postMessage({ mesh }, [mesh.data.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
