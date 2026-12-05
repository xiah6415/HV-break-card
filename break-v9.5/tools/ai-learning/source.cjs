'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const read = input => input.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(input)) : fs.readFileSync(input);
const files = input => fs.readdirSync(input).filter(name => /^\d{6}\.json$/.test(name)).sort();
function hash(input) {
  if (!fs.statSync(input).isDirectory()) return crypto.createHash('sha256').update(fs.readFileSync(input)).digest('hex');
  const h = crypto.createHash('sha256').update('break.local-rows.v1\0');
  for (const name of files(input)) h.update(name).update('\0').update(fs.readFileSync(path.join(input,name))).update('\0');
  return h.digest('hex');
}
function* rows(input) {
  if (fs.statSync(input).isDirectory()) {
    for (const file of files(input)) yield {file,row:JSON.parse(fs.readFileSync(path.join(input,file),'utf8'))};
  } else {
    for (const row of JSON.parse(read(input).toString('utf8'))) yield {file:null,row};
  }
}
module.exports={hash,rows,files};
