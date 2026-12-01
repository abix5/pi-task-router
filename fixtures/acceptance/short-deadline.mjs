// Exercise the real decision and commit path with only the overall clock shortened.
import {getAgentDir} from '@earendil-works/pi-coding-agent';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai';
import {registerAuto} from '../../src/auto.ts';
import {autoResolver} from '../../src/apply.ts';
import {loadConfig} from '../../src/config.ts';
import {summary} from '../../src/display.ts';
export default function shortDeadline(pi){
  registerAuto(pi,autoResolver(()=>loadConfig(getAgentDir()),async()=>getSupportedThinkingLevels,(_ctx,r)=>process.stderr.write(`${summary(r)}\n`)),600);
}
