import { readFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import {
  settings,
  runtime,
  initialize,
  startLlama,
  startGateway,
  stopManaged,
  request,
  headers,
  chat,
  runCli,
} from '../src/index.mjs';
import {
  companionVoiceUrl,
  companionVoiceHeaders,
} from '../../../integrations/voice_runtime/host.mjs';
import { startCore, stopCore } from '../src/providers/core.mjs';
import { managedProcesses } from '../src/host/processes.mjs';
import { desktopLauncher } from '../src/host/desktop-platform.mjs';
import { terminalReply } from '../src/terminal-reply.mjs';

const rt = runtime();
const command = process.argv[2] ?? 'status';

try {
  if (command === 'init') {
    initialize(rt);
    console.log('Capri configuration and private workspace initialized.');
  } else if (['llama', 'ollama'].includes(command)) {
    console.log(await startLlama(rt, { surviveLauncher: true }));
  } else if (command === 'start') {
    const local = await startCore(rt, { surviveLauncher: true });
    console.log(
      `Capri is ready. OpenClaw ${settings.openclawVersion}${local.version ? ', llama.cpp ' + local.version : ''}.`,
    );
    console.log(`Control UI: ${rt.gatewayUrl}/`);
    console.log(`Chat API: ${rt.gatewayUrl}/v1/chat/completions`);
    console.log(`Run ${desktopLauncher()} to open the desktop companion.`);
    console.log('API token is stored privately in data/openclaw/gateway-token.');
  } else if (command === 'stop') {
    await stopCore(rt);
    console.log('Capri and its local inference service stopped.');
  } else if (command === 'restart') {
    await stopManaged(rt.logPrefix);
    await startGateway(rt, { surviveLauncher: true });
    console.log('Capri restarted with its saved state.');
  } else if (command === 'status') {
    const [local, owners] = await Promise.all([
      request(`${rt.ollamaUrl}/api/version`, { timeout: 3000 }).catch(() => null),
      managedProcesses([rt.logPrefix, 'desktop']),
    ]);
    const gateway =
      owners.has(rt.logPrefix) && existsSync(rt.tokenPath)
        ? await request(`${rt.gatewayUrl}/v1/models`, {
            headers: headers(rt),
            timeout: 3000,
          }).catch(() => null)
        : null;
    const loaded = local ? await request(`${rt.ollamaUrl}/api/ps`) : null;
    let companionVoice = null;
    try {
      companionVoice = await request(`${companionVoiceUrl()}/health`, {
        headers: companionVoiceHeaders(),
        timeout: 3000,
      });
    } catch {
      /* Voice is optional. */
    }
    console.log(
      JSON.stringify(
        {
          desktop: owners.has('desktop') ? 'running' : 'stopped',
          llama: local?.version ?? 'stopped',
          openclaw: gateway ? 'ready' : 'stopped',
          naturalVoice: companionVoice ?? 'stopped',
          ui: `Capri desktop companion (${desktopLauncher()})`,
          agent: settings.agentId,
          model: settings.model,
          session: settings.sessionKey,
          loadedModels:
            loaded?.models?.map((model) => ({
              name: model.name,
              vramGiB: Number.isFinite(model.size_vram)
                ? +(model.size_vram / 2 ** 30).toFixed(2)
                : null,
            })) ?? [],
        },
        null,
        2,
      ),
    );
  } else if (command === 'chat') {
    const supplied = process.argv.slice(3).join(' ');
    if (supplied) console.log(terminalReply((await chat(supplied)).choices[0].message.content));
    else {
      const terminal = createInterface({ input: stdin, output: stdout });
      console.log('Capri — shared local conversation. Type /exit to leave.');
      try {
        while (true) {
          const text = (await terminal.question('\nYou: ')).trim();
          if (text === '/exit') break;
          if (text)
            console.log(`\nCapri: ${terminalReply((await chat(text)).choices[0].message.content)}`);
        }
      } finally {
        terminal.close();
      }
    }
  } else if (command === 'image') {
    const image = readFileSync(process.argv[3]);
    console.log(
      terminalReply(
        (await chat(process.argv.slice(4).join(' ') || 'Describe this image.', { image }))
          .choices[0].message.content,
      ),
    );
  } else if (command === 'cli') {
    initialize(rt);
    const result = await runCli(process.argv.slice(3), rt);
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
  } else throw new Error(`Unknown command: ${command}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
