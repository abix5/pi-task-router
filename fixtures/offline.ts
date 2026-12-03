// Imported before loading the extension in every test process. No passthrough
// transport: a missing fake must fail the test, not send a real request.
import { Socket } from 'node:net';

const denyNetwork = (): never => { throw new Error('test network disabled'); };
globalThis.fetch = async () => denyNetwork();
Socket.prototype.connect = denyNetwork;

interface Scope { sessionId: string; callId: string }
type Kind = 'parent' | 'worker' | 'decision' | 'model-change' | 'quota';
type Event = Scope & { kind: Kind; data?: unknown };
export interface FakeModel { provider: string; id: string; api: string; authenticated: boolean; type?: 'chat' | 'classifier'; available?: boolean; levels?: readonly string[] }

export function fakeRegistry(models: FakeModel[]) {
  const lookups: [string, string][] = [];
  return {
    lookups,
    // Like ModelRegistry.find, only the chat catalog is visible here.
    find(provider: string, id: string) {
      lookups.push([provider, id]);
      return models.find(m => m.provider === provider && m.id === id && m.type !== 'classifier');
    },
    getAll() { return models.filter(m => m.type !== 'classifier'); },
    getAvailable() { return models.filter(m => m.type !== 'classifier' && m.available !== false && m.authenticated); },
    supportedLevels(model: FakeModel) { return model.levels ?? ['medium']; },
    hasConfiguredAuth(model: FakeModel) { return model.authenticated; },
  };
}

export function offlineHarness(answer: string = 'build') {
  const events: Event[] = [];
  let current = 'example/parent';
  return {
    events,
    count: (kind: Kind) => events.filter(e => e.kind === kind).length,
    currentModel: () => current,
    pi: {
      setModel(model: string) {
        events.push({ sessionId: 'parent', callId: 'activation', kind: 'model-change', data: model });
        current = model;
      },
    },
    at(sessionId: string, callId: string) {
      const record = (kind: Kind, data?: unknown) => { events.push({ sessionId, callId, kind, data }); };
      return {
        chat: (kind: 'parent' | 'worker', model: string) => record(kind, model),
        quota: () => record('quota'),
        classifier: async (input: { task: string; criteria: Record<string, string> }, _signal: AbortSignal) => {
          record('decision', structuredClone(input));
          return {classId:answer,effort:'high',effortEvidence:{kind:'choice-only'} as const,evidence:{kind:'choice-only'} as const};
        },
      };
    },
  };
}
