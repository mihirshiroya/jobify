function controls(db) {
  const find = db.prepare('SELECT * FROM collection_settings WHERE code=?');
  function update(code, body) {
    if (!find.get(code)) return 404;
    if (
      typeof body?.enabled !== 'boolean' ||
      !Number.isInteger(body.minutes) ||
      body.minutes < 15 ||
      body.minutes > 10080
    )
      return 400;
    db.prepare(
      'UPDATE collection_settings SET enabled=?,minutes=? WHERE code=?',
    ).run(Number(body.enabled), body.minutes, code);
    return 204;
  }
  function audit(req, res, next) {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      res.once('finish', () => {
        if (req.user?.role !== 'ADMIN' || !req.route) return;
        const target = req.params?.id || req.params?.code || '';
        const action = [req.method, req.baseUrl || '', req.route.path, target]
          .join(' ')
          .slice(0, 240);
        try {
          db.prepare(
            'INSERT INTO admin_audit(actor,action,status) VALUES(?,?,?)',
          ).run(req.user.id, action, res.statusCode);
        } catch {
          console.error('Unable to record administrator action');
        }
      });
    }
    next();
  }
  return { audit, update };
}
module.exports = controls;
