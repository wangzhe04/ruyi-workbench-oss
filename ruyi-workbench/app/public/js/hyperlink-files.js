// Bytes behind a reference: fetched with the token, checked against the receipt, then shown or saved. Any module.
import { el } from './util.js';
import { apiRaw } from './net.js';

export const maxArtifactBytes = 128 * 1024 * 1024;
// What each door may hand out. Anything else is refused, also when the digest is right.
const doors={
  master:{path:'/api/hyperlink/master',types:['application/octet-stream']},
  film:{path:'/api/hyperlink/preview',types:['video/mp4','video/webm']},
  view:{path:'/api/hyperlink/preview',types:['application/json']},
  audio:{path:'/api/hyperlink/preview',types:/^audio\/[\w.+-]{1,40}$/},
  video:{path:'/api/hyperlink/preview',types:/^video\/[\w.+-]{1,40}$/},
  image:{path:'/api/hyperlink/preview',types:/^image\/(?:png|jpeg|webp|gif)$/}
};
export async function artifactBlob(sessionId, entry, signal, door='film') {
  const {path,types}=doors[door];
  // Do not resolve the path of a component receipt against the session folder.
  if (entry.bytes>maxArtifactBytes) throw Error('artifact size');
  const response = await apiRaw(path, {
    method:'POST', cache:'no-store', signal,
    body:JSON.stringify({ sessionId, ref:entry.ref, sha256:entry.sha256 })
  });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !(types.test?types.test(type):types.includes(type)) || Number(response.headers.get('content-length'))>maxArtifactBytes) {
    const error=new Error('artifact unavailable');
    if (!response.ok && type==='application/json') error.detail=await response.json().catch(()=>null);
    else await response.body?.cancel();
    throw error;
  }
  const reader=response.body.getReader();
  const chunks=[];
  let received=0;
  while (true) {
    const {value,done}=await reader.read();
    if (done) break;
    received+=value.byteLength;
    if (signal.aborted || received>maxArtifactBytes || (entry.bytes && received>entry.bytes)) {
      await reader.cancel();
      throw Error('artifact size');
    }
    chunks.push(value);
  }
  if (!received || (entry.bytes && received!==entry.bytes)) throw Error('artifact size');
  const file=new Blob(chunks,{type});
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  if (Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') !== entry.sha256) {
    throw Error('artifact changed');
  }
  return file;
}

export const masterBlob=(sessionId,item,signal)=>artifactBlob(sessionId,item,signal,'master');

export function saveBlob(blob,filename) {
  const url=URL.createObjectURL(blob);
  try {
    const link=el('a');
    link.download=filename;
    link.href=url;
    link.click();
  } finally { setTimeout(()=>URL.revokeObjectURL(url),1000); }
}
