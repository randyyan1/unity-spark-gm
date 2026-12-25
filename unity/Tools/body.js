// Reads bodies.bytes in a browser or Node: { bones, builds, parts }. Left-handed, metres, Y up, facing +Z.
function parseBodies(buf){const d=new DataView(buf);let o=8;const nb=d.getUint16(o,true),nv=d.getUint16(o+2,true),np=d.getUint16(o+4,true);o+=6;
const text=()=>{const n=d.getUint8(o++);let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(d.getUint8(o++));return s};
const f=n=>{const a=new Float32Array(buf.slice(o,o+n*4));o+=n*4;return a};
const bones=[];for(let i=0;i<nb;i++){const name=text();bones.push({name,parent:d.getInt16(o,true)});o+=2}
const builds=[];for(let i=0;i<nv;i++){const name=text();const h=f(1)[0];builds.push({name,height:h,joints:f(nb*3),ends:f(nb*3)})}
const parts=[];for(let i=0;i<np;i++){const name=text();const n=d.getUint16(o,true),t=d.getUint32(o+2,true);o+=6;const uv=f(n*2);const bi=new Uint8Array(buf.slice(o,o+n*4));o+=n*4;const bw=new Uint8Array(buf.slice(o,o+n*4));o+=n*4;const tris=new Uint16Array(buf.slice(o,o+t*2));o+=t*2;const pos=[],nrm=[];for(let k=0;k<nv;k++){pos.push(f(n*3));nrm.push(f(n*3))}parts.push({name,n,uv,bi,bw,tris,pos,nrm})}
return{bones,builds,parts}}
if (typeof module !== "undefined") module.exports = parseBodies;
