const {initializeApp} = require('firebase-admin/app');
const {getDatabase} = require('firebase-admin/database');
const {onSchedule} = require('firebase-functions/v2/scheduler');
const {sweepEmptyRooms} = require('./empty-rooms');

initializeApp();

exports.closeEmptyRooms = onSchedule({
  schedule: 'every 1 minutes',
  region: 'asia-southeast1',
  maxInstances: 1,
}, async () => {
  await sweepEmptyRooms(getDatabase(), Date.now());
});
