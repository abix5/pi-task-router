import { ClassifierFailure } from '../decision.ts';

export type Transport = {fetch: typeof fetch; env: Readonly<Record<string, string | undefined>>};
export const defaultTransport = (): Transport => ({fetch:globalThis.fetch, env:process.env});

/** A single credential-scoped POST. Never replay a task or key across a redirect. */
export async function post(config: {endpoint:string; apiKeyEnv?:string}, transport: Transport, body: unknown, signal: AbortSignal): Promise<unknown> {
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  if (config.apiKeyEnv) {
    const key = Object.hasOwn(transport.env, config.apiKeyEnv) && transport.env[config.apiKeyEnv];
    if (!key || !key.trim()) throw new ClassifierFailure('auth');
    headers.Authorization = `Bearer ${key}`;
  }
  const response = await transport.fetch(config.endpoint, {method:'POST', headers, body:JSON.stringify(body), signal, redirect:'error'});
  if (!response.ok) {
    await response.body?.cancel();
    throw new ClassifierFailure([401,403].includes(response.status) ? 'auth' : 'unavailable');
  }
  try { return await response.json(); }
  catch (error) { throw new ClassifierFailure(error instanceof SyntaxError ? 'invalid-result' : 'unavailable'); }
}
