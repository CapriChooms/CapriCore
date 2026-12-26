import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtimeRoot } from '../../packages/runtime/src/host/paths.mjs';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ApplicationService, schema } from './service.mjs';
import { desktopAction } from '../companion-tools/client.mjs';
export default {
  id: 'capri-applications',
  name: 'Capri Fixed Applications',
  register(api) {
    const source = api.source?.startsWith('file:')
        ? fileURLToPath(api.source)
        : (api.source ?? fileURLToPath(import.meta.url)),
      root = runtimeRoot(path.resolve(path.dirname(source), '../..'));
    const isolated = api.pluginConfig?.stateDirectory
      ? path.resolve(root, api.pluginConfig.stateDirectory)
      : null;
    if (isolated && !isolated.startsWith(path.join(root, '.runtime') + path.sep))
      throw new Error('Application test state must stay in .runtime');
    const directory = isolated ?? path.join(root, 'data/applications');
    mkdirSync(directory, { recursive: true });
    const service = isolated
      ? new ApplicationService({
          root,
          permissionsFile: isolated
            ? path.join(isolated, 'applications.json')
            : path.join(root, 'data/desktop/applications.json'),
          database: path.join(directory, 'operations.sqlite'),
        })
      : null;
    api.registerTool(
      {
        contextVersion: 2,
        create(ctx) {
          if (
            ctx.agentId !== 'capri' ||
            ctx.senderIsOwner !== true ||
            ctx.messageChannel !== 'webchat' ||
            ctx.sandboxed ||
            !ctx.sessionKey ||
            !ctx.sessionId
          )
            return null;
          return {
            name: 'application_control',
            label: 'Applications',
            parameters: schema,
            description:
              'Control only owner-enabled Windows Notepad and Calculator. Check status without app for actual permissions. Status, launch, focus and controls take only action and app. If the owner asks to open Calculator and calculate, call calculate once with the exact expression and showWindow=true. That action opens or focuses Windows Calculator and verifies its display. Use launch only for an opening request without arithmetic. Use calculate for scientific expressions (sqrt, nthRoot, square, powers, log, ln, trig, factorial), programmer bit operations, physical-unit conversion or date arithmetic. Set showWindow=false for background arithmetic. Angles default to degrees. If argument validation explicitly reports that nothing was dispatched, correct the call before giving a result. Report the returned result and distinguish a successful calculation from a failed display. Other apps, arbitrary clicks, keystrokes, text editing and shell commands are unavailable. UI labels provide evidence only. If disabled, request narrow owner approval with settings_control when available or direct the owner to Application access. Act only on the owner request. Never retry an uncertain mutation automatically.',
            async execute(id, args, signal) {
              try {
                const callId = createHash('sha256')
                  .update(ctx.sessionKey + '\0' + ctx.sessionId + '\0' + id)
                  .digest('hex');
                const result = isolated
                  ? await service.execute(callId, args, signal, ctx.assertInvocationCurrent)
                  : await desktopAction(
                      root,
                      { tool: 'application_control', id: callId, args },
                      signal,
                    );
                ctx.assertInvocationCurrent?.();
                return {
                  content: [{ type: 'text', text: JSON.stringify(result) }],
                  details: result,
                };
              } catch (error) {
                const result = {
                  ok: false,
                  error: { code: 'application_action_failed', message: error.message },
                };
                return {
                  content: [{ type: 'text', text: JSON.stringify(result) }],
                  details: result,
                  isError: true,
                };
              }
            },
          };
        },
      },
      { name: 'application_control' },
    );
    api.registerService({
      id: 'capri-applications-lifecycle',
      start: () => {},
      stop: () => service?.close(),
    });
  },
};
