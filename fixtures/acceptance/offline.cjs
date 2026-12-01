// Preloaded before Pi or any extension. Only the sample policy endpoint exists.
const {appendFileSync} = require('node:fs');
const {syncBuiltinESMExports} = require('node:module');
const deny = () => { throw Error('network disabled in router acceptance'); };
require('node:net').Socket.prototype.connect = deny;
require('node:tls').connect = deny;
syncBuiltinESMExports();
globalThis.record = (kind, data = {}) => appendFileSync(process.env.TRACE, JSON.stringify({kind, role:process.env.PI_HERDR_AGENTS_SESSION ? 'child' : 'parent', ...data})+'\n');
globalThis.fetch = globalThis.fixtureFetch = async (url, opts) => {
  if (String(url) !== 'https://classifier.example/v1/systemone') return deny();
  record('decision', {task:JSON.parse(opts.body).state.task});
  return Response.json({answers:{class:{type:'choice', choice:'review'}}});
};
