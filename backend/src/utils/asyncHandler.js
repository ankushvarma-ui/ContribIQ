// Express 5 forwards rejected promises itself; kept so handlers read the same on either version.
export default function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
