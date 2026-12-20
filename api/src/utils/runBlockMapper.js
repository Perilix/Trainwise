function mapRunBlockPlain(b) {
  const out = {
    role: b.role,
    mode: b.mode,
    distance: b.distance,
    duration: b.duration,
    durationMax: b.durationMax,
    pace: b.pace,
    repetitions: b.repetitions,
    description: b.description,
    recoveryMode: b.recoveryMode,
    recoveryDistance: b.recoveryDistance,
    recoveryDuration: b.recoveryDuration,
    recoveryPace: b.recoveryPace,
    recoveryDescription: b.recoveryDescription,
    skipLastRecovery: b.skipLastRecovery,
    notes: b.notes,
    order: b.order
  };
  if (b.children && b.children.length) {
    out.children = b.children.map(mapRunBlockPlain);
  }
  return out;
}

module.exports = { mapRunBlockPlain };
