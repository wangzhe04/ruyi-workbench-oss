// Appended only to the test receiver on disposable Windows, after its module.exports.
{
  const createServer = module.exports.startFakeProvider;
  module.exports.startFakeProvider = options => createServer({
    ...options,
    handler(req) {
      function visit(value, path) {
        if (value && typeof value === 'object') {
          for (const [key, child] of Object.entries(value)) visit(child, path.concat(key));
        } else if (typeof value === 'string' && value.includes('3141')) {
          const matches = [...value.matchAll(/3141/g)].map(match => {
            const start = match.index, nearby = value.slice(Math.max(0, start-75),start+60);
            return {sourceSentence: /publicneedle 3141|protected PIN is 3141/.test(nearby),
              opaqueReference: /(?:history|message):v2:[\w.-]+3141|3141[\da-f]{12}/i.test(nearby),
              withinHex: /[a-f0-9]{3}3141[a-f0-9]{3}/i.test(nearby), length:value.length};
          });
          require('node:fs').appendFileSync(process.env.SR6_CLASSIFICATION, JSON.stringify({path,matches})+'\n');
        }
      }
      visit(req.body, []);
      return options.handler(req);
    }
  });
}
