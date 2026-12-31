const parts=[];for await(const b of process.stdin)parts.push(b);const s=Buffer.concat(parts).toString();
if(s==='stall')while(true){}
if(s==='overflow'){process.stdout.write(Buffer.alloc(8192));}
else if(s==='fail')process.exit(7);
else if(s==='slow'){await new Promise(r=>setTimeout(r,2000));process.stdout.write('late');}
else process.stdout.write(s);
