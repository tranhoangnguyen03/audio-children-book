import {env} from 'cloudflare:workers';
import {handleMCP} from '../../server/mcp';
export const dynamic='force-dynamic';
export const POST=(request:Request)=>handleMCP(request,env);
