import { type ExportCurve as Input } from './arc-export-index.js';
type Pair = [number, number];
/** Plan before writing tags. Both traversal directions use the same
 * circular order. The DXF adapter still swaps clockwise endpoints. */
export declare function planArcExports(entities: readonly Input[]): Map<string, Pair>;
export {};
