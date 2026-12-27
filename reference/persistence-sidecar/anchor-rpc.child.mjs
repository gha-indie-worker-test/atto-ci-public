// Test-only process transport; test keys are temporary and never bundled.
import {readFileSync} from 'node:fs';import {createPrivateKey,createPublicKey} from 'node:crypto';import {RollbackAnchorStore} from './rollback-anchor.mjs';import {AnchorAuthority,AnchorPolicy} from './anchor-rpc.mjs';
const [path,serverKey,clientKey,scopeText]=process.argv.slice(2);
const store=new RollbackAnchorStore(path);
try{const scope=JSON.parse(scopeText),policy=new AnchorPolicy({generation:1,minimumGeneration:1,clients:[{publicKey:createPublicKey(readFileSync(clientKey)),scopes:[scope]}]});const authority=new AnchorAuthority({store,policy,privateKey:createPrivateKey(readFileSync(serverKey))});process.stdout.write(authority.handle(readFileSync(0)));}finally{store.close();}
