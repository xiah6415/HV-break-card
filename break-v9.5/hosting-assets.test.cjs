'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
// Use the deployment CLI's actual glob implementation, not a copied filter.
const {listFiles}=require(path.join(process.env.FIREBASE_TOOLS_ROOT||'firebase-tools/lib','listFiles'));
const root=path.resolve(__dirname,'..'),config=require('../firebase.json');
const files=new Set(listFiles(root,config.hosting.ignore)),manifest=require('./library/render-assets.json').images;
let count=0;
for(const [code,asset]of Object.entries(manifest))for(const type of ['full','thumb']){
 const file='break-v9.5/'+asset[type];assert.ok(files.has(file),`${code} ${type} missing from upload: ${file}`);count++;
}
assert.ok(files.has('break-v9.5/index.html'));
assert.ok(files.has('break-v9.5/vendor/firebase/13.1.0/firebase-sdk.js'),'same-origin Firebase SDK must be published');
for(const file of ['index.html','break-v9.5/database.rules.json','break-v9.5/home-route-e2e.cjs','break-v9.5/e2e.js'])assert.ok(!files.has(file),file+' must not be published');
assert.equal(count,1082);console.log('Hosting upload list: all 541 full images + 541 thumbnails included; source/test/rules exclusions preserved');
