export function logTiming(event, fields = {}) {
    console.info(JSON.stringify({ event, ...fields }));
}

export function recordTiming(req, res, stage, startedAt, fields = {}) {
    const durationMs = Math.round(performance.now() - startedAt);
    if (!res.headersSent && !res.destroyed) {
        res.append('Server-Timing', `${stage};dur=${durationMs}`);
    }
    logTiming(stage, { request_id: req.id, duration_ms: durationMs, ...fields });
}
