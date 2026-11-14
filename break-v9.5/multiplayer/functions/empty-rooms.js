const EMPTY_TIMEOUT = 5 * 60 * 1000;

async function sweepEmptyRooms(db, now) {
  const listing = await db.ref('lobby').get();
  const results = await Promise.allSettled(Object.keys(listing.val() || {}).map(async id => {
    const result = await db.ref('rooms/' + id).transaction(room => {
      // The transaction can start with an empty local cache. Submit the no-op
      // so Firebase retries with the server value when the room exists.
      if (room === null) return null;
      if (!room.meta || room.meta.status === 'closed') return;
      const {p0, p1} = room.meta;
      if (room.presence?.[p0] || (p1 && p1 !== 'AI' && room.presence?.[p1])) {
        if (room.emptySince == null) return;
        delete room.emptySince;
        return room;
      }
      if (!Number.isFinite(room.emptySince) || room.emptySince > now) {
        room.emptySince = now;
        return room;
      }
      if (now - room.emptySince < EMPTY_TIMEOUT) return;
      room.meta.status = 'closed';
      room.meta.emptyClosed = true;
      delete room.emptySince;
      return room;
    });
    // A closed room cannot reopen. A new room using the same code has a different creation time.
    const room = result.snapshot.val();
    if (room?.meta?.status === 'closed') {
      await db.ref('lobby/' + id).transaction(entry =>
        entry === null || entry.createdAt === room.meta.createdAt ? null : undefined);
    }
  }));
  const errors = results.filter(result => result.status === 'rejected');
  if (errors.length) throw new AggregateError(errors.map(result => result.reason), 'Room sweep failed');
}

module.exports = {sweepEmptyRooms};
