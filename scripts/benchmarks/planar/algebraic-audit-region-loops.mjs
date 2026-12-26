// One node per outgoing ray. Negative entries store component sizes.
function raySets(count) {
  const parent = new Int32Array(count).fill(-1)
  function root(h) {
    while (parent[h] >= 0) {
      const p = parent[h]
      if (parent[p] >= 0) parent[h] = parent[p]
      h = parent[h]
    }
    return h
  }
  function join(a, b) {
    a = root(a)
    b = root(b)
    if (a === b) return
    if (parent[a] > parent[b]) [a, b] = [b, a]
    parent[a] += parent[b]
    parent[b] = a
  }
  return {root, join}
}

function checkCover(edges, boundary, root, loops) {
  if (!Array.isArray(loops) || loops.length * 2 > boundary.length)
    throw new Error('invalid region loop count')
  const unused = new Set(boundary)
  for (const loop of loops) {
    if (!Array.isArray(loop) || loop.length < 2 || loop.length > boundary.length)
      throw new Error('invalid region loop')
    const vertices = new Set()
    let orbit, start, end
    for (const h of loop) {
      if (!unused.delete(h)) throw new Error('repeated or invalid oriented boundary half-edge')
      const id = root(h)
      orbit ??= id
      if (orbit !== id) throw new Error('region loop crosses left-face orbits')
      const edge = edges[h >> 1]
      const from = h & 1 ? edge.to : edge.from
      start ??= from
      if (end !== undefined && end !== from) throw new Error('disconnected region loop')
      if (vertices.has(from)) throw new Error('non-simple region loop')
      vertices.add(from)
      end = h & 1 ? edge.from : edge.to
    }
    if (end !== start) throw new Error('open region loop')
  }
  if (unused.size) throw new Error('incomplete region boundary')
}

// The graph's left-face walks and their owners have already been verified.
export function checkRegionLoops({edges, walks, faces}, filledFaces, loops) {
  if (!Array.isArray(filledFaces) || filledFaces.length > faces.length ||
      new Set(filledFaces).size !== filledFaces.length) throw new Error('invalid region faces')
  const left = new Uint8Array(2 * edges.length)
  const {root, join} = raySets(left.length)

  // Each filled corner connects the two rays bounding its sector. Adjacent
  // filled corners share a ray, so a whole filled fan becomes one component
  // at this vertex. The opposite end of a divider stays independent.
  function mark(w) {
    const walk = walks[w]
    let incoming = walk.at(-1)
    for (const h of walk) {
      left[h] = 1
      join(incoming ^ 1, h)
      incoming = h
    }
  }
  for (const id of filledFaces) {
    if (!Number.isSafeInteger(id) || id < 0 || id >= faces.length)
      throw new Error('invalid region face id')
    const {shell, holes} = faces[id]
    if (shell !== null) mark(shell)
    for (const w of holes) mark(w)
  }

  // Each partial fan has exactly two boundary rays. Connecting the ends of
  // just the boundary edges closes these fans into orbits. Fully surrounded
  // vertices contribute no boundary rays and hence no orbit.
  const boundary = []
  for (let h = 0; h < left.length; h++) {
    if (!left[h] || left[h ^ 1]) continue
    boundary.push(h)
    join(h, h ^ 1)
  }
  const orbits = new Set(boundary.map(root)).size
  checkCover(edges, boundary, root, loops)
  return {boundary, orbits}
}
