export default function doubleHeld(pi){
  const waiting=new Map();
  pi.on('input',async e=>{
    if(!['older-text','newer-text'].includes(e.text))return;
    await new Promise(resolve=>{waiting.set(e.text,resolve);record('held',{text:e.text});});
  });
  pi.registerCommand('fixture-release', {handler:text=>waiting.get(text)?.()});
}
