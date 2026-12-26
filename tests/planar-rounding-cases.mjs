// Synthetic straight-edge intersections. Each call returns fresh inputs so
// other tests can translate or reorder the contours independently.
export function roundingCases() {
  const cases = []
  function add(label, origin, rotated, inputs) {
    const rows = rotated ? inputs.toReversed().map(r => r.toReversed()) : inputs
    const contours = rows.map(r => ({
      closed:true,
      vertices:r.map(([x,y]) => ({
        point:rotated ? [y === 0 ? 0 : -y,origin+x,0] : [origin+x,y,0],
        bulge:0
      }))
    }))
    cases.push({label,request:{operation:'intersection',tolerance:1e-7,contours}})
  }

  for (const origin of [500000000,-500000000,99000000]) {
    for (const k of [1,4]) for (const rotated of [false,true]) {
      const h = k * (origin === 99000000 ? 2**-29 : 2**-27)
      add(`cross/${origin}/${k}/${rotated}`, origin, rotated, [
        [[-5,-2],[5,-2],[5,4-h],[4,4-h],[0,-h],[-4,4-h],[-5,4-h]],
        [[-6,0],[6,0],[6,3],[-6,3]]
      ])
    }
  }
  for (const origin of [500000000,-500000000]) for (const k of [5,6,7]) {
    const h = k * 2**-28
    add(`turn/${origin}/${k}`, origin, false, [
      [[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]],
      [[-6,-9],[-2,-8-4*h],[2,8-4*h],[-6,9]]
    ])
  }
  return cases
}
