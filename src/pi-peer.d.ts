// The host supplies this peer to extensions. Offline tests inject a policy loader.
declare module '@earendil-works/pi-coding-agent' {
  export function getAgentDir(): string;
}
// Pi's extension loader supplies the matching pi-ai peer alongside the host.
declare module '@earendil-works/pi-ai' {
  export function clampThinkingLevel(model:import('./decision.ts').Model,level:import('./config.ts').ThinkingLevel):import('./config.ts').ThinkingLevel;
  export function getSupportedThinkingLevels(model:import('./decision.ts').Model): readonly string[];
}

declare module '@earendil-works/pi-tui' {
  export function visibleWidth(s:string):number;
  export function wrapTextWithAnsi(s:string,width:number):string[];
}
