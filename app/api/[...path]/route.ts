import {env} from 'cloudflare:workers';
import {handleAPI,json} from '../../../server/api';
import {handleMCP} from '../../../server/mcp';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>handleAPI(request,env);
export const POST=(request:Request)=>{
 const url=new URL(request.url);
 // Same workflow API for an owner-private Site's authorized service caller.
 // Hosted dispatch validates the Site service credential before this handler.
 if(url.pathname==='/api/studio'){
  const origin=request.headers.get('Origin');
  if(!request.headers.get('Content-Type')?.includes('application/json')||(origin&&origin!==url.origin))return json({error:'JSON from this workspace is required.'},403);
  return handleMCP(request,env);
 }
 return handleAPI(request,env);
};
export const PUT=GET;
