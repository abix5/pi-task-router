import {requestKey,type KeyReference} from '../credential.ts';
import { ClassifierFailure } from '../decision.ts';

export type Transport = {fetch: typeof fetch; env: Readonly<Record<string, string | undefined>>};
export const defaultTransport = (): Transport => ({fetch:globalThis.fetch, env:process.env});

/** A single credential-scoped POST. Never replay a task or key across a redirect. */
export async function post(config: KeyReference & {endpoint:string}, transport: Transport, body: unknown, signal: AbortSignal): Promise<unknown> {
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  const key=requestKey(config,transport.env);
  if (!key) throw new ClassifierFailure('auth');
  headers.Authorization = `Bearer ${key}`;
  const response = await transport.fetch(config.endpoint, {method:'POST', headers, body:JSON.stringify(body), signal, redirect:'error'});
  if (!response.ok) {
    await response.body?.cancel();
    throw new ClassifierFailure([401,403].includes(response.status) ? 'auth' : 'unavailable');
  }
  try { return await response.json(); }
  catch (error) { throw new ClassifierFailure(error instanceof SyntaxError ? 'invalid-result' : 'unavailable'); }
}
