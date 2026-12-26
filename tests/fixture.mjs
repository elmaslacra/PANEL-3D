export function tinyGLB(){
 const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}]};
 const raw=Buffer.from(JSON.stringify(doc)),pad=(4-raw.length%4)%4,chunk=Buffer.concat([raw,Buffer.alloc(pad,32)]),bin=Buffer.alloc(36);
 [0,0,0,1,0,0,0,1,0].forEach((v,i)=>bin.writeFloatLE(v,i*4));
 const head=Buffer.alloc(12);head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(12+8+chunk.length+8+bin.length,8);
 const j=Buffer.alloc(8);j.writeUInt32LE(chunk.length);j.writeUInt32LE(0x4e4f534a,4);const b=Buffer.alloc(8);b.writeUInt32LE(bin.length);b.writeUInt32LE(0x004e4942,4);return Buffer.concat([head,j,chunk,b,bin]);
}
