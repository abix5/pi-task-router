// The host supplies this peer to extensions. Offline tests inject a policy loader.
declare module '@earendil-works/pi-coding-agent' {
  export function getAgentDir(): string;
}
