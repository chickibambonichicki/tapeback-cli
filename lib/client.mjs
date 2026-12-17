import {expectedUrl} from './redaction.mjs';
export class Client {
 constructor(origin,token) {
  this.origin=expectedUrl(origin);this.token=token;
  if(!/^tbk_[A-Za-z0-9_-]{43}$/.test(token||''))throw new Error('Workspace key missing or malformed. Use tapeback login --key <your issued key>.');
 }
 async request(action,input={}){
  const response=await fetch(`${this.origin}/api/cli/workflow`,{method:'POST',headers:{authorization:`Bearer ${this.token}`,'content-type':'application/json'},body:JSON.stringify({action,...input})});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.error||`Tapeback service returned HTTP ${response.status}.`);
  return body;
 }
}
