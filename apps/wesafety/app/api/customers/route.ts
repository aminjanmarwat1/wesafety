import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { handleCustomerRequest } from '../../../lib/customer-service.mjs';
export const dynamic='force-dynamic';
async function handle(request:Request){return handleCustomerRequest(request,env,await getChatGPTUser());}
export const GET=handle;export const PUT=handle;
