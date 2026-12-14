// Pure reference only. No Forge SDK, authentication, storage, or network.
import { createHash } from 'node:crypto';
export const STATES = { NONE:'NO_CHECKPOINT', SAME:'UNCHANGED', CHANGED:'REVIEW_REQUIRED', UNKNOWN:'CANNOT_VERIFY' };
function canonical(v) {
  if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (typeof v === 'string') return v.normalize('NFC').replace(/\r\n?/g,'\n');
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object' && [Object.prototype,null].includes(Object.getPrototypeOf(v))) return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  throw new Error('invalid value');
}
const hash = v => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const validId = id => typeof id === 'string' && /^[0-9]+$/.test(id);
function validated(input) {
  if (!input || input.complete !== true || !validId(input.id) || typeof input.summary !== 'string' || !Object.hasOwn(input,'description') || !Array.isArray(input.dependencies) || input.dependencies.length > 10) throw new Error('incomplete');
  const ids = new Set();
  const dependencies = input.dependencies.map(d=>{
    if (!d || !validId(d.id) || ids.has(d.id) || typeof d.summary !== 'string' || typeof d.statusId !== 'string' || !Object.hasOwn(d,'description')) throw new Error('incomplete dependency');
    ids.add(d.id);
    return {id:d.id, summaryHash:hash(d.summary),descriptionHash:hash(d.description),statusHash:hash(d.statusId)};
  }).sort((a,b)=>a.id.localeCompare(b.id,'en'));
  return {schemaVersion:1, anchorId:input.id, anchor:{summaryHash:hash(input.summary), descriptionHash:hash(input.description), dependencySetHash:hash(dependencies.map(d=>d.id))}, dependencies};
}
export function capture(input, capturedAt = new Date().toISOString()) {
  return {...validated(input),capturedAt};
}
const unknown = reason => ({status:STATES.UNKNOWN,changes:[],reasonCodes:[reason]});
export function check(snapshot, input, {verifiedRemovedIds=[]}={}) {
  // Adapter must verify live anchor permissions and each removed dependency independently.
  // Never treat verifiedRemovedIds as untrusted client input in a production app.
  try {
    const current = validated(input);
    if (!snapshot) return {status:STATES.NONE,changes:[],reasonCodes:[]};
    if (snapshot.schemaVersion!==1 || snapshot.anchorId!==current.anchorId || !snapshot.anchor || !Array.isArray(snapshot.dependencies)) return unknown('INVALID_BASELINE');
    const old = new Map(snapshot.dependencies.map(d=>[d.id,d]));
    const now = new Map(current.dependencies.map(d=>[d.id,d]));
    for (const id of old.keys()) if(!now.has(id) && !verifiedRemovedIds.includes(id)) return unknown('SOURCE_UNAVAILABLE');
    const changes=[];
    for (const f of ['summaryHash','descriptionHash','dependencySetHash']) if (snapshot.anchor[f]!==current.anchor[f]) changes.push({kind:'anchor',field:f});
    for(const [id,d] of now) if(old.has(id)) for(const f of ['summaryHash','descriptionHash','statusHash']) if(old.get(id)[f]!==d[f]) changes.push({kind:'dependency',sourceId:id,field:f});
    return {status:changes.length?STATES.CHANGED:STATES.SAME,changes,reasonCodes:[]};
  } catch { return unknown('INCOMPLETE_CONTEXT'); }
}
