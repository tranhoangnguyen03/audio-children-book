import {build} from 'esbuild';
import {root} from './storage.mjs';
await build({absWorkingDir:root,entryPoints:['server/api.ts','server/mcp.ts','server/story.ts','server/auth.ts','server/quality.ts'],outdir:'dist/selfhost',bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'}});
