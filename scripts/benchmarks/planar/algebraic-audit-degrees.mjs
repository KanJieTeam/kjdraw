// Audit the SDK wire convention without invoking its conversion routine.
// Preserve finite unreduced radians. A degree value large enough to
// overflow the product is an integer in binary64, so its exact turn
// remainder can be obtained by integer division before conversion.
export function auditRadians(degrees,degreeMode) {
  if (!Number.isFinite(degrees)) return NaN
  const product=degrees*Math.PI
  if (Number.isFinite(product)) return product/180
  // Retain the original finite-product audit unless SDK range is requested.
  return degreeMode==='sdk' ? Number(BigInt(degrees)%360n)*Math.PI/180 : product/180
}
