import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { handleCultureRequest } from '../../../../lib/culture-service.mjs';
export const dynamic='force-dynamic';
async function handle(request:Request){return handleCultureRequest(request,env,await getChatGPTUser());}
export const GET=handle;export const POST=handle;export const PUT=handle;
